// 搜索链路的内部可观测追踪：通过不可序列化的 Symbol 挂在结果对象上，
// 不污染宿主 web_search 的 JSON 输出，插件自有工具（advanced_search / multi_search）
// 再把它整理进 meta。
const TRACE_KEY = Symbol("dsh-free-search-trace");

export function attachSearchTrace(result, trace) {
  if (result === null || typeof result !== "object") return result;
  try {
    Object.defineProperty(result, TRACE_KEY, {
      value: trace,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  } catch {
    // 极端冻结对象：忽略追踪，不影响搜索本身
  }
  return result;
}

export function getSearchTrace(result) {
  if (result === null || typeof result !== "object") return null;
  return result[TRACE_KEY] ?? null;
}

/** 统一 meta 字段：只拷贝存在且类型正确的值，保证 lossless JSON 不出现 undefined。 */
export function observabilityMeta(trace) {
  const source = trace && typeof trace === "object" ? trace : {};
  const meta = {};
  if (typeof source.engineUsed === "string" && source.engineUsed !== "") meta.engineUsed = source.engineUsed;
  if (typeof source.latencyMs === "number" && Number.isFinite(source.latencyMs)) {
    meta.latencyMs = Math.max(0, Math.round(source.latencyMs));
  }
  if (typeof source.degraded === "boolean") meta.degraded = source.degraded;
  if (Array.isArray(source.fallbackChain) && source.fallbackChain.length > 0) {
    meta.fallbackChain = source.fallbackChain.map((entry) => String(entry));
  }
  if (typeof source.failureReason === "string" && source.failureReason !== "") {
    meta.failureReason = source.failureReason;
  }
  if (typeof source.resultCount === "number" && Number.isFinite(source.resultCount)) {
    meta.resultCount = Math.max(0, Math.round(source.resultCount));
  }
  if (source.quality && typeof source.quality === "object" && typeof source.quality.level === "string") {
    meta.quality = {
      level: source.quality.level,
      reasons: Array.isArray(source.quality.reasons) ? source.quality.reasons.map((reason) => String(reason)) : [],
    };
  }
  return meta;
}
