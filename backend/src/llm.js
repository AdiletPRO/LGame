// Вызов LLM: Google Gemini API (generateContent) и OpenAI-совместимый chat/completions.
// Работает в Node 18+ и Cloudflare Worker (глобальный fetch). Зависимостей нет.

import { buildSystemPrompt, buildUserPrompt } from "./prompt.js";

const DEFAULT_OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
const DEFAULT_GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models";
// Актуальные стабильные ID (проверено по ai.google.dev/gemini-api/docs/models, декабрь 2026):
// gemini-3.5-flash устарела и роутится в gemini-3.6-flash, а gemini-3.0-flash не существует.
const DEFAULT_GEMINI_MODEL = "gemini-3.6-flash";
const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_TIMEOUT_MS = 9000;
const DEFAULT_MAX_TOKENS = 600;
const DEFAULT_GEMINI_MAX_TOKENS = 2048;

function isTrue(value) {
  return value === true || value === "1" || value === "true";
}

function isFalse(value) {
  return value === false || value === "0" || value === "false";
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

function redact(text, secret) {
  let s = String(text ?? "");
  if (typeof secret === "string" && secret.length >= 6) {
    s = s.split(secret).join("[redacted]");
  }
  return s;
}

function fullText(text, secret) {
  return redact(String(text ?? "").replace(/\s+/g, " ").trim(), secret);
}

function shortText(text, secret, max = 200) {
  const cleaned = fullText(text, secret);
  return cleaned.length > max ? `${cleaned.slice(0, max - 3)}...` : cleaned;
}

function normalizeModelId(value) {
  return String(value || "").trim().replace(/^models\//, "");
}

/** URL для логов: без query/hash и без userinfo; ключ дополнительно маскируется. */
function safeUrlForLog(url, secret) {
  const raw = String(url || "");
  try {
    const parsed = new URL(raw);
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    return redact(parsed.toString(), secret);
  } catch {
    return redact(raw.split(/[?#]/)[0], secret);
  }
}

function optionalLogField(value, secret, max = 300, full = false) {
  if (value === undefined || value === null || value === "") return "";
  return full ? fullText(value, secret) : shortText(value, secret, max);
}

/**
 * Подробный лог сетевого сбоя Gemini fetch (DNS, TLS, обрыв соединения, abort и т.п.):
 * модель, безопасный URL, err.message и поля err.cause. Ключи и секреты не выводятся.
 * Для запасной модели (full=true) текст выводится целиком, без обрезки.
 */
function logGeminiFetchError(modelId, url, err, secret, { full = false } = {}) {
  const parts = [
    `[turn] gemini fetch failed: model=${modelId}`,
    `url=${safeUrlForLog(url, secret)}`,
    `err.message=${optionalLogField(err?.message || err || "unknown error", secret, 400, full)}`,
  ];
  const cause = err?.cause && typeof err.cause === "object" ? err.cause : undefined;
  if (cause) {
    const code = optionalLogField(cause.code, secret, 100, full);
    const causeMessage = optionalLogField(cause.message, secret, 400, full);
    const errno = optionalLogField(cause.errno, secret, 100, full);
    if (code) parts.push(`err.cause.code=${code}`);
    if (causeMessage) parts.push(`err.cause.message=${causeMessage}`);
    if (errno) parts.push(`err.cause.errno=${errno}`);
  }
  console.warn(parts.join(" | "));
}

function httpError(label, status, bodyText, apiKey) {
  // Полный текст ответа (без обрезки) — короткие логи при необходимости обрезаются на месте.
  const cleaned = fullText(bodyText || "", apiKey);
  const err = new Error(`${label} HTTP ${status}${cleaned ? `: ${cleaned}` : ""}`);
  err.status = status;
  return err;
}

/** Полное описание ошибки с cause одной строкой (для отдельного лога запасной модели). */
function fullErrorWithCause(err, secret) {
  let text = fullText(err?.message || err || "unknown error", secret);
  const cause = err?.cause && typeof err.cause === "object" ? err.cause : undefined;
  if (cause) {
    const bits = [];
    const code = optionalLogField(cause.code, secret, 100, true);
    const causeMessage = optionalLogField(cause.message, secret, 400, true);
    const errno = optionalLogField(cause.errno, secret, 100, true);
    if (code) bits.push(`code=${code}`);
    if (causeMessage) bits.push(`message=${causeMessage}`);
    if (errno) bits.push(`errno=${errno}`);
    if (bits.length) text += ` (cause: ${bits.join(", ")})`;
  }
  return text;
}

/**
 * Определяет провайдера и настройки по env (без сетевых запросов).
 * Провайдер: "gemini" | "openai" | "stub".
 *
 * Приоритет:
 *  - LLM_PROVIDER=stub или LLM_STUB=1 — всегда stub;
 *  - LLM_PROVIDER=gemini — Gemini (ключ GEMINI_API_KEY или LLM_API_KEY);
 *  - LLM_PROVIDER=openai — OpenAI-совместимый (ключ LLM_API_KEY или OPENAI_API_KEY);
 *  - без LLM_PROVIDER: GEMINI_API_KEY без других ключей -> Gemini;
 *    LLM_API_KEY=AIza... / GEMINI_MODEL / LLM_MODEL=gemini-* / URL generativelanguage -> Gemini;
 *    иначе OpenAI-совместимый;
 *  - нет ни одного ключа -> stub.
 */
export function resolveLLMConfig(env = {}) {
  const forced = String(env.LLM_PROVIDER || "").trim().toLowerCase();
  const genericKey = String(env.LLM_API_KEY || "").trim();
  const openaiKey = String(env.OPENAI_API_KEY || "").trim();
  const geminiKey = String(env.GEMINI_API_KEY || "").trim();

  const timeoutMs = intFromEnv(env.LLM_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, 300, 30000);
  const temperature = floatFromEnv(env.LLM_TEMPERATURE, 0.4, 0, 1.5);
  const useJsonMode = !isFalse(env.LLM_JSON_MODE);

  const stub = (reason) => ({
    provider: "stub",
    apiKey: "",
    model: "",
    fallbackModel: "",
    timeoutMs,
    maxTokens: 0,
    temperature,
    useJsonMode,
    reason,
  });

  const gemini = (apiKey) => {
    const llmModel = normalizeModelId(env.LLM_MODEL);
    const model =
      normalizeModelId(env.GEMINI_MODEL) ||
      (llmModel.toLowerCase().startsWith("gemini") ? llmModel : "") ||
      DEFAULT_GEMINI_MODEL;
    const fallbackModel = normalizeModelId(env.GEMINI_FALLBACK_MODEL) || DEFAULT_GEMINI_FALLBACK_MODEL;
    const thinkingRaw = env.GEMINI_THINKING_BUDGET;
    const thinkingBudget =
      thinkingRaw !== undefined && thinkingRaw !== null && String(thinkingRaw).trim() !== ""
        ? intFromEnv(thinkingRaw, -1, 0, 8192)
        : null;
    return {
      provider: "gemini",
      apiKey,
      model,
      fallbackModel,
      apiUrl: String(env.GEMINI_API_URL || DEFAULT_GEMINI_URL).trim() || DEFAULT_GEMINI_URL,
      timeoutMs,
      maxTokens: intFromEnv(env.LLM_MAX_TOKENS, DEFAULT_GEMINI_MAX_TOKENS, 128, 8192),
      temperature,
      useJsonMode,
      thinkingBudget,
    };
  };

  const openai = (apiKey) => ({
    provider: "openai",
    apiKey,
    model: String(env.LLM_MODEL || "").trim() || DEFAULT_OPENAI_MODEL,
    apiUrl: String(env.LLM_API_URL || DEFAULT_OPENAI_URL).trim() || DEFAULT_OPENAI_URL,
    timeoutMs,
    maxTokens: intFromEnv(env.LLM_MAX_TOKENS, DEFAULT_MAX_TOKENS, 128, 4096),
    temperature,
    useJsonMode,
  });

  if (forced === "stub" || isTrue(env.LLM_STUB)) return stub("forced stub");

  const wantsGemini = forced === "gemini" || forced === "google" || forced === "google-gemini";
  const wantsOpenAI =
    forced === "openai" ||
    forced === "openai-compatible" ||
    forced === "openai_compatible" ||
    forced === "compatible";

  if (wantsGemini) {
    const key = geminiKey || genericKey;
    return key ? gemini(key) : stub("no API key");
  }
  if (wantsOpenAI) {
    const key = genericKey || openaiKey;
    return key ? openai(key) : stub("no API key");
  }

  // Авто-определение провайдера.
  if (!genericKey && !openaiKey && !geminiKey) return stub("no API key");
  if (geminiKey && !genericKey && !openaiKey) return gemini(geminiKey);

  const key = genericKey || openaiKey || geminiKey;
  const url = String(env.LLM_API_URL || "").toLowerCase();
  const llmModel = String(env.LLM_MODEL || "").trim().toLowerCase();
  const looksLikeGemini =
    url.includes("generativelanguage.googleapis.com") ||
    llmModel.startsWith("gemini") ||
    /^AIza[0-9A-Za-z_-]{8,}/.test(key) ||
    (Boolean(String(env.GEMINI_MODEL || "").trim()) && !llmModel);

  return looksLikeGemini ? gemini(key) : openai(key);
}

/** Краткая информация для логов/healthz (без ключа). */
export function getLLMInfo(env = {}) {
  const cfg = resolveLLMConfig(env);
  const fallbackModel =
    cfg.provider === "gemini" && cfg.fallbackModel && cfg.fallbackModel !== cfg.model ? cfg.fallbackModel : "";
  return {
    provider: cfg.provider,
    model: cfg.provider === "stub" ? "" : cfg.model,
    fallbackModel,
    reason: cfg.reason || "",
  };
}

/** Без ключа (или при явном LLM_PROVIDER=stub) включается офлайн-заглушка. */
export function isStubMode(env = {}) {
  return resolveLLMConfig(env).provider === "stub";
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

/** Достаёт текст из ответа Gemini generateContent (служебные thought-части пропускаются). */
export function extractGeminiContent(data) {
  if (!data || typeof data !== "object") return "";
  const candidate = Array.isArray(data.candidates) ? data.candidates[0] : undefined;
  const parts = candidate?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((part) => part && typeof part.text === "string" && !part.thought)
    .map((part) => part.text)
    .join("");
}

function geminiFailureDetail(data) {
  const bits = [];
  const blockReason = data?.promptFeedback?.blockReason;
  const candidate = Array.isArray(data?.candidates) ? data.candidates[0] : undefined;
  const finishReason = candidate?.finishReason;
  if (blockReason) bits.push(`blockReason=${blockReason}`);
  if (finishReason && finishReason !== "STOP") bits.push(`finishReason=${finishReason}`);
  return bits.join(", ");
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
          // невалидный кандидат
        }
        return null;
      }
    }
  }
  return null;
}

async function callOpenAI(req, cfg) {
  const { apiKey, apiUrl, model, timeoutMs, maxTokens, temperature, useJsonMode } = cfg;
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
    fetch(apiUrl, {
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
      throw httpError("LLM", res.status, errText, apiKey);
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

async function requestGeminiModel(req, cfg, model, { fullErrorLog = false } = {}) {
  const { apiKey, apiUrl, timeoutMs, maxTokens, temperature, useJsonMode, thinkingBudget } = cfg;
  const base = String(apiUrl || DEFAULT_GEMINI_URL).replace(/\/+$/, "");
  const modelId = normalizeModelId(model) || DEFAULT_GEMINI_MODEL;
  const label = `Gemini (${modelId})`;
  const url = `${base}/${encodeURIComponent(modelId)}:generateContent`;

  const generationConfig = { temperature, maxOutputTokens: maxTokens };
  if (useJsonMode) generationConfig.responseMimeType = "application/json";
  if (thinkingBudget !== null && thinkingBudget !== undefined) {
    generationConfig.thinkingConfig = { thinkingBudget };
  }

  const body = {
    systemInstruction: { parts: [{ text: buildSystemPrompt(req) }] },
    contents: [{ role: "user", parts: [{ text: buildUserPrompt(req) }] }],
    generationConfig,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      logGeminiFetchError(modelId, url, fetchErr, apiKey, { full: fullErrorLog });
      throw fetchErr;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw httpError(label, res.status, errText, apiKey);
    }

    const data = await res.json().catch(() => null);
    const content = extractGeminiContent(data);
    if (!content.trim()) {
      const detail = geminiFailureDetail(data);
      throw new Error(`${label} returned empty content${detail ? ` (${detail})` : ""}`);
    }

    const parsed = extractJson(content);
    if (!parsed) throw new Error(`${label} returned invalid JSON`);

    return parsed;
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(`${label} timeout after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gemini с запасной моделью: сначала GEMINI_MODEL, при любой ошибке
 * (404/429/5xx, сеть, таймаут, пустой ответ, битый JSON) — один повтор
 * на GEMINI_FALLBACK_MODEL. Если не ответила и запасная — бросаем ошибку,
 * handler откатится в stub-режим.
 */
async function callGemini(req, cfg) {
  const primary = normalizeModelId(cfg.model) || DEFAULT_GEMINI_MODEL;
  const configuredFallback =
    cfg.fallbackModel === undefined ? DEFAULT_GEMINI_FALLBACK_MODEL : normalizeModelId(cfg.fallbackModel);
  const fallback = configuredFallback && configuredFallback !== primary ? configuredFallback : "";

  try {
    return await requestGeminiModel(req, cfg, primary);
  } catch (primaryErr) {
    const primaryReason = shortText(primaryErr?.message || primaryErr, cfg.apiKey);
    if (!fallback) throw primaryErr;

    console.warn(`[turn] gemini model ${primary} failed (${primaryReason}); trying fallback model ${fallback}`);

    try {
      const parsed = await requestGeminiModel(req, cfg, fallback, { fullErrorLog: true });
      console.warn(`[turn] gemini fallback model ${fallback} succeeded`);
      return parsed;
    } catch (fallbackErr) {
      // Полная ошибка запасной модели — отдельной строкой, без обрезки текста и без секретов.
      console.warn(`[turn] gemini fallback model ${fallback} failed: ${fullErrorWithCause(fallbackErr, cfg.apiKey)}`);
      const fallbackReason = shortText(fallbackErr?.message || fallbackErr, cfg.apiKey);
      const err = new Error(
        `Gemini primary model ${primary} failed (${primaryReason}); fallback model ${fallback} failed (${fallbackReason})`,
      );
      if (fallbackErr?.status) err.status = fallbackErr.status;
      throw err;
    }
  }
}

/**
 * Запрос к LLM (Gemini или OpenAI-совместимый endpoint).
 * Бросает ошибку при отсутствии ключа/таймауте/HTTP-ошибке/невалидном JSON —
 * handler поймает её, запишет короткую причину в консоль и откатится в stub.
 */
export async function callLLM(req, env = {}) {
  const cfg = resolveLLMConfig(env);
  if (cfg.provider === "gemini") return callGemini(req, cfg);
  if (cfg.provider === "openai") return callOpenAI(req, cfg);
  throw new Error(`LLM is not configured (${cfg.reason || "stub mode"})`);
}
