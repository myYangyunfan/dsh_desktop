// Preset-scoped V2 deep research tools (`research_plan`, `research_record`, `research_audit`).
// Mounted ONLY inside the `deep-research` agent preset (and inherited by its visible
// subagents via DSH's `composeFrom`) so normal conversations stay untouched.
import { defineTool } from "@deepseek-ai/dsh-tools";
import { defaultReportDir, writeReport } from "./deep_research.js";
import {
  auditReport,
  createLedgerStore,
  formatAuditSummary,
  generateRunId,
  resolveRunDir,
} from "./deep_research_ledger.js";

function normalizeSubQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, idx) => {
      if (!item || typeof item !== "object") return null;
      const question = String(item.question ?? "").trim();
      if (!question) return null;
      return {
        id: String(item.id || `Q${idx + 1}`).trim(),
        question,
        angle: String(item.angle || "evidence").trim(),
        searchQueries: Array.isArray(item.searchQueries)
          ? item.searchQueries.map((q) => String(q ?? "").trim()).filter(Boolean).slice(0, 6)
          : [],
      };
    })
    .filter(Boolean)
    .slice(0, 8);
}

export function registerDeepResearchV2Tools(ctx, { reportDir, logger } = {}) {
  if (!ctx?.tools || typeof ctx.tools.register !== "function") return () => {};
  const rootDir = typeof reportDir === "string" && reportDir.trim() !== "" ? reportDir.trim() : defaultReportDir();
  const disposers = [];

  const register = (tool) => {
    const dispose = ctx.tools.register(tool);
    if (typeof dispose === "function") disposers.push(dispose);
  };

  register(
    defineTool({
      name: "research_plan",
      description:
        "Create or update the persistent research plan and evidence ledger for this visible deep-research run. Call this after the user confirms the plan and BEFORE any web_search so sub-questions, key metrics, and counter-queries are fixed and you receive a runId to share with subagents.",
      parameters: {
        topic: { type: "string", description: "Main research question or topic." },
        runId: { type: "string", description: "Optional existing runId to update its plan." },
        rounds: { type: "number", description: "Optional legacy numeric field; omit unless the user explicitly specifies a limit." },
        scope: { type: "string", description: "1-2 sentence scope definition." },
        subQuestions: {
          type: "array",
          description: "3-6 non-overlapping sub-questions.",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              id: { type: "string" },
              question: { type: "string" },
              angle: { type: "string" },
              searchQueries: { type: "array", items: { type: "string" } },
            },
          },
        },
        keyMetricsToVerify: {
          type: "array",
          description: "Concrete numbers/dates/claims needing >=2 independent sources.",
          items: { type: "string" },
        },
        counterQueries: {
          type: "array",
          description: "At least 1 criticism/limitation/contradiction query.",
          items: { type: "string" },
        },
      },
      async execute(args) {
        const topic = String(args?.topic ?? "").trim();
        if (!topic) throw new Error("research_plan requires a non-empty topic");
        const runId = String(args?.runId ?? "").trim() || generateRunId(topic);
        const runDir = resolveRunDir(rootDir, runId);
        const store = createLedgerStore(runDir);
        const roundsRaw = Number(args?.rounds);
        const rounds = Number.isFinite(roundsRaw) ? Math.min(10, Math.max(1, Math.round(roundsRaw))) : 2;
        const plan = {
          runId,
          topic,
          rounds,
          scope: String(args?.scope ?? "").trim(),
          subQuestions: normalizeSubQuestions(args?.subQuestions),
          keyMetricsToVerify: Array.isArray(args?.keyMetricsToVerify)
            ? args.keyMetricsToVerify.map((m) => String(m ?? "").trim()).filter(Boolean).slice(0, 12)
            : [],
          counterQueries: Array.isArray(args?.counterQueries)
            ? args.counterQueries.map((q) => String(q ?? "").trim()).filter(Boolean).slice(0, 6)
            : [],
          updatedAt: new Date().toISOString(),
        };
        store.writePlan(plan);
        return {
          runId,
          runDir,
          subQuestionCount: plan.subQuestions.length,
          counterQueryCount: plan.counterQueries.length,
          rounds,
          stats: store.stats(),
        };
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            runId: { type: "string" },
            runDir: { type: "string" },
            subQuestionCount: { type: "number" },
            counterQueryCount: { type: "number" },
            rounds: { type: "number" },
            stats: {
              type: "object",
              additionalProperties: false,
              properties: {
                evidenceCount: { type: "number" },
                uniqueDomains: { type: "number" },
                sourceTiers: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    primary: { type: "number" },
                    academic: { type: "number" },
                    secondary: { type: "number" },
                    forum: { type: "number" },
                    unknown: { type: "number" },
                  },
                },
                primaryRatio: { type: "number" },
                subQCovered: { type: "array", items: { type: "string" } },
              },
            },
          },
        },
        render(_args, value) {
          return [{
            type: "text",
            text: `Research plan saved.\nrunId: ${value.runId}\nrunDir: ${value.runDir}\nsubQuestions: ${value.subQuestionCount}, counterQueries: ${value.counterQueryCount}, rounds: ${value.rounds}\nShare runId "${value.runId}" with every subagent so all evidence lands in the same ledger.`,
          }];
        },
      },
    }),
  );

  register(
    defineTool({
      name: "research_record",
      description:
        "Record one or more verified evidence items into the shared runId evidence ledger (evidence.jsonl) and optionally cache fetched pageText under pages/ for deterministic citation auditing. Deduplicates by normalized URL and returns assigned [E#] IDs.",
      parameters: {
        runId: { type: "string", description: "runId returned by research_plan." },
        subQ: { type: "string", description: "Sub-question ID (e.g. Q1)." },
        items: {
          type: "array",
          description: "Evidence entries discovered and read for this sub-question.",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              url: { type: "string" },
              title: { type: "string" },
              publishedAt: { type: "string" },
              sourceTier: { type: "string" },
              fetchedOk: { type: "boolean" },
              verbatimExcerpt: { type: "string" },
              claims: { type: "array", items: { type: "string" } },
              pageText: { type: "string" },
            },
          },
        },
      },
      async execute(args) {
        const runId = String(args?.runId ?? "").trim();
        const runDir = resolveRunDir(rootDir, runId);
        const store = createLedgerStore(runDir);
        const subQ = String(args?.subQ ?? "").trim();
        const items = Array.isArray(args?.items) ? args.items : [];
        const recorded = [];
        for (const item of items) {
          const { entry, status } = store.addEvidence(
            { ...item, subQ: item?.subQ || subQ },
            { pageText: String(item?.pageText ?? "") },
          );
          recorded.push({
            id: entry?.id ?? "",
            url: entry?.url ?? String(item?.url ?? ""),
            sourceTier: entry?.sourceTier ?? "unknown",
            status,
          });
        }
        store.flushEvidence();
        const stats = store.stats();
        return { runId, recorded, stats };
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            runId: { type: "string" },
            recorded: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  id: { type: "string" },
                  url: { type: "string" },
                  sourceTier: { type: "string" },
                  status: { type: "string" },
                },
              },
            },
            stats: {
              type: "object",
              additionalProperties: false,
              properties: {
                evidenceCount: { type: "number" },
                uniqueDomains: { type: "number" },
                sourceTiers: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    primary: { type: "number" },
                    academic: { type: "number" },
                    secondary: { type: "number" },
                    forum: { type: "number" },
                    unknown: { type: "number" },
                  },
                },
                primaryRatio: { type: "number" },
                subQCovered: { type: "array", items: { type: "string" } },
              },
            },
          },
        },
        render(_args, value) {
          const lines = value.recorded.map((r) => `- ${r.id || "(skipped)"} [${r.status}] (${r.sourceTier}) ${r.url}`);
          return [{
            type: "text",
            text: `Recorded into ${value.runId} (total: ${value.stats.evidenceCount}, domains: ${value.stats.uniqueDomains}, primaryRatio: ${Math.round(value.stats.primaryRatio * 100)}%, subQ: ${value.stats.subQCovered.join(",") || "none"}):\n${lines.join("\n")}`,
          }];
        },
      },
    }),
  );

  register(
    defineTool({
      name: "research_audit",
      description:
        "Run deterministic zero-LLM citation & grounding audit on a drafted Markdown report against the runId evidence ledger and cached pages. Checks unknown URLs, unfetched URLs, invalid [E#] IDs, verbatim quotes, and key numbers. Optionally saves the final verified report to the report folder.",
      parameters: {
        runId: { type: "string", description: "runId returned by research_plan." },
        markdown: { type: "string", description: "Draft or final Markdown report to audit." },
        lang: { type: "string", description: "Summary language: zh or en (default en)." },
        saveReport: { type: "boolean", description: "When true, write the audited report + summary to the reports directory." },
        query: { type: "string", description: "Optional report title/query override when saving." },
      },
      async execute(args) {
        const runId = String(args?.runId ?? "").trim();
        const runDir = resolveRunDir(rootDir, runId);
        const store = createLedgerStore(runDir);
        const markdown = String(args?.markdown ?? "").trim();
        if (!markdown) throw new Error("research_audit requires non-empty markdown");
        const lang = String(args?.lang ?? "en").trim().toLowerCase().startsWith("zh") ? "zh" : "en";
        const audit = auditReport(markdown, store);
        store.writeAudit(audit);
        const summary = formatAuditSummary(audit, lang);
        let reportPath = "";
        if (args?.saveReport === true) {
          const plan = store.readPlan();
          const topic = String(args?.query ?? "").trim() || String(plan?.topic ?? runId);
          const finalReport = markdown.includes("## 引用核验摘要") || markdown.includes("## Verification Summary")
            ? markdown
            : `${markdown}\n\n${summary}\n`;
          const sources = store.entries().slice(0, 50).map((e) => ({
            url: e.url,
            ...(e.title ? { title: e.title } : {}),
          }));
          reportPath = writeReport({
            dir: rootDir,
            query: topic,
            report: finalReport,
            provider: "deep-research-v2",
            sources,
            runDir,
            citationPassRate: audit.passRate,
          });
          logger?.info?.(`free-search: v2 deep research report saved to ${reportPath} (passRate=${audit.passRate})`);
        }
        return { runId, audit, summary, reportPath };
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            runId: { type: "string" },
            audit: {
              type: "object",
              additionalProperties: false,
              properties: {
                checkedAt: { type: "string" },
                ledgerSize: { type: "number" },
                citedUrlCount: { type: "number" },
                citedEvidenceIdCount: { type: "number" },
                unknownUrls: { type: "array", items: { type: "string" } },
                unfetchedUrls: { type: "array", items: { type: "string" } },
                unknownEvidenceIds: { type: "array", items: { type: "string" } },
                totalClaims: { type: "number" },
                verifiedClaims: { type: "number" },
                flaggedClaims: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      line: { type: "number" },
                      kind: { type: "string" },
                      value: { type: "string" },
                      evidenceIds: { type: "array", items: { type: "string" } },
                    },
                  },
                },
                passRate: { oneOf: [{ type: "number" }, { type: "null" }] },
              },
            },
            summary: { type: "string" },
            reportPath: { type: "string" },
          },
        },
        render(_args, value) {
          return [{
            type: "text",
            text: value.reportPath
              ? `${value.summary}\n\nSaved report: ${value.reportPath}`
              : value.summary,
          }];
        },
      },
    }),
  );

  return () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch {}
    }
  };
}
