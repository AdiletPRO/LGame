// Ядро POST /api/turn: CORS, валидация, вызов LLM/заглушки, fallback с HTTP 200.
// Runtime-agnostic: используется и Node-сервером, и Cloudflare Worker.

import { validateTurnRequest, normalizeModelResponse, fallbackResponse } from "./schema.js";
import { callLLM, isStubMode } from "./llm.js";
import { stubTurn } from "./stub.js";

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };

export function corsHeaders(env = {}) {
  const configured = typeof env.CORS_ORIGIN === "string" && env.CORS_ORIGIN.trim() ? env.CORS_ORIGIN.trim() : "*";
  const headers = {
    "Access-Control-Allow-Origin": configured,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
  if (configured !== "*") headers.Vary = "Origin";
  return headers;
}

function jsonResult(status, body, env, extraHeaders = {}) {
  return {
    status,
    headers: { ...JSON_HEADERS, ...corsHeaders(env), ...extraHeaders },
    body,
  };
}

export function errorResult(status, message, env, field, extraHeaders = {}) {
  const body = field ? { error: message, field } : { error: message };
  return jsonResult(status, body, env, extraHeaders);
}

export function healthResult(env = {}) {
  return jsonResult(
    200,
    { ok: true, service: "lgame-ai-proxy", contract: "1.0", mode: isStubMode(env) ? "stub" : "llm" },
    env,
  );
}

/**
 * Основная логика хода.
 * Возвращает {status, headers, body} — body уже готовый объект turn_response.
 * Ошибки LLM/битый JSON НИКОГДА не дают 5xx: клиент получает безопасный ответ с 200.
 */
export async function handleTurn(payload, env = {}) {
  const validation = validateTurnRequest(payload);
  if (!validation.ok) {
    return errorResult(400, validation.error, env, validation.field, { "X-Turn-Source": "invalid-request" });
  }

  const req = validation.value;
  const stub = isStubMode(env);

  try {
    const raw = stub ? stubTurn(req) : await callLLM(req, env);
    const normalized = normalizeModelResponse(raw, req);

    if (normalized.ok) {
      return jsonResult(200, normalized.value, env, {
        "X-Turn-Source": stub ? "stub" : "llm",
      });
    }

    console.warn(`[turn] model JSON failed validation: ${normalized.error}`);
  } catch (err) {
    // Не логируем ключи и полный текст реплик — только причину сбоя.
    console.warn(`[turn] LLM call failed: ${err?.message || err}`);
  }

  return jsonResult(200, fallbackResponse(req), env, { "X-Turn-Source": "fallback" });
}
