// Headless engine dispatch for the MCP server. Free engines stay keyless;
// keyed engines read credentials from the MCP process environment and are only
// used when the caller names them (auto never spends paid quota).
// Built-in engine modules load lazily on first use to keep startup fast.
import { parseTimeRange } from "./engines/shared.js";
import { ALL_ENGINES, KEY_REQUIRED_ENGINES, SETUP_REQUIRED_ENGINES } from "./engine_meta.js";
import { SERP_ENGINE_IDS } from "./serp_meta.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listTopLevelPackages, loadExternalEngine, normalizeEngineResult, searchContext } from "./external_engines.js";
import { proxyFetch } from "./proxy_fetch.js";

const moduleCache = new Map();
const ENGINE_LOADERS = {
  bing: () => import("./engines/bing.js"),
  ddg: () => import("./engines/ddg.js"),
  "ddg-lite": () => import("./engines/ddg-lite.js"),
  anysearch: () => import("./engines/anysearch.js"),
  searxng: () => import("./engines/searxng.js"),
  exa: () => import("./engines/exa.js"),
  tavily: () => import("./engines/tavily.js"),
  keenable: () => import("./engines/keenable.js"),
  firecrawl: () => import("./engines/firecrawl.js"),
  parallel: () => import("./engines/parallel.js"),
  you: () => import("./engines/you.js"),
  google: () => import("./engines/google.js"),
  metaso: () => import("./engines/metaso.js"),
  yandex: () => import("./engines/yandex.js"),
  yuanbao: () => import("./engines/yuanbao.js"),
  "deepseek-tools": () => import("./engines/deepseek-tools.js"),
  zhipu: () => import("./engines/zhipu.js"),
  perplexity: () => import("./engines/perplexity.js"),
  serpbase: () => import("./engines/serpbase.js"),
  serper: () => import("./engines/serper.js"),
  serply: () => import("./engines/serply.js"),
  doubao: () => import("./engines/doubao.js"),
  zhihu_global: () => import("./engines/zhihu_global.js"),
  zhihu_site: () => import("./engines/zhihu_site.js"),
  searchapi: () => import("./engines/searchapi.js"),
  serpapi: () => import("./engines/serpapi.js"),
  "deepseek-official": () => import("./engines/deepseek-official.js"),
  degoog: () => import("./engines/degoog.js"),
  agy: () => import("./agy.js"),
  serp: () => import("./serp_engines.js"),
};
function loadModule(key) {
  let cached = moduleCache.get(key);
  if (!cached) {
    cached = ENGINE_LOADERS[key]();
    moduleCache.set(key, cached);
  }
  return cached;
}

const BASE_MCP_ENGINE_IDS = ["auto", ...ALL_ENGINES.filter((id) => !SERP_ENGINE_IDS.includes(id))];

export const MCP_ENGINE_IDS = ["auto", ...ALL_ENGINES];
export const MCP_SERP_ENGINES = [...SERP_ENGINE_IDS];

// MCP groups the same engines by the same capability the DSH side uses.
export const MCP_FREE_ENGINES = ["bing", "ddg", "ddg-lite"];
export const MCP_KEYLESS_ENGINES = ["anysearch", "searxng", "exa", "tavily", "keenable", "firecrawl", "parallel", "you"];
export const MCP_KEYED_ENGINES = KEY_REQUIRED_ENGINES.filter((id) => MCP_ENGINE_IDS.includes(id));
export const MCP_HOSTED_ENGINES = SETUP_REQUIRED_ENGINES.filter((id) => MCP_ENGINE_IDS.includes(id));

/** External engine packages discovered for MCP (same dsh.freeSearch contract as DSH). */
const externalEngines = new Map();
export const MCP_EXTERNAL_FAILURES = [];

export function mcpExternalEngines() {
  return [...externalEngines.values()].map((engine) => ({
    id: engine.id,
    label: engine.label,
    time: engine.time === true,
    explicitOnly: engine.explicitOnly === true,
    requiresKey: Array.isArray(engine.requiresKey) ? engine.requiresKey.slice() : [],
    keyFallbacks: { ...(engine.keyFallbacks ?? {}) },
    packageName: engine.packageName ?? null,
    link: engine.link ?? null,
  }));
}

export function mcpExtensionsDirs() {
  const dirs = [];
  const add = (dir) => {
    if (typeof dir !== "string" || dir.trim() === "") return;
    const resolved = path.resolve(dir.trim());
    const nested = path.join(resolved, "node_modules");
    if (fs.existsSync(nested) && fs.statSync(nested).isDirectory()) dirs.push(nested);
    else dirs.push(resolved);
  };
  for (const segment of String(process.env.MCP_EXTENSIONS_DIR ?? "").split(path.delimiter)) add(segment);
  // npx -p dsh-free-search -p dsh-free-search-engine-... installs sibling packages here.
  const selfRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const parent = path.dirname(selfRoot);
  if (path.basename(parent) === "node_modules") dirs.push(parent);
  return [...new Set(dirs)];
}

/**
 * Discover optional extension packages for the standalone MCP process.
 * Packages live next to dsh-free-search (npx -p ...) or in MCP_EXTENSIONS_DIR.
 */
export async function discoverMcpExtensions({ dirs = mcpExtensionsDirs(), logger } = {}) {
  externalEngines.clear();
  MCP_EXTERNAL_FAILURES.length = 0;
  MCP_ENGINE_IDS.length = 0;
  MCP_ENGINE_IDS.push(...BASE_MCP_ENGINE_IDS, ...MCP_SERP_ENGINES);
  MCP_KEYED_ENGINES.length = 0;
  MCP_KEYED_ENGINES.push(...KEY_REQUIRED_ENGINES.filter((id) => MCP_ENGINE_IDS.includes(id)));
  const seenIds = new Set();
  const seenPackages = new Set();
  for (const dir of dirs) {
    for (const candidate of listTopLevelPackages(dir)) {
      if (candidate.name === "dsh-free-search" || seenPackages.has(candidate.name)) continue;
      seenPackages.add(candidate.name);
      const result = await loadExternalEngine(candidate.name, candidate.dir, MCP_ENGINE_IDS, seenIds);
      if (result?.skipped) continue;
      if (result?.failure) {
        MCP_EXTERNAL_FAILURES.push(result.failure);
        logger?.warn?.(`free-search-mcp: external engine "${candidate.name}" skipped — ${result.failure.reason}`);
        continue;
      }
      const engine = result.engine;
      externalEngines.set(engine.id, engine);
      MCP_ENGINE_IDS.push(engine.id);
      if (engine.requiresKey.length > 0) MCP_KEYED_ENGINES.push(engine.id);
    }
  }
  return { engines: mcpExternalEngines(), failures: [...MCP_EXTERNAL_FAILURES] };
}

function env(name, fallback = "") {
  return String(process.env[name] ?? fallback).trim();
}

function requireEnv(name, label) {
  const value = env(name);
  if (!value) throw new Error(`${label} requires ${name}`);
  return value;
}

function timeRangeOf(args) {
  return parseTimeRange(args?.time_range);
}

export async function runMcpEngine(id, query, options = {}) {
  const engine = String(id ?? "").trim().toLowerCase() || "auto";
  if (!MCP_ENGINE_IDS.includes(engine)) throw new Error(`unknown engine "${engine}"`);
  const maxResults = Math.min(Math.max(Number(options.maxResults) || 8, 1), 20);
  const safeSearch = String(options.safeSearch ?? env("MCP_SAFE_SEARCH", "off")).trim().toLowerCase();
  const lang = env("MCP_LANG", "zh");
  const timeRange = timeRangeOf(options);
  const signal = options.signal;

  if (engine === "auto") {
    const errors = [];
    for (const candidate of MCP_FREE_ENGINES) {
      try {
        const result = await runMcpEngine(candidate, query, options);
        if (result.sources.length > 0) return result;
        errors.push(`${candidate}: no results`);
      } catch (error) {
        errors.push(`${candidate}: ${error?.message ?? String(error)}`);
      }
    }
    throw new Error(`all free engines failed (${errors.join("; ")})`);
  }

  const external = externalEngines.get(engine);
  if (external) {
    const keys = {};
    for (const name of Array.isArray(external.requiresKey) ? external.requiresKey : []) {
      let value = env(name);
      if (!value) {
        for (const alias of external.keyFallbacks?.[name] ?? []) {
          value = env(alias);
          if (value) break;
        }
      }
      if (value) keys[name] = value;
    }
    for (const name of Array.isArray(external.requiresKey) ? external.requiresKey : []) {
      if (!keys[name]) throw new Error(`${external.id} requires ${name}: ${name} is not configured`);
    }
    const opts = {};
    for (const [optionName, descriptor] of Object.entries(external.options ?? {})) {
      const value = env(descriptor.mcpEnv);
      if (value) opts[optionName] = value;
    }
    const result = await external.search(
      searchContext({ query, maxResults, timeRange, keys, fetch: proxyFetch, signal, options: opts }),
    );
    const normalized = normalizeEngineResult(result, maxResults);
    if (normalized === null) throw new Error(`${external.id} returned an invalid shape`);
    return { engine, ...normalized };
  }

  switch (engine) {
    case "bing": {
      const { searchBing } = await loadModule("bing");
      return {
        engine,
        ...(await searchBing(query, maxResults, {
          lang,
          safeSearch,
          ...(env("MCP_BING_MARKET") ? { bingMarket: env("MCP_BING_MARKET") } : {}),
        }, signal)),
      };
    }
    case "ddg": {
      const { searchDdgHtml } = await loadModule("ddg");
      return { engine, ...(await searchDdgHtml(query, maxResults, { safeSearch, timeRange }, signal)) };
    }
    case "ddg-lite": {
      const { searchDdgLite } = await loadModule("ddg-lite");
      return { engine, ...(await searchDdgLite(query, maxResults, { safeSearch, timeRange }, signal)) };
    }
    case "anysearch": {
      const { searchAnysearch } = await loadModule("anysearch");
      return {
        engine,
        ...(await searchAnysearch(query, maxResults, signal, env("ANYSEARCH_API_KEY"))),
      };
    }
    case "searxng": {
      const { searchSearxng } = await loadModule("searxng");
      const instances = env("MCP_SEARXNG_INSTANCES")
        .split(/[\s,]+/)
        .map((entry) => entry.trim())
        .filter(Boolean);
      return {
        engine,
        ...(await searchSearxng(query, maxResults, {
          timeRange,
          ...(instances.length ? { searxngInstances: instances } : {}),
          ...(env("MCP_SEARXNG_BEARER_TOKEN") ? { searxngBearerToken: env("MCP_SEARXNG_BEARER_TOKEN") } : {}),
        }, signal)),
      };
    }
    case "exa": {
      const { searchExa, searchExaMCP } = await loadModule("exa");
      const key = env("EXA_API_KEY");
      return {
        engine,
        ...(key
          ? await searchExa(query, maxResults, key, timeRange, signal)
          : await searchExaMCP(query, maxResults, timeRange, signal)),
      };
    }
    case "tavily": {
      const { searchTavily } = await loadModule("tavily");
      return {
        engine,
        ...(await searchTavily(query, maxResults, env("TAVILY_API_KEY"), timeRange, signal, env("MCP_TAVILY_URL"))),
      };
    }
    case "keenable": {
      const { searchKeenable } = await loadModule("keenable");
      return { engine, ...(await searchKeenable(query, maxResults, env("KEENABLE_API_KEY"), timeRange, signal)) };
    }
    case "firecrawl": {
      const { searchFirecrawl } = await loadModule("firecrawl");
      return { engine, ...(await searchFirecrawl(query, maxResults, env("FIRECRAWL_API_KEY"), timeRange, signal)) };
    }
    case "parallel": {
      const { searchParallel, searchParallelMCP } = await loadModule("parallel");
      const key = env("PARALLEL_API_KEY");
      return {
        engine,
        ...(key
          ? await searchParallel(query, maxResults, key, timeRange, signal)
          : await searchParallelMCP(query, maxResults, timeRange, signal)),
      };
    }
    case "you": {
      const { searchYoucom } = await loadModule("you");
      return {
        engine,
        ...(await searchYoucom(query, maxResults, env("YDC_API_KEY") || env("YOUCOM_API_KEY"), signal)),
      };
    }
    case "google": {
      const { searchGoogle } = await loadModule("google");
      const key = requireEnv("GOOGLE_CSE_API_KEY", "Google");
      const cx = requireEnv("GOOGLE_CSE_ID", "Google");
      return {
        engine,
        ...(await searchGoogle(query, maxResults, key, cx, timeRange, { lang, safeSearch }, signal)),
      };
    }
    case "metaso": {
      const { searchMetaso } = await loadModule("metaso");
      const key = requireEnv("METASO_API_KEY", "Metaso");
      return {
        engine,
        ...(await searchMetaso(query, maxResults, key, env("MCP_METASO_SCOPE", "webpage"), timeRange, signal)),
      };
    }
    case "yandex": {
      const { searchYandex } = await loadModule("yandex");
      const key = requireEnv("YANDEX_API_KEY", "Yandex");
      const folderId = requireEnv("YANDEX_FOLDER_ID", "Yandex");
      return {
        engine,
        ...(await searchYandex(query, maxResults, key, folderId, {
          searchType: env("MCP_YANDEX_SEARCH_TYPE", "auto"),
          lang,
          safeSearch,
        }, timeRange, signal)),
      };
    }
    case "yuanbao": {
      const { searchYuanbao } = await loadModule("yuanbao");
      const key = requireEnv("TENCENTCLOUD_WSA_APIKEY", "Yuanbao");
      return {
        engine,
        ...(await searchYuanbao(query, maxResults, key, {
          mode: env("MCP_YUANBAO_MODE", "0"),
          site: env("MCP_YUANBAO_SITE"),
        }, timeRange, signal)),
      };
    }
    case "deepseek-tools": {
      const { searchDeepSeekTools } = await loadModule("deepseek-tools");
      const key = env("DEEPSEEK_TOOLS_API_KEY") || requireEnv("DEEPSEEK_API_KEY", "DeepSeek");
      return {
        engine,
        ...(await searchDeepSeekTools(query, maxResults, key, timeRange, signal, env("MCP_DEEPSEEK_TOOLS_URL"), env("MCP_DEEPSEEK_SNIPPET_MAX_CHARS", "600"), env("MCP_DEEPSEEK_SNIPPET_BUDGET_CHARS", "0"), env("MCP_DEEPSEEK_MIN_SCORE", "0"))),
      };
    }
    case "zhipu": {
      const { searchZhipu } = await loadModule("zhipu");
      const key = requireEnv("ZHIPU_API_KEY", "Zhipu");
      return {
        engine,
        ...(await searchZhipu(query, maxResults, key, timeRange, signal, env("MCP_ZHIPU_SEARCH_ENGINE", "search_std"))),
      };
    }
    case "perplexity": {
      const { searchPerplexity } = await loadModule("perplexity");
      const baseUrl = env("MCP_PERPLEXITY_BASE_URL");
      const key = baseUrl ? env("PERPLEXITY_API_KEY") : requireEnv("PERPLEXITY_API_KEY", "Perplexity");
      return {
        engine,
        ...(await searchPerplexity(query, maxResults, key, { baseUrl, model: env("MCP_PERPLEXITY_MODEL") }, signal)),
      };
    }
    case "serpbase": {
      const { searchSerpbase } = await loadModule("serpbase");
      return {
        engine,
        ...(await searchSerpbase(query, maxResults, requireEnv("SERPBASE_API_KEY", "SerpBase"), { lang }, signal)),
      };
    }
    case "serper": {
      const { searchSerper } = await loadModule("serper");
      return {
        engine,
        ...(await searchSerper(
          query,
          maxResults,
          requireEnv("SERPER_API_KEY", "Serper"),
          { lang, timeRange },
          signal
        )),
      };
    }
    case "serply": {
      const { searchSerply } = await loadModule("serply");
      return {
        engine,
        ...(await searchSerply(query, maxResults, requireEnv("SERPLY_API_KEY", "Serply"), { lang }, signal)),
      };
    }
    case "doubao": {
      const { searchDoubao } = await loadModule("doubao");
      return { engine, ...(await searchDoubao(query, maxResults, requireEnv("DOUBAO_SEARCH_API_KEY", "Doubao"), timeRange, signal)) };
    }
    case "zhihu_global": {
      const { searchZhihuGlobal } = await loadModule("zhihu_global");
      return { engine, ...(await searchZhihuGlobal(query, maxResults, requireEnv("ZHIHU_API_KEY", "Zhihu"), timeRange, signal)) };
    }
    case "zhihu_site": {
      const { searchZhihuSite } = await loadModule("zhihu_site");
      return { engine, ...(await searchZhihuSite(query, maxResults, requireEnv("ZHIHU_API_KEY", "Zhihu"), signal)) };
    }
    case "searchapi": {
      const { searchSearchApi } = await loadModule("searchapi");
      return { engine, ...(await searchSearchApi(query, maxResults, requireEnv("SEARCHAPI_API_KEY", "SearchApi"), { lang }, timeRange, signal)) };
    }
    case "serpapi": {
      const { searchSerpApi } = await loadModule("serpapi");
      return { engine, ...(await searchSerpApi(query, maxResults, requireEnv("SERPAPI_API_KEY", "SerpApi"), { lang }, timeRange, signal)) };
    }
    case "deepseek-official": {
      const { searchDeepSeekOfficial } = await loadModule("deepseek-official");
      return { engine, ...(await searchDeepSeekOfficial(query, maxResults, requireEnv("DEEPSEEK_API_KEY", "DeepSeek"), signal)) };
    }
    case "degoog": {
      const { searchDegoog } = await loadModule("degoog");
      const instances = env("MCP_DEGOOG_INSTANCES")
        .split(/[\s,]+/)
        .map((entry) => entry.trim())
        .filter(Boolean);
      if (instances.length === 0) throw new Error("Degoog requires MCP_DEGOOG_INSTANCES (comma-separated base URLs)");
      return {
        engine,
        ...(await searchDegoog(query, maxResults, {
          timeRange,
          lang,
          degoogInstances: instances,
          ...(env("MCP_DEGOOG_API_KEY") ? { degoogApiKey: env("MCP_DEGOOG_API_KEY") } : {}),
        }, signal)),
      };
    }
    case "agy": {
      const { searchAgy, agyAvailable } = await loadModule("agy");
      if (!agyAvailable()) throw new Error("Antigravity CLI is not installed (install Antigravity or set AGY_BIN)");
      return {
        engine,
        ...(await searchAgy(query, maxResults, {
          signal,
          ...(env("MCP_AGY_MODEL") ? { model: env("MCP_AGY_MODEL") } : {}),
        })),
      };
    }
    default:
      if (SERP_ENGINE_IDS.includes(engine)) {
        const { searchSerpEngine } = await loadModule("serp");
        return { engine, ...(await searchSerpEngine(engine, query, {
          maxResults,
          timeRange,
          lang,
        })) };
      }
      throw new Error(`unknown engine "${engine}"`);
  }
}
