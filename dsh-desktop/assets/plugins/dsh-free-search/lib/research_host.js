// Host bridge for optional research extensions.
//
// A research extension does not talk to sessions by itself: free-search creates
// the session through the host's own `workspaceRegistry` + `sessionController`,
// waits for the turn (and every subagent it spawned) to settle, and hands the
// final Markdown back. That keeps the extension a pure "method + prompt" package
// and keeps every host-specific call in one place.
//
// The event names and service methods mirror what the host exposes today; every
// optional method is guarded so an older host degrades with a clear message
// instead of crashing the plugin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const DEFAULT_RESEARCH_WORKSPACE = path.join(
  process.env.DSH_HOME ?? path.join(os.homedir(), ".dsh"),
  "free-search-research",
);
export const DEFAULT_RESEARCH_TITLE = "Deep Research";

export function defaultResearchWorkspace() {
  return path.join(process.env.DSH_HOME ?? path.join(os.homedir(), ".dsh"), "free-search-research");
}

/** How long a quiet turn must stay quiet before it counts as finished. */
const QUIET_MS = 1200;
/** How long to wait for a host service that is still starting up. */
const SERVICE_WAIT_MS = 12_000;

function safe(fn, fallback) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

async function safePromise(fn) {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

export function sessionIdOf(value) {
  if (!value) return "";
  if (typeof value.id === "string") return value.id;
  const header = value.session?.header;
  if (header && typeof header.id === "string") return header.id;
  return "";
}

/** Text of one message's content blocks, skipping reasoning/thinking blocks. */
export function messageText(blocks) {
  if (!Array.isArray(blocks)) return "";
  const out = [];
  for (const block of blocks) {
    if (!block) continue;
    if (typeof block === "string") {
      out.push(block);
      continue;
    }
    const type = typeof block.type === "string" ? block.type.toLowerCase() : "";
    if (type === "reasoning" || type === "thinking" || type === "analysis") continue;
    if (typeof block.text === "string") out.push(block.text);
    else if (type === "text" && typeof block.content === "string") out.push(block.content);
  }
  return out.join("\n").trim();
}

function timeoutError(ms) {
  const error = new Error(`deep research did not finish within ${Math.round(ms / 1000)}s`);
  error.code = "research-timeout";
  return error;
}

function cancelledError(reason) {
  const error = reason instanceof Error ? reason : new Error(String(reason ?? "deep research was cancelled"));
  if (error.code === undefined) error.code = "research-cancelled";
  return error;
}

/**
 * Create one host bridge for a single research run.
 *
 * `ctx` is the plugin context. `config` is the live free-search config.
 * `workspacePath` and `sleep` are injectable so tests do not touch the real
 * `~/.dsh` directory or wait on real timers.
 */
export function createResearchHost({
  ctx,
  logger,
  config = {},
  signal,
  subagents = 0,
  timeoutMs = 3_600_000,
  workspacePath = defaultResearchWorkspace(),
  title = DEFAULT_RESEARCH_TITLE,
  quietMs = QUIET_MS,
  serviceWaitMs = SERVICE_WAIT_MS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onProgress,
} = {}) {
  if (!ctx || typeof ctx.get !== "function") {
    throw new Error("the host context is not available; research needs workspaceRegistry and sessionController");
  }

  const waiters = new Map(); // sessionId -> waiter for the turn being awaited
  const childSets = new Map(); // sessionId -> Set<childSessionId>
  const nativeAgents = new Map(); // sessionId -> Agent when the host has no sessionController
  const runId = randomUUID();
  const runDir = path.join(workspacePath, "runs", runId);
  const runStartedAt = Date.now();
  let off = null;
  let closed = false;

  const service = (name) => {
    try {
      return ctx.get(name) ?? null;
    } catch {
      return null;
    }
  };

  const waitForService = async (name) => {
    const started = Date.now();
    for (;;) {
      const found = service(name);
      if (found) return found;
      if (Date.now() - started >= serviceWaitMs) {
        throw new Error(`the host service "${name}" is not available; deep research cannot start a session`);
      }
      await sleep(250);
    }
  };

  const archiveSession = async (sessionId) => {
    if (!sessionId) return;
    const registry = service("workspaceRegistry");
    if (typeof registry?.archiveSession !== "function") return;
    // Current hosts take a request object; older ones took positional args.
    // `length >= 2` is the old signature, so prefer it there instead of passing
    // an object where a path string is expected.
    const archive = registry.archiveSession;
    if (archive.length >= 2) {
      await archive.call(registry, sessionId, { stopActivity: true });
      return;
    }
    try {
      await archive.call(registry, { sessionId, stopActivity: true });
    } catch (first) {
      try {
        await archive.call(registry, sessionId, { stopActivity: true });
      } catch {
        throw first;
      }
    }
  };

  const archiveRun = async (sessionId) => {
    const kids = childSets.get(sessionId);
    if (kids) {
      for (const childId of Array.from(kids)) await archiveSession(childId);
      childSets.delete(sessionId);
    }
    await archiveSession(sessionId);
  };

  const handleEvent = (session, event) => {
    try {
      const id = sessionIdOf(session);
      if (!id) return undefined;
      const type = String(event?.type ?? "");
      if (type === "subagent/catalog") {
        const childId = String(event?.data?.childId ?? "");
        const kids = childSets.get(id);
        if (childId && kids) kids.add(childId);
        return undefined;
      }
      if (type === "turn/end") {
        // A child that finished leaves every parent's running set. This is more
        // precise than the projection list, which can lag behind the event.
        for (const kids of childSets.values()) kids.delete(id);
      }
      const waiter = waiters.get(id);
      if (!waiter) return undefined;
      if (type === "turn/start") {
        waiter.resume();
      } else if (type === "assistant/message") {
        const text = messageText(event?.data?.message?.content);
        if (text) waiter.push(text);
      } else if (type === "turn/end") {
        waiter.end(event?.data?.reason);
      }
    } catch (error) {
      logger?.warn?.(`free-search: deep research event handling failed — ${String(error?.message ?? error)}`);
    }
    return undefined;
  };

  if (typeof ctx.on === "function") {
    off = ctx.on("session/event", handleEvent, { global: true });
  }

  const close = () => {
    if (closed) return;
    closed = true;
    if (typeof off === "function") {
      try {
        off();
      } catch {}
    }
    off = null;
  };

  // DSH 0.4 removed Workspace.path; the main directory now comes from the
  // workspace's default environment. Keep the old path fallback for 0.2/0.3.
  const workspaceDirectory = async (registry, sources, fallback) => {
    const environments = registry?.environments;
    const mainDirectory = environments?.mainDirectory;
    if (typeof mainDirectory === "function") {
      for (const source of sources) {
        const environmentId = safe(() => source?.defaultEnvironmentId, undefined);
        if (environmentId === undefined || environmentId === null || environmentId === "") continue;
        try {
          const resolved = await mainDirectory.call(environments, environmentId);
          if (typeof resolved === "string" && resolved.trim() !== "") return resolved;
        } catch {}
      }
    }
    for (const source of sources) {
      const direct = safe(() => source?.path, undefined);
      if (typeof direct === "string" && direct.trim() !== "") return direct;
    }
    return fallback;
  };

  const ensureWorkspace = async () => {
    fs.mkdirSync(workspacePath, { recursive: true });
    const registry = service("workspaceRegistry");
    if (registry && typeof registry.create === "function") {
      // Current hosts take `{ path }` and return `{ workspace }`; older ones took
      // `(path, title)` and returned the workspace itself. Function arity picks
      // the old shape without passing an object where a string is expected.
      let created;
      try {
        if (registry.create.length >= 2) {
          created = await registry.create(workspacePath, title);
        } else {
          try {
            created = await registry.create({ path: workspacePath });
          } catch (first) {
            try {
              created = await registry.create(workspacePath, title);
            } catch {
              throw first;
            }
          }
        }
      } catch (error) {
        // Headless profiles do not compose workspace management. A plain
        // session with an explicit cwd still gives the run a real session.
        logger?.warn?.(
          `free-search: workspace creation failed (${String(error?.message ?? error)}); falling back to a cwd session`,
        );
        return { id: "", path: workspacePath, title };
      }
      const view = created?.workspace ?? created;
      const workspaceId = view?.workspaceId ?? view?.id;
      if (workspaceId === undefined || workspaceId === null || workspaceId === "") {
        return { id: "", path: workspacePath, title };
      }
      // Keep the host's entity/object itself instead of spreading it: DSH 0.4
      // exposes `defaultEnvironmentId` on the prototype, and spreading drops
      // prototype getters/methods such as `attachSession`.
      const entity = view;
      let renamedView = null;
      // `WorkspaceCreateRequest` has no title; rename once so the sidebar says
      // what the workspace is for instead of its folder name.
      if (title && view?.title !== title && typeof registry.rename === "function") {
        try {
          const renamed = await registry.rename({ workspaceId, title });
          renamedView = renamed?.workspace ?? renamed ?? null;
        } catch {}
      }
      const resolvedPath = await workspaceDirectory(registry, [entity, renamedView], workspacePath);
      const attachSource =
        typeof entity?.attachSession === "function"
          ? entity
          : typeof renamedView?.attachSession === "function"
            ? renamedView
            : null;
      const workspace = {
        id: workspaceId,
        path: resolvedPath,
        title: renamedView?.title ?? view?.title ?? title,
      };
      if (entity && (typeof entity === "object" || typeof entity === "function")) {
        Object.defineProperty(workspace, "entity", {
          value: entity,
          enumerable: false,
          configurable: true,
        });
      }
      if (attachSource) {
        workspace.attachSession = (sessionId) => attachSource.attachSession(sessionId);
      }
      return workspace;
    }
    // No workspace service (headless): use the dedicated directory as the
    // session cwd instead.
    return { id: "", path: workspacePath, title };
  };

  const createSession = async (workspace, sessionTitle = "") => {
    const controller = service("sessionController");
    if (controller && typeof controller.create === "function") {
      let created;
      try {
        created = await controller.create(workspace.id ? { workspaceId: workspace.id } : { cwd: workspace.path });
      } catch (error) {
        // A sandbox may refuse a cwd outside its allowed roots. The process cwd
        // is already allowed, so the run still gets a real session there.
        if (workspace.id || workspace.path === process.cwd()) throw error;
        created = await controller.create({ cwd: process.cwd() });
      }
      const sessionId = String(created?.sessionId ?? created?.id ?? "");
      if (sessionId === "") throw new Error("the host sessionController did not return a session id");
      try {
        workspace.attachSession?.(sessionId);
      } catch {}
      if (sessionTitle && typeof controller.rename === "function") {
        try {
          await controller.rename({ sessionId, title: String(sessionTitle).slice(0, 120) });
        } catch {}
      }
      return sessionId;
    }

    // Headless deployments have no sessionController: the agent registry is
    // still the host's own session factory, and a followup starts its turn.
    const agents = await waitForService("agents");
    const cwd = workspace.path || process.cwd();
    let agent;
    if (typeof agents.createSession === "function") {
      let created;
      try {
        created = await agents.createSession({ cwd });
      } catch (error) {
        if (cwd === process.cwd()) throw error;
        created = await agents.createSession({ cwd: process.cwd() });
      }
      agent = created?.agent ?? created;
    } else if (typeof agents.create === "function") {
      // Headless exposes the raw agent registry, not the web session commands.
      // Mirror the fields the web controller passes so the session behaves the
      // same way: a fresh session id, the default model accessors, and cwd meta.
      const defaults = service("agentDefaultModel");
      const agentOptions = defaults
        ? {
            get provider() {
              return defaults.currentSelection().provider;
            },
            get model() {
              return defaults.currentSelection().model;
            },
            get reasoningEffort() {
              return defaults.currentSelection().reasoningEffort;
            },
          }
        : undefined;
      const created = await agents.create({
        sessionId: `session-${randomUUID()}`,
        ...(agentOptions === undefined ? {} : { agentOptions }),
        meta: { cwd },
      });
      agent = created?.agent ?? created;
    } else {
      throw new Error("the host has neither sessionController nor agents.create; deep research cannot start");
    }
    const sessionId = String(agent?.id ?? agent?.session?.header?.id ?? "");
    if (sessionId === "") throw new Error("the host did not return an agent id");
    nativeAgents.set(sessionId, agent);
    return sessionId;
  };

  const promptSession = async (sessionId, text, abortSignal) => {
    const controller = service("sessionController");
    if (controller && typeof controller.prompt === "function") {
      await controller.prompt(
        {
          sessionId,
          requestId: randomUUID(),
          mode: "queue",
          content: [{ type: "text", text }],
        },
        abortSignal,
      );
      return;
    }
    const agent = nativeAgents.get(sessionId);
    if (!agent || typeof agent.followup !== "function") {
      throw new Error("the host sessionController cannot prompt; deep research cannot start");
    }
    abortSignal?.throwIfAborted?.();
    agent.followup(
      structuredClone({
        id: randomUUID(),
        role: "user",
        content: [{ type: "text", text }],
        source: { kind: "user" },
      }),
    );
  };

  const cancelNative = (sessionId) => {
    const agent = nativeAgents.get(sessionId);
    if (!agent || typeof agent.cancel !== "function") return;
    try {
      agent.cancel({ kind: "user" });
    } catch {}
  };

  const runningChildren = async (sessionId) => {
    const kids = childSets.get(sessionId);
    const subs = service("subagents");
    // Current hosts expose `listDescendants`; older ones exposed `listChildren`.
    const list = subs?.listChildren ?? subs?.listDescendants;
    if (typeof list !== "function") return Boolean(kids && kids.size > 0);
    const rows = await safePromise(() => list.call(subs, sessionId));
    if (!Array.isArray(rows)) return Boolean(kids && kids.size > 0);
    // Drop tracked ids the host now reports as inactive. An id that is absent
    // is left alone: the catalog event can lead the projection by a moment.
    if (kids) {
      const seen = new Map();
      for (const row of rows) {
        const id = String(row?.childId ?? row?.sessionId ?? row?.id ?? "");
        if (id) seen.set(id, row?.activity);
      }
      for (const id of Array.from(kids)) {
        if (seen.has(id) && seen.get(id) !== "running") kids.delete(id);
      }
    }
    return Boolean(kids && kids.size > 0) || rows.some((child) => child?.activity === "running");
  };

  /**
   * Wait for one turn to settle. A turn can end while its subagents are still
   * running; those children wake the session again, so a turn/end is only the
   * start of the settle check, not the end of the run.
   */
  const waitTurn = (sessionId, waitMs, waitChildren = true) => {
    const messages = [];
    let lastAt = Date.now();
    let ended = false;
    let settled = false;
    let limitTimer = null;
    let checkTimer = null;
    let cancel = () => {};
    const children = new Set();
    childSets.set(sessionId, children);
    waiters.set(sessionId, {
      resume: () => {
        ended = false;
        lastAt = Date.now();
      },
      push: (text) => {
        messages.push(text);
        lastAt = Date.now();
      },
      end: () => {
        ended = true;
        lastAt = Date.now();
      },
    });

    const promise = new Promise((resolve, reject) => {
      const cleanup = () => {
        waiters.delete(sessionId);
        if (limitTimer !== null) clearTimeout(limitTimer);
        if (checkTimer !== null) clearTimeout(checkTimer);
      };
      const finish = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ text: messages.join("\n\n").trim() });
      };
      const fail = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      cancel = (reason) => fail(cancelledError(reason));
      const settle = async () => {
        if (settled) return;
        if (!ended) return loop();
        if (Date.now() - lastAt < quietMs) return loop();
        if (waitChildren && (await runningChildren(sessionId))) return loop();
        finish();
      };
      const loop = () => {
        if (settled) return;
        if (checkTimer !== null) clearTimeout(checkTimer);
        checkTimer = setTimeout(() => {
          void settle();
        }, 250);
      };
      if (waitMs > 0) {
        limitTimer = setTimeout(() => {
          const error = timeoutError(waitMs);
          // Keep whatever the session already wrote: the caller can save a
          // partial report instead of losing a long run's work.
          error.partial = messages.join("\n\n").trim();
          error.sessionId = sessionId;
          fail(error);
        }, waitMs);
        limitTimer.unref?.();
      }
      loop();
    });
    // The caller usually awaits this, but abort/timeout can reject before it
    // attaches a handler; an unhandled rejection is fatal to the host process.
    promise.catch(() => {});
    return { promise, cancel: (reason) => cancel(reason) };
  };

  /**
   * Run one research prompt in a fresh host session and wait for the report.
   *
   * Returns `{ text, sessionId, workspaceId }`. On success the session stays in
   * the sidebar so the user can inspect or continue it; on failure the session
   * and its children are archived so a failed run leaves no clutter.
   */
  const run = async ({ prompt, title: sessionTitle = "", waitChildren = true, signal: runSignal } = {}) => {
    const text = String(prompt ?? "").trim();
    if (text === "") throw new Error("deep research prompt is empty");
    const workspace = await ensureWorkspace();
    const sessionId = await createSession(workspace, sessionTitle);
    const remaining = Number(timeoutMs) > 0 ? Math.max(1000, Number(timeoutMs) - (Date.now() - runStartedAt)) : 0;
    const turn = waitTurn(sessionId, remaining, waitChildren);
    const abort = new AbortController();
    const signals = [signal, runSignal].filter((value) => value !== undefined && value !== null);
    const effectiveSignal =
      signals.length === 0
        ? undefined
        : signals.length === 1
          ? signals[0]
          : typeof AbortSignal.any === "function"
            ? AbortSignal.any(signals)
            : signals[0];
    const onAbort = () => {
      try {
        abort.abort();
      } catch {}
      turn.cancel(new Error("deep research was cancelled"));
    };
    if (effectiveSignal) {
      if (effectiveSignal.aborted) onAbort();
      else effectiveSignal.addEventListener("abort", onAbort, { once: true });
    }
    try {
      await promptSession(sessionId, text, abort.signal);
      const result = await turn.promise;
      return {
        text: result.text,
        sessionId,
        workspaceId: String(workspace.id),
      };
    } catch (error) {
      cancelNative(sessionId);
      turn.cancel(error);
      await archiveRun(sessionId);
      if (error?.code === "research-timeout" && String(error.partial ?? "").trim() !== "") {
        return {
          text: String(error.partial).trim(),
          sessionId,
          workspaceId: String(workspace.id),
          timedOut: true,
        };
      }
      throw error;
    } finally {
      effectiveSignal?.removeEventListener?.("abort", onAbort);
      nativeAgents.delete(sessionId);
      childSets.delete(sessionId);
      waiters.delete(sessionId);
    }
  };

  return {
    v2: true,
    runId,
    runDir,
    subagents: Math.max(0, Math.min(8, Number(subagents) || 0)),
    timeoutMs: Number(timeoutMs) > 0 ? Number(timeoutMs) : 0,
    run,
    close,
    ...(typeof onProgress === "function" ? { onProgress } : {}),
    /** Test hook: let a fake host emit the same events the real one does. */
    _handleEvent: handleEvent,
  };
}
