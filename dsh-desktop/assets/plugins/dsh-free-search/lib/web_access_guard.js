// Per-session web search/fetch access guard ("turn" auto-restores previous mode on turn/end;
// "session" persists across turns and restarts until manually switched back).
// Note: "turn" and mid-session "session" block calls at tools/pre-execute without
// removing tool schemas. First-turn "session" opt-in also sets omitTools so the
// server can omit online tool definitions via agent.ctx.tools.restrict.
import fs from "node:fs";
import path from "node:path";
import { EXTRA_SEARCH } from "./toolbox_meta.js";
import { systemCopy } from "./prompt_i18n.js";

export const WEB_ACCESS_MODES = Object.freeze(["off", "turn", "session"]);
const VALID_MODES = new Set(WEB_ACCESS_MODES);
const MAX_TRACKED_SESSIONS = 500;

// Local-only toolbox modes remain available while online access is muted.
export const LOCAL_TOOLBOX_MODES = new Set(["cache", "file"]);

// Every tool that performs outbound web search or fetch (including web_fetch).
export const BLOCKED_ONLINE_TOOLS = new Set([
  "web_search",
  "web_fetch",
  "advanced_search",
  "multi_search",
  "image_search",
  "video_search",
  "domain_search",
  "platform_search",
  "research",
  "deep_research",
  "scholar_fulltext",
  "scholar_citations",
  "weather",
  "parallel_fetch",
  "free_search_test",
]);

// Tool names passed to agent.ctx.tools.restrict({ deny }) when first-turn omission is active.
// Includes EXTRA_SEARCH when toolbox mode is enabled (its online and local modes share one schema).
export const OMIT_TOOL_NAMES = Object.freeze([...BLOCKED_ONLINE_TOOLS, EXTRA_SEARCH]);

export function shouldOmitTools(state) {
  if (!state || state.omitTools !== true) return false;
  return state.mode === "session" || (state.mode === "turn" && state.prevMode === "session");
}

export function normalizeWebAccessMode(value) {
  const mode = String(value ?? "").trim().toLowerCase();
  return VALID_MODES.has(mode) ? mode : "";
}

export function isOnlineToolBlockedCall(toolName, args) {
  const name = String(toolName ?? "").trim();
  if (name === EXTRA_SEARCH) {
    let parsed = args;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        parsed = null;
      }
    }
    const mode = typeof parsed?.mode === "string" ? parsed.mode.trim() : "";
    return !LOCAL_TOOLBOX_MODES.has(mode);
  }
  return BLOCKED_ONLINE_TOOLS.has(name);
}

export function pickExecSessionId(exec) {
  const agent = exec?.agent;
  if (typeof agent?.sessionId === "string" && agent.sessionId !== "") return agent.sessionId;
  if (typeof agent?.id === "string" && agent.id !== "") return agent.id;
  const inner = agent?.session;
  if (typeof inner?.id === "string" && inner.id !== "") return inner.id;
  return "";
}

function denialReason(lang = "en") {
  return systemCopy(lang).webAccessDenied;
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

export function createWebAccessGuard({ filePath = null } = {}) {
  // sessionId -> { mode: "turn" | "session", prevMode: "off" | "session", omitTools: boolean, updatedAt: number }
  const states = new Map();

  if (filePath) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
        const entries = raw && typeof raw.sessions === "object" && raw.sessions !== null ? raw.sessions : {};
        const sorted = Object.entries(entries)
          .filter(([sid, rec]) => String(sid).trim() !== "" && rec?.mode === "session")
          .sort((a, b) => (Number(a[1]?.updatedAt) || 0) - (Number(b[1]?.updatedAt) || 0))
          .slice(-MAX_TRACKED_SESSIONS);
        for (const [sid, rec] of sorted) {
          states.set(sid, {
            mode: "session",
            prevMode: "off",
            omitTools: rec?.omitTools === true,
            updatedAt: Number(rec?.updatedAt) || Date.now(),
          });
        }
      }
    } catch {
      // Corrupt or unreadable state file degrades to empty map.
    }
  }

  const persist = () => {
    if (!filePath) return;
    try {
      const sessions = {};
      for (const [sid, entry] of states.entries()) {
        // Only "session" survives restarts; "turn" is ephemeral for the current/next turn.
        if (entry.mode === "session" || (entry.mode === "turn" && entry.prevMode === "session")) {
          // If user temporarily switched from "session" to "turn", restarting restores "session".
          sessions[sid] = entry.omitTools === true
            ? { mode: "session", omitTools: true, updatedAt: entry.updatedAt }
            : { mode: "session", updatedAt: entry.updatedAt };
        }
      }
      const dir = path.dirname(filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, sessions }, null, 2), "utf8");
      fs.renameSync(tmp, filePath);
    } catch {
      // Persistence failure never breaks runtime gating.
    }
  };

  const get = (sessionId) => {
    const sid = String(sessionId ?? "").trim();
    if (sid === "") return { sessionId: "", mode: "off", prevMode: "off", omitTools: false };
    const entry = states.get(sid);
    if (!entry) return { sessionId: sid, mode: "off", prevMode: "off", omitTools: false };
    return { sessionId: sid, mode: entry.mode, prevMode: entry.prevMode, omitTools: entry.omitTools === true };
  };

  const set = (sessionId, rawMode, options = {}) => {
    const sid = String(sessionId ?? "").trim();
    const mode = normalizeWebAccessMode(rawMode);
    if (sid === "" || mode === "") return null;
    if (mode === "off") {
      if (states.delete(sid)) persist();
      return { sessionId: sid, mode: "off", prevMode: "off", omitTools: false };
    }
    const existing = states.get(sid);
    if (mode === "turn") {
      // Preserve prior non-turn mode so repeated clicks on "turn" never overwrite prevMode with "turn".
      const prevMode = existing
        ? (existing.mode === "turn" ? existing.prevMode : existing.mode)
        : "off";
      const omitTools = prevMode === "session" ? existing?.omitTools === true : false;
      touchLru(states, sid, { mode: "turn", prevMode, omitTools, updatedAt: Date.now() });
      // Do not wipe a persisted "session" entry if user overrode with "turn".
      persist();
      return { sessionId: sid, mode: "turn", prevMode, omitTools };
    }
    const omitTools = typeof options?.omitTools === "boolean"
      ? options.omitTools
      : ((existing?.mode === "session" || (existing?.mode === "turn" && existing?.prevMode === "session"))
          ? existing.omitTools === true
          : false);
    touchLru(states, sid, { mode: "session", prevMode: "off", omitTools, updatedAt: Date.now() });
    persist();
    return { sessionId: sid, mode: "session", prevMode: "off", omitTools };
  };

  const onTurnEnd = (sessionId) => {
    const sid = String(sessionId ?? "").trim();
    if (sid === "") return null;
    const existing = states.get(sid);
    if (!existing || existing.mode !== "turn") return null;
    if (existing.prevMode === "session") {
      const omitTools = existing.omitTools === true;
      touchLru(states, sid, { mode: "session", prevMode: "off", omitTools, updatedAt: Date.now() });
      persist();
      return { sessionId: sid, mode: "session", prevMode: "off", omitTools };
    }
    states.delete(sid);
    persist();
    return { sessionId: sid, mode: "off", prevMode: "off", omitTools: false };
  };

  const checkTool = (sessionId, toolName, args, lang = "en") => {
    const state = get(sessionId);
    if (state.mode === "off") return null;
    if (!isOnlineToolBlockedCall(toolName, args)) return null;
    return { kind: "deny", reason: denialReason(lang) };
  };

  return { get, set, onTurnEnd, checkTool };
}
