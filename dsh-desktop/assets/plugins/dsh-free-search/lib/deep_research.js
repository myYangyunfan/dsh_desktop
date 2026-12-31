// The `deep_research` tool shell.
//
// The research loop itself lives in an installed research extension (see
// lib/external_research.js). This module only:
//   - decides whether an extension is installed,
//   - creates the host bridge,
//   - writes the report to disk,
//   - returns a bounded summary plus the path and sources to the caller.
//
// Keeping the loop out of this file means an uninstalled extension leaves no
// tool behind and free-search stays a search provider.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { toolLanguageOf } from "./prompt_i18n.js";
import { createResearchHost } from "./research_host.js";

export const DEFAULT_REPORT_DIR = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), ".dsh"), "free-search-reports");
export const DEFAULT_TIMEOUT_SEC = 3600;
export const DEFAULT_SUBAGENTS = 4;
export const SUMMARY_MAX_CHARS = 1600;

export function defaultReportDir() {
  return path.join(process.env.DSH_HOME ?? path.join(os.homedir(), ".dsh"), "free-search-reports");
}

const COPY = {
  en: {
    description:
      "Run a deep research task in a separate agent session. The installed research extension plans sub-questions, searches and reads sources (in parallel when subagents are available), cross-checks claims, and writes one cited Markdown report. The full report is saved to disk; this returns a summary, the report path and the source list. Use it for broad or multi-source questions, not for a single lookup. Requires a research extension installed in Settings > Plugins > Free Search > Extensions.",
    query: "The research question or topic.",
    rounds: "Optional number of research rounds, 1-10 (default 2). Later rounds only fill the gaps left by earlier ones.",
    provider: "Optional research provider id when more than one extension is installed.",
    summary: "Summary",
    saved: "Report saved to",
    sources: "Sources",
    timedOut: "The run hit its time limit; this is the partial report.",
  },
  zh: {
    description:
      "在独立的代理会话里跑一次深度研究：已安装的研究扩展会拆解子问题、并行检索和阅读来源（有子代理时并行派发）、交叉核对，最后写一份带引用的 Markdown 报告。完整报告落盘；工具只返回摘要、报告路径和来源清单。适合范围较广、需要多来源交叉验证的问题，不适合单点查资料。需要先在「设置 > 插件 > Free Search > 扩展」里安装研究扩展。",
    query: "研究问题或主题。",
    rounds: "可选研究轮数，1-10（默认 2）。后续轮只补上一轮留下的缺口。",
    provider: "可选研究扩展 id（装了多个扩展时使用）。",
    summary: "摘要",
    saved: "报告已保存到",
    sources: "来源",
    timedOut: "本次研究达到时间上限，以下是已写出的部分报告。",
  },
  ru: {
    description:
      "Запустить глубокое исследование в отдельной сессии агента. Установленное расширение планирует подвопросы, ищет и читает источники (параллельно, если доступны субагенты), перепроверяет утверждения и пишет один Markdown-отчёт со ссылками. Полный отчёт сохраняется на диск; инструмент возвращает сводку, путь к отчёту и список источников. Подходит для широких вопросов с несколькими источниками, а не для одного запроса. Требуется расширение исследования в Settings > Plugins > Free Search > Extensions.",
    query: "Вопрос или тема исследования.",
    rounds: "Необязательное число раундов, 1–10 (по умолчанию 2). Следующие раунды закрывают пробелы предыдущих.",
    provider: "Необязательный id расширения исследования, если установлено несколько.",
    summary: "Сводка",
    saved: "Отчёт сохранён в",
    sources: "Источники",
    timedOut: "Запуск достиг лимита времени; это частичный отчёт.",
  },
};

function copyFor(lang) {
  return COPY[lang] ?? COPY.en;
}

export function clampTimeoutSec(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_TIMEOUT_SEC;
  if (n <= 0) return 0; // 0 = no timeout (explicit opt-out)
  return Math.min(Math.max(Math.round(n), 60), 86_400);
}

export function clampSubagents(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_SUBAGENTS;
  return Math.min(Math.max(Math.round(n), 0), 8);
}

/** Expand a leading `~` and fall back to the default report directory. */
export function resolveReportDir(config = {}) {
  const raw = String(config.deepResearchReportDir ?? "").trim();
  if (raw === "") return defaultReportDir();
  if (raw === "~") return os.homedir();
  if (raw.startsWith("~/") || raw.startsWith("~\\")) return path.join(os.homedir(), raw.slice(2));
  return path.resolve(raw);
}

/** A filesystem-safe fragment for a report filename; CJK is allowed. */
export function slugify(query, max = 48) {
  const cleaned = String(query ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const sliced = cleaned.slice(0, max).trim();
  const base = (sliced || "report").replace(/[. ]+$/, "") || "report";
  // Windows reserves these names with any extension.
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base) ? `report-${base}` : base;
}

function stamp(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/** Final path for a report, avoiding clobbering a same-second run. */
export function reportPath(dir, query, date = new Date()) {
  const base = `${stamp(date)}-${slugify(query)}`;
  let candidate = path.join(dir, `${base}.md`);
  for (let i = 2; fs.existsSync(candidate) && i < 1000; i += 1) {
    candidate = path.join(dir, `${base}-${i}.md`);
  }
  return candidate;
}

/** Markdown body used on disk: YAML frontmatter plus the extension's report. */
export function reportDocument({ query, report, provider, sources = [], date = new Date(), timedOut = false, runDir = "", citationPassRate = null }) {
  const front = [
    "---",
    `query: ${JSON.stringify(String(query ?? ""))}`,
    `generated: ${JSON.stringify(date.toISOString())}`,
    `provider: ${JSON.stringify(String(provider ?? ""))}`,
    `sources: ${sources.length}`,
    ...(timedOut ? ["timedOut: true"] : []),
    ...(runDir ? [`runDir: ${JSON.stringify(String(runDir))}`] : []),
    ...(typeof citationPassRate === "number" ? [`citationPassRate: ${citationPassRate}`] : []),
    "---",
    "",
  ].join("\n");
  return `${front}${String(report ?? "").trim()}\n`;
}

export function writeReport({ dir, query, report, provider, sources = [], date = new Date(), timedOut = false, runDir = "", citationPassRate = null } = {}) {
  const target = reportPath(dir, query, date);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(target, reportDocument({ query, report, provider, sources, date, timedOut, runDir, citationPassRate }), "utf8");
  return target;
}

/** Parse YAML frontmatter written by `reportDocument`. */
export function parseReportFrontmatter(content) {
  const raw = String(content ?? "");
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta = {};
  const body = m ? raw.slice(m[0].length) : raw;
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const idx = line.indexOf(":");
      if (idx < 0) continue;
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim();
      try {
        meta[key] = JSON.parse(val);
      } catch {
        meta[key] = val;
      }
    }
  }
  return { meta, body };
}

/** List saved Markdown reports newest-first (read-only). */
export function listReports(dir, limit = 20) {
  const resolved = path.resolve(String(dir ?? ""));
  if (!fs.existsSync(resolved)) return [];
  let entries;
  try {
    entries = fs.readdirSync(resolved, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) continue;
    const full = path.join(resolved, entry.name);
    try {
      const stat = fs.statSync(full);
      files.push({ name: entry.name, full, mtimeMs: stat.mtimeMs, size: stat.size });
    } catch {
      // Skip unreadable file.
    }
  }
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return files.slice(0, Math.max(1, Math.min(50, limit))).map((item) => {
    let raw = "";
    try {
      raw = fs.readFileSync(item.full, "utf8").slice(0, 4096);
    } catch {
      raw = "";
    }
    const { meta, body } = parseReportFrontmatter(raw);
    const summary = summarizeReport(body, 220);
    return {
      name: item.name,
      path: item.full,
      query: String(meta.query ?? item.name.replace(/\.md$/i, "")),
      generated: typeof meta.generated === "string" ? meta.generated : new Date(item.mtimeMs).toISOString(),
      provider: String(meta.provider ?? ""),
      sources: Number.isFinite(Number(meta.sources)) ? Number(meta.sources) : 0,
      timedOut: meta.timedOut === true,
      citationPassRate: typeof meta.citationPassRate === "number" ? meta.citationPassRate : null,
      runDir: String(meta.runDir ?? ""),
      summary: summary.text,
    };
  });
}

function resolveReportTarget(dir, name) {
  const raw = String(name ?? "");
  const safeBase = path.basename(raw);
  if (!safeBase || !safeBase.toLowerCase().endsWith(".md") || safeBase !== raw) {
    throw new Error("invalid report name");
  }
  const root = path.resolve(String(dir ?? ""));
  const target = path.resolve(root, safeBase);
  if (path.dirname(target) !== root) {
    throw new Error("report not found");
  }
  let stat;
  try {
    stat = fs.lstatSync(target);
  } catch {
    throw new Error("report not found");
  }
  if (!stat.isFile()) {
    throw new Error("report not found");
  }
  return { safeBase, target };
}

/** Read a single report strictly inside `dir` (prevents path traversal). */
export function readReportFile(dir, name) {
  const { safeBase, target } = resolveReportTarget(dir, name);
  const content = fs.readFileSync(target, "utf8");
  const { meta, body } = parseReportFrontmatter(content);
  return {
    name: safeBase,
    path: target,
    meta,
    body: body.trim(),
  };
}

/** Delete a single report Markdown file strictly inside `dir`. */
export function deleteReportFile(dir, name) {
  const { safeBase, target } = resolveReportTarget(dir, name);
  fs.unlinkSync(target);
  return { name: safeBase, deleted: true };
}

/** Reveal a report file in the local file manager (no shell). */
export function revealReportFile(dir, name, { execFileImpl = execFile, platform = process.platform } = {}) {
  const { safeBase, target } = resolveReportTarget(dir, name);
  let cmd;
  let args;
  if (platform === "win32") {
    cmd = "explorer.exe";
    args = [`/select,${target}`];
  } else if (platform === "darwin") {
    cmd = "open";
    args = ["-R", target];
  } else {
    cmd = "xdg-open";
    args = [path.dirname(target)];
  }
  const child = execFileImpl(cmd, args, { windowsHide: false }, () => {});
  if (typeof child?.unref === "function") child.unref();
  return { name: safeBase, path: target, opened: true };
}

/** First paragraph(s) of the report, bounded to keep tool output small. */
export function summarizeReport(report, max = SUMMARY_MAX_CHARS) {
  const body = String(report ?? "")
    .replace(/^\s*#\s+.*(?:\r?\n)+/, "")
    .replace(/^\s*---[\s\S]*?---\s*/, "")
    .trim();
  if (body.length <= max) return { text: body, truncated: false };
  const head = body.slice(0, max);
  const cut = Math.max(head.lastIndexOf("\n\n"), head.lastIndexOf("。"), head.lastIndexOf(". "));
  const text = (cut > max * 0.5 ? head.slice(0, cut + 1) : head).trimEnd();
  return { text, truncated: true };
}

export function normalizeSources(value) {
  const out = [];
  const seen = new Set();
  if (!Array.isArray(value)) return out;
  for (const item of value) {
    const url = typeof item === "string" ? item : String(item?.url ?? "");
    const clean = url.trim();
    if (!/^https?:\/\//i.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    const title = typeof item === "object" && item !== null ? String(item.title ?? "").trim() : "";
    out.push(title ? { url: clean, title } : { url: clean });
    if (out.length >= 50) break;
  }
  return out;
}

export function pickProvider(providers, id) {
  const list = Array.isArray(providers) ? providers : [];
  const wanted = String(id ?? "").trim();
  if (wanted !== "") return list.find((provider) => provider.id === wanted) ?? null;
  return list[0] ?? null;
}

/**
 * Run one provider and persist its report. Kept separate from the tool so the
 * whole path can be asserted with a fake provider and a temp directory.
 */
export async function runDeepResearch({
  providers,
  providerId,
  query,
  rounds,
  config = {},
  hostFactory,
  signal,
  onProgress,
  logger,
  now = new Date(),
} = {}) {
  const topic = String(query ?? "").trim();
  if (topic === "") throw new Error("deep research requires a non-empty query");
  const provider = pickProvider(providers, providerId);
  if (provider === null) {
    if (String(providerId ?? "").trim() !== "") {
      throw new Error(`research provider "${providerId}" is not installed`);
    }
    throw new Error(
      "deep research is not available: install a research extension in Settings > Plugins > Free Search > Extensions first",
    );
  }
  if (typeof hostFactory !== "function") throw new Error("deep research host factory is missing");
  const host = hostFactory({ provider, config, onProgress });
  let result;
  try {
    result = await provider.research({ query: topic, rounds, host, signal });
  } finally {
    try {
      host?.close?.();
    } catch {}
  }
  const report = String(typeof result === "string" ? result : result?.report ?? "").trim();
  if (report === "") throw new Error("the research extension finished without a report");
  const sources = normalizeSources(typeof result === "object" && result !== null ? result.sources : []);
  const timedOut = typeof result === "object" && result !== null && result.timedOut === true;
  const runDir = typeof result === "object" && result !== null ? String(result.runDir ?? "") : "";
  const citationPassRate =
    typeof result === "object" && result !== null && typeof result.audit?.passRate === "number"
      ? result.audit.passRate
      : null;
  const dir = resolveReportDir(config);
  const reportPath = writeReport({ dir, query: topic, report, provider: provider.id, sources, date: now, timedOut, runDir, citationPassRate });
  const summary = summarizeReport(report);
  logger?.info?.(`free-search: deep research report written to ${reportPath} (${sources.length} sources)`);
  return {
    provider: provider.id,
    reportPath,
    summary: summary.text,
    truncated: summary.truncated,
    sources,
    sessionId: String(result?.sessionId ?? ""),
    timedOut,
  };
}

function renderValue(value, t, wrapUntrustedBlock = (text) => text) {
  const lines = [];
  if (value.timedOut) lines.push(`${t.timedOut}\n`);
  lines.push(`${t.summary}:`);
  lines.push(wrapUntrustedBlock(value.summary || "(empty)"));
  lines.push("");
  lines.push(`${t.saved}: ${value.reportPath}`);
  lines.push("");
  lines.push(`${t.sources}:`);
  if (value.sources.length === 0) {
    lines.push("- (none)");
  } else {
    for (const source of value.sources) {
      lines.push(`- [${source.title || source.url}](${source.url})`);
    }
  }
  return [{ type: "text", text: `Deep research (${value.provider}):\n${lines.join("\n")}` }];
}

/**
 * Register the tool only while at least one research extension is installed.
 * `refresh()` is called by discovery after an install/remove; the tool appears
 * and disappears without restarting DSH.
 */
export function registerDeepResearchTool(
  ctx,
  { hostCtx = ctx, getProviders, getConfig, ns, isToolDisabled = () => false, wrapUntrustedBlock, logger } = {},
) {
  let refresh = () => {};

  ctx.inject(["tools"], (sctx) => {
    let dispose = null;
    let applied = "";

    const apply = () => {
      const config = getConfig() ?? {};
      const providers = getProviders() ?? [];
      const lang = toolLanguageOf(config);
      const enabled = providers.length > 0 && !isToolDisabled("deep_research");
      const key = `${lang}|${enabled ? 1 : 0}|${providers.map((provider) => provider.id).join(",")}`;
      if (key === applied) return;
      applied = key;
      try {
        dispose?.();
      } catch {}
      dispose = null;
      if (!enabled) return;

      const t = copyFor(lang);
      const providerIds = providers.map((provider) => provider.id).join(", ");
      dispose = sctx.tools.register(
        defineTool({
          name: "deep_research",
          description: t.description,
          parameters: {
            query: { type: "string", description: t.query },
            rounds: { type: "number", description: t.rounds },
            provider: {
              type: "string",
              description: providerIds === "" ? t.provider : `${t.provider} ${providerIds}`,
            },
          },
          output: {
            schema: {
              type: "object",
              additionalProperties: false,
              properties: {
                provider: { type: "string" },
                reportPath: { type: "string" },
                summary: { type: "string" },
                truncated: { type: "boolean" },
                timedOut: { type: "boolean" },
                sources: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                      url: { type: "string" },
                      title: { type: "string" },
                    },
                  },
                },
                sessionId: { type: "string" },
              },
            },
            render(args, value) {
              return renderValue(value, t, wrapUntrustedBlock);
            },
          },
          async execute(args, exec) {
            const config = getConfig() ?? {};
            const timeoutSec = clampTimeoutSec(config.deepResearchTimeoutSec);
            const timeoutMs = timeoutSec === 0 ? 0 : timeoutSec * 1000;
            return await runDeepResearch({
              providers: getProviders() ?? [],
              providerId: args?.provider,
              query: args?.query,
              rounds: args?.rounds,
              config,
              signal: exec?.signal,
              logger,
              hostFactory: ({ provider, config: liveConfig }) =>
                createResearchHost({
                  ctx: hostCtx,
                  logger,
                  config: liveConfig,
                  signal: exec?.signal,
                  subagents: clampSubagents(liveConfig.deepResearchSubagents),
                  timeoutMs,
                }),
            });
          },
          finalizeContent(exec, result) {
            const text = result.content;
            return typeof text === "string" && text.length > 0 ? [{ type: "text", text }] : undefined;
          },
        }),
      );
    };

    refresh = apply;
    sctx.effect(() => {
      apply();
      return () => {
        try {
          dispose?.();
        } catch {}
        dispose = null;
        applied = "";
        refresh = () => {};
      };
    }, "free-search: deep research tool");
    sctx.on?.("settings/document-updated", (changed) => {
      if (String(changed) !== ns) return;
      try {
        apply();
      } catch (error) {
        logger?.warn?.(
          `free-search: failed to re-register deep_research after a settings change (${String(error?.message ?? error)})`,
        );
      }
    });
  });

  return { refresh: () => refresh() };
}
