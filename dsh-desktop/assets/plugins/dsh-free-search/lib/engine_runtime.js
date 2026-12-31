/**
 * Per-engine concurrency limit and in-process call statistics.
 *
 * Multi mode and overlapping user calls can hit the same engine at once; without
 * a gate a free HTML engine gets several requests in the same second and starts
 * serving captchas. The stats feed the doctor report ("why is this engine not
 * being used" plus how it has been behaving).
 */

import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Race a startFn promise against an AbortSignal. engineRuntime.run only gates
 * concurrency and passes signal through — some engine runners ignore signal and
 * never settle, which would otherwise hold the caller past its timeout budget.
 * Late settlement of inner is swallowed by the handlers (no unhandled rejection),
 * and concurrency slot release stays inside engineRuntime.run's own finally.
 */
export function runWithSignalAbort(startFn, signal) {
  if (!signal) return Promise.resolve().then(startFn);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      fn(value);
    };
    const onAbort = () => {
      const reason = signal.reason instanceof Error ? signal.reason : new Error("aborted");
      finish(reject, reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    // Always invoke startFn even when the signal is already aborted: downstream
    // runners / fetch must still receive the aborted signal (existing contract).
    // The outer race only ensures a signal-ignoring runner cannot hang forever.
    Promise.resolve().then(startFn).then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    );
    if (signal.aborted) onAbort();
  });
}

export function createEngineRuntime({ now = () => Date.now() } = {}) {
  const active = new Map();
  const waiters = new Map();
  const stats = new Map();

  const ensure = (engine) => {
    if (!stats.has(engine)) stats.set(engine, { calls: 0, ok: 0, empty: 0, fail: 0, totalMs: 0, lastErrorClass: "" });
    return stats.get(engine);
  };
  const bucket = (engine) => {
    if (!active.has(engine)) active.set(engine, 0);
    if (!waiters.has(engine)) waiters.set(engine, []);
    return { waiters: waiters.get(engine), active };
  };

  function acquire(engine, limit, signal) {
    const state = bucket(engine);
    if ((active.get(engine) ?? 0) < limit) {
      active.set(engine, (active.get(engine) ?? 0) + 1);
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const waiter = () => {
        cleanup();
        active.set(engine, (active.get(engine) ?? 0) + 1);
        resolve();
      };
      const onAbort = () => {
        cleanup();
        const list = state.waiters;
        const at = list.indexOf(waiter);
        if (at >= 0) list.splice(at, 1);
        reject(signal?.reason instanceof Error ? signal.reason : new Error("aborted"));
      };
      const cleanup = () => signal?.removeEventListener("abort", onAbort);
      if (signal) {
        if (signal.aborted) {
          reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }
      state.waiters.push(waiter);
    });
  }

  function release(engine) {
    active.set(engine, Math.max(0, (active.get(engine) ?? 1) - 1));
    const list = waiters.get(engine) ?? [];
    const next = list.shift();
    if (next) next();
  }

  async function run(engine, limit, fn, { signal } = {}) {
    // 排队时唤醒回调由 release() 发起，若直接 await acquire 再跑 fn，
    // 后面的代码会落在「放行者的 AsyncLocalStorage」里（会话 id、会话策略都串号）。
    // 进队前抓一份完整快照，fn 在快照里执行，排队前后看到的都是调用方的上下文。
    const contextSnapshot = AsyncLocalStorage.snapshot();
    await acquire(engine, Math.max(1, limit), signal);
    try {
      return await contextSnapshot(fn);
    } finally {
      release(engine);
    }
  }

  function record(engine, { ms, sources = 0, error } = {}) {
    const entry = ensure(engine);
    entry.calls += 1;
    if (error) {
      entry.fail += 1;
      if (typeof error.class === "string") entry.lastErrorClass = error.class;
    } else if (sources > 0) {
      entry.ok += 1;
    } else {
      entry.empty += 1;
    }
    if (Number.isFinite(ms) && ms >= 0) entry.totalMs += ms;
  }

  function snapshot() {
    const out = {};
    for (const [engine, entry] of stats) {
      out[engine] = {
        calls: entry.calls,
        ok: entry.ok,
        empty: entry.empty,
        fail: entry.fail,
        avgMs: entry.calls > 0 ? Math.round(entry.totalMs / entry.calls) : 0,
        lastErrorClass: entry.lastErrorClass,
      };
    }
    return out;
  }

  return { run, record, snapshot, now };
}

/** Default limit per engine: scraped HTML pages are more fragile than APIs. */
export const ENGINE_CONCURRENCY_LIMIT = 2;
export const SERP_CONCURRENCY_LIMIT = 1;
