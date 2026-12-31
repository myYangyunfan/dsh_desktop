// Shared built-in prompt builder used by both the server (actual injection)
// and the settings client (live preview). Keeping one pure implementation here
// guarantees the preview shows exactly what will be injected: engine selection,
// pools, toolbox/extra_search, parallel_fetch availability and prompt copy all
// come from the same code and shared constants.
import {
  ALL_ENGINES,
  EXPLICIT_ONLY_ENGINES,
  DEFAULT_CHAIN_ENABLED,
  DEFAULT_ALLOWED_ENGINES,
  fallbackCatalogWith,
} from "./engine_meta.js";
import {
  PROMPT_BUILTIN_LANGS,
  toolLanguageOf,
  systemCopy,
  effectivePromptText,
} from "./prompt_i18n.js";
import { EXTRA_SEARCH, TOOLBOX_TOOLS, toolboxModes } from "./toolbox_meta.js";

// #102：内置生成页（页 0）。工具的固定顺序，提示词与设置页都用它。
export const TOOL_IDS = [
  "free_search_test",
  "platform_search",
  "video_search",
  "weather",
  "file_search",
  "advanced_search",
  "multi_search",
  "image_search",
  "research",
  "cache_search",
  "domain_search",
  "scholar_fulltext",
  "scholar_citations",
  "parallel_fetch",
];

const normalizeDisabledTools = (value) => {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((id) => String(id ?? "").trim()).filter(Boolean))];
};

const normalizePoolPolicy = (value) => {
  const id = String(value ?? "").trim().toLowerCase();
  return ["off", "auto", "multi"].includes(id) ? id : "off";
};

/**
 * Pure config helpers mirroring the server's engine/pool normalization.
 * `context.externalIds` / `context.externalExplicitOnly` describe installed
 * extension engines; `context.defaultProvider` is the resolved auto default.
 */
function createContext(context = {}) {
  const externalIds = [...new Set(Array.isArray(context.externalIds) ? context.externalIds : [])]
    .filter((id) => typeof id === "string" && id);
  const externalExplicit = new Set(
    Array.isArray(context.externalExplicitOnly) ? context.externalExplicitOnly : [],
  );
  const externalSet = new Set(externalIds);
  const isKnown = (id) => typeof id === "string" && (ALL_ENGINES.includes(id) || externalSet.has(id));
  const isExplicitOnly = (id) => EXPLICIT_ONLY_ENGINES.includes(id) || externalExplicit.has(id);
  const normalizeDisabledEngines = (value) =>
    Array.isArray(value) ? [...new Set(value.filter(isKnown))] : [];
  const normalizeAllowedEngines = (value) =>
    Array.isArray(value) ? [...new Set(value.filter(isKnown))] : [];
  const effectiveAllowedEngines = (config) => {
    const raw = config?.allowedEngines;
    const allowed = normalizeAllowedEngines(raw);
    if (allowed.length > 0) return allowed;
    const disabled = new Set(normalizeDisabledEngines(config?.disabledEngines));
    if (disabled.size > 0) return ALL_ENGINES.filter((engine) => !disabled.has(engine));
    if (Array.isArray(raw) && raw.length > 0) return ALL_ENGINES;
    const seeded = DEFAULT_ALLOWED_ENGINES.filter(isKnown);
    return seeded.length > 0 ? seeded : ALL_ENGINES;
  };
  const effectiveDisabledEngines = (config) => {
    const allowed = new Set(effectiveAllowedEngines(config));
    return ALL_ENGINES.filter((engine) => !allowed.has(engine));
  };
  const normalizeFallbackOrder = (value) => {
    const configured = Array.isArray(value) ? value.filter(isKnown) : [];
    const unique = [...new Set(configured)];
    const catalog = fallbackCatalogWith(externalIds);
    if (unique.length === 0) return catalog;
    const seen = new Set(unique);
    return [...unique, ...catalog.filter((id) => !seen.has(id))];
  };
  const normalizeChainEnabled = (value) => {
    const defaultExternal = externalIds.filter((id) => !externalExplicit.has(id));
    if (!Array.isArray(value) || value.length === 0) return [...DEFAULT_CHAIN_ENABLED, ...defaultExternal];
    const unique = [...new Set(value.filter(isKnown))];
    for (const id of defaultExternal) if (!unique.includes(id)) unique.push(id);
    return unique;
  };
  const hasCustomFallbackOrder = (value) => {
    if (!Array.isArray(value) || value.length === 0) return false;
    const normalized = normalizeFallbackOrder(value);
    const baseline = fallbackCatalogWith(externalIds);
    return normalized.some((engine, index) => engine !== baseline[index]);
  };
  const enabledEngines = (disabledEngines, fallbackOrder, allowedEngines, chainEnabled) => {
    const disabled = new Set(normalizeDisabledEngines(disabledEngines));
    const allowed = normalizeAllowedEngines(allowedEngines);
    const order = normalizeFallbackOrder(fallbackOrder);
    const onChain = new Set(normalizeChainEnabled(chainEnabled));
    return order.filter(
      (engine) => onChain.has(engine) && !disabled.has(engine) && (allowed.length === 0 || allowed.includes(engine)),
    );
  };
  const normalizeLanguagePool = (value, fallback, poolPolicy) => {
    const allowBilled = normalizePoolPolicy(poolPolicy) !== "off";
    const configured = [
      ...new Set(
        (Array.isArray(value) ? value : []).filter(
          (engine) => isKnown(engine) && (allowBilled || !isExplicitOnly(engine)),
        ),
      ),
    ];
    return configured.length > 0 ? configured : [...fallback];
  };
  return {
    externalIds,
    externalExplicit,
    isKnown,
    isExplicitOnly,
    normalizeDisabledEngines,
    normalizeAllowedEngines,
    effectiveAllowedEngines,
    effectiveDisabledEngines,
    normalizeFallbackOrder,
    normalizeChainEnabled,
    hasCustomFallbackOrder,
    enabledEngines,
    normalizeLanguagePool,
    defaultProvider: String(context.defaultProvider || "bing").trim().toLowerCase() || "bing",
  };
}

function buildBlocksWithContext(cfg, lang, ctx) {
  const copy = systemCopy(lang);
  const disabled = ctx.effectiveDisabledEngines(cfg);
  const enabledAll = ctx.enabledEngines(disabled, cfg.fallbackOrder, cfg.allowedEngines, cfg.chainEnabled);
  const enabled = enabledAll.filter((engine) => !ctx.isExplicitOnly(engine));
  const explicitOnlyEnabled = enabledAll.filter((engine) => ctx.isExplicitOnly(engine));
  const poolPolicy = normalizePoolPolicy(cfg.poolPolicy);

  // Keep the system prompt independent of the selected mode/provider so switching engines never breaks prefix caches.
  const state = [copy.enabledEngines({ engines: enabled.join(", ") || "none" })];
  // #152：开了放行策略后，这些引擎不再「只在显式选择时」运行，旧句子必须收回。
  if (explicitOnlyEnabled.length > 0 && poolPolicy === "off") {
    state.push(copy.explicitOnly({ engines: explicitOnlyEnabled.join(", ") }));
  } else if (explicitOnlyEnabled.length > 0) {
    state.push(copy.explicitOnlyAllowed({ engines: explicitOnlyEnabled.join(", "), scope: poolPolicy }));
  }
  if (enabled.some((engine) => engine === "bing" || engine === "ddg" || engine === "ddg-lite")) {
    state.push(copy.safeSearch({ value: cfg.safeSearch ?? "off" }));
  }
  if (enabled.includes("bing")) {
    const market = String(cfg.bingMarket ?? "").trim();
    state.push(copy.bingMarket({ market }));
  }

  // 每个工具一句话，只列还开着的。parallel_fetch 仅在 ask 模式且 Parallel 可用时存在。
  const offTools = normalizeDisabledTools(cfg.disabledTools);
  const parallelAskAvailable =
    (cfg.parallelFetch ?? "ask") === "ask" &&
    ctx.effectiveAllowedEngines(cfg).includes("parallel") &&
    cfg.engineAccessPolicy?.parallel !== "authOnly";
  const boxed = cfg.toolbox === true;
  const toolIds = TOOL_IDS.filter((id) => {
    if (offTools.includes(id)) return false;
    if (id === "parallel_fetch") return parallelAskAvailable;
    if (boxed && TOOLBOX_TOOLS.includes(id)) return false;
    return true;
  });
  const tools = toolIds.map((id) => `- ${id} ${copy.toolLines[id]}`);
  if (boxed && toolboxModes(offTools).length > 0) tools.push(`- ${EXTRA_SEARCH} ${copy.toolLines[EXTRA_SEARCH]}`);
  const searchVsFetch = boxed && toolboxModes(offTools).includes("research")
    ? copy.searchVsFetch
      .replace("call research ", "call extra_search mode research ")
      .replace("调用 research", "调用 extra_search 的 research 模式")
    : copy.searchVsFetch;

  const constraints = [copy.safety, cfg.slashCommands === false ? copy.engineControlSettings : copy.engineControl, searchVsFetch];

  return {
    state: state.join("\n"),
    tools: tools.join("\n"),
    constraints: constraints.join("\n"),
    display: copy.display,
  };
}

export function buildBlocksForLang(cfg, lang, context = {}) {
  return buildBlocksWithContext(cfg, lang, createContext(context));
}

// 每段一份内置，语言来自 PROMPT_BUILTIN_LANGS。都不入盘，跟插件更新走。
export function buildBuiltinPromptBlocks(cfg, context = {}) {
  const ctx = createContext(context);
  const built = {};
  for (const lang of PROMPT_BUILTIN_LANGS) built[lang] = buildBlocksWithContext(cfg, lang, ctx);
  const pick = (segment) => Object.fromEntries(PROMPT_BUILTIN_LANGS.map((lang) => [lang, built[lang][segment]]));
  return {
    state: pick("state"),
    tools: pick("tools"),
    constraints: pick("constraints"),
    display: pick("display"),
  };
}

// #102：三段拼起来就是注入给模型的提示词。空字符串表示整段不注入。
export function composeInjectedPrompt(cfg, context = {}) {
  const blocks = buildBuiltinPromptBlocks(cfg, context);
  const toolsLang = toolLanguageOf(cfg);
  return [
    effectivePromptText({ builtins: blocks.state, pages: cfg.promptStatePages, index: cfg.promptStateIndex }),
    blocks.tools[toolsLang],
    effectivePromptText({ builtins: blocks.constraints, pages: cfg.promptConstraintsPages, index: cfg.promptConstraintsIndex }),
    effectivePromptText({ builtins: blocks.display, pages: cfg.promptDisplayPages, index: cfg.promptDisplayIndex }),
  ]
    .filter(Boolean)
    .join("\n\n");
}
