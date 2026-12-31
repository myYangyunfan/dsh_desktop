// scholar_citations tool: references and citing papers for one DOI.
import { defineTool } from "@deepseek-ai/dsh-tools";
import { stripLoneSurrogates } from "./safe_text.js";
import { promptLanguageOf, toolDescription, toolParam, localizedEffect } from "./prompt_i18n.js";
import { runScholarCitations } from "./scholar_citations.js";

function citationLines(rows) {
  return rows.map((row, index) => {
    const year = row.year ? ` (${row.year})` : "";
    const cited = Number.isFinite(row.citations) ? ` [cited ${row.citations}]` : "";
    const doi = row.doi ? ` doi:${row.doi}` : "";
    return `- [${index + 1}] ${row.title}${year}${cited}${doi} — ${row.url}`;
  }).join("\n");
}

export function registerScholarCitationsTool(ctx, { wrapUntrustedBlock, getConfig = () => ({}), ns, isToolDisabled = () => false, resolveS2Key = null, registerTool = (sctx, definition) => sctx.tools.register(definition) } = {}) {
  ctx.inject(["tools"], (sctx) => {
    localizedEffect(sctx, {
      label: "free-search: scholar citations tool",
      ns,
      getLang: () => promptLanguageOf(getConfig()),
      getEnabled: () => !isToolDisabled("scholar_citations"),
      getStateKey: () => (getConfig().toolbox === true ? "tb:1" : "tb:0"),
      register: (lang) => {
        const dispose = registerTool(sctx,
          defineTool({
            name: "scholar_citations",
            description: toolDescription(lang, "scholar_citations"),
            parameters: {
              doi: { type: "string", description: toolParam(lang, "scholar_citations", "doi") },
              query: { type: "string", description: toolParam(lang, "scholar_citations", "query") },
              direction: { type: "string", enum: ["references", "citations", "both"], description: toolParam(lang, "scholar_citations", "direction") },
              limit: { type: "number", description: toolParam(lang, "scholar_citations", "limit") },
            },
            output: {
              schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                  paper: { type: "object", additionalProperties: false, properties: {
                    title: { type: "string" }, doi: { type: "string" }, url: { type: "string" }, citations: { type: "number" },
                  } },
                  references: { type: "array", items: { type: "object", additionalProperties: false, properties: {
                    title: { type: "string" }, doi: { type: "string" }, year: { type: "string" }, citations: { type: "number" },
                    authors: { type: "array", items: { type: "string" } }, url: { type: "string" },
                  } } },
                  citations: { type: "array", items: { type: "object", additionalProperties: false, properties: {
                    title: { type: "string" }, doi: { type: "string" }, year: { type: "string" }, citations: { type: "number" },
                    authors: { type: "array", items: { type: "string" } }, url: { type: "string" },
                  } } },
                  source: { type: "string" },
                  note: { type: "string" },
                  error: { type: "string" },
                },
              },
              render(_args, value) {
                if (value.error) return [{ type: "text", text: `scholar_citations failed: ${stripLoneSurrogates(String(value.error))}` }];
                const head = value.paper?.title || value.paper?.doi || "scholar_citations";
                const parts = [`${head}\nDOI: ${value.paper?.doi ?? ""}`];
                if (value.paper?.citations !== undefined) parts.push(`citations: ${value.paper.citations}`);
                if (value.references?.length) parts.push(`\nReferences:\n${citationLines(value.references)}`);
                if (value.citations?.length) parts.push(`\nCited by:\n${citationLines(value.citations)}`);
                if (value.note) parts.push(`\nnote: ${value.note}`);
                return [{ type: "text", text: wrapUntrustedBlock(parts.join("\n")) }];
              },
            },
            async execute(args) {
              try {
                let s2ApiKey = "";
                if (typeof resolveS2Key === "function") {
                  try {
                    s2ApiKey = String((await resolveS2Key()) ?? "");
                  } catch {
                    s2ApiKey = "";
                  }
                }
                return await runScholarCitations(args ?? {}, { s2ApiKey });
              } catch (error) {
                return { error: error?.message ?? String(error) };
              }
            },
          })
        );
        return () => dispose();
      },
    });
  });
}
