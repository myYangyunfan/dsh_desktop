// Optional research extensions: packages installed through the settings
// "Extensions" area, not DSH plugins. A package declares `dsh.freeResearch`
// and exports `freeResearchProvider`; free-search only builds the tool shell.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { listTopLevelPackages, readManifest, resolveEntry } from "./external_engines.js";

export const RESEARCH_MARKER = "freeResearch";

export const INSTALLABLE_RESEARCH = [
  {
    packageName: "dsh-free-search-research-deepresearch",
    id: "deepresearch",
    kind: "research",
    label: { zh: "深度研究", en: "Deep Research" },
    description: {
      zh: "用宿主自己的模型跑多轮研究：拆题、并行检索/阅读、交叉核对，写一份带引用的 Markdown 报告。",
      en: "Multi-round research with the host's own model: plan, search/read in parallel, cross-check, and write a cited Markdown report.",
    },
    requiresKey: [],
    link: "https://github.com/DDDMUC/dsh-free-search",
  },
];

export function installableResearch(packageName) {
  return INSTALLABLE_RESEARCH.find((entry) => entry.packageName === packageName);
}

function markerOf(manifest) {
  const marker = manifest?.dsh?.[RESEARCH_MARKER];
  return typeof marker === "string" && marker.trim() !== "" ? marker.trim() : null;
}

function validateProvider(provider, packageName) {
  if (provider === null || typeof provider !== "object") return "freeResearchProvider must be an object";
  if (Number(provider.apiVersion) !== 1) return "freeResearchProvider.apiVersion must be 1";
  if (typeof provider.id !== "string" || provider.id.trim() === "") return "freeResearchProvider.id is required";
  if (typeof provider.research !== "function") return "freeResearchProvider.research is not a function";
  const label = provider.label;
  if (label === null || typeof label !== "object" || typeof label.en !== "string" || label.en.trim() === "") {
    return `freeResearchProvider.label.en is required (${packageName})`;
  }
  return null;
}

/**
 * Load one research package. Returns { provider } or { failure } / { skipped }.
 * `importModule` is injectable so tests do not need a real file on disk.
 */
export async function loadResearchProvider(packageName, packageDir, importModule = (url) => import(url)) {
  if (!fs.existsSync(path.join(packageDir, "package.json"))) return { skipped: true };
  const manifest = readManifest(packageDir);
  if (manifest === null) return { failure: { packageName, reason: "package.json is missing or unreadable" } };
  const entry = markerOf(manifest);
  if (entry === null) return { skipped: true };

  let entryPath;
  try {
    entryPath = resolveEntry(packageDir, entry);
  } catch (error) {
    return { failure: { packageName, reason: String(error?.message ?? error) } };
  }
  if (!fs.existsSync(entryPath)) {
    return { failure: { packageName, reason: `entry "${entry}" does not exist` } };
  }

  let mod;
  try {
    mod = await importModule(pathToFileURL(entryPath).href);
  } catch (error) {
    return { failure: { packageName, reason: `import failed: ${String(error?.message ?? error)}` } };
  }

  const provider = mod?.freeResearchProvider;
  const reason = validateProvider(provider, packageName);
  if (reason !== null) return { failure: { packageName, id: provider?.id, reason } };
  const resolved = {
    id: provider.id,
    kind: "research",
    label: {
      zh: typeof provider.label.zh === "string" && provider.label.zh.trim() !== "" ? provider.label.zh : provider.label.en,
      en: provider.label.en,
    },
    description: provider.description && typeof provider.description === "object" ? provider.description : null,
    requiresKey: Array.isArray(provider.requiresKey) ? provider.requiresKey.map(String) : [],
    link: typeof provider.link === "string" ? provider.link : null,
    version: typeof manifest.version === "string" && manifest.version.trim() !== "" ? manifest.version.trim() : undefined,
    packageName,
    research: provider.research,
  };
  Object.defineProperty(resolved, "packageDir", {
    value: packageDir,
    enumerable: false,
    configurable: true,
  });
  return { provider: resolved };
}

export async function discoverResearchProviders({ profileDir, importModule, logger } = {}) {
  const providers = [];
  const failures = [];
  if (typeof profileDir !== "string" || profileDir === "") return { providers, failures };
  const nodeModules = path.join(profileDir, "node_modules");
  const seenIds = new Set();
  for (const candidate of listTopLevelPackages(nodeModules)) {
    if (candidate.name === "dsh-free-search") continue;
    const result = await loadResearchProvider(candidate.name, candidate.dir, importModule);
    if (result?.skipped) continue;
    if (result?.failure) {
      failures.push(result.failure);
      logger?.warn?.(`free-search: research extension "${candidate.name}" skipped — ${result.failure.reason}`);
      continue;
    }
    if (seenIds.has(result.provider.id)) {
      failures.push({ packageName: candidate.name, id: result.provider.id, reason: "duplicate research provider id" });
      continue;
    }
    seenIds.add(result.provider.id);
    providers.push(result.provider);
  }
  return { providers, failures };
}
