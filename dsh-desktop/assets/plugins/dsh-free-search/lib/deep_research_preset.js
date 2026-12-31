// Native DSH agent preset (`deep-research`) wrapping the V2 visible deep research
// methodology. Filters `system-prompt/assemble` sections to an allowlist of DSH
// core/tool sections plus `free-search:*`, dropping third-party `plugin:*` /
// `mcp:*` / unrelated sections while keeping all `runtime-context` snapshots and
// tools intact (does not set `complete: true` or restrict tools).
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  PROMPT_BUILTIN_LANGS,
  effectivePromptText,
  normalizePromptPageIndex,
  normalizePromptPages,
  promptLanguageOf,
  promptPageCount,
  toolLanguageOf,
} from "./prompt_i18n.js";
import { resolveReportDir } from "./deep_research.js";
import { registerDeepResearchV2Tools } from "./deep_research_v2_tools.js";
import {
  DEEP_RESEARCH_DEFAULT_ROUNDS,
  DEEP_RESEARCH_METHODS,
  buildDeepResearchPromptSection,
  clampDeepResearchSubagents,
} from "./deep_research_prompt.js";

export { buildDeepResearchPromptSection };

export const name = "free-search-deep-research-preset";
export const inject = ["systemPrompt", "tools"];

export const DEEP_RESEARCH_PRESET_ID = "deep-research";
export const DEEP_RESEARCH_SECTION_NAME = "free-search:deep-research";
export const DEEP_RESEARCH_PRESET_ORDER = 15;

export const DEFAULT_METHODS = DEEP_RESEARCH_METHODS.en;

const PRESET_COPY = {
  zh: {
    name: "深度研究",
    description: "V2 可视化深度研究：标准模式 + 分阶段方法论 + 预设内证据账本（research_plan / research_record）与确定性引用审计（research_audit）。",
  },
  en: {
    name: "Deep Research",
    description: "V2 visible deep research: standard mode + staged methodology + preset-scoped evidence ledger (research_plan / research_record) and deterministic citation audit (research_audit).",
  },
  ru: {
    name: "Глубокое исследование",
    description: "V2 видимое глубокое исследование: стандартный режим + поэтапная методология + реестр доказательств (research_plan / research_record) и аудит цитат (research_audit).",
  },
};

function presetCopyFor(lang) {
  return PRESET_COPY[lang] ?? PRESET_COPY.en;
}

const DEEP_RESEARCH_KEEP_EXACT = new Set([
  "harness:identity",
  "deployment:persona-prefix",
  "deployment:persona-suffix",
  "context:file-reference",
  "time-context",
  "behavior:progress-updates",
  "ui:deliverable-file-references",
]);

const DEEP_RESEARCH_KEEP_PREFIXES = [
  "free-search:",
  "tool:",
  "plan:",
  "subagent:",
  "sandbox:",
  "approval:",
  "working-directory:",
  "app:",
  "harness:",
];

/** Allowlist check for `system-prompt/assemble` inside the `deep-research` preset. */
export function isAllowedDeepResearchSection(sectionName) {
  const name = String(sectionName ?? "").trim();
  if (!name) return false;
  if (DEEP_RESEARCH_KEEP_EXACT.has(name)) return true;
  return DEEP_RESEARCH_KEEP_PREFIXES.some((prefix) => name.startsWith(prefix));
}

export function buildDeepResearchPromptBuiltins({ methodsText, rounds = DEEP_RESEARCH_DEFAULT_ROUNDS, subagents } = {}) {
  const builtins = {};
  for (const lang of PROMPT_BUILTIN_LANGS) {
    builtins[lang] = buildDeepResearchPromptSection({ lang, methodsText, rounds, subagents });
  }
  return builtins;
}

export function resolveDeepResearchPromptPage({ config = {}, methodsText, rounds = DEEP_RESEARCH_DEFAULT_ROUNDS, subagents } = {}) {
  const pages = normalizePromptPages(config?.deepResearchPromptPages);
  const index = normalizePromptPageIndex(config?.deepResearchPromptIndex, promptPageCount(pages));
  const builtins = buildDeepResearchPromptBuiltins({ methodsText, rounds, subagents });
  const text = effectivePromptText({ builtins, pages, index });
  return { pages, index, text };
}

/**
 * Cordis entry point when mounted inside a DSH agent preset.
 * Keeps DSH core/tool sections, all `free-search:*` sections, all runtime-context
 * snapshots, and all tools; filters out unrelated third-party plugin/MCP sections
 * via the scoped `system-prompt/assemble` waterfall (without `complete: true`).
 */
export function apply(ctx, config = {}) {
  const hasExplicitText = typeof config?.promptText === "string";
  const text = hasExplicitText
    ? config.promptText.trim()
    : buildDeepResearchPromptSection({
        lang: config?.lang ?? "en",
        methodsText: config?.methodsText,
        rounds: config?.rounds,
        subagents: config?.subagents,
      });
  ctx.effect(
    () => {
      const disposePrompt = text
        ? ctx.systemPrompt.section({
            name: DEEP_RESEARCH_SECTION_NAME,
            order: 50,
            interpolate: false,
            text,
          })
        : null;
      const disposeFilter = typeof ctx.on === "function"
        ? ctx.on("system-prompt/assemble", async (assembly, _context, next) => {
            const result = await next();
            if (!Array.isArray(result?.sections)) return result;
            return {
              ...result,
              sections: result.sections.filter((section) => isAllowedDeepResearchSection(section?.name)),
            };
          })
        : null;
      const disposeTools = registerDeepResearchV2Tools(ctx, {
        reportDir: config?.reportDir,
        logger: ctx.logger,
      });
      return () => {
        if (typeof disposeTools === "function") disposeTools();
        if (typeof disposeFilter === "function") disposeFilter();
        if (typeof disposePrompt === "function") disposePrompt();
      };
    },
    "free-search: deep-research preset prompt, section filter & v2 tools",
  );
}

/** Read `methods.md` from the first installed research provider that ships one. */
export function loadMethodsText(providers = []) {
  for (const provider of Array.isArray(providers) ? providers : []) {
    const dir = provider?.packageDir;
    if (typeof dir !== "string" || dir.trim() === "") continue;
    const filePath = path.join(dir, "methods.md");
    try {
      const text = fs.readFileSync(filePath, "utf8").trim();
      if (text !== "") return text;
    } catch {}
  }
  return DEFAULT_METHODS;
}

function isJsExprNode(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof value.__jsExpr === "string"
  );
}

function cloneValuePreservingJsExpr(value, baseUrlOverride) {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValuePreservingJsExpr(item, baseUrlOverride));
  }
  if (value === null || typeof value !== "object") return value;
  if (isJsExprNode(value)) {
    const expr =
      typeof baseUrlOverride === "string" && baseUrlOverride !== ""
        ? value.__jsExpr.replaceAll("createRequire(baseUrl)", `createRequire(${JSON.stringify(baseUrlOverride)})`)
        : value.__jsExpr;
    return { ...value, __jsExpr: expr };
  }
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    out[key] = cloneValuePreservingJsExpr(entry, baseUrlOverride);
  }
  return out;
}

export function findStandardPlugins(ctx) {
  const entries = typeof ctx?.loader?.entries === "function" ? ctx.loader.entries() : null;
  if (!entries) return null;
  for (const entry of entries) {
    const opts = entry?.options;
    if (opts?.name !== "@deepseek-ai/dsh-agent-preset") continue;
    if (opts?.config?.id !== "standard") continue;
    const plugins = opts?.config?.plugins;
    if (!Array.isArray(plugins)) continue;
    const baseUrl = entry?.parent?.tree?.ctx?.baseUrl;
    const baseUrlOverride = typeof baseUrl === "string" && baseUrl.trim() !== "" ? baseUrl : "";
    return cloneValuePreservingJsExpr(plugins, baseUrlOverride);
  }
  return null;
}

export function buildFallbackPlugins() {
  return [
    {
      id: "persona",
      name: "@deepseek-ai/dsh-persona",
      config: { prefix: "You are a coding agent powered by the {{model}} model." },
    },
    { id: "time-context", name: "@deepseek-ai/dsh-time-context" },
    {
      id: "tool-bash",
      name: "@deepseek-ai/dsh-tool-bash",
      disabled: { __jsExpr: "process.platform === 'win32'" },
    },
    {
      id: "tool-pwsh",
      name: "@deepseek-ai/dsh-tool-pwsh",
      disabled: { __jsExpr: "process.platform !== 'win32'" },
    },
    { id: "tool-fs", name: "@deepseek-ai/dsh-tool-fs" },
    {
      id: "tool-fs-search",
      name: "@deepseek-ai/dsh-tool-fs-search",
      config: { sampleOverCapGlobResults: false },
    },
    { id: "tool-jobs", name: "@deepseek-ai/dsh-tool-jobs" },
    { id: "tool-schedule", name: "@deepseek-ai/dsh-tool-schedule" },
    {
      id: "compaction",
      name: "cordis:group",
      group: true,
      isolate: { compaction: true, toolResultPruner: true },
      config: [
        { id: "compaction-basic", name: "@deepseek-ai/dsh-compaction-basic" },
        { id: "command-compact", name: "@deepseek-ai/dsh-command-compact" },
        {
          id: "tool-result-pruner",
          name: "@deepseek-ai/dsh-compaction-tool-result-pruner",
          config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 },
        },
      ],
    },
    {
      id: "delegation",
      name: "cordis:group",
      group: true,
      isolate: { workflowEngine: true },
      config: [
        {
          id: "tool-subagent-control",
          name: "@deepseek-ai/dsh-tool-subagent-control",
          config: { interrupt: false },
        },
        {
          id: "tool-subagent",
          name: "@deepseek-ai/dsh-tool-subagent",
          config: { provider: "spawn", toolName: "subagent", modelSelection: true, modelDiscovery: true },
        },
        {
          id: "tool-subagent-fork",
          name: "@deepseek-ai/dsh-tool-subagent",
          config: { provider: "fork", toolName: "subagent_fork" },
        },
        { id: "workflow-ptc", name: "@deepseek-ai/dsh-workflow-ptc", config: { provider: "spawn" } },
        { id: "tool-workflow", name: "@deepseek-ai/dsh-tool-workflow" },
      ],
    },
    { id: "tool-ask-user", name: "@deepseek-ai/dsh-tool-ask-user" },
    { id: "tool-todo", name: "@deepseek-ai/dsh-tool-todo", config: { allowParallelInProgress: true } },
    {
      id: "tool-web",
      name: "@deepseek-ai/dsh-tool-web",
      config: { fetch: true, searchTimeoutMs: 60000 },
    },
    { id: "present", name: "@deepseek-ai/dsh-tool-present" },
    { id: "tool-document", name: "@deepseek-ai/dsh-tool-document" },
  ];
}

function defaultModulePath() {
  return fileURLToPath(import.meta.url).split("\\").join("/");
}

export function buildDeepResearchPresetDefinition({
  ctx,
  providers = [],
  config = {},
  modulePath = defaultModulePath(),
} = {}) {
  const uiLang = toolLanguageOf(config);
  const promptLang = promptLanguageOf(config);
  const copy = presetCopyFor(uiLang);
  const methodsText = loadMethodsText(providers);
  const subagents = clampDeepResearchSubagents(config?.deepResearchSubagents);
  const reportDir = resolveReportDir(config);
  const rounds = DEEP_RESEARCH_DEFAULT_ROUNDS;
  const { index: promptIndex, text: promptText } = resolveDeepResearchPromptPage({
    config,
    methodsText,
    rounds,
    subagents,
  });
  const basePlugins = findStandardPlugins(ctx) ?? buildFallbackPlugins();
  const normalizedModulePath = String(modulePath).split("\\").join("/");
  return {
    id: DEEP_RESEARCH_PRESET_ID,
    name: copy.name,
    description: copy.description,
    order: DEEP_RESEARCH_PRESET_ORDER,
    plugins: [
      ...basePlugins,
      {
        id: "free-search-deep-research",
        name: normalizedModulePath,
        config: {
          lang: promptLang,
          methodsText,
          rounds,
          subagents,
          reportDir,
          promptIndex,
          promptText,
        },
      },
    ],
  };
}

/**
 * Dynamically register the `deep-research` DSH preset while at least one
 * research extension is installed. Uses a serialized promise queue so rapid
 * refresh() calls never race into duplicate-id errors.
 */
export function registerDeepResearchPreset(
  ctx,
  { getProviders = () => [], getConfig = () => ({}), ns, logger, modulePath } = {},
) {
  let refresh = () => {};

  ctx.inject(["agentPresets"], (pctx) => {
    let dispose = null;
    let appliedKey = "";
    let disposed = false;
    let chain = Promise.resolve();

    const sync = async () => {
      if (disposed) return;
      const providers = getProviders() ?? [];
      const config = getConfig() ?? {};
      const active = providers.length > 0;
      const uiLang = toolLanguageOf(config);
      const promptLang = promptLanguageOf(config);
      const subagents = clampDeepResearchSubagents(config?.deepResearchSubagents);
      const reportDir = resolveReportDir(config);
      const methodsText = active ? loadMethodsText(providers) : "";
      const resolvedPrompt = active
        ? resolveDeepResearchPromptPage({ config, methodsText, rounds: DEEP_RESEARCH_DEFAULT_ROUNDS, subagents })
        : { index: 0, text: "" };
      const methodsHash = active ? createHash("sha256").update(methodsText).digest("hex").slice(0, 12) : "";
      const promptHash = active ? createHash("sha256").update(resolvedPrompt.text).digest("hex").slice(0, 12) : "";
      const key = active ? `1|${uiLang}|${promptLang}|${subagents}|${reportDir}|${methodsHash}|${resolvedPrompt.index}|${promptHash}` : "0";
      if (key === appliedKey) return;

      const prevDispose = dispose;
      dispose = null;
      appliedKey = "";
      if (typeof prevDispose === "function") {
        try {
          await prevDispose();
        } catch (error) {
          logger?.warn?.(`free-search: failed to unregister deep-research preset — ${String(error?.message ?? error)}`);
        }
      }
      if (disposed || !active) {
        appliedKey = active ? "" : "0";
        return;
      }

      const definition = buildDeepResearchPresetDefinition({
        ctx: pctx,
        providers,
        config,
        ...(modulePath ? { modulePath } : {}),
      });
      try {
        const unregister = await pctx.agentPresets.register(definition);
        if (disposed) {
          if (typeof unregister === "function") await unregister();
          return;
        }
        dispose = unregister;
        appliedKey = key;
      } catch (error) {
        logger?.warn?.(`free-search: failed to register deep-research preset — ${String(error?.message ?? error)}`);
      }
    };

    const schedule = () => {
      chain = chain.then(sync, sync);
      return chain;
    };

    refresh = () => {
      void schedule();
    };

    pctx.effect(() => {
      void schedule();
      return async () => {
        disposed = true;
        refresh = () => {};
        await chain.catch(() => {});
        const prevDispose = dispose;
        dispose = null;
        appliedKey = "";
        if (typeof prevDispose === "function") {
          try {
            await prevDispose();
          } catch {}
        }
      };
    }, "free-search: deep-research preset");

    pctx.on?.("settings/document-updated", (changed) => {
      if (ns !== undefined && String(changed) !== ns) return;
      void schedule();
    });
  });

  return { refresh: () => refresh() };
}
