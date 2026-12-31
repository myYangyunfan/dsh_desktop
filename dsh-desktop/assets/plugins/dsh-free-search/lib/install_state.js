// Local first-run / install marker.
//
// This is purely local state under DSH_HOME (never sent anywhere). It answers
// "has this plugin run on this machine/profile before?" for onboarding and
// diagnostics. Existing users upgrading from a pre-marker version are detected
// through sibling state files or an explicit legacyEvidence callback so they
// are not misclassified as first-time installs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isAssertionProcess, writesAllowedPath } from "./write_guard.js";

export const INSTALL_STATE_FILE = "free-search-install.json";
export const INSTALL_STATE_VERSION = 1;

export function defaultInstallStatePath() {
  return path.join(process.env.DSH_HOME || path.join(os.homedir(), ".dsh"), INSTALL_STATE_FILE);
}

export function readInstallState({ statePath = defaultInstallStatePath() } = {}) {
  try {
    const raw = fs.readFileSync(statePath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    if (parsed.version !== INSTALL_STATE_VERSION) return null;
    if (typeof parsed.firstRunAt !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeState(file, state) {
  if (!writesAllowedPath(file)) return false;
  const tmp = `${file}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, file);
    return true;
  } catch {
    try { fs.unlinkSync(tmp); } catch {}
    return false;
  }
}

function hasSiblingEvidence(file) {
  const dir = path.dirname(file);
  for (const name of ["free-search-activity.json", "free-search-cooldowns.json"]) {
    try {
      if (fs.existsSync(path.join(dir, name))) return true;
    } catch {}
  }
  return false;
}

/**
 * Record that the plugin ran now. Returns the resulting state with `firstRun`
 * true only when no marker, legacy evidence, or corrupt marker says otherwise.
 */
export function recordInstallState({
  version = "?",
  now = Date.now(),
  statePath = defaultInstallStatePath(),
  legacyEvidence = null,
} = {}) {
  const stamp = new Date(now).toISOString();
  const currentVersion = String(version ?? "?");
  // Assertion processes must never create state in the real user's DSH_HOME.
  if (isAssertionProcess() && !writesAllowedPath(statePath)) {
    return {
      firstRun: false,
      inferred: true,
      firstRunAt: null,
      firstVersion: null,
      lastVersion: currentVersion,
      lastRunAt: stamp,
    };
  }
  let exists = false;
  try { exists = fs.existsSync(statePath); } catch {}
  const existing = exists ? readInstallState({ statePath }) : null;
  if (existing !== null) {
    const next = {
      version: INSTALL_STATE_VERSION,
      firstRunAt: existing.firstRunAt,
      firstVersion: typeof existing.firstVersion === "string" ? existing.firstVersion : currentVersion,
      lastVersion: currentVersion,
      lastRunAt: stamp,
      ...(existing.inferred === true ? { inferred: true } : {}),
    };
    writeState(statePath, next);
    return { firstRun: false, ...next };
  }

  let legacy = exists; // a corrupt/unreadable marker still means "not a fresh machine"
  if (!legacy && typeof legacyEvidence === "function") {
    try { legacy = Boolean(legacyEvidence()); } catch {}
  }
  if (!legacy) legacy = hasSiblingEvidence(statePath);

  const next = legacy
    ? { version: INSTALL_STATE_VERSION, firstRunAt: stamp, firstVersion: "unknown", lastVersion: currentVersion, lastRunAt: stamp, inferred: true }
    : { version: INSTALL_STATE_VERSION, firstRunAt: stamp, firstVersion: currentVersion, lastVersion: currentVersion, lastRunAt: stamp };
  writeState(statePath, next);
  return { firstRun: !legacy, ...next };
}
