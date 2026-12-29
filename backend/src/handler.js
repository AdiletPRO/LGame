// Ядро POST /api/turn: CORS, валидация, вызов LLM с откатом в stub, ответ строго по contract.json.
// Runtime-agnostic: используется и Node-сервером, и Cloudflare Worker.

import {
  validateTurnRequest,
  normalizeModelResponse,
  fallbackResponse,
  STUB_DELTA_MIN,
  STUB_DELTA_MAX,
} from "./schema.js";
import { callLLM, resolveLLMConfig } from "./llm.js";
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
  const cfg = resolveLLMConfig(env);
  const body = { ok: true, service: "lgame-ai-proxy", contract: "1.0", mode: cfg.provider };
  if (cfg.provider !== "stub") body.model = cfg.model;
  if (cfg.provider === "gemini" && cfg.fallbackModel && cfg.fallbackModel !== cfg.model) {
    body.fallback_model = cfg.fallbackModel;
  }
  return jsonResult(200, body, env);
}

/** Короткая причина для консоли: без переводов строк, без ключа, максимум ~200 символов. */
function shortReason(err, cfg) {
  let msg = String(err?.message || err || "unknown error").replace(/\s+/g, " ").trim();
  const key = cfg?.apiKey;
  if (typeof key === "string" && key.length >= 6) msg = msg.split(key).join("[redacted]");
  return msg.length > 200 ? `${msg.slice(0, 197)}...` : msg;
}

/** Stub-ответ, прогнанный через ту же валидацию/нормализацию, что и ответ LLM. */
function stubResult(req, env, source) {
  try {
    const normalized = normalizeModelResponse(stubTurn(req), req, {
      deltaMin: STUB_DELTA_MIN,
      deltaMax: STUB_DELTA_MAX,
    });
    if (normalized.ok) return jsonResult(200, normalized.value, env, { "X-Turn-Source": source });
    console.warn(`[turn] stub response failed validation: ${shortReason(normalized.error)}`);
  } catch (err) {
    console.warn(`[turn] stub failed: ${shortReason(err)}`);
  }
  // Последний рубеж: если сломалась даже заглушка — минимальный безопасный ответ.
  return jsonResult(200, fallbackResponse(req), env, { "X-Turn-Source": "fallback" });
}

/**
 * Основная логика хода.
 * Возвращает {status, headers, body} — body уже готовый объект turn_response.
 * Ошибки LLM/лимиты/битый JSON НИКОГДА не дают 5xx: клиент получает 200 и ответ stub-режима.
 */
export async function handleTurn(payload, env = {}) {
  const validation = validateTurnRequest(payload);
  if (!validation.ok) {
    return errorResult(400, validation.error, env, validation.field, { "X-Turn-Source": "invalid-request" });
  }

  const req = validation.value;
  const cfg = resolveLLMConfig(env);

  // Нет ключа или LLM_PROVIDER=stub / LLM_STUB=1 — сразу офлайн-заглушка.
  if (cfg.provider === "stub") {
    return stubResult(req, env, "stub");
  }

  try {
    const raw = await callLLM(req, env);
    const normalized = normalizeModelResponse(raw, req);

    if (normalized.ok) {
      return jsonResult(200, normalized.value, env, { "X-Turn-Source": "llm" });
    }

    console.warn(
      `[turn] ${cfg.provider} response failed schema validation (${shortReason(normalized.error, cfg)}); falling back to stub`,
    );
  } catch (err) {
    // Короткий лог причины (429, 500, таймаут, сеть, битый JSON) — без ключей и полного текста реплик.
    console.warn(`[turn] ${cfg.provider} request failed (${shortReason(err, cfg)}); falling back to stub`);
  }

  // Любая ошибка LLM/сети/лимита — откат в stub, чтобы игра никогда не падала.
  return stubResult(req, env, "stub-fallback");
}
