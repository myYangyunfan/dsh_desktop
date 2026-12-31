// Per-turn cumulative search/fetch hard-stop budget guard (#69 Phase 2.2).
// Tracks searches, fetches, and returned characters per session; resets on turn/end.
// All three caps default to 0 (unlimited) so upgrades never alter existing behavior.
import { EXTRA_SEARCH } from "./toolbox_meta.js";
import { BLOCKED_ONLINE_TOOLS, LOCAL_TOOLBOX_MODES } from "./web_access_guard.js";
import { TURN_BUDGET_LIMITS, formatTurnBudgetDenial } from "./turn_budget_meta.js";

export { TURN_BUDGET_LIMITS, formatTurnBudgetDenial };

const FETCH_TOOLS = new Set(["web_fetch", "parallel_fetch"]);

function clampNonNegInt(value, max) {
  if (value === null || value === undefined || value === "") return 0;
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, max);
}

export function normalizeTurnBudgetConfig(cfg) {
  return {
    maxSearchesPerTurn: clampNonNegInt(cfg?.maxSearchesPerTurn, TURN_BUDGET_LIMITS.MAX_SEARCHES),
    maxFetchesPerTurn: clampNonNegInt(cfg?.maxFetchesPerTurn, TURN_BUDGET_LIMITS.MAX_FETCHES),
    maxCharsPerTurn: clampNonNegInt(cfg?.maxCharsPerTurn, TURN_BUDGET_LIMITS.MAX_CHARS),
  };
}

/**
 * Classify a tool call for per-turn budget tracking.
 * Returns "fetch" | "search" | "" (exempt local/non-search tools).
 */
export function classifyBudgetTool(toolName, args) {
  const name = String(toolName ?? "").trim();
  if (!name) return "";
  if (FETCH_TOOLS.has(name)) return "fetch";
  if (name === EXTRA_SEARCH) {
    let parsed = args;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        return "";
      }
    }
    const mode = typeof parsed?.mode === "string" ? parsed.mode.trim() : "";
    if (!mode || LOCAL_TOOLBOX_MODES.has(mode)) return "";
    return "search";
  }
  if (BLOCKED_ONLINE_TOOLS.has(name)) return "search";
  return "";
}

function touchLru(map, key, value) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > TURN_BUDGET_LIMITS.MAX_SESSIONS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export function createTurnBudgetGuard() {
  // sessionId -> { searches: number, fetches: number, chars: number, updatedAt: number }
  const sessions = new Map();

  const get = (sessionId) => {
    const sid = String(sessionId ?? "").trim();
    if (!sid) return { searches: 0, fetches: 0, chars: 0 };
    const entry = sessions.get(sid);
    if (!entry) return { searches: 0, fetches: 0, chars: 0 };
    return { searches: entry.searches, fetches: entry.fetches, chars: entry.chars };
  };

  const ensureEntry = (sid) => {
    const existing = sessions.get(sid) ?? { searches: 0, fetches: 0, chars: 0, updatedAt: Date.now() };
    existing.updatedAt = Date.now();
    touchLru(sessions, sid, existing);
    return existing;
  };

  const check = (sessionId, toolName, args, cfg = {}, lang = "en") => {
    const sid = String(sessionId ?? "").trim();
    if (!sid) return null;
    const kind = classifyBudgetTool(toolName, args);
    if (!kind) return null;
    const limits = normalizeTurnBudgetConfig(cfg);
    if (limits.maxSearchesPerTurn === 0 && limits.maxFetchesPerTurn === 0 && limits.maxCharsPerTurn === 0) {
      return null;
    }
    const state = get(sid);
    if (limits.maxSearchesPerTurn > 0 && kind === "search" && state.searches >= limits.maxSearchesPerTurn) {
      return { kind: "deny", reason: formatTurnBudgetDenial(lang, "searches", state.searches, limits.maxSearchesPerTurn) };
    }
    if (limits.maxFetchesPerTurn > 0 && kind === "fetch" && state.fetches >= limits.maxFetchesPerTurn) {
      return { kind: "deny", reason: formatTurnBudgetDenial(lang, "fetches", state.fetches, limits.maxFetchesPerTurn) };
    }
    if (limits.maxCharsPerTurn > 0 && state.chars >= limits.maxCharsPerTurn) {
      return { kind: "deny", reason: formatTurnBudgetDenial(lang, "chars", state.chars, limits.maxCharsPerTurn) };
    }
    return null;
  };

  const recordStart = (sessionId, toolName, args) => {
    const sid = String(sessionId ?? "").trim();
    if (!sid) return;
    const kind = classifyBudgetTool(toolName, args);
    if (!kind) return;
    const entry = ensureEntry(sid);
    if (kind === "fetch") entry.fetches += 1;
    else entry.searches += 1;
  };

  const recordResultChars = (sessionId, toolName, args, charCount) => {
    const sid = String(sessionId ?? "").trim();
    if (!sid) return;
    const kind = classifyBudgetTool(toolName, args);
    if (!kind) return;
    const n = Math.floor(Number(charCount));
    if (!Number.isFinite(n) || n <= 0) return;
    const entry = ensureEntry(sid);
    entry.chars += n;
  };

  const onTurnEnd = (sessionId) => {
    const sid = String(sessionId ?? "").trim();
    if (!sid) return;
    sessions.delete(sid);
  };

  return { get, check, recordStart, recordResultChars, onTurnEnd };
}
