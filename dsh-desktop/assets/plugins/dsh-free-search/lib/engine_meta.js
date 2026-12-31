/**
 * Engine catalog: the one place that defines which engines exist, their order,
 * and their static capabilities. Routing, prompts, the settings client and the
 * fallback chain all derive from these lists instead of keeping parallel copies
 * (add an engine here first; the client has its own copy in the web bundle).
 *
 * Two things that used to be conflated are now separate fields:
 *
 *   keyless  - a CAPABILITY: the engine runs without any credential. A missing
 *              key never makes it fail; at worst it falls back to the provider's
 *              anonymous tier.
 *   optionalKey - a SUBSET of keyless: this engine does accept a credential, and
 *              supplying one raises its quota or quality. ddg and bing do not
 *              accept a key at all, so they are keyless without it.
 *   setup    - a PREREQUISITE that is not a credential: a self-hosted instance
 *              ("instance") or a local CLI ("cli"). Keyless does not imply
 *              zero-configuration.
 *
 * The old `free` flag claimed to mean "free of charge" but was actually read as
 * "needs no credential", and it disagreed with the wired code: it listed six
 * engines while twelve really run without a key (exa, tavily, keenable,
 * firecrawl, parallel, searxng, degoog and anysearch all have an anonymous or
 * instance path). `free` is gone; cost is a quota question and belongs in
 * docs/engine-quota-tiers.md, not here.
 */
import { SERP_ENGINE_ENTRIES, SERP_ENGINE_IDS, SERP_TIME_ENGINES } from "./serp_meta.js";

// Base order is the order the settings page and prompts have always used.
// Single canonical source of truth for engine IDs, capabilities, UI labels, links, and env var slots.
const BASE_ENGINES = [
  { id: "ddg", keyless: true, time: true, tier: "free", label: "DuckDuckGo · HTML", badge: "FREE", link: "https://duckduckgo.com", envVars: [] },
  { id: "ddg-lite", keyless: true, time: true, tier: "free", label: "DuckDuckGo · Lite", badge: "FREE", link: "https://duckduckgo.com", envVars: [] },
  { id: "bing", keyless: true, time: false, tier: "free", label: "Bing", badge: "FREE", link: "https://www.bing.com", envVars: [] },
  {
    id: "searxng", keyless: true, time: true, optionalKey: true, tier: "keyless",
    label: "SearXNG · 元搜索", labelEn: "SearXNG · Metasearch", badge: "FREE",
    link: "https://github.com/searxng/searxng", note: "Comma-separated custom instance URLs",
    envVars: [{ envVar: "MCP_SEARXNG_INSTANCES", label: "SearXNG Instances (comma-separated)" }, { envVar: "MCP_SEARXNG_BEARER_TOKEN", label: "SearXNG Bearer Token" }],
  },
  {
    id: "degoog", keyless: true, time: true, optionalKey: true, setup: "instance", tier: "setup",
    label: "Degoog · 自建聚合", labelEn: "Degoog · Self-hosted aggregator", badge: "FREE",
    link: "https://github.com/degoog-org/degoog", note: "Comma-separated self-hosted instance URLs",
    envVars: [{ envVar: "MCP_DEGOOG_INSTANCES", label: "Degoog Instances (comma-separated)" }, { envVar: "MCP_DEGOOG_API_KEY", label: "Degoog API Key" }],
  },
  {
    id: "anysearch", keyless: true, time: false, optionalKey: true, tier: "keyless",
    label: "AnySearch · AI", badge: "FREE", link: "https://anysearch.com",
    envVars: [{ envVar: "ANYSEARCH_API_KEY", label: "AnySearch API Key" }],
  },
  {
    id: "exa", keyless: true, time: true, optionalKey: true, tier: "keyless",
    label: "Exa", badge: "FREE", link: "https://dashboard.exa.ai/api-keys", note: "Anonymous MCP fallback available",
    envVars: [{ envVar: "EXA_API_KEY", label: "Exa API Key" }],
  },
  {
    id: "tavily", keyless: true, time: true, optionalKey: true, tier: "keyless",
    label: "Tavily", badge: "FREE", link: "https://app.tavily.com/home", note: "Anonymous fallback available",
    envVars: [{ envVar: "TAVILY_API_KEY", label: "Tavily API Key" }],
  },
  {
    id: "keenable", keyless: true, time: true, optionalKey: true, tier: "keyless",
    label: "Keenable", badge: "FREE", link: "https://keenable.ai/login",
    envVars: [{ envVar: "KEENABLE_API_KEY", label: "Keenable API Key" }],
  },
  {
    id: "firecrawl", keyless: true, time: true, optionalKey: true, tier: "keyless",
    label: "Firecrawl", badge: "FREE", link: "https://www.firecrawl.dev",
    envVars: [{ envVar: "FIRECRAWL_API_KEY", label: "Firecrawl API Key" }],
  },
  {
    id: "parallel", keyless: true, time: true, optionalKey: true, tier: "keyless",
    label: "Parallel", badge: "FREE", link: "https://platform.parallel.ai",
    envVars: [{ envVar: "PARALLEL_API_KEY", label: "Parallel API Key" }],
  },
  {
    id: "zhipu", keyless: false, time: true, tier: "keyed",
    label: "Zhipu · 智谱搜索", labelEn: "Zhipu · Search", badge: "API KEY", link: "https://bigmodel.cn/apikey/platform",
    envVars: [{ envVar: "ZHIPU_API_KEY", label: "Zhipu API Key" }],
  },
  {
    id: "perplexity", keyless: false, time: false, tier: "keyed",
    label: "Perplexity", badge: "API KEY", link: "https://www.perplexity.ai/settings/api",
    envVars: [{ envVar: "PERPLEXITY_API_KEY", label: "Perplexity API Key" }],
  },
  {
    id: "serpbase", keyless: false, time: false, tier: "keyed",
    label: "SerpBase · Google", badge: "API KEY", link: "https://serpbase.dev",
    envVars: [{ envVar: "SERPBASE_API_KEY", label: "SerpBase API Key" }],
  },
  {
    id: "serply", keyless: false, time: false, tier: "keyed",
    label: "Serply · Google", badge: "API KEY", link: "https://serply.io",
    envVars: [{ envVar: "SERPLY_API_KEY", label: "Serply API Key" }],
  },
  {
    id: "serper", keyless: false, time: true, tier: "keyed",
    label: "Serper.dev · Google", labelEn: "Serper.dev · Google", badge: "API KEY", link: "https://serper.dev",
    envVars: [{ envVar: "SERPER_API_KEY", label: "Serper API Key" }],
  },
  {
    id: "google", keyless: false, time: true, tier: "keyed",
    label: "Google · 自定义搜索", labelEn: "Google · Custom Search", badge: "API KEY",
    link: "https://developers.google.com/custom-search/v1/overview",
    envVars: [{ envVar: "GOOGLE_CSE_API_KEY", label: "Google CSE API Key" }, { envVar: "GOOGLE_CSE_ID", label: "Google CSE ID (CX)" }],
  },
  {
    id: "metaso", keyless: false, time: false, explicitOnly: true, tier: "keyed",
    label: "Metaso · 秘塔搜索", labelEn: "Metaso · Search", badge: "API KEY", link: "https://metaso.cn/api",
    envVars: [{ envVar: "METASO_API_KEY", label: "Metaso API Key" }],
  },
  {
    id: "yandex", keyless: false, time: false, explicitOnly: true, tier: "keyed",
    label: "Yandex · 搜索 API", labelEn: "Yandex · Search API", badge: "API KEY", link: "https://aistudio.yandex.cloud",
    envVars: [{ envVar: "YANDEX_API_KEY", label: "Yandex API Key" }, { envVar: "YANDEX_FOLDER_ID", label: "Yandex Folder ID" }],
  },
  {
    id: "yuanbao", keyless: false, time: true, explicitOnly: true, tier: "keyed",
    label: "腾讯元宝 · 搜索", labelEn: "Tencent Yuanbao · Search", badge: "API KEY", link: "https://console.cloud.tencent.com/wsapi",
    envVars: [{ envVar: "TENCENTCLOUD_WSA_APIKEY", label: "Tencent Yuanbao WSA Key" }],
  },
  {
    id: "searchapi", keyless: false, time: true, explicitOnly: true, tier: "keyed",
    label: "SearchApi · Google", badge: "API KEY", link: "https://www.searchapi.io",
    envVars: [{ envVar: "SEARCHAPI_API_KEY", label: "SearchApi Key" }],
  },
  {
    id: "serpapi", keyless: false, time: true, explicitOnly: true, tier: "keyed",
    label: "SerpApi · Google", badge: "API KEY", link: "https://serpapi.com",
    envVars: [{ envVar: "SERPAPI_API_KEY", label: "SerpApi Key" }],
  },
  {
    id: "deepseek-official", keyless: false, time: false, tier: "keyed",
    label: "DeepSeek Official", badge: "API KEY", link: "https://platform.deepseek.com/api_keys",
    envVars: [{ envVar: "DEEPSEEK_API_KEY", label: "DeepSeek API Key" }],
  },
  {
    id: "deepseek-tools", keyless: false, time: true, tier: "keyed",
    label: "DeepSeek Tools API", badge: "API KEY", link: "https://api-docs.deepseek.com/zh-cn/guides/search",
    envVars: [{ envVar: "DEEPSEEK_API_KEY", label: "DeepSeek API Key" }, { envVar: "DEEPSEEK_TOOLS_API_KEY", label: "DeepSeek Tools API Key" }],
  },
  {
    id: "you", keyless: true, time: false, optionalKey: true, tier: "keyless",
    label: "You.com", badge: "FREE", link: "https://you.com/platform/api-keys",
    envVars: [{ envVar: "YDC_API_KEY", label: "You.com API Key" }],
  },
  {
    id: "doubao", keyless: false, time: true, tier: "keyed",
    label: "Doubao · 豆包搜索", labelEn: "Doubao · Search", badge: "API KEY", link: "https://console.volcengine.com/search-infinity/web-search",
    envVars: [{ envVar: "DOUBAO_SEARCH_API_KEY", label: "Doubao Search Key" }],
  },
  {
    id: "zhihu_global", keyless: false, time: true, tier: "keyed",
    label: "Zhihu · 知乎全网", labelEn: "Zhihu · Web search", badge: "API KEY", link: "https://developer.zhihu.com",
    envVars: [{ envVar: "ZHIHU_API_KEY", label: "Zhihu API Key" }],
  },
  {
    id: "zhihu_site", keyless: false, time: false, tier: "keyed",
    label: "Zhihu · 知乎站内", labelEn: "Zhihu · Site search", badge: "API KEY", link: "https://developer.zhihu.com",
    envVars: [{ envVar: "ZHIHU_API_KEY", label: "Zhihu API Key" }],
  },
  {
    id: "agy", keyless: true, time: false, setup: "cli", tier: "setup",
    label: "Antigravity · agy", badge: "CLI", link: "https://antigravity.google", note: "Requires local agy CLI",
    envVars: [],
  },
];

/** Canonical registry of every built-in engine (base + HTML SERP family). */
export const ENGINE_REGISTRY = [
  ...BASE_ENGINES,
  ...SERP_ENGINE_ENTRIES.map((entry) => ({ ...entry, envVars: [] })),
];

/** Lookup map of built-in engine metadata by id. */
export const ENGINE_BY_ID = Object.fromEntries(ENGINE_REGISTRY.map((entry) => [entry.id, entry]));

/** Unique credential / instance env var slots derived from ENGINE_REGISTRY. */
export const KEY_SLOTS = (() => {
  const seen = new Set();
  const slots = [];
  for (const engine of ENGINE_REGISTRY) {
    for (const slot of engine.envVars ?? []) {
      if (seen.has(slot.envVar)) continue;
      seen.add(slot.envVar);
      slots.push(slot);
    }
  }
  return slots;
})();

/** Every engine id, base engines first and the HTML SERP family last. */
export const ALL_ENGINES = ENGINE_REGISTRY.map((engine) => engine.id);

/**
 * Engines that run without any credential.
 *
 * The HTML SERP family (baidu-html, so360, sogou, wechat, toutiao) is keyless
 * too and is included, because it is genuinely one of the things a user with no
 * keys can search with. That is a capability statement, not a recommendation:
 * they scrape pages and trip bot walls, which is why the default chain keeps
 * them out.
 */
export const KEYLESS_ENGINES = [
  ...BASE_ENGINES.filter((engine) => engine.keyless).map((engine) => engine.id),
  ...SERP_ENGINE_IDS,
];

/** Engines that hard-fail when no credential is configured. */
export const KEY_REQUIRED_ENGINES = BASE_ENGINES.filter((engine) => !engine.keyless).map((engine) => engine.id);

/**
 * Keyless engines that also accept a credential. The settings page shows the
 * three-state key indicator from this: "configured" / "optional" / "missing"
 * was a hand-written list on the client (NO_KEY_ENGINES / OPTIONAL_KEY_ENGINES)
 * that had to be kept in sync with the server by hand.
 */
export const OPTIONAL_KEY_ENGINES = BASE_ENGINES.filter((engine) => engine.optionalKey === true).map((engine) => engine.id);

/**
 * Keyless engines that still need something installed or self-hosted: degoog
 * needs its own instance list, agy needs the Antigravity CLI. They are usable
 * without spending anything, but not without doing something first.
 */
export const SETUP_REQUIRED_ENGINES = BASE_ENGINES.filter((engine) => engine.setup !== undefined).map((engine) => engine.id);

/** Per-call billed model searches: never auto-routed, only explicit picks. */
export const EXPLICIT_ONLY_ENGINES = BASE_ENGINES.filter((engine) => engine.explicitOnly).map((engine) => engine.id);

/** Per-engine capability view, so other modules never re-derive it by hand. */
export const ENGINE_CAPABILITIES = BASE_ENGINES.map((engine) => ({
  id: engine.id,
  keyless: engine.keyless === true,
  setup: engine.setup,
}));

// Time-filter support. The order is deliberate (tavily before exa) and differs
// from the base order, so it stays explicit instead of being filtered from BASE.
export const TIME_ENGINES = [
  "tavily",
  "exa",
  "keenable",
  "firecrawl",
  "google",
  "parallel",
  "serper",
  "zhipu",
  "searxng",
  "degoog",
  "ddg",
  "ddg-lite",
  "yuanbao",
  "searchapi",
  "serpapi",
  "doubao",
  "deepseek-tools",
  "zhihu_global",
  ...SERP_TIME_ENGINES,
];

/**
 * 全局回退优先级的固定清单：全部引擎，一个不少。
 *
 * 这张清单不能增删成员——用户只能调顺序、开关某个引擎是否进入回退链。
 * 以前它只是「默认链」（31 个），HTML 家族和按次计费引擎不在里面，于是
 * 那 8 个引擎没有行可以挂 key，只好在设置页另开两个区块；现在它们也是
 * 普通行，那两个区块就不需要了。
 *
 * 默认开关状态由 DEFAULT_CHAIN_ENABLED 决定：按次计费引擎默认关，避免
 * 用户升级后第一次搜索就被计费。
 */
/** Default fallback chain order (the settings UI exposes it as a sort list). */
export const DEFAULT_FALLBACK_ORDER = [
  "exa",
  "tavily",
  "keenable",
  "firecrawl",
  "parallel",
  "zhipu",
  "perplexity",
  "serpbase",
  "serper",
  "serply",
  "google",
  "agy",
  "deepseek-tools",
  "deepseek-official",
  "you",
  "doubao",
  "bing",
  "anysearch",
  "ddg",
  "ddg-lite",
  "searxng",
  "degoog",
  "zhihu_global",
  "zhihu_site",
];

/**
 * 「全局回退优先级」列出的完整清单：全部引擎，顺序沿用默认链，链外的补在后面。
 *
 * 这张清单是固定的——成员不增不减，用户可以调顺序、用开关决定某个引擎是否
 * 进入回退链。之所以要全量，是因为 key 输入框挂在行上：链外引擎没有行，就
 * 只能另开「仅手动选择」「按次计费」两个区块，重复且割裂。
 *
 * 顺序：默认链 31 个原样在前（它们本来的相对优先级保留），然后是 HTML 家族
 * 和按次计费引擎。这样老用户升级后看到的顺序和他们的既有预期一致。
 */
export const FALLBACK_CATALOG = (() => {
  const tail = [
    ...SERP_ENGINE_IDS,
    ...BASE_ENGINES.filter((engine) => engine.explicitOnly).map((engine) => engine.id),
  ];
  const seen = new Set(DEFAULT_FALLBACK_ORDER);
  return [...DEFAULT_FALLBACK_ORDER, ...tail.filter((id) => !seen.has(id))];
})();

/**
 * 完整清单 = 内置全部 + 已安装的外部引擎。
 *
 * FALLBACK_CATALOG 是模块加载时算好的常量，而外部引擎是运行时发现的，
 * 所以它进不来。回退优先级列表必须用这个函数拼，否则装好的扩展引擎在
 * 设置页里没有行、没有开关，等于装了也用不上。
 *
 * 外部引擎排在末尾，按 id 排序保证顺序稳定（发现顺序可能变）。
 */
export const fallbackCatalogWith = (externalIds = []) => {
  const ids = [...new Set(externalIds)].filter((id) => !FALLBACK_CATALOG.includes(id)).sort();
  return ids.length === 0 ? FALLBACK_CATALOG.slice() : [...FALLBACK_CATALOG, ...ids];
};

/**
 * 外部引擎的开关默认是开的。
 *
 * 用户装一个扩展引擎，意图就是用它；如果默认关着，还得再找开关打开一次，
 * 这和「安装即生效」的直觉冲突。内置的按次计费与 HTML 家族仍然默认关。
 */
export const isExternalDefaultEnabled = (id, externalIds = []) => externalIds.includes(id);

/**
 * 默认就进回退链的引擎：默认链里的那 31 个。
 *
 * 按次计费引擎和 HTML 家族默认关闭——前者会在用户不知情时产生费用，后者是
 * 抓页面的降级方案，都应该是显式选择的结果。
 */
export const DEFAULT_CHAIN_ENABLED = [
  // 顺序沿用 DEFAULT_FALLBACK_ORDER，只保留默认白名单里的成员。
  "exa",
  "tavily",
  "keenable",
  "firecrawl",
  "parallel",
  "you",
  "bing",
  "anysearch",
  "ddg",
  "ddg-lite",
  "searxng",
];

// 首次安装的默认白名单：免 KEY + 选 KEY + 网页抓取里「装了就能用、不要钱」的引擎。
export const DEFAULT_ALLOWED_ENGINES = [
  "ddg",
  "ddg-lite",
  "bing",
  "anysearch",
  "searxng",
  "exa",
  "tavily",
  "keenable",
  "firecrawl",
  "parallel",
  "you",
  "baidu-html",
  "so360",
  "so360-baike",
  "so360-image",
  "so360-news",
  "sogou",
  "wechat",
  "toutiao",
];

// 语言分池的默认值；设置页与提示词预览共用。
export const DEFAULT_ZH_POOL = ["bing", "anysearch", "exa", "tavily"];
export const DEFAULT_EN_POOL = ["bing", "exa", "tavily"];

