// parallel_fetch tool and the ask-before-sending flow for Parallel.
//
// In `parallelFetch: "ask"` mode, a failed web_fetch never sends anything by
// itself. The post-execute hook appends a short instruction to the failed tool
// result; the model must ask the user with ask_user_question, and only an
// approved answer recorded from that tool result lets parallel_fetch call
// Parallel. Rejection, pending/timeout, a missing ask_user_question tool, or a
// missing answerer all leave the URL local.
import { defineTool } from "@deepseek-ai/dsh-tools";
import { createHash, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { stripLoneSurrogates, sliceByCodePoint } from "./safe_text.js";
import { promptLanguageOf, toolDescription, toolParam, localizedEffect } from "./prompt_i18n.js";
import { callParallel } from "./fetch_upstream.js";
import { isDomainBlocked, normalizeDomainList } from "./domain_filter.js";
import { createNetGuard, isPublicAddress } from "./net_guard.js";

const MAX_TEXT = 20_000;

const APPROVAL_COPY = {
  en: {
    header: "Parallel fetch",
    question: (url) => `Allow sending this URL to Parallel to fetch the page? ${url}`,
    approve: "Allow this URL",
    reject: "Do not send",
    summary: "Parallel fetch permission",
  },
  zh: {
    header: "Parallel 抓取",
    question: (url) => `是否允许把此 URL 发给 Parallel 读取全文？ ${url}`,
    approve: "允许（仅此 URL）",
    reject: "不发送",
    summary: "Parallel 抓取授权",
  },
  ru: {
    header: "Загрузка через Parallel",
    question: (url) => `Разрешить отправить этот URL в Parallel для загрузки страницы? ${url}`,
    approve: "Разрешить этот URL",
    reject: "Не отправлять",
    summary: "Разрешение на загрузку через Parallel",
  },
};

export function normalizeParallelUrl(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return { error: "url is required" };
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return { error: "invalid URL" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { error: "only http(s) URLs are supported" };
  }
  if (parsed.username || parsed.password) {
    return { error: "URLs with credentials are not sent to Parallel" };
  }
  if (parsed.search) {
    return { error: "URLs with query strings are not sent to Parallel" };
  }
  parsed.hash = "";
  return { url: parsed.href };
}

function questionIdFor(url) {
  return `parallel_fetch_${createHash("sha256").update(url).digest("hex").slice(0, 16)}`;
}

function normalizeOptionLabel(label) {
  return String(label ?? "").replace(/\s*\(Recommended\)\s*$/i, "").trim();
}

function isObviouslyPrivateHost(url, allowedCidrs = []) {
  const host = String(new URL(url).hostname).replace(/^\[/, "").replace(/\]$/, "");
  if (host.toLowerCase() === "localhost" || host.toLowerCase().endsWith(".localhost")) return true;
  return isIP(host) !== 0 && !isPublicAddress(host, { allowedCidrs });
}

function failureSkipReason(exec, result) {
  if (exec?.signal?.aborted) return "aborted";
  const code = String(result?.error?.info?.code ?? "");
  if (code.startsWith("ABORTED")) return "aborted";
  const parts = [];
  if (result?.error?.message) parts.push(String(result.error.message));
  if (result?.error?.reason) parts.push(String(result.error.reason));
  if (Array.isArray(result?.content)) {
    for (const block of result.content) {
      if (block?.type === "text" && typeof block.text === "string") parts.push(block.text);
    }
  }
  if (/\bHTTP\s*(?:401|407)\b/i.test(parts.join("\n"))) return "auth";
  return "";
}

function buildPermissionContext(lang, url, id, copy) {
  const questions = {
    questions: [
      {
        id,
        header: copy.header,
        question: copy.question(url),
        options: [{ label: copy.approve }, { label: copy.reject }],
      },
    ],
  };
  const questionJson = JSON.stringify(questions);
  const toolArgs = JSON.stringify({ url });
  if (lang === "zh") {
    return (
      `Parallel 兜底可用：web_fetch 抓取 ${url} 失败。` +
      `若想尝试，请先调用 ask_user_question，并原样使用下面的 question id、问题文本和 option label：\n` +
      questionJson +
      `\n只有用户明确选择了“${copy.approve}”后，才能调用 parallel_fetch，参数为 ${toolArgs}。` +
      `用户拒绝、跳过、超时，或 ask_user_question 不可用/失败时，不要调用 parallel_fetch，按普通抓取失败继续。` +
      `这段说明只供你决定下一步，不要直接展示给用户；向用户提问时使用上面的问题文本（可附简短说明）。`
    );
  }
  if (lang === "ru") {
    return (
      `Доступна резервная загрузка через Parallel: web_fetch не смог получить ${url}. ` +
      `Если хотите попробовать, сначала вызовите ask_user_question и используйте указанные ниже question id, текст вопроса и option label без изменений:\n` +
      questionJson +
      `\nВызывать parallel_fetch с аргументами ${toolArgs} можно только после того, как пользователь выбрал «${copy.approve}». ` +
      `Если пользователь отказался, пропустил вопрос, истекло время ожидания или ask_user_question недоступен/завершился ошибкой, не вызывайте parallel_fetch и продолжайте как при обычной ошибке загрузки. ` +
      `Эта инструкция нужна только для выбора следующего шага; не показывайте её пользователю напрямую.`
    );
  }
  return (
    `Parallel fallback is available: web_fetch failed to fetch ${url}. ` +
    `If you want to try it, first call ask_user_question using exactly the question id, question text and option labels below:\n` +
    questionJson +
    `\nOnly after the user explicitly selects "${copy.approve}" may you call parallel_fetch with ${toolArgs}. ` +
    `If the user declines or skips, or ask_user_question is unavailable, fails or times out, do not call parallel_fetch; continue with the normal fetch failure. ` +
    `Use this note only to decide the next step; do not show it to the user directly. Ask the user with the question text above.`
  );
}

export function registerParallelFetchTool(ctx, {
  wrapUntrustedBlock,
  getConfig = () => ({}),
  ns,
  isToolDisabled = () => false,
  allowedCidrs = () => [],
  blockedDomains = () => [],
  isParallelEnabled = () => true,
  engineAccessPolicy = () => "",
} = {}) {
  const sessions = new WeakMap();
  const stateFor = (agent) => {
    if (!agent || (typeof agent !== "object" && typeof agent !== "function")) return null;
    let state = sessions.get(agent);
    if (!state) {
      state = { entries: new Map() };
      sessions.set(agent, state);
    }
    return state;
  };
  const askModeEnabled = () => {
    const cfg = getConfig();
    if ((cfg?.parallelFetch ?? "ask") !== "ask") return false;
    if (isToolDisabled("parallel_fetch")) return false;
    if (!isParallelEnabled()) return false;
    if (engineAccessPolicy() === "authOnly") return false;
    return true;
  };
  const eligibleUrl = (raw) => {
    const normalized = normalizeParallelUrl(raw);
    if (!normalized.url) return null;
    if (isDomainBlocked(normalized.url, normalizeDomainList(blockedDomains()))) return null;
    if (isObviouslyPrivateHost(normalized.url, allowedCidrs())) return null;
    return normalized.url;
  };
  const entryForQuestion = (state, id) => {
    for (const entry of state.entries.values()) {
      if (entry.id === id) return entry;
    }
    return null;
  };

  ctx.inject(["tools"], (sctx) => {
    localizedEffect(sctx, {
      label: "free-search: parallel fetch tool",
      ns,
      getLang: () => promptLanguageOf(getConfig()),
      getEnabled: () => askModeEnabled(),
      register: (lang) => {
        const dispose = sctx.tools.register(
          defineTool({
            name: "parallel_fetch",
            host: "independent",
            description: toolDescription(lang, "parallel_fetch"),
            parameters: {
              url: { type: "string", required: true, description: toolParam(lang, "parallel_fetch", "url") },
            },
            output: {
              schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                  url: { type: "string" },
                  text: { type: "string" },
                  truncated: { type: "boolean" },
                  error: { type: "string" },
                },
              },
              render(_args, value) {
                if (value.error) return [{ type: "text", text: `parallel_fetch failed: ${stripLoneSurrogates(String(value.error))}` }];
                return [{ type: "text", text: wrapUntrustedBlock(`parallel_fetch ${value.url}\n\n${value.text}${value.truncated ? `\n\n[truncated to ${MAX_TEXT} characters]` : ""}`) }];
              },
            },
            async execute(args, exec) {
              const raw = String(args?.url ?? "").trim();
              const normalized = normalizeParallelUrl(raw);
              if (!normalized.url) return { url: raw, text: "", truncated: false, error: normalized.error };
              const href = normalized.url;
              if (!askModeEnabled()) {
                return { url: href, text: "", truncated: false, error: "Parallel ask fallback is disabled" };
              }
              if (isDomainBlocked(href, normalizeDomainList(blockedDomains()))) {
                return { url: href, text: "", truncated: false, error: "blocked domain" };
              }
              const state = stateFor(exec?.agent);
              const entry = state?.entries.get(href);
              if (!entry || entry.status !== "approved") {
                return {
                  url: href,
                  text: "",
                  truncated: false,
                  error: "user approval is required; ask with ask_user_question first",
                };
              }
              try {
                const guard = createNetGuard({ allowedCidrs: allowedCidrs() });
                await guard.assertUrl(href);
              } catch (error) {
                return { url: href, text: "", truncated: false, error: error?.message ?? String(error) };
              }
              try {
                const text = String((await callParallel(href, "", exec?.signal)) ?? "");
                if (!text.trim()) return { url: href, text: "", truncated: false, error: "Parallel returned no text" };
                const sliced = sliceByCodePoint(text, MAX_TEXT);
                return { url: href, text: sliced, truncated: sliced.length < text.length, error: "" };
              } catch (error) {
                return { url: href, text: "", truncated: false, error: error?.message ?? String(error) };
              }
            },
          })
        );
        return () => dispose();
      },
    });

    sctx.effect(
      () =>
        sctx.on("tools/post-execute", async (exec, result, next) => {
          const downstream = await next();
          try {
            const agent = exec?.agent;
            const state = stateFor(agent);
            if (!state) return downstream;
            if (exec?.name === "ask_user_question") {
              const questions = Array.isArray(exec.arguments?.questions) ? exec.arguments.questions : [];
              for (const question of questions) {
                const id = String(question?.id ?? "");
                const entry = entryForQuestion(state, id);
                if (!entry) continue;
                if (result?.isError) {
                  entry.status = "denied";
                  continue;
                }
                const questionText = String(question?.question ?? "");
                if (!questionText.includes(entry.url)) {
                  entry.status = "denied";
                  continue;
                }
                const answers = Array.isArray(result?.value?.answers) ? result.value.answers : [];
                const answer = answers.find((item) => item?.id === id);
                const selected = Array.isArray(answer?.selected) ? answer.selected : [];
                const custom = typeof answer?.custom === "string" ? answer.custom.trim() : "";
                entry.status =
                  selected.length === 1 &&
                  normalizeOptionLabel(selected[0]) === normalizeOptionLabel(entry.approveLabel) &&
                  custom === ""
                    ? "approved"
                    : "denied";
              }
              return downstream;
            }
            if (exec?.name !== "web_fetch" || !result?.isError) return downstream;
            if (downstream?.kind !== "accept") return downstream;
            if (!askModeEnabled()) return downstream;
            if (failureSkipReason(exec, result)) return downstream;
            const declarations = exec.toolStep?.declarations;
            if (!Array.isArray(declarations)) return downstream;
            const declared = new Set(declarations.map((definition) => definition?.name));
            if (!declared.has("ask_user_question") || !declared.has("parallel_fetch")) return downstream;
            const url = eligibleUrl(exec.arguments?.url);
            if (!url || state.entries.has(url)) return downstream;
            const lang = promptLanguageOf(getConfig());
            const copy = APPROVAL_COPY[lang] ?? APPROVAL_COPY.en;
            const id = questionIdFor(url);
            state.entries.set(url, {
              id,
              url,
              status: "pending",
              approveLabel: copy.approve,
              rejectLabel: copy.reject,
            });
            const message = {
              id: randomUUID(),
              role: "user",
              content: [{ type: "text", text: buildPermissionContext(lang, url, id, copy) }],
              source: { kind: "free-search", form: "notice", summary: copy.summary },
            };
            return {
              ...downstream,
              additionalContexts: [...(downstream.additionalContexts ?? []), message],
            };
          } catch {
            return downstream;
          }
        }),
      "free-search: parallel fetch approval"
    );
  });
}
