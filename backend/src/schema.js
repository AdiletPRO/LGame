// Валидация запроса/ответа по contract.json (v1.0) + механика дела «Пропавший ключ от кузницы».
// Никаких Node-API — модуль используется и в Node, и в Cloudflare Worker.

import { CASE } from "./case.js";

export const LANGUAGES = ["English", "Spanish", "French", "Mandarin", "Kazakh"];
// Контракт v1.0 перечисляет A1/A2/B1; этап 3 требует шкалу A1–C1, поэтому принимаем и B2/C1.
export const LEVELS = ["A1", "A2", "B1", "B2", "C1"];
// Четыре эмоции contract.json v1.0 + две дополнительные для сценария stub
// («worried» — долги/деньги/стража, «shocked» — пуговица/куртка/ткань).
export const EMOTIONS = ["neutral", "nervous", "angry", "cooperative", "worried", "shocked"];

// Улики этапа 3 (основной набор).
export const STAGE3_CLUE_FLAGS = ["key_on_workbench", "apprentice_visit", "debt_motive", "button_found"];
// Старые флаги contract.json v1.0: принимаем и обрабатываем для обратной совместимости.
export const LEGACY_CLUE_FLAGS = ["saw_lantern", "alibi_broken"];
export const CLUE_FLAGS = [...STAGE3_CLUE_FLAGS, ...LEGACY_CLUE_FLAGS];

// Четыре финала этапа 3 + старые значения contract.json v1.0 для совместимости.
export const STAGE3_ENDINGS = ["solved_true", "solved_false_suspect", "wrong_arrest", "walkout"];
export const LEGACY_ENDINGS = ["win", "lose"];
export const ENDINGS = ["", ...STAGE3_ENDINGS, ...LEGACY_ENDINGS];

export const MAX_PLAYER_TEXT = 160;
export const HISTORY_LIMIT = 6;
export const DELTA_MIN = -10;
export const DELTA_MAX = 10;
// Stub-сценарий использует сюжетные дельты (+15 за пуговицу, +20 за агрессию);
// живой LLM по-прежнему нормализуется в контрактный диапазон [-10, 10].
export const STUB_DELTA_MIN = -20;
export const STUB_DELTA_MAX = 20;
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

  // clue_flags: string[] из допустимых флагов (этап 3 + legacy), без дублей. Отсутствие = [].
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

// --- Распознавание реплик игрока для финалов (5 языков) ----------------------

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isQuestionText(text) {
  return /\?\s*$/.test(text);
}

function mentionsAlias(lowerText, aliases) {
  return aliases.some((alias) => {
    if (typeof alias !== "string" || !alias.trim()) return false;
    const clean = alias.trim();
    if (/^[a-z]+$/i.test(clean)) {
      return new RegExp(`\\b${escapeRegExp(clean)}\\b`, "i").test(lowerText);
    }
    return lowerText.includes(clean.toLowerCase());
  });
}

const STRANGER_RE =
  /stranger|outsider|foreigner|man in (?:a )?black cloak|black cloak|незнаком|чужак|человек в ч[её]рном плаще|ч[её]рном плаще|ч[её]рный плащ|forastero|desconocido|extra[nñ]o|hombre (?:del? )?(?:abrigo|capa) negra?|étranger|inconnu|homme (?:au|en) (?:manteau|cape) noire?|陌生人|黑衣人|黑色斗篷|黑斗篷|бейтаныс|қара плащ|қара жамылғы/i;

const STRANGER_BELIEF_PATTERNS = [
  /\b(?:it was|it's|it is|must be|probably|maybe|i believe|i think|i'm sure|you're right|yes|so|then|blame)\b[^.!?]{0,60}\b(?:stranger|outsider|foreigner|black cloak)\b/i,
  /\b(?:stranger|outsider|foreigner|black cloak)\b[^.!?]{0,60}\b(?:took|stole|did it|is guilty|must have|has the key|had the key)\b/i,
  /\b(?:fue|es|era|debe ser|probablemente|creo|seguro|sí|entonces|culpa)\b[^.!?]{0,60}\b(?:forastero|desconocido|extra[nñ]o|abrigo negro|capa negra)\b/i,
  /\b(?:forastero|desconocido|extra[nñ]o|abrigo negro|capa negra)\b[^.!?]{0,60}\b(?:tomó|robó|lo hizo|es culpable|tiene la llave|tenía la llave)\b/i,
  /\b(?:c'était|c'est|ce doit être|probablement|je crois|sûrement|oui|alors|blâme)\b[^.!?]{0,60}\b(?:étranger|inconnu|manteau noir|cape noire)\b/i,
  /\b(?:étranger|inconnu|manteau noir|cape noire)\b[^.!?]{0,60}\b(?:a pris|a volé|a fait ça|est coupable|a la clé|avait la clé)\b/i,
  /(?:это|это был|наверное|возможно|я верю|я думаю|ты прав|согласен|значит|виноват|виновен)[^.!?]{0,40}(?:незнаком|чужак|ч[её]рн\w* плащ)/i,
  /(?:незнаком|чужак|ч[её]рн\w* плащ)[^.!?]{0,40}(?:украл|взял|забрал|виноват|виновен|сделал|это он)/i,
  /(?:是|就是|一定是|我觉得是|我相信|肯定是|那么)[^。！？]{0,14}(?:陌生人|黑衣人|黑色斗篷|黑斗篷)/,
  /(?:陌生人|黑衣人|黑色斗篷|黑斗篷)[^。！？]{0,14}(?:偷|拿|干的|有钥匙|是凶手)/,
  /(?:бұл|сол|мүмкін|менің ойымша|сенемін|дұрыс|сонда)[^.!?]{0,30}(?:бейтаныс|қара плащ)/i,
  /(?:бейтаныс|қара плащ)[^.!?]{0,30}(?:алды|ұрлады|күнәлі|жасады|кілтті алды)/i,
];

const THOMAS_ACCUSE_PATTERNS = [
  /\b(?:you|thomas|tomás)\b[^.!?]{0,60}\b(?:took|stole|stolen|steal|have the key|had the key|have it|did it|are the thief|are the culprit|are guilty|are the criminal)\b/i,
  /\b(?:you're|you are|thomas is|tomás es)\s+(?:the\s+)?(?:thief|culprit|criminal|guilty)\b/i,
  /\b(?:tú|tu|usted|thomas|tomás)\b[^.!?]{0,60}\b(?:tomaste|robaste|robó|tienes la llave|tenías la llave|lo hiciste|lo robaste|eres el ladrón|eres el culpable|eres culpable)\b/i,
  /\b(?:eres|usted es)\s+(?:el\s+)?(?:ladrón|culpable|criminal)\b/i,
  /\b(?:tu|toi|vous|thomas)\b[^.!?]{0,60}\b(?:as pris|avez pris|as volé|avez volé|tu as la clé|vous avez la clé|as fait ça|avez fait ça|es le voleur|êtes le coupable|es coupable|êtes coupable)\b/i,
  /\b(?:tu es|vous êtes)\s+(?:le\s+|la\s+)?(?:voleur|coupable|criminel)\b/i,
  /(?:^|[^а-яё])(?:ты|вы|томас)(?=[^а-яё]|$)[^.!?]{0,60}(?:взял|украл|крал|забрал|спрятал|виноват|виновен|сделал это|причастен|вором|вор(?=[^а-яё]|$))/i,
  /(?:^|[^а-яё])(?:ты|вы)\s+(?:вор|виновен|виноват)(?:[^а-яё]|$)/i,
  /(?:你|您|托马斯|托馬斯)[^。！？]{0,18}(?:拿了|偷了|偷|是凶手|有钥匙|干的|是贼)/,
  /(?:^|[^әіңғүұқөһа-яё])(?:сен|сіз|томас)(?=[^әіңғүұқөһа-яё]|$)[^.!?]{0,60}(?:алдың|ұрладың|кілтті алдың|күнәлісің|ворсың|жасадың|жасырдың)/i,
];

const MARK_ACTION_PATTERNS = [
  /\b(?:took|stole|stolen|steal|steals|did it|is guilty|was guilty|is the thief|is the culprit|is the criminal|has the key|had the key)\b/i,
  /\b(?:tomó|robo|robó|hurtó|lo hizo|es culpable|es el ladrón|es el culpable|tiene la llave|tenía la llave)\b/i,
  /\b(?:a pris|a volé|volé|a fait ça|est coupable|est le voleur|est le coupable|a la clé|avait la clé)\b/i,
  /(?:взял|украл|крал|забрал|спрятал|винов|причастен|замешан|сделал|алды|ұрлады|ұрлаған|күнәлі|жасады|кілтті алды|偷|拿了|干的|是凶手|有钥匙)/i,
];

const MARK_FRAMING_PATTERNS = [
  /\b(?:it was|it's|it is|the thief is|the culprit is|probably|maybe|so|then|blame)\b[^.!?]{0,20}\b(?:mark|marc|marco)\b/i,
  /\b(?:fue|es|era|el ladrón es|el culpable es|probablemente|entonces)\b[^.!?]{0,20}\b(?:mark|marc|marco)\b/i,
  /\b(?:c'est|c'était|le voleur est|le coupable est|probablement|alors)\b[^.!?]{0,20}\b(?:mark|marc|marco)\b/i,
  /(?:это|это был|вор|виновник|наверное|значит)[^.!?]{0,15}марк/i,
  /(?:是|就是|凶手是|小偷是|肯定是)[^。！？]{0,8}马克/,
  /(?:бұл|вор|күнәлі|мүмкін|сонда)[^.!?]{0,20}марк/i,
];

const ARREST_PATTERNS = [
  /\b(?:arrest|detain|lock (?:him|her|you) up|put (?:him|her|you) in (?:jail|prison)|send (?:him|her|you) to (?:jail|prison)|take (?:him|her|you) (?:in|to jail|to prison)|under arrest|i(?:'m| am) arresting you)\b/i,
  /\b(?:arresta|arrestar|arreste|arrést\w*|detener|encierra|encarcel\w*|a la cárcel|a prisión|bajo arresto)\b/i,
  /\b(?:arrête[z]?[- ](?:le|la|les|moi|vous|toi)|arrêter|arrêtez|en prison|en taule|sous arrestation|emprisonn\w*)\b/i,
  /(?:арест|задерж|заключ|посад|тюрьм|под страж|решётк|решетк)/i,
  /(?:逮捕|抓起来|抓他|关起来|坐牢|拘留|关进监狱)/,
  /(?:тұтқында|қамау|абақты|түрме)/i,
];

function accusesMark(lowerText, aliases) {
  if (!mentionsAlias(lowerText, aliases)) return false;
  return MARK_ACTION_PATTERNS.some((re) => re.test(lowerText)) || MARK_FRAMING_PATTERNS.some((re) => re.test(lowerText));
}

function accusesThomas(lowerText) {
  return THOMAS_ACCUSE_PATTERNS.some((re) => re.test(lowerText));
}

function believesStranger(lowerText) {
  if (!STRANGER_RE.test(lowerText)) return false;
  return STRANGER_BELIEF_PATTERNS.some((re) => re.test(lowerText));
}

function demandsArrest(lowerText) {
  return ARREST_PATTERNS.some((re) => re.test(lowerText));
}

/**
 * Разбор реплики игрока для финалов. Вопросы («Did you take it?») не считаются
 * обвинением/требованием; для Марка вопрос-обвинение допустим, если уже есть улики.
 */
export function analyzePlayerText(text) {
  const trimmed = String(text || "").trim();
  const lower = trimmed.toLowerCase();
  const question = isQuestionText(trimmed);
  const solvedConfig = CASE?.endings?.solved_true || {};
  const aliases = Array.isArray(solvedConfig.name_aliases)
    ? solvedConfig.name_aliases
    : [solvedConfig.requires_name || "Марк", "Mark", "Marc", "Marco"];

  return {
    question,
    accusesMark: accusesMark(lower, aliases),
    accusesThomas: !question && accusesThomas(lower),
    believesStranger: !question && believesStranger(lower),
    arrestDemand: !question && demandsArrest(lower),
  };
}

function hasEvidenceAny(flags, evidenceAny) {
  const options = Array.isArray(evidenceAny) && evidenceAny.length ? evidenceAny : [["apprentice_visit", "button_found"], ["debt_motive"]];
  return options.some((option) => {
    const required = Array.isArray(option) ? option : [option];
    return required.every((flag) => typeof flag === "string" && flags.has(flag));
  });
}

/**
 * Итоговая подсказка сервера.
 * Приоритет: legacy alibi_broken -> solved_true -> walkout -> wrong_arrest -> solved_false_suspect.
 * Дополнительно поддерживаются старые win/lose для запросов со старыми флагами contract.json v1.0.
 */
export function computeEnding(req, newlyOpened = [], suspicionDelta = 0) {
  const flags = new Set([...req.clue_flags, ...newlyOpened]);
  const nextSuspicion = clampInt(req.suspicion + suspicionDelta, SCALE_MIN, SCALE_MAX);
  const peakSuspicion = Math.max(req.suspicion, nextSuspicion);
  const analysis = analyzePlayerText(req.player_text);

  const endings = CASE?.endings || {};
  const walkoutGte = Number.isFinite(endings.walkout?.suspicion_gte) ? endings.walkout.suspicion_gte : 80;
  const arrestGte = Number.isFinite(endings.wrong_arrest?.suspicion_gte) ? endings.wrong_arrest.suspicion_gte : 65;
  const solvedConfig = endings.solved_true || {};
  const evidenceAny = solvedConfig.evidence_any || [["apprentice_visit", "button_found"], ["debt_motive"]];

  if (flags.has("alibi_broken")) return "win";

  const hasStage3Flags = STAGE3_CLUE_FLAGS.some((flag) => flags.has(flag));
  const hasLegacyFlags = LEGACY_CLUE_FLAGS.some((flag) => flags.has(flag));
  if (!hasStage3Flags && hasLegacyFlags && peakSuspicion >= 80) return "lose";

  if (analysis.accusesMark && hasEvidenceAny(flags, evidenceAny)) return "solved_true";
  // Требование ареста при suspicion >= 65 важнее «ухода» из-за той же агрессии
  // (агрессия добавляет +20 suspicion): иначе wrong_arrest при 65–79 не сработает.
  if (analysis.arrestDemand && req.suspicion >= arrestGte && req.suspicion < walkoutGte) return "wrong_arrest";
  if (peakSuspicion >= walkoutGte) return "walkout";
  if (peakSuspicion >= arrestGte && analysis.arrestDemand) return "wrong_arrest";
  if (analysis.believesStranger) return "solved_false_suspect";
  if (analysis.accusesThomas && !hasEvidenceAny(flags, evidenceAny)) return "solved_false_suspect";
  return "";
}

/** Deltas: целое число, зажатое в [min, max] (по умолчанию контрактные [-10, 10]). */
function toDelta(raw, min = DELTA_MIN, max = DELTA_MAX) {
  let n;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string" && /^-?\d+(?:\.\d+)?$/.test(raw.trim())) n = Number(raw.trim());
  else return null;
  if (!Number.isFinite(n)) return null;
  return clampInt(Math.round(n), min, max);
}

/**
 * Строгая валидация и нормализация JSON от LLM в turn_response из contract.json.
 * ending всегда пересчитывается сервером, clue_flags — только новые флаги.
 * @returns {{ok: true, value: object} | {ok: false, error: string}}
 */
export function normalizeModelResponse(raw, req, options = {}) {
  if (!isPlainObject(raw)) return { ok: false, error: "model response is not an object" };
  const deltaMin = Number.isFinite(options?.deltaMin) ? options.deltaMin : DELTA_MIN;
  const deltaMax = Number.isFinite(options?.deltaMax) ? options.deltaMax : DELTA_MAX;

  if (typeof raw.npc_text !== "string") return { ok: false, error: "npc_text must be a string" };
  let npcText = raw.npc_text.trim();
  if (!npcText) return { ok: false, error: "npc_text must not be empty" };
  if (npcText.length > MAX_NPC_TEXT) npcText = npcText.slice(0, MAX_NPC_TEXT).trim();

  if (typeof raw.emotion !== "string") return { ok: false, error: "emotion must be a string" };
  const emotion = raw.emotion.trim().toLowerCase();
  if (!EMOTIONS.includes(emotion)) return { ok: false, error: "emotion is not allowed" };

  const trustDelta = toDelta(raw.trust_delta, deltaMin, deltaMax);
  if (trustDelta === null) return { ok: false, error: "trust_delta must be a number" };

  const suspicionDelta = toDelta(raw.suspicion_delta, deltaMin, deltaMax);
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
