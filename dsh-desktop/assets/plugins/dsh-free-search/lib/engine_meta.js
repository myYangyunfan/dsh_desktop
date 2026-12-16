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
import { SERP_ENGINE_IDS, SERP_TIME_ENGINES } from "./serp_engines.js";

// Base order is the order the settings page and prompts have always used.
const BASE_ENGINES = [
  { id: "ddg", keyless: true, time: true },
  { id: "ddg-lite", keyless: true, time: true },
  { id: "bing", keyless: true, time: false },
  { id: "searxng", keyless: true, time: true, optionalKey: true },
  { id: "degoog", keyless: true, time: true, optionalKey: true, setup: "instance" },
  { id: "anysearch", keyless: true, time: false, optionalKey: true },
  { id: "exa", keyless: true, time: true, optionalKey: true },
  { id: "tavily", keyless: true, time: true, optionalKey: true },
  { id: "keenable", keyless: true, time: true, optionalKey: true },
  { id: "firecrawl", keyless: true, time: true, optionalKey: true },
  { id: "parallel", keyless: true, time: true, optionalKey: true },
  { id: "zhipu", keyless: false, time: true },
  { id: "perplexity", keyless: false, time: false },
  { id: "serpbase", keyless: false, time: false },
  { id: "serply", keyless: false, time: false },
  { id: "serper", keyless: false, time: true },
  { id: "google", keyless: false, time: true },
  { id: "metaso", keyless: false, time: false, explicitOnly: true },
  { id: "yandex", keyless: false, time: false, explicitOnly: true },
  { id: "yuanbao", keyless: false, time: true, explicitOnly: true },
  { id: "specstream", keyless: false, time: false, explicitOnly: true },
  { id: "tapline", keyless: false, time: true, explicitOnly: true },
  { id: "searchapi", keyless: false, time: true, explicitOnly: true },
  { id: "serpapi", keyless: false, time: true, explicitOnly: true },
  { id: "deepseek-official", keyless: false, time: false },
  { id: "deepseek-tools", keyless: false, time: true },
  { id: "you", keyless: true, time: false, optionalKey: true },
  { id: "doubao", keyless: false, time: true },
  { id: "zhihu_global", keyless: false, time: true },
  { id: "zhihu_site", keyless: false, time: false },
  { id: "agy", keyless: true, time: false, setup: "cli" },
  { id: "openai", keyless: false, time: false, explicitOnly: true },
  { id: "gemini", keyless: false, time: false, explicitOnly: true },
  { id: "claude", keyless: false, time: false, explicitOnly: true },
];

/** Every engine id, base engines first and the HTML SERP family last. */
export const ALL_ENGINES = [...BASE_ENGINES.map((engine) => engine.id), ...SERP_ENGINE_IDS];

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
  "tapline",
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

