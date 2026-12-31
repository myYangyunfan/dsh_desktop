// scholar_fulltext tool: resolve an OA copy, fetch it, return extracted text.
// The fetch layer is injected by index.js / mcp_server.js so this module stays
// independent of the host's provider stack.
import { defineTool } from "@deepseek-ai/dsh-tools";
import { stripLoneSurrogates } from "./safe_text.js";
import { promptLanguageOf, toolDescription, toolParam, localizedEffect } from "./prompt_i18n.js";
import { runScholarFulltext } from "./scholar_fulltext.js";

export function registerScholarFulltextTool(ctx, { wrapUntrustedBlock, getConfig = () => ({}), ns, isToolDisabled = () => false, fetchText = null, resolveOpenAlexKey = null, allowedCidrs = () => [], registerTool = (sctx, definition) => sctx.tools.register(definition) } = {}) {
  ctx.inject(["tools"], (sctx) => {
    localizedEffect(sctx, {
      label: "free-search: scholar fulltext tool",
      ns,
      getLang: () => promptLanguageOf(getConfig()),
      getEnabled: () => !isToolDisabled("scholar_fulltext"),
      getStateKey: () => (getConfig().toolbox === true ? "tb:1" : "tb:0"),
      register: (lang) => {
        const dispose = registerTool(sctx,
          defineTool({
            name: "scholar_fulltext",
            description: toolDescription(lang, "scholar_fulltext"),
            parameters: {
              doi: { type: "string", description: toolParam(lang, "scholar_fulltext", "doi") },
              url: { type: "string", description: toolParam(lang, "scholar_fulltext", "url") },
              query: { type: "string", description: toolParam(lang, "scholar_fulltext", "query") },
              maxChars: { type: "number", description: toolParam(lang, "scholar_fulltext", "maxChars") },
            },
            output: {
              schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                  title: { type: "string" },
                  doi: { type: "string" },
                  url: { type: "string" },
                  pdfUrl: { type: "string" },
                  fullTextUrl: { type: "string" },
                  oaUrl: { type: "string" },
                  source: { type: "string" },
                  kind: { type: "string" },
                  fulltextKind: { type: "string" },
                  status: { type: "string" },
                  bibtex: { type: "string" },
                  codeUrl: { type: "string" },
                  arxivId: { type: "string" },
                  statusCode: { type: "number" },
                  text: { type: "string" },
                  truncated: { type: "boolean" },
                  note: { type: "string" },
                  error: { type: "string" },
                },
              },
              render(_args, value) {
                if (value.error) {
                  return [{ type: "text", text: `scholar_fulltext failed: ${stripLoneSurrogates(String(value.error))}` }];
                }
                const head = value.title || value.doi || value.url || "scholar_fulltext";
                const meta = [
                  value.source ? `source: ${value.source}` : "",
                  value.kind ? `kind: ${value.kind}` : "",
                  value.fulltextKind ? `fulltextKind: ${value.fulltextKind}` : "",
                  value.status ? `status: ${value.status}` : "",
                  value.arxivId ? `arXiv: ${value.arxivId}` : "",
                  value.codeUrl ? `code: ${value.codeUrl}` : "",
                  value.pdfUrl ? `PDF: ${value.pdfUrl}` : "",
                  value.fullTextUrl ? `full text: ${value.fullTextUrl}` : "",
                  value.note ? `note: ${value.note}` : "",
                ].filter(Boolean);
                const bib = value.bibtex ? `\n\nBibTeX:\n${value.bibtex}` : "";
                const body = value.text
                  ? `\n\n${value.text}${value.truncated ? "\n\n[truncated]" : ""}`
                  : "";
                return [{ type: "text", text: wrapUntrustedBlock(`${head}\n${meta.join("\n")}${bib}${body}`) }];
              },
            },
            async execute(args) {
              try {
                let openAlexApiKey = "";
                if (typeof resolveOpenAlexKey === "function") {
                  try {
                    openAlexApiKey = String((await resolveOpenAlexKey()) ?? "");
                  } catch {
                    openAlexApiKey = "";
                  }
                }
                return await runScholarFulltext(args ?? {}, { fetchText, openAlexApiKey, includeBibtex: true, allowedCidrs: allowedCidrs() });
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
