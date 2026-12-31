// Engine extension migrations for the in-plugin upgrader.
//
// A future release that moves a built-in keyed engine out of core ships an
// entry in lib/engine_migrations.json. The updater that was already running in
// the previous version reads the manifest from the newly installed package,
// checks which moved engines have a configured credential, and installs the
// matching extension packages into the same profile.
//
// Everything here is pure/injectable so the upgrade logic can be asserted
// offline without spawning pnpm or touching a real profile.
import fs from "node:fs";
import path from "node:path";
import { isValidPackageName } from "./external_install.js";

export const MIGRATION_MANIFEST_VERSION = 1;
export const MIGRATION_MANIFEST_FILE = path.join("lib", "engine_migrations.json");
export const OFFICIAL_ENGINE_EXTENSION_PREFIX = "dsh-free-search-engine-";

const SEMVER_RE = /^v?\d+\.\d+\.\d+$/;

/** Numeric x.y.z comparison matching compareVersions in lib/index.js (v prefix allowed). */
export function compareSemver(left, right) {
  const parse = (value) =>
    String(value ?? "")
      .trim()
      .replace(/^v/i, "")
      .split(".")
      .map((part) => parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) > (b[i] ?? 0)) return 1;
    if ((a[i] ?? 0) < (b[i] ?? 0)) return -1;
  }
  return 0;
}

/** Validate one manifest entry; invalid entries are skipped, never installed. */
export function validateMigrationEntry(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "entry must be an object" };
  }
  const engine = typeof raw.engine === "string" ? raw.engine.trim() : "";
  if (engine === "") return { ok: false, reason: "engine is missing" };

  const packageName = typeof raw.packageName === "string" ? raw.packageName.trim() : "";
  if (!packageName.startsWith(OFFICIAL_ENGINE_EXTENSION_PREFIX) || packageName.length <= OFFICIAL_ENGINE_EXTENSION_PREFIX.length) {
    return { ok: false, reason: `packageName must start with ${OFFICIAL_ENGINE_EXTENSION_PREFIX} and name an engine` };
  }
  if (!isValidPackageName(packageName)) {
    return { ok: false, reason: `invalid packageName "${packageName}"` };
  }

  const movedIn = typeof raw.movedIn === "string" ? raw.movedIn.trim() : "";
  if (!SEMVER_RE.test(movedIn)) return { ok: false, reason: "movedIn must be x.y.z" };

  const requiresKey = Array.isArray(raw.requiresKey)
    ? [...new Set(raw.requiresKey.filter((name) => typeof name === "string" && name.trim() !== "").map((name) => name.trim()))]
    : [];
  if (requiresKey.length === 0) return { ok: false, reason: "requiresKey must be a non-empty array" };

  const legacyConfigFields = {};
  if (raw.legacyConfigFields !== undefined) {
    if (raw.legacyConfigFields === null || typeof raw.legacyConfigFields !== "object" || Array.isArray(raw.legacyConfigFields)) {
      return { ok: false, reason: "legacyConfigFields must be an object" };
    }
    for (const [env, field] of Object.entries(raw.legacyConfigFields)) {
      if (typeof env !== "string" || env.trim() === "" || typeof field !== "string" || field.trim() === "") {
        return { ok: false, reason: "legacyConfigFields must map credential names to config fields" };
      }
      legacyConfigFields[env.trim()] = field.trim();
    }
  }

  return {
    ok: true,
    entry: {
      engine,
      packageName,
      movedIn: movedIn.replace(/^v/i, ""),
      requiresKey,
      legacyConfigFields,
    },
  };
}

/** Parse manifest text into valid entries plus human-readable problems. */
export function parseMigrationManifest(raw) {
  let parsed;
  try {
    parsed = JSON.parse(String(raw));
  } catch (error) {
    return { entries: [], problems: [`invalid JSON: ${error instanceof Error ? error.message : String(error)}`] };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { entries: [], problems: ["manifest must be an object"] };
  }
  if (parsed.version !== MIGRATION_MANIFEST_VERSION) {
    return { entries: [], problems: [`unsupported manifest version ${JSON.stringify(parsed.version)}`] };
  }
  if (!Array.isArray(parsed.migrations)) {
    return { entries: [], problems: ["migrations must be an array"] };
  }
  const entries = [];
  const problems = [];
  parsed.migrations.forEach((rawEntry, index) => {
    const checked = validateMigrationEntry(rawEntry);
    if (checked.ok) entries.push(checked.entry);
    else problems.push(`migrations[${index}]: ${checked.reason}`);
  });
  return { entries, problems };
}

/** Read the manifest from a core package directory; missing/bad files never throw. */
export function readMigrationManifest(packageDir) {
  if (typeof packageDir !== "string" || packageDir.trim() === "") return { entries: [], problems: [] };
  let raw;
  try {
    raw = fs.readFileSync(path.join(packageDir, MIGRATION_MANIFEST_FILE), "utf8");
  } catch {
    return { entries: [], problems: [] };
  }
  return parseMigrationManifest(raw);
}

/** True when packageName is already installed in the profile's node_modules. */
export function isPackageInstalled(profileDir, packageName) {
  if (typeof profileDir !== "string" || profileDir.trim() === "") return false;
  if (typeof packageName !== "string" || !isValidPackageName(packageName)) return false;
  const manifestPath = path.join(profileDir, "node_modules", ...packageName.split("/"), "package.json");
  try {
    return fs.statSync(manifestPath).isFile();
  } catch {
    return false;
  }
}

/**
 * Select which manifest entries should be auto-installed on this upgrade.
 * Version-boundary selection makes the migration happen once per engine.
 */
export async function selectMigrations({
  entries = [],
  previousVersion = null,
  installedVersion = null,
  isInstalled = () => false,
  hasCredential = async () => false,
} = {}) {
  const selected = [];
  const skipped = [];
  const seenPackages = new Set();
  for (const entry of entries) {
    if (seenPackages.has(entry.packageName)) {
      skipped.push({ engine: entry.engine, packageName: entry.packageName, reason: "duplicate" });
      continue;
    }
    seenPackages.add(entry.packageName);

    const reached = compareSemver(installedVersion, entry.movedIn) >= 0;
    const alreadyPast = previousVersion !== null && compareSemver(previousVersion, entry.movedIn) >= 0;
    if (!reached || alreadyPast) {
      skipped.push({ engine: entry.engine, packageName: entry.packageName, reason: "outside-version" });
      continue;
    }

    let installed = false;
    try {
      installed = Boolean(await isInstalled(entry.packageName));
    } catch {
      installed = false;
    }
    if (installed) {
      skipped.push({ engine: entry.engine, packageName: entry.packageName, reason: "already-installed" });
      continue;
    }

    let configured = false;
    for (const envName of entry.requiresKey) {
      const legacyField = entry.legacyConfigFields?.[envName] ?? null;
      try {
        if (await hasCredential(envName, legacyField)) {
          configured = true;
          break;
        }
      } catch {
        // A credential probe failure must not break the upgrade; treat as missing.
      }
    }
    if (!configured) {
      skipped.push({ engine: entry.engine, packageName: entry.packageName, reason: "not-configured" });
      continue;
    }

    selected.push(entry);
  }
  return { selected, skipped };
}

/** Select, install sequentially, and aggregate per-package results. Never throws. */
export async function autoInstallMigrations({
  entries = [],
  previousVersion = null,
  installedVersion = null,
  isInstalled = () => false,
  hasCredential = async () => false,
  install = async () => ({ ok: false, code: "install-failed", message: "installer is not wired" }),
} = {}) {
  const { selected, skipped } = await selectMigrations({
    entries,
    previousVersion,
    installedVersion,
    isInstalled,
    hasCredential,
  });
  const installed = [];
  const failed = [];
  for (const entry of selected) {
    try {
      const result = await install(entry);
      if (result?.ok === true) {
        installed.push(entry.packageName);
      } else {
        failed.push({
          engine: entry.engine,
          packageName: entry.packageName,
          code: result?.code ?? "install-failed",
          message: result?.message ?? "extension install failed",
        });
      }
    } catch (error) {
      failed.push({
        engine: entry.engine,
        packageName: entry.packageName,
        code: "install-failed",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { installed, failed, skipped };
}
