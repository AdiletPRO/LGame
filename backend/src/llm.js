// Вызов LLM через OpenAI-совместимый chat/completions API с таймаутом.
// Работает в Node 18+ и Cloudflare Worker (глобальный fetch).

import { buildSystemPrompt, buildUserPrompt } from "./prompt.js";

const DEFAULT_API_URL = "https://api.openai.com/v1/chat/completions";
const DEFAULT_MODEL = "gpt-4o-mini";
const DEFAULT_TIMEOUT_MS = 9000;
const DEFAULT_MAX_TOKENS = 600;

function isTrue(value) {
  return value === true || value === "1" || value === "true";
}

function isFalse(value) {
  return value === false || value === "0" || value === "false";
}

/** Без ключа (или при явном LLM_PROVIDER=stub) включается офлайн-заглушка для локальных curl-проверок. */
export function isStubMode(env = {}) {
  if (String(env.LLM_PROVIDER || "").toLowerCase() === "stub") return true;
  if (isTrue(env.LLM_STUB)) return true;
  if (isFalse(env.LLM_STUB)) return false;
  return !(env.LLM_API_KEY || env.OPENAI_API_KEY);
}

function intFromEnv(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function floatFromEnv(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Достаёт текст ответа из OpenAI-совместимых форматов. */
export function extractContent(data) {
  if (!data || typeof data !== "object") return "";
  const choice = Array.isArray(data.choices) ? data.choices[0] : undefined;
  let content = choice?.message?.content ?? choice?.text ?? data.message?.content ?? data.response ?? "";
  if (Array.isArray(content)) {
    content = content
      .map((part) => (typeof part === "string" ? part : part?.text ?? part?.content ?? ""))
      .join("");
  }
  return typeof content === "string" ? content : "";
}

/**
 * Парсит JSON-объект из ответа модели: поддерживает ```json ... ```,
 * текст вокруг объекта и строки с фигурными скобками внутри.
 */
export function extractJson(text) {
  if (typeof text !== "string") return null;
  const cleaned = text
    .replace(/^\uFEFF/, "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === "object" && !Array.isArray(direct)) return direct;
  } catch {
    // пробуем вырезать объект ниже
  }

  const start = cleaned.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(cleaned.slice(start, i + 1));
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
        } catch {
          // ниже продолжим искать следующий объект
        }
        return null;
      }
    }
  }
  return null;
}

/**
 * Запрос к LLM. Бросает ошибку при таймауте, HTTP-ошибке или невалидном JSON —
 * handler поймает её и вернёт безопасный fallback с HTTP 200.
 */
export async function callLLM(req, env = {}) {
  const apiKey = env.LLM_API_KEY || env.OPENAI_API_KEY || "";
  const url = env.LLM_API_URL || DEFAULT_API_URL;
  const model = env.LLM_MODEL || DEFAULT_MODEL;
  const timeoutMs = intFromEnv(env.LLM_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, 300, 30000);
  const maxTokens = intFromEnv(env.LLM_MAX_TOKENS, DEFAULT_MAX_TOKENS, 128, 4000);
  const temperature = floatFromEnv(env.LLM_TEMPERATURE, 0.4, 0, 1.5);
  const useJsonMode = !isFalse(env.LLM_JSON_MODE);

  const baseBody = {
    model,
    messages: [
      { role: "system", content: buildSystemPrompt(req) },
      { role: "user", content: buildUserPrompt(req) },
    ],
    temperature,
    max_tokens: maxTokens,
  };

  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const doFetch = (body) =>
    fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

  try {
    let res = await doFetch(
      useJsonMode ? { ...baseBody, response_format: { type: "json_object" } } : baseBody,
    );

    // Некоторые OpenAI-совместимые провайдеры не поддерживают response_format.
    // Если получили 400/422 — один раз пробуем без него (в пределах того же таймаута).
    if (!res.ok && useJsonMode && (res.status === 400 || res.status === 422)) {
      res = await doFetch(baseBody);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`LLM HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = await res.json().catch(() => null);
    const content = extractContent(data);
    if (!content.trim()) throw new Error("LLM returned empty content");

    const parsed = extractJson(content);
    if (!parsed) throw new Error("LLM returned invalid JSON");

    return parsed;
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(`LLM timeout after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
