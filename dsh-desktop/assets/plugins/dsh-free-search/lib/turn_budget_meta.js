// Browser-safe constants and denial formatting shared by the server guard and settings client.
import { systemCopy } from "./prompt_i18n.js";

export const TURN_BUDGET_LIMITS = Object.freeze({
  MAX_SEARCHES: 200,
  MAX_FETCHES: 200,
  MAX_CHARS: 2_000_000,
  MAX_SESSIONS: 500,
});

const METRIC_LABELS = {
  en: { searches: "search", fetches: "fetch", chars: "returned-chars" },
  zh: { searches: "搜索次数", fetches: "抓取次数", chars: "返回字符数" },
  ru: { searches: "поиски", fetches: "загрузки", chars: "символы" },
};

export function formatTurnBudgetDenial(lang = "en", kind = "searches", used = 0, limit = 0) {
  const zh = systemCopy("zh");
  const ru = systemCopy("ru");
  const copy = systemCopy(lang);
  const labels = copy === zh ? METRIC_LABELS.zh : copy === ru ? METRIC_LABELS.ru : METRIC_LABELS.en;
  const metric = labels[kind] ?? labels.searches;
  return copy.turnBudgetExceeded({ metric, used, limit });
}
