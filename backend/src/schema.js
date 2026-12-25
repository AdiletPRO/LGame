// Валидация запроса/ответа строго по contract.json (v1.0).
// Никаких Node-API — модуль используется и в Node, и в Cloudflare Worker.

export const LANGUAGES = ["English", "Spanish", "French", "Mandarin", "Kazakh"];
export const LEVELS = ["A1", "A2", "B1"];
export const EMOTIONS = ["neutral", "nervous", "angry", "cooperative"];
export const CLUE_FLAGS = ["saw_lantern", "alibi_broken"];

export const MAX_PLAYER_TEXT = 160;
export const HISTORY_LIMIT = 6;
export const DELTA_MIN = -10;
export const DELTA_MAX = 10;
export const SCALE_MIN = 0;
export const SCALE_MAX = 100;

const MAX_GRAMMAR_NOTE = 320;
const MAX_WEAK_SPOT = 48;
const MAX_WEAK_SPOTS = 16;
const MAX_NPC_TEXT = 1200;

function charLength(str) {
  return Array.from(str).length;
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function uniqueStrings(list, { maxLength, maxItems } = {}) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    let s = item.trim();
    if (!s) continue;
    if (maxLength && s.length > maxLength) s = s.slice(0, maxLength).trim();
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (maxItems && out.length >= maxItems) break;
  }
  return out;
}

function clampInt(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Проверка тела POST /api/turn (turn_request из contract.json).
 * @returns {{ok: true, value: object} | {ok: false, error: string, field: string}}
 */
export function validateTurnRequest(input) {
  const fail = (field, error) => ({ ok: false, field, error });

  if (!isPlainObject(input)) {
    return fail("body", "Request body must be a JSON object");
  }

  if (typeof input.player_text !== "string") {
    return fail("player_text", "player_text must be a string");
  }
  const playerText = input.player_text.trim();
  if (playerText.length === 0) {
    return fail("player_text", "player_text must not be empty");
  }
  if (charLength(playerText) > MAX_PLAYER_TEXT) {
    return fail("player_text", `player_text must be at most ${MAX_PLAYER_TEXT} characters`);
  }

  if (!LANGUAGES.includes(input.language)) {
    return fail("language", `language must be one of: ${LANGUAGES.join(", ")}`);
  }

  if (!LEVELS.includes(input.level)) {
    return fail("level", `level must be one of: ${LEVELS.join(", ")}`);
  }

  if (!Number.isInteger(input.trust) || input.trust < SCALE_MIN || input.trust > SCALE_MAX) {
    return fail("trust", `trust must be an integer in ${SCALE_MIN}..${SCALE_MAX}`);
  }

  if (!Number.isInteger(input.suspicion) || input.suspicion < SCALE_MIN || input.suspicion > SCALE_MAX) {
    return fail("suspicion", `suspicion must be an integer in ${SCALE_MIN}..${SCALE_MAX}`);
  }

  // clue_flags: string[] из clue_flags, без дублей. Отсутствие трактуем как [].
  let clueFlags = [];
  if (input.clue_flags !== undefined) {
    if (!Array.isArray(input.clue_flags)) {
      return fail("clue_flags", "clue_flags must be an array");
    }
    for (const flag of input.clue_flags) {
      if (typeof flag !== "string" || !CLUE_FLAGS.includes(flag)) {
        return fail("clue_flags", `clue_flags may only contain: ${CLUE_FLAGS.join(", ")}`);
      }
    }
    clueFlags = uniqueStrings(input.clue_flags);
  }

  // weak_spots: string[], без дублей.
  let weakSpots = [];
  if (input.weak_spots !== undefined) {
    if (!Array.isArray(input.weak_spots)) {
      return fail("weak_spots", "weak_spots must be an array of strings");
    }
    if (!input.weak_spots.every((spot) => typeof spot === "string")) {
      return fail("weak_spots", "weak_spots must be an array of strings");
    }
    weakSpots = uniqueStrings(input.weak_spots, { maxLength: MAX_WEAK_SPOT, maxItems: MAX_WEAK_SPOTS });
  }

  // recent_history: последние 4-6 реплик [{role: "player"|"npc", text: string}].
  // Если пришло больше 6 — берём строго последние 6 в хронологическом порядке.
  let recentHistory = [];
  if (input.recent_history !== undefined) {
    if (!Array.isArray(input.recent_history)) {
      return fail("recent_history", "recent_history must be an array");
    }
    for (const item of input.recent_history) {
      if (!isPlainObject(item)) {
        return fail("recent_history", "recent_history items must be objects {role, text}");
      }
      if (item.role !== "player" && item.role !== "npc") {
        return fail("recent_history", 'recent_history role must be "player" or "npc"');
      }
      if (typeof item.text !== "string") {
        return fail("recent_history", "recent_history text must be a string");
      }
    }
    recentHistory = input.recent_history
      .map((item) => ({ role: item.role, text: item.text.trim().slice(0, 600) }))
      .filter((item) => item.text.length > 0)
      .slice(-HISTORY_LIMIT);
  }

  return {
    ok: true,
    value: {
      player_text: playerText,
      language: input.language,
      level: input.level,
      trust: input.trust,
      suspicion: input.suspicion,
      clue_flags: clueFlags,
      weak_spots: weakSpots,
      recent_history: recentHistory,
    },
  };
}

/** Итоговая подсказка сервера: alibi_broken -> win, suspicion >= 80 -> lose. */
export function computeEnding(req, newlyOpened = [], suspicionDelta = 0) {
  const flags = new Set([...req.clue_flags, ...newlyOpened]);
  if (flags.has("alibi_broken")) return "win";
  const nextSuspicion = clampInt(req.suspicion + suspicionDelta, SCALE_MIN, SCALE_MAX);
  if (nextSuspicion >= 80) return "lose";
  return "";
}

/** Deltas: целое число, зажатое в [-10, 10]. */
function toDelta(raw) {
  let n;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string" && /^-?\d+(?:\.\d+)?$/.test(raw.trim())) n = Number(raw.trim());
  else return null;
  if (!Number.isFinite(n)) return null;
  return clampInt(Math.round(n), DELTA_MIN, DELTA_MAX);
}

/**
 * Строгая валидация и нормализация JSON от LLM в turn_response из contract.json.
 * ending всегда пересчитывается сервером, clue_flags — только новые флаги.
 * @returns {{ok: true, value: object} | {ok: false, error: string}}
 */
export function normalizeModelResponse(raw, req) {
  if (!isPlainObject(raw)) return { ok: false, error: "model response is not an object" };

  if (typeof raw.npc_text !== "string") return { ok: false, error: "npc_text must be a string" };
  let npcText = raw.npc_text.trim();
  if (!npcText) return { ok: false, error: "npc_text must not be empty" };
  if (npcText.length > MAX_NPC_TEXT) npcText = npcText.slice(0, MAX_NPC_TEXT).trim();

  if (typeof raw.emotion !== "string") return { ok: false, error: "emotion must be a string" };
  const emotion = raw.emotion.trim().toLowerCase();
  if (!EMOTIONS.includes(emotion)) return { ok: false, error: "emotion is not allowed" };

  const trustDelta = toDelta(raw.trust_delta);
  if (trustDelta === null) return { ok: false, error: "trust_delta must be a number" };

  const suspicionDelta = toDelta(raw.suspicion_delta);
  if (suspicionDelta === null) return { ok: false, error: "suspicion_delta must be a number" };

  if (!Array.isArray(raw.clue_flags)) return { ok: false, error: "clue_flags must be an array" };

  let grammarNote = "";
  if (raw.grammar_note !== undefined && raw.grammar_note !== null) {
    if (typeof raw.grammar_note !== "string") return { ok: false, error: "grammar_note must be a string" };
    grammarNote = raw.grammar_note.trim().slice(0, MAX_GRAMMAR_NOTE);
  }

  if (!Array.isArray(raw.weak_spots) || !raw.weak_spots.every((s) => typeof s === "string")) {
    return { ok: false, error: "weak_spots must be an array of strings" };
  }

  if (typeof raw.off_topic !== "boolean") return { ok: false, error: "off_topic must be a boolean" };

  // Модель может вернуть только новые флаги или повторить уже открытые:
  // наружу отдаём строго новые флаги из разрешённого списка.
  const modelFlags = new Set(raw.clue_flags.filter((f) => typeof f === "string"));
  const alreadyOpen = new Set(req.clue_flags);
  const newlyOpened = CLUE_FLAGS.filter((flag) => modelFlags.has(flag) && !alreadyOpen.has(flag));

  // Слабые места: объединяем с уже накопленными, без дублей.
  const mergedWeakSpots = uniqueStrings([...req.weak_spots, ...raw.weak_spots], {
    maxLength: MAX_WEAK_SPOT,
    maxItems: MAX_WEAK_SPOTS,
  });

  const ending = computeEnding(req, newlyOpened, suspicionDelta);

  return {
    ok: true,
    value: {
      npc_text: npcText,
      emotion,
      trust_delta: trustDelta,
      suspicion_delta: suspicionDelta,
      clue_flags: newlyOpened,
      grammar_note: grammarNote,
      weak_spots: mergedWeakSpots,
      off_topic: raw.off_topic,
      ending,
    },
  };
}

const FALLBACK_LINES = {
  English: "Forgive me, detective. My mind was elsewhere. What did you want to ask me?",
  Spanish: "Perdón, detective. Estaba distraído. ¿Qué querías preguntarme?",
  French: "Pardon, détective. J'étais distrait. Que voulais-tu me demander ?",
  Mandarin: "抱歉，侦探。我刚才走神了。你想问我什么？",
  Kazakh: "Кешіріңіз, детектив. Менің ойым басқа жерде еді. Сіз не сұрағыңыз келді?",
};

/**
 * Безопасный ответ при падении/таймауте LLM или битом JSON.
 * Всегда валиден по contract.json, чтобы клиент не завис.
 */
export function fallbackResponse(req) {
  return {
    npc_text: FALLBACK_LINES[req.language] || FALLBACK_LINES.English,
    emotion: "neutral",
    trust_delta: 0,
    suspicion_delta: 0,
    clue_flags: [],
    grammar_note: "",
    weak_spots: [...req.weak_spots],
    off_topic: false,
    ending: computeEnding(req, [], 0),
  };
}
