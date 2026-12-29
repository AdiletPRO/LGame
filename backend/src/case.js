// Данные дела из backend/cases/blacksmith.json.
// JSON-модуль поддерживается и Node (18.20+), и Cloudflare Worker (ESM без nodejs_compat):
// fs здесь не используется, поэтому ядро остаётся runtime-agnostic.

import caseData from "../cases/blacksmith.json" with { type: "json" };

export const CASE = caseData;

export function getCase() {
  return CASE;
}

/**
 * Условие лживого следа из JSON: suspicion >= suspicion_gte И unless_clue_open НЕ открыт.
 * @param {number} suspicion
 * @param {string[]} clueFlags
 */
export function isFalseLeadActive(suspicion, clueFlags = []) {
  const lead = CASE?.false_leads?.false_stranger_story;
  if (!lead) return false;
  const threshold = Number.isFinite(lead.suspicion_gte) ? lead.suspicion_gte : 55;
  const unlessOpen = typeof lead.unless_clue_open === "string" ? lead.unless_clue_open : "";
  const open = Array.isArray(clueFlags) ? clueFlags : [];
  return Number(suspicion) >= threshold && (!unlessOpen || !open.includes(unlessOpen));
}
