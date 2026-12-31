// domain_search 工具：垂直领域源直查（版本/包、学术、安全），对标 free-search-mcp 的领域引擎层（移植方案 P3-1/2/3）。
// 全部免 key 公开 JSON API；httpsJson / htmlToText 取自 fetch_upstream.js（与 #63 fetch 链同源，不依赖 research.js）。
// ponytail: 一个工具 + 引擎注册表，而非每源一工具；引擎的 claims 式自判先不做——agent 从 description 里挑引擎。


import { defineTool } from "@deepseek-ai/dsh-tools";
import { stripLoneSurrogates } from "./safe_text.js";
import { promptLanguageOf, toolDescription, toolParam, localizedEffect } from "./prompt_i18n.js";
import { ENGINES } from "./domain_engines.js";
import { scholarTag } from "./scholar_meta.js";
import { SCHOLAR_ALL_SOURCES, SCHOLAR_SORTS } from "./scholar_search.js";
import { scoped as activityScoped } from "./activity.js";

export { ENGINES };


export function registerDomainSearchTool(ctx, { wrapUntrustedBlock, getConfig = () => ({}), ns, isToolDisabled = () => false, resolveCredential = null, registerTool = (sctx, definition) => sctx.tools.register(definition) } = {}) {
  ctx.inject(["tools"], (sctx) => {
    localizedEffect(sctx, {
      label: "free-search: domain search tool",
      ns,
      getLang: () => promptLanguageOf(getConfig()),
      getEnabled: () => !isToolDisabled("domain_search"),
      getStateKey: () => (getConfig().toolbox === true ? "tb:1" : "tb:0"),
      register: (lang) => {
      const dispose = registerTool(sctx,
        defineTool({
          name: "domain_search",
          description: toolDescription(lang, "domain_search"),
          parameters: {
            engine: { type: "string", description: toolParam(lang, "domain_search", "engine", { ids: Object.keys(ENGINES).join(", ") }) },
            query: { type: "string", description: toolParam(lang, "domain_search", "query") },
            // The next five parameters only affect engine=scholar; other engines
            // ignore them, so the tool keeps one schema instead of two tools.
            sources: { type: "array", items: { type: "string", enum: [...SCHOLAR_ALL_SOURCES] }, description: toolParam(lang, "domain_search", "sources", { ids: SCHOLAR_ALL_SOURCES.join(", ") }) },
            sort: { type: "string", enum: [...SCHOLAR_SORTS], description: toolParam(lang, "domain_search", "sort", { ids: SCHOLAR_SORTS.join(", ") }) },
            yearFrom: { type: "number", description: toolParam(lang, "domain_search", "yearFrom") },
            yearTo: { type: "number", description: toolParam(lang, "domain_search", "yearTo") },
            maxResults: { type: "number", description: toolParam(lang, "domain_search", "maxResults") },
          },
          output: {
            schema: {
              type: "object",
              additionalProperties: false,
              properties: {
                engine: { type: "string" },
                query: { type: "string" },
                sources: { type: "array", items: { type: "object", additionalProperties: false, properties: {
                  url: { type: "string" },
                  title: { type: "string" },
                  snippet: { type: "string" },
                  publishedAt: { type: "string" },
                  // Scholar metadata: optional - only the academic sources
                  // fill these, and old four-field results stay valid.
                  authors: { type: "array", items: { type: "string" } },
                  venue: { type: "string" },
                  doi: { type: "string" },
                  citations: { type: "number" },
                  oaUrl: { type: "string" },
                  pdfUrl: { type: "string" },
                  fullTextUrl: { type: "string" },
                  seenIn: { type: "array", items: { type: "string" } },
                } } },
                error: { type: "string" },
                coverage: { type: "object", additionalProperties: false, properties: {
                  queried: { type: "array", items: { type: "string" } },
                  failed: { type: "array", items: { type: "object", additionalProperties: false, properties: {
                    source: { type: "string" }, error: { type: "string" },
                  } } },
                  skipped: { type: "array", items: { type: "object", additionalProperties: false, properties: {
                    source: { type: "string" }, reason: { type: "string" }, remainingMs: { type: "number" },
                  } } },
                  cached: { type: "boolean" },
                } },
              },
            },
            render(_args, value) {
              if (value.error) {
                const message = stripLoneSurrogates(String(value.error));
                return [{ type: "text", text: `domain_search (${value.engine}) failed: ${message}` }];
              }
              const lines = value.sources.map((s, i) => `- [${i + 1}] ${s.title} — ${s.url}${s.publishedAt ? ` _(${s.publishedAt})_` : ""}${scholarTag(s)}${s.snippet ? `\n      ${s.snippet}` : ""}`);
              const coverage = value.coverage
                ? `\ncoverage: ${value.coverage.queried?.join(", ") || "none"}${value.coverage.failed?.length ? ` · failed: ${value.coverage.failed.map((entry) => `${entry.source} (${entry.error})`).join("; ")}` : ""}${value.coverage.skipped?.length ? ` · skipped: ${value.coverage.skipped.map((entry) => `${entry.source} (${entry.reason})`).join("; ")}` : ""}${value.coverage.cached ? " · cached" : ""}`
                : "";
              return [{ type: "text", text: wrapUntrustedBlock(`domain_search ${value.engine} — ${value.query}:\n${lines.join("\n") || "No results."}${coverage}`) }];
            },
          },
          async execute(args) {
            // domain_search 直接调引擎的 run()，不经 provider.search —— 不包一层的话
            // 面板里看不到这次搜索（引擎、耗时、来源全缺）。
            return activityScoped({ query: args.query, engine: args.engine, mode: "domain" }, async () => {
              const engine = ENGINES[args.engine];
              if (!engine) return { engine: args.engine, query: args.query, sources: [], error: `unknown engine; valid: ${Object.keys(ENGINES).join(", ")}` };
              try {
                // #208: optional credentials are resolved per request; an empty
                // value keeps the source anonymous.
                const apiKey = resolveCredential === null ? "" : String((await resolveCredential(args.engine)) ?? "");
                const options = {};
                options.githubPrefix = String(getConfig()?.githubPrefix ?? "").trim();
                if (apiKey !== "") options.apiKey = apiKey;
                if (resolveCredential !== null) options.credential = resolveCredential;
                for (const key of ["sources", "sort", "yearFrom", "yearTo", "maxResults"]) {
                  if (args[key] !== undefined && args[key] !== null) options[key] = args[key];
                }
                const detail = typeof engine.runDetailed === "function"
                  ? await engine.runDetailed(args.query, options)
                  : null;
                if (detail !== null) {
                  return { engine: args.engine, query: args.query, sources: detail.sources, coverage: detail.coverage };
                }
                const sources = await engine.run(args.query, options);
                return { engine: args.engine, query: args.query, sources };
              } catch (e) {
                return { engine: args.engine, query: args.query, sources: [], error: e.message };
              }
            });
          },
        })
      );
      return () => dispose();
    } });
  });
}
