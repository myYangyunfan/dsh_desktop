// Unified per-session search switch state machine:
// manages mute ("turn" | "session"), engine override ("turn" | "session"),
// first-turn tool omission (omitTools), and deterministic one-shot switch notices
// injected via agent.ctx.systemPrompt.context (never touching systemPrompt.section).
import fs from "node:fs";
import path from "node:path";
import { systemCopy } from "./prompt_i18n.js";
import { isOnlineToolBlockedCall } from "./web_access_guard.js";

const MAX_TRACKED_SESSIONS = 500;
const VALID_SCOPES = new Set(["turn", "session"]);
const VALID_KINDS = new Set(["mute", "engine"]);

function cleanEngine(value) {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeScope(value) {
  const s = String(value ?? "").trim().toLowerCase();
  return VALID_SCOPES.has(s) ? s : "";
}

function cloneBase(entry) {
  if (!entry || (entry.kind !== "mute" && entry.kind !== "engine")) return null;
  return {
    kind: entry.kind,
    scope: "session",
    engine: entry.kind === "engine" ? cleanEngine(entry.engine) : "",
    omitTools: entry.kind === "mute" ? entry.omitTools === true : false,
  };
}

function sanitizeNotice(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kind = raw.kind === "mute" || raw.kind === "engine" || raw.kind === "restore" ? raw.kind : "";
  if (!kind) return null;
  const scope = raw.scope === "turn" || raw.scope === "session" || raw.scope === "default" ? raw.scope : "default";
  const turn = Math.max(1, Number(raw.turn) || 1);
  const target = String(raw.target ?? "").trim();
  const previous = String(raw.previous ?? "").trim();
  return {
    kind,
    scope,
    turn,
    target,
    previous,
    omitTools: raw.omitTools === true,
  };
}

function stateTargetLabel(state, fallbackEngine = "auto") {
  if (!state || state.kind === "default") return fallbackEngine || "auto";
  if (state.kind === "mute") return "mute";
  return state.engine || fallbackEngine || "auto";
}

function formatLabel(value, lang = "en") {
  if (value === "mute") {
    if (lang === "zh") return "禁用";
    if (lang === "ru") return "отключено";
    return "DISABLED";
  }
  return value || "auto";
}

export function formatSwitchNotice(notice, lang = "en", { fallbackEngine = "auto" } = {}) {
  const clean = sanitizeNotice(notice);
  if (!clean) return "";
  const copy = systemCopy(lang);
  const prev = formatLabel(clean.previous || fallbackEngine || "auto", lang);
  const target = formatLabel(clean.target || fallbackEngine || "auto", lang);
  if (clean.kind === "mute") {
    return clean.scope === "turn"
      ? copy.switchMuteTurn({ turn: clean.turn, prev })
      : copy.switchMuteSession({ turn: clean.turn, omitTools: clean.omitTools === true });
  }
  if (clean.kind === "engine") {
    return clean.scope === "turn"
      ? copy.switchEngineTurn({ turn: clean.turn, target, prev })
      : copy.switchEngineSession({ turn: clean.turn, target });
  }
  return copy.switchRestore({ turn: clean.turn, target });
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

export function createSessionSwitchController({ filePath = null } = {}) {
  // sessionId -> { kind: "default" | "mute" | "engine", scope: "default" | "turn" | "session",
  //                engine: string, omitTools: boolean, prev: base | null, lastNotice: notice | null, updatedAt: number }
  const states = new Map();

  if (filePath) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
        const entries = raw && typeof raw.sessions === "object" && raw.sessions !== null ? raw.sessions : {};
        const sorted = Object.entries(entries)
          .filter(([sid, rec]) => String(sid).trim() !== "" && rec && typeof rec === "object")
          .sort((a, b) => (Number(a[1]?.updatedAt) || 0) - (Number(b[1]?.updatedAt) || 0))
          .slice(-MAX_TRACKED_SESSIONS);
        for (const [sid, rec] of sorted) {
          // Read both v2 ({ kind: "mute"|"engine", engine?, omitTools?, lastNotice? })
          // and legacy v1 ({ mode: "session", omitTools? }).
          if (rec.kind === "engine" && cleanEngine(rec.engine) !== "") {
            states.set(sid, {
              kind: "engine",
              scope: "session",
              engine: cleanEngine(rec.engine),
              omitTools: false,
              prev: null,
              lastNotice: sanitizeNotice(rec.lastNotice),
              updatedAt: Number(rec.updatedAt) || Date.now(),
            });
          } else if (rec.kind === "mute" || rec.mode === "session") {
            states.set(sid, {
              kind: "mute",
              scope: "session",
              engine: "",
              omitTools: rec.omitTools === true,
              prev: null,
              lastNotice: sanitizeNotice(rec.lastNotice),
              updatedAt: Number(rec.updatedAt) || Date.now(),
            });
          }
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
        // Persist only session-scoped states (or a session prev beneath an ephemeral turn override).
        const base = entry.scope === "session" ? cloneBase(entry) : cloneBase(entry.prev);
        if (!base) continue;
        const rec = {
          kind: base.kind,
          ...(base.kind === "mute" ? { mode: "session" } : { engine: base.engine }),
          ...(base.kind === "mute" && base.omitTools ? { omitTools: true } : {}),
          ...(entry.scope === "session" && entry.lastNotice ? { lastNotice: entry.lastNotice } : {}),
          updatedAt: entry.updatedAt,
        };
        sessions[sid] = rec;
      }
      const dir = path.dirname(filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: 2, sessions }, null, 2), "utf8");
      fs.renameSync(tmp, filePath);
    } catch {
      // Persistence failure never breaks runtime routing or gating.
    }
  };

  const toView = (sid, entry) => {
    if (!entry) {
      return {
        sessionId: sid,
        kind: "default",
        scope: "default",
        mode: "off",
        prevMode: "off",
        omitTools: false,
        engine: "",
        engineScope: "off",
        prevEngine: "",
      };
    }
    return {
      sessionId: sid,
      kind: entry.kind,
      scope: entry.scope,
      mode: entry.kind === "mute" ? entry.scope : "off",
      prevMode: entry.prev?.kind === "mute" ? "session" : "off",
      omitTools: entry.kind === "mute"
        ? entry.omitTools === true
        : (entry.scope === "turn" && entry.prev?.kind === "mute" ? entry.prev.omitTools === true : false),
      engine: entry.kind === "engine" ? entry.engine : "",
      engineScope: entry.kind === "engine" ? entry.scope : "off",
      prevEngine: entry.prev?.kind === "engine" ? entry.prev.engine : "",
    };
  };

  const get = (sessionId) => {
    const sid = String(sessionId ?? "").trim();
    if (sid === "") return toView("", null);
    return toView(sid, states.get(sid));
  };

  const getNotice = (sessionId) => {
    const sid = String(sessionId ?? "").trim();
    if (sid === "") return null;
    return states.get(sid)?.lastNotice ?? null;
  };

  const getEngineOverride = (sessionId) => {
    const sid = String(sessionId ?? "").trim();
    if (sid === "") return "";
    const entry = states.get(sid);
    return entry?.kind === "engine" ? entry.engine : "";
  };

  const shouldOmit = (sessionId) => {
    const sid = String(sessionId ?? "").trim();
    if (sid === "") return false;
    const entry = states.get(sid);
    if (!entry || entry.kind !== "mute") return false;
    return entry.omitTools === true;
  };

  const setMute = (sessionId, rawScope, { omitTools, turn = 1, fallbackEngine = "auto" } = {}) => {
    const sid = String(sessionId ?? "").trim();
    const scope = normalizeScope(rawScope);
    if (sid === "" || scope === "") return null;
    const cur = states.get(sid) ?? null;
    const basePrev = cur ? (cur.scope === "turn" ? cur.prev : cloneBase(cur)) : null;
    const nextOmit = scope === "turn"
      ? (basePrev?.kind === "mute" ? basePrev.omitTools === true : false)
      : (typeof omitTools === "boolean" ? omitTools : (basePrev?.kind === "mute" ? basePrev.omitTools === true : false));

    if (cur && cur.kind === "mute" && cur.scope === scope && cur.omitTools === nextOmit) {
      return toView(sid, cur);
    }

    const previous = stateTargetLabel(cur, fallbackEngine);
    const lastNotice = {
      kind: "mute",
      scope,
      turn: Math.max(1, Number(turn) || 1),
      target: "mute",
      previous,
      omitTools: nextOmit,
    };
    const next = {
      kind: "mute",
      scope,
      engine: "",
      omitTools: nextOmit,
      prev: scope === "turn" ? basePrev : null,
      lastNotice,
      updatedAt: Date.now(),
    };
    touchLru(states, sid, next);
    persist();
    return toView(sid, next);
  };

  const setEngine = (sessionId, rawEngine, rawScope, { turn = 1, fallbackEngine = "auto" } = {}) => {
    const sid = String(sessionId ?? "").trim();
    const engine = cleanEngine(rawEngine);
    const scope = normalizeScope(rawScope);
    if (sid === "" || engine === "" || scope === "") return null;
    const cur = states.get(sid) ?? null;
    if (cur && cur.kind === "engine" && cur.engine === engine && cur.scope === scope) {
      return toView(sid, cur);
    }
    const rawPrev = cur ? (cur.scope === "turn" ? cur.prev : cloneBase(cur)) : null;
    // Lifting mute to run an engine restores tools; restoring mute later keeps omitTools false to avoid double cache breaks.
    const prev = scope === "turn" && rawPrev
      ? { ...rawPrev, ...(rawPrev.kind === "mute" ? { omitTools: false } : {}) }
      : null;
    const previous = stateTargetLabel(cur, fallbackEngine);
    const lastNotice = {
      kind: "engine",
      scope,
      turn: Math.max(1, Number(turn) || 1),
      target: engine,
      previous,
      omitTools: false,
    };
    const next = {
      kind: "engine",
      scope,
      engine,
      omitTools: false,
      prev,
      lastNotice,
      updatedAt: Date.now(),
    };
    touchLru(states, sid, next);
    persist();
    return toView(sid, next);
  };

  const clear = (sessionId, { turn = 1, fallbackEngine = "auto" } = {}) => {
    const sid = String(sessionId ?? "").trim();
    if (sid === "") return null;
    const cur = states.get(sid) ?? null;
    if (!cur || cur.kind === "default") return toView(sid, cur);
    const previous = stateTargetLabel(cur, fallbackEngine);
    const lastNotice = {
      kind: "restore",
      scope: "default",
      turn: Math.max(1, Number(turn) || 1),
      target: fallbackEngine || "auto",
      previous,
      omitTools: false,
    };
    touchLru(states, sid, {
      kind: "default",
      scope: "default",
      engine: "",
      omitTools: false,
      prev: null,
      lastNotice,
      updatedAt: Date.now(),
    });
    persist();
    return toView(sid, states.get(sid));
  };

  const onTurnEnd = (sessionId, { nextTurn = 1, fallbackEngine = "auto" } = {}) => {
    const sid = String(sessionId ?? "").trim();
    if (sid === "") return null;
    const cur = states.get(sid);
    if (!cur || cur.scope !== "turn") return null;
    const restored = cur.prev;
    const previous = stateTargetLabel(cur, fallbackEngine);
    const target = restored ? stateTargetLabel(restored, fallbackEngine) : (fallbackEngine || "auto");
    const lastNotice = {
      kind: "restore",
      scope: restored ? "session" : "default",
      turn: Math.max(1, Number(nextTurn) || 1),
      target,
      previous,
      omitTools: restored?.omitTools === true,
    };
    const next = restored
      ? {
          kind: VALID_KINDS.has(restored.kind) ? restored.kind : "default",
          scope: "session",
          engine: restored.kind === "engine" ? cleanEngine(restored.engine) : "",
          omitTools: restored.kind === "mute" ? restored.omitTools === true : false,
          prev: null,
          lastNotice,
          updatedAt: Date.now(),
        }
      : {
          kind: "default",
          scope: "default",
          engine: "",
          omitTools: false,
          prev: null,
          lastNotice,
          updatedAt: Date.now(),
        };
    touchLru(states, sid, next);
    persist();
    return toView(sid, next);
  };

  const checkTool = (sessionId, toolName, args, lang = "en") => {
    const sid = String(sessionId ?? "").trim();
    if (sid === "") return null;
    const cur = states.get(sid);
    if (!cur || cur.kind !== "mute") return null;
    if (!isOnlineToolBlockedCall(toolName, args)) return null;
    return { kind: "deny", reason: systemCopy(lang).webAccessDenied };
  };

  return { get, getNotice, getEngineOverride, shouldOmit, setMute, setEngine, clear, onTurnEnd, checkTool };
}
