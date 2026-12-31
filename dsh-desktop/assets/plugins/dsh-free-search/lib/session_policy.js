// 会话级引擎策略（#248）：
// 1) 从当前轮会话事件里精确读触发来源（source.kind），不靠猜文本；
// 2) 按 scheduled / sessionId / cwd / agentPreset 计算本会话要排除的引擎；
// 3) 右栏「本会话」面板的手动排除按 sessionId 存内存覆盖（重启失效，不污染全局配置）。
//
// 上下文放在独立的 AsyncLocalStorage 里，不放进 lib/activity.js 的 runStorage：
// provider.search / runMultiSearch 会用 activityRunWith 覆盖 runStorage 的 store，
// 挤在同一个 ALS 里会被互相顶掉。
import { AsyncLocalStorage } from "node:async_hooks";

const policyStorage = new AsyncLocalStorage();

// 真正会发起一轮对话的用户消息来源。其余 source.kind（runtime-context、
// agent-instructions、model-selection 等）虽然也会写成 user/message 事件，但只是内部通知。
const PROMPT_SOURCE_KINDS = new Set(["user", "schedule", "retry"]);

const MAX_TRACKED_SESSIONS = 500;
const MAX_EVENTS_PER_TURN = 400;
// sessionId -> { engines: string[], updatedAt: number }
const manualOverrides = new Map();
// sessionId -> { sessionId, sourceKind, cwd, agentPreset, origin, updatedAt }
const rememberedContexts = new Map();

export function runWithSessionPolicy(scope, fn) {
  return policyStorage.run(scope !== null && typeof scope === "object" ? scope : null, fn);
}

export function getSessionPolicyContext() {
  return policyStorage.getStore() ?? null;
}

export function isPromptSourceKind(kind) {
  return PROMPT_SOURCE_KINDS.has(String(kind ?? ""));
}

export function eventSourceKind(event) {
  if (event?.type !== "user/message") return "";
  const kind = event?.data?.source?.kind;
  return typeof kind === "string" ? kind : "";
}

/**
 * 读当前轮的会话事件：优先 snapshotEvents，退回 eventAt 逐条，再退回 surface.nodes + eventAt。
 * openTurnStartSeq 来自 agents.turnBoundaryOf(session)（当前 turn/start 的 seq）。
 */
function readTurnEvents(session, openStart) {
  const currentEnd = Number(session?.seq);
  const fromSeq = openStart !== null
    ? openStart
    : Number.isInteger(currentEnd) && currentEnd > 0
      ? Math.max(0, currentEnd - MAX_EVENTS_PER_TURN)
      : 0;
  const toSeq = Number.isInteger(currentEnd) && currentEnd > fromSeq
    ? currentEnd
    : fromSeq + MAX_EVENTS_PER_TURN;

  if (typeof session?.snapshotEvents === "function") {
    try {
      const list = session.snapshotEvents(fromSeq, Number.isInteger(currentEnd) && currentEnd > fromSeq ? currentEnd : undefined);
      if (Array.isArray(list) || (list !== null && typeof list === "object" && typeof list[Symbol.iterator] === "function")) {
        return [...list];
      }
    } catch {}
  }
  if (typeof session?.eventAt === "function") {
    try {
      const out = [];
      for (let seq = fromSeq; seq < toSeq; seq += 1) {
        const ev = session.eventAt(seq);
        if (ev !== undefined && ev !== null) out.push(ev);
      }
      if (out.length > 0) return out;
    } catch {}
    // 按 seq 扫为空时，surface.nodes 兜底（部分投影/模拟会话只暴露 surface）
    const nodes = session?.surface?.nodes;
    if (Array.isArray(nodes)) {
      try {
        return nodes
          .filter((seq) => Number(seq) >= fromSeq)
          .slice(-MAX_EVENTS_PER_TURN)
          .map((seq) => session.eventAt(seq))
          .filter(Boolean);
      } catch {}
    }
  }
  return [];
}

/**
 * 当前轮（或会话最近）发起对话的来源：从后往前找第一条发起类 user/message。
 * 跳过 runtime-context / agent-instructions / model-selection 等内部通知，
 * 所以同一轮里追加的 runtime-context 不会把 schedule 盖掉。
 */
export function detectTurnSourceKind(session, boundary) {
  if (session === null || typeof session !== "object") return "";
  const rawStart = boundary?.openTurnStartSeq;
  const openStart = Number.isInteger(rawStart) && rawStart >= 0 ? rawStart : null;
  const rawEvents = readTurnEvents(session, openStart);
  // 限定在该轮区间内：遇到该轮之后的 turn/end 或下一轮 turn/start 即截断。
  const events = [];
  for (const ev of rawEvents) {
    const seq = Number(ev?.seq);
    if (openStart !== null && Number.isFinite(seq) && seq < openStart) continue;
    if (openStart !== null && Number.isFinite(seq) && seq > openStart && (ev?.type === "turn/end" || ev?.type === "turn/start")) break;
    events.push(ev);
  }
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const kind = eventSourceKind(events[i]);
    if (isPromptSourceKind(kind)) return kind;
  }
  return "";
}

function cleanEngineIds(value, isKnown) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of value) {
    const id = String(raw ?? "").trim();
    if (id === "" || seen.has(id) || !isKnown(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

const cleanText = (value) => String(value ?? "").trim();

/** 归一化配置：兼容 issue 里的 scheduled: { disabledEngines: [...] } 与手写的 scheduled: [...]。 */
export function normalizeSessionEnginePolicy(value, isKnown = () => true) {
  const rawScheduled = value?.scheduled;
  const scheduledList = Array.isArray(rawScheduled)
    ? rawScheduled
    : Array.isArray(rawScheduled?.disabledEngines)
      ? rawScheduled.disabledEngines
      : [];
  const rawRules = Array.isArray(value?.rules) ? value.rules : [];
  const rules = [];
  for (const raw of rawRules.slice(0, 200)) {
    if (raw === null || typeof raw !== "object") continue;
    rules.push({
      enabled: raw.enabled !== false,
      sessionId: cleanText(raw.sessionId),
      cwd: cleanText(raw.cwd),
      agentPreset: cleanText(raw.agentPreset),
      disabledEngines: cleanEngineIds(raw.disabledEngines, isKnown),
    });
  }
  return { scheduledDisabled: cleanEngineIds(scheduledList, isKnown), rules };
}

export function normalizeMatchPath(value, caseFold = process.platform === "win32") {
  const raw = cleanText(value);
  if (raw === "") return "";
  let normalized = raw.replace(/\\/g, "/").replace(/\/+$/u, "");
  if (normalized === "") normalized = "/";
  return caseFold ? normalized.toLowerCase() : normalized;
}

/** 一条规则里的非空条件取 AND；三个条件全空的规则不匹配任何东西（防误伤全局）。 */
export function matchSessionRule(rule, context, { caseFold = process.platform === "win32" } = {}) {
  if (!rule || rule.enabled === false) return false;
  const ctx = context && typeof context === "object" ? context : {};
  let hasCondition = false;
  if (rule.sessionId !== "") {
    hasCondition = true;
    if (String(ctx.sessionId ?? "") !== rule.sessionId) return false;
  }
  if (rule.cwd !== "") {
    hasCondition = true;
    if (normalizeMatchPath(ctx.cwd, caseFold) !== normalizeMatchPath(rule.cwd, caseFold)) return false;
  }
  if (rule.agentPreset !== "") {
    hasCondition = true;
    if (String(ctx.agentPreset ?? "") !== rule.agentPreset) return false;
  }
  return hasCondition;
}

export function evaluateSessionPolicy({ policy, context, manualDisabled = [] } = {}, { isKnown = () => true, caseFold } = {}) {
  const normalized = normalizeSessionEnginePolicy(policy, isKnown);
  const ctx = context !== null && typeof context === "object" ? context : {};
  const sourceKind = String(ctx.sourceKind ?? "");
  const policySet = new Set();
  const scheduledApplied = sourceKind === "schedule" && normalized.scheduledDisabled.length > 0;
  if (sourceKind === "schedule") {
    for (const id of normalized.scheduledDisabled) policySet.add(id);
  }
  const matchedRules = [];
  normalized.rules.forEach((rule, index) => {
    const opts = caseFold === undefined ? {} : { caseFold };
    if (!matchSessionRule(rule, ctx, opts)) return;
    matchedRules.push({ index, sessionId: rule.sessionId, cwd: rule.cwd, agentPreset: rule.agentPreset });
    for (const id of rule.disabledEngines) policySet.add(id);
  });
  const manualClean = cleanEngineIds(manualDisabled, isKnown);
  // 手动覆盖只加不减：已经被规则排除的引擎不会因为手动取消勾选而重新放行，
  // 避免定时任务绕过计费保护。
  const manualOnly = manualClean.filter((id) => !policySet.has(id));
  const policyDisabled = [...policySet].sort();
  const manualOut = [...manualOnly].sort();
  const disabledEngines = [...new Set([...policyDisabled, ...manualOut])].sort();
  return {
    sessionId: String(ctx.sessionId ?? ""),
    sourceKind,
    cwd: String(ctx.cwd ?? ""),
    agentPreset: String(ctx.agentPreset ?? ""),
    policyDisabled,
    manualDisabled: manualOut,
    disabledEngines,
    scheduledApplied,
    matchedRules,
  };
}

function touchLru(map, key, value) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > MAX_TRACKED_SESSIONS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/** 记录会话最近一次观测到的触发来源与 header 元数据，供右栏面板查询。 */
export function rememberSessionContext(context) {
  const sessionId = String(context?.sessionId ?? "").trim();
  if (sessionId === "") return;
  touchLru(rememberedContexts, sessionId, {
    sessionId,
    sourceKind: String(context?.sourceKind ?? ""),
    cwd: String(context?.cwd ?? ""),
    agentPreset: String(context?.agentPreset ?? ""),
    origin: String(context?.origin ?? ""),
    updatedAt: Date.now(),
  });
}

export function getRememberedSessionContext(sessionId) {
  const key = String(sessionId ?? "");
  const found = rememberedContexts.get(key);
  if (found !== undefined) return { ...found };
  return { sessionId: key, sourceKind: "", cwd: "", agentPreset: "", origin: "", updatedAt: 0 };
}

export function getSessionManualDisabled(sessionId) {
  const key = String(sessionId ?? "").trim();
  if (key === "") return [];
  const entry = manualOverrides.get(key);
  return entry === undefined ? [] : entry.engines.slice();
}

/** sessionId 为空时拒绝写入：空 sessionId 一旦落进去会变成全局排除。 */
export function setSessionManualDisabled(sessionId, engineIds, isKnown = () => true) {
  const key = String(sessionId ?? "").trim();
  if (key === "") return [];
  const engines = cleanEngineIds(engineIds, isKnown);
  if (engines.length === 0) {
    manualOverrides.delete(key);
    return [];
  }
  touchLru(manualOverrides, key, { engines, updatedAt: Date.now() });
  return engines.slice();
}

export function clearSessionManualDisabled(sessionId) {
  manualOverrides.delete(String(sessionId ?? "").trim());
}

export function resetSessionPolicyForTests() {
  manualOverrides.clear();
  rememberedContexts.clear();
}
