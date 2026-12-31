// Unified search tier definitions shared by the server and the client build.
//
// One tier decides everything that used to be split between "search effort" and
// "Multi preset": whether routing uses a single engine or the multi pipeline,
// the default total budget, the default concurrency ceiling and the default
// target number of successful sources. Explicit numeric settings override the
// tier defaults; 0 means "follow the tier".
export const SEARCH_PROFILES = ["off", "fast", "balanced", "deep"];

export const SEARCH_TIERS = {
  // Follow the configured provider; 0 max engines means no limit for multi.
  off: { multi: false, budgetMs: 30000, maxEngines: 0, minSources: 1 },
  fast: { multi: false, budgetMs: 8000, maxEngines: 1, minSources: 1 },
  balanced: { multi: true, budgetMs: 15000, maxEngines: 3, minSources: 1 },
  deep: { multi: true, budgetMs: 30000, maxEngines: 6, minSources: 2 },
};

export const DEFAULT_SEARCH_BUDGET_MS = SEARCH_TIERS.off.budgetMs;
export const PROFILE_BUDGET_MS = Object.fromEntries(
  SEARCH_PROFILES.map((id) => [id, SEARCH_TIERS[id].budgetMs]),
);
export const SEARCH_BUDGET_MIN_MS = 1000;
export const SEARCH_BUDGET_MAX_MS = 120000;
export const SEARCH_BUDGET_STEP_MS = 500;
export const ENGINE_TIMEOUT_MIN_MS = 1000;
export const ENGINE_TIMEOUT_MAX_MS = 60000;
export const ENGINE_TIMEOUT_AUTO_MAX_MS = 10000;
export const ATTEMPT_TIMEOUT_COOLDOWN_MS = 60000;
export const MULTI_RESULTS_DEFAULT = 20;
export const MULTI_RESULTS_MAX = 100;

/** Invalid tier values fall back to off so a hand-edited config keeps the old default. */
export function normalizeSearchProfile(value) {
  const key = String(value ?? "").trim().toLowerCase();
  return SEARCH_PROFILES.includes(key) ? key : "off";
}

export function tierOf(profile) {
  return SEARCH_TIERS[normalizeSearchProfile(profile)];
}

/**
 * Whether a tier takes over routing. A pinned engine is more specific than any
 * tier and always wins; only auto / multi / empty providers are driven by tiers.
 */
export function profileAppliesTo(profile, configuredProvider) {
  const mode = normalizeSearchProfile(profile);
  if (mode === "off") return false;
  const provider = String(configuredProvider ?? "").trim();
  return provider === "" || provider === "auto" || provider === "multi";
}

/** fast = single engine; balanced and deep = multi-engine; off = caller decides. */
export function profileWantsMulti(profile) {
  return tierOf(profile).multi === true;
}

/** 0 / non-number / negative = follow the tier; positive values are clamped to 1s..120s. */
export function normalizeSearchBudgetMs(value) {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.max(Math.round(n), SEARCH_BUDGET_MIN_MS), SEARCH_BUDGET_MAX_MS);
}

export function effectiveSearchBudgetMs({ searchBudgetMs, searchProfile } = {}) {
  const configured = normalizeSearchBudgetMs(searchBudgetMs);
  if (configured > 0) return configured;
  return tierOf(searchProfile).budgetMs ?? DEFAULT_SEARCH_BUDGET_MS;
}

/** 0 / non-number / negative = auto; positive values are clamped to 1s..60s. */
export function normalizeEngineTimeoutMs(value) {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.max(Math.round(n), ENGINE_TIMEOUT_MIN_MS), ENGINE_TIMEOUT_MAX_MS);
}

/**
 * Per-attempt timeout ceiling (ms), never above the total budget.
 * 0 = auto: min(10s, half of the total budget) so one hung engine leaves budget for the next candidate.
 */
export function effectiveAttemptTimeoutMs({ engineTimeoutMs = 0, budgetMs = DEFAULT_SEARCH_BUDGET_MS } = {}) {
  const budget = Number(budgetMs) > 0 ? Number(budgetMs) : DEFAULT_SEARCH_BUDGET_MS;
  const explicit = normalizeEngineTimeoutMs(engineTimeoutMs);
  const cap = explicit > 0 ? explicit : Math.min(ENGINE_TIMEOUT_AUTO_MAX_MS, Math.floor(budget / 2));
  return Math.max(100, Math.min(cap, budget));
}

/** Explicit ceiling wins; 0/unset follows the tier (off = unlimited, 0). */
export function effectiveMaxEngines(configuredMax, profile) {
  const configured = Number(configuredMax);
  if (Number.isFinite(configured) && configured > 0) return Math.floor(configured);
  return tierOf(profile).maxEngines;
}

/** Explicit target wins; 0/unset follows the tier (deep = 2, others = 1). */
export function effectiveMinSources(configuredMin, profile) {
  const configured = Number(configuredMin);
  if (Number.isFinite(configured) && configured > 0) return Math.floor(configured);
  return tierOf(profile).minSources;
}

/** Multi result ceiling: default 20, clamped to 1..100. */
export function normalizeMultiMaxResults(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) return MULTI_RESULTS_DEFAULT;
  return Math.min(n, MULTI_RESULTS_MAX);
}
