/**
 * "Why is this engine not being used?" in one report.
 *
 * Everything here is a local fact: configuration, whether a credential is
 * present, and what is cooling down right now. No network calls, so it is safe
 * to ask at any time and cheap enough to show in the settings page.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

/** Best-effort DSH host version for diagnostics (env override, argv path, require). */
export function detectDshVersion({ env = process.env, argv = process.argv } = {}) {
  const explicit = String(env?.DSH_VERSION ?? "").trim();
  if (explicit) return explicit;
  let dir = argv?.[1] ? path.dirname(path.resolve(String(argv[1]))) : "";
  while (dir) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
      if (pkg?.name === "@deepseek-ai/dsh" && typeof pkg.version === "string" && pkg.version) return pkg.version;
    } catch {}
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  try {
    const resolved = createRequire(import.meta.url).resolve("@deepseek-ai/dsh/package.json");
    const version = JSON.parse(fs.readFileSync(resolved, "utf8"))?.version;
    if (typeof version === "string" && version) return version;
  } catch {}
  return "unknown";
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined) return "session";
  if (!Number.isFinite(ms)) return "session";
  if (ms <= 0) return "0s";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

export function buildDoctorReport({
  version = "?",
  dshVersion = "",
  nodeVersion = "?",
  dshHome = "",
  redactPaths = false,
  migrations = undefined,
  provider = "",
  effectiveProvider = "",
  searchProvider = "",
  fetchProvider = "",
  promptLanguage = "en",
  promptChars = 0,
  promptInjected = true,
  poolsConfigured = false,
  tools = { enabled: [], disabled: [] },
  toolsKnown = [],
  grokStatus = null,
  engines = [],
  suppressWarnings = false,
  now = Date.now(),
} = {}) {
  const lines = [];
  lines.push(`dsh-free-search ${version}`);
  if (dshVersion) lines.push(`dsh ${dshVersion}`);
  const homeLabel = dshHome ? (redactPaths ? "~/.dsh" : dshHome) : "";
  lines.push(`node ${nodeVersion}${homeLabel ? ` · ${homeLabel}` : ""}`);
  if (Array.isArray(migrations)) {
    lines.push(
      migrations.length > 0
        ? `migrations: ${migrations.length} moved engines (${migrations.join(", ")})`
        : "migrations: none"
    );
  }
  const effectiveLabel = `geo default (${effectiveProvider || "?"})`;
  lines.push(
    `preferred: ${provider || effectiveLabel} · prompt ${promptLanguage}, ${promptChars} chars${promptInjected ? "" : ", not injected"}`
  );
  lines.push(`providers: search=${searchProvider || "auto"} · fetch=${fetchProvider || "auto"}`);
  const warnings = [];
  if (!suppressWarnings) {
    if (poolsConfigured && provider !== "auto" && provider !== "multi") {
      warnings.push(`language pools are configured, but provider is ${provider || effectiveLabel}; zhPool/enPool only apply to auto or multi`);
    }
    if (searchProvider && searchProvider !== "ddg" && searchProvider !== "deepseek-official") {
      warnings.push(`search is served by "${searchProvider}", not this plugin; search providers are mutually exclusive (the last takeover wins)`);
    }
    if (fetchProvider && fetchProvider !== "fs-quality-fetch" && fetchProvider !== "http") {
      warnings.push(`fetch is served by "${fetchProvider}", not this plugin; fetch providers are mutually exclusive`);
    }
  }
  if (warnings.length > 0) {
    lines.push("");
    lines.push("warnings:");
    for (const warning of warnings) lines.push(`  - ${warning}`);
  }
  const enabledTools = toolsKnown.filter((id) => !tools.disabled.includes(id));
  lines.push(`tools: ${enabledTools.length}/${toolsKnown.length} on${enabledTools.length ? ` (${enabledTools.join(", ")})` : ""}`);
  if (grokStatus && typeof grokStatus === "object" && grokStatus.status) {
    lines.push(`x (grok): ${grokStatus.status}${grokStatus.note ? ` (${grokStatus.note})` : ""}`);
  }
  lines.push("");
  lines.push("engines:");

  for (const engine of engines) {
    const flags = [];
    if (engine.disabled) flags.push("disabled");
    if (engine.credential?.required) {
      flags.push(engine.credential.configured ? `key ok (${engine.credential.envs.join("/")})` : `needs ${engine.credential.envs.join("/")}`);
    }
    if (engine.cooling?.remainingMs !== undefined && engine.cooling.remainingMs !== 0) {
      const left = engine.cooling.remainingMs === null ? "session" : formatDuration(engine.cooling.remainingMs);
      flags.push(`cooling ${left}${engine.cooling.cls ? ` [${engine.cooling.cls}]` : ""}`);
    }
    const mark = engine.disabled || engine.credential?.configured === false || (engine.cooling?.remainingMs ?? 0) > 0 ? " " : "*";
    lines.push(`  ${mark} ${engine.id.padEnd(16)} ${flags.join(" · ") || "ready"}`);
    if (engine.stats && engine.stats.calls > 0) {
      const stats = engine.stats;
      const last = stats.lastErrorClass ? ` · last ${stats.lastErrorClass}` : "";
      lines.push(
        `      calls ${stats.calls} · ok ${stats.ok} · empty ${stats.empty} · fail ${stats.fail} · avg ${stats.avgMs}ms${last}`
      );
    }
  }

  if (engines.some((engine) => engine.cooling?.reason)) {
    lines.push("");
    lines.push("cooldown reasons:");
    for (const engine of engines) {
      if (!engine.cooling?.reason) continue;
      lines.push(`  ${engine.id}: ${engine.cooling.reason}`);
    }
  }

  lines.push("");
  lines.push(`generated ${new Date(now).toISOString()}`);
  return lines.join("\n");
}
