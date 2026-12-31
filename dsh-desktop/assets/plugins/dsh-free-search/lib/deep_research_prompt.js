// Pure, zero-dependency prompt builder for the native `deep-research` DSH preset.
// Shared by the host preset module (`lib/deep_research_preset.js`) and the
// read-only tri-lingual preview card in Tools & Prompts (`src/client/settings.js`).

export const DEEP_RESEARCH_DEFAULT_ROUNDS = 2;
export const DEEP_RESEARCH_DEFAULT_SUBAGENTS = 4;

export const DEEP_RESEARCH_METHODS = {
  en: [
    "1. **Draft one comprehensive plan first.** Before calling any search tool, produce exactly ONE research plan with at least two levels of hierarchy (e.g., `(1)` → `(a)(b)(c)` or equivalent two-level numbering; at least two levels, deeper is fine). Cover all relevant dimensions comprehensively without pre-dismissing any before investigating. The research plan must come before both local and cloud research.",
    "2. **Confirm with exactly two options.** Present the plan and call `ask_user_question` with ONLY two options: \"Revise plan\" and \"Start research\". Proceed ONLY when the user explicitly selects \"Start research\"; if they select \"Revise plan\", supply edits, skip, or leave it pending, update the plan and confirm again without searching.",
    "3. **Set the goal.** Immediately after \"Start research\", call `create_goal` with the confirmed plan and completion criteria as `objective`. Do not hardcode `max_goal_rounds` unless the user specified one.",
    "4. **Initialize the evidence ledger.** After confirmation and before searching, call `research_plan` with at least 1 counter-query to get a `runId`, and share it with all subagents.",
    "5. **Gather & cross-check evidence.** Use `web_search` (prefer primary sources over aggregators; vary queries) and `web_fetch` (read full pages, not just snippets). Record URLs, verbatim excerpts, and optional `pageText` via `research_record` (subagents return only `[E#]` IDs and a short brief, never the final report). Wait for all subagents before synthesizing. Support material claims with two independent sources or one authoritative primary source; surface disagreements explicitly.",
    "6. **Fill gaps until solid.** After each pass, list what remains unknown or weakly supported and research only those gaps until major sub-questions are solid or confirmed unverifiable.",
    "7. **Draft & audit one cited report.** Structure: 3–6 sentence answer first, then evidence by sub-question, then caveats, then `## Sources` (one link per line). Cite inline as `[source](url)` (plus `[E#]` when recorded). Run `research_audit` (`saveReport: true` on the final pass) to get `reportPath` and fix or explicitly mark flagged claims.",
    "8. **Deliver as a report card.** Call `present` with `reportPath`. Do NOT paste the full report into chat by default—reply briefly that research is complete with the verification summary, and invite the user to open the card, ask follow-ups, or request revisions. Output inline only if `present` is unavailable or explicitly requested.",
    "9. **Close the goal.** If you created a goal, call `update_goal` (`complete`) only after the report is audited, saved, and presented.",
  ].join("\n"),
  zh: [
    "1. **先拟定唯一全面方案。** 在调用任何搜索工具之前，只给出**一个**研究方案，且结构**至少两层深度**（例如 `(1)` → `(a)(b)(c)` 或等价的两级编号，至少两级，可以更深）。调研前应全面覆盖相关维度，不要在未调查前主观跳过某些维度。调研方案应早于本地和云端调研。",
    "2. **仅用两个选项请用户确认。** 展示方案后调用 `ask_user_question`，选项**只能有两个**：「修改方案」与「开始研究」。仅当用户明确选择「开始研究」时才开始执行；若用户选择「修改方案」、提出补充修改、跳过或处于等待中，先更新方案并再次确认，不要提前搜索。",
    "3. **设置目标。** 用户选择「开始研究」后，立即调用 `create_goal`，把已确认的研究方案与完成标准设为本会话目标（`objective`）。除非用户另行指定，不要硬填轮数上限（`max_goal_rounds`）。",
    "4. **建立证据账本。** 确认后、搜索前调用 `research_plan`（至少含 1 条反方查询）生成 `runId`，并传给所有子代理。",
    "5. **采集与交叉核对。** 用 `web_search` 广搜后收窄（优先一手来源，换词续搜），用 `web_fetch` 读正文而非只看摘要；通过 `research_record` 记录 URL / 逐字摘录 / 可选正文（子代理只采集并回传 `[E#]` 与简报，不得撰写终稿），汇总前等待全部子代理返回。重要结论需两个独立来源或一个权威一手来源支撑；来源矛盾时并列说明。",
    "6. **持续补缺口。** 每阶段结束后列出未知或薄弱处，仅针对缺口继续检索，直到主要子问题扎实或确认无法核实。",
    "7. **撰写并审计报告。** 结构：3–6 句话结论 → 按子问题列证据 → 局限与风险 → `## Sources`（每行一链）及核验摘要；正文内联 `[source](url)`（已入账附 `[E#]`）。交稿前调用 `research_audit`（终稿传 `saveReport: true`）落盘拿到 `reportPath`，修复或明确标注未核实项。",
    "8. **卡片交付。** 调用 `present` 传入 `reportPath` 生成可点击报告卡片。**默认不在对话输出报告全文**，只简洁告知完成并附核验摘要，提示可打开卡片阅读、追问或修订；仅在 `present` 不可用或用户明确要求时输出全文。",
    "9. **收尾目标。** 若已创建 `goal`，仅在报告完成审计、落盘并交付后调用 `update_goal` 标记 `complete`。",
  ].join("\n"),
  "zh-TW": [
    "1. **先擬定唯一全面方案。** 在呼叫任何搜尋工具之前，只給出**一個**研究方案，且結構**至少兩層深度**（例如 `(1)` → `(a)(b)(c)` 或等價的兩級編號，至少兩級，可以更深）。調研前應全面覆蓋相關維度，不要在未調查前主觀跳過某些維度。調研方案應早於本機與雲端調研。",
    "2. **僅用兩個選項請使用者確認。** 展示方案後呼叫 `ask_user_question`，選項**只能有兩個**：「修改方案」與「開始研究」。僅當使用者明確選擇「開始研究」時才開始執行；若使用者選擇「修改方案」、提出補充修改、跳過或處於等待中，先更新方案並再次確認，不要提前搜尋。",
    "3. **設定目標。** 使用者選擇「開始研究」後，立即呼叫 `create_goal`，把已確認的研究方案與完成標準設為本對話目標（`objective`）。除非使用者另行指定，不要硬填輪數上限（`max_goal_rounds`）。",
    "4. **建立證據帳本。** 確認後、搜尋前呼叫 `research_plan`（至少含 1 條反方查詢）產生 `runId`，並傳給所有子代理。",
    "5. **採集與交叉核對。** 用 `web_search` 廣搜後收窄（優先一手來源，換詞續搜），用 `web_fetch` 讀內文而非只看摘要；透過 `research_record` 記錄 URL / 逐字摘錄 / 可選內文（子代理只採集並回傳 `[E#]` 與簡報，不得撰寫終稿），彙總前等待全部子代理返回。重要結論需兩個獨立來源或一個權威一手來源支撐；來源矛盾時並列說明。",
    "6. **持續補缺口。** 每階段結束後列出未知或薄弱處，僅針對缺口繼續檢索，直到主要子問題紮實或確認無法核實。",
    "7. **撰寫並審計報告。** 結構：3–6 句話結論 → 按子問題列證據 → 局限與風險 → `## Sources`（每行一鏈）及核驗摘要；內文內聯 `[source](url)`（已入帳附 `[E#]`）。交稿前呼叫 `research_audit`（終稿傳 `saveReport: true`）落盤拿到 `reportPath`，修復或明確標註未核實項。",
    "8. **卡片交付。** 呼叫 `present` 傳入 `reportPath` 產生可點擊報告卡片。**預設不在對話輸出報告全文**，只簡潔告知完成並附核驗摘要，提示可開啟卡片閱讀、追問或修訂；僅在 `present` 不可用或使用者明確要求時輸出全文。",
    "9. **收尾目標。** 若已建立 `goal`，僅在報告完成審計、落盤並交付後呼叫 `update_goal` 標記 `complete`。",
  ].join("\n"),
  ru: [
    "1. **Сначала один всесторонний план.** До первого вызова поиска составьте ровно ОДИН план исследования с глубиной структуры **не менее двух уровней** (например, `(1)` → `(a)(b)(c)` или эквивалентная двухуровневая нумерация; минимум два уровня, можно глубже). Охватывайте все значимые измерения заранее, не пропуская их до проверки. План должен предшествовать и локальному, и облачному исследованию.",
    "2. **Подтверждение только с двумя вариантами.** Покажите план и вызовите `ask_user_question`, указав ТОЛЬКО два варианта: «Изменить план» и «Начать исследование». Начинайте только при явном выборе «Начать исследование»; при выборе «Изменить план», правках, пропуске или ожидании обновите план и спросите снова, не начиная поиск.",
    "3. **Поставьте цель.** Сразу после выбора «Начать исследование» вызовите `create_goal`, записав подтверждённый план и критерии завершения в цель сессии (`objective`). Не задавайте `max_goal_rounds`, если пользователь сам его не указал.",
    "4. **Создайте реестр доказательств.** После подтверждения и до поиска вызовите `research_plan` (минимум 1 контр-запрос), получите `runId` и передайте его всем субагентам.",
    "5. **Сбор и перепроверка.** Ищите через `web_search` (приоритет первоисточникам, меняйте запросы) и читайте страницы через `web_fetch`. Фиксируйте URL, цитаты и опциональный `pageText` через `research_record` (субагент возвращает только `[E#]` и краткую сводку, не итоговый отчёт); дождитесь всех перед синтезом. Значимые утверждения подтверждайте двумя независимыми источниками или одним авторитетным первоисточником; расхождения указывайте явно.",
    "6. **Закрывайте пробелы.** После каждого прохода перечисляйте пробелы и доисследуйте только их, пока основные подвопросы не будут надёжно подтверждены или отмечены как неподтверждаемые.",
    "7. **Напишите и проверьте отчёт.** Структура: ответ из 3–6 предложений → доказательства по подвопросам → оговорки → `## Sources` (по одной ссылке в строке) и сводка проверки; ссылки в тексте `[source](url)` (и `[E#]`). Перед финалом вызовите `research_audit` (`saveReport: true`), получите `reportPath` и исправьте либо пометьте неподтверждённые утверждения.",
    "8. **Передайте карточкой.** Вызовите `present` с `reportPath`. По умолчанию НЕ выводите полный текст в чат: кратко сообщите о завершении, добавьте сводку проверки и предложите открыть карточку, задать вопросы или запросить правки. Полный текст в чат — только если `present` недоступен или пользователь явно попросил.",
    "9. **Закройте цель.** Если создавали `goal`, отметьте `complete` через `update_goal` только после аудита, сохранения и передачи отчёта.",
  ].join("\n"),
};

export function clampDeepResearchSubagents(value) {
  if (typeof value === "string" && value.trim() === "") return DEEP_RESEARCH_DEFAULT_SUBAGENTS;
  const n = Number(value);
  if (!Number.isFinite(n)) return DEEP_RESEARCH_DEFAULT_SUBAGENTS;
  return Math.min(Math.max(Math.round(n), 0), 8);
}

export function clampDeepResearchRounds(value) {
  if (typeof value === "string" && value.trim() === "") return DEEP_RESEARCH_DEFAULT_ROUNDS;
  const n = Number(value);
  if (!Number.isFinite(n)) return DEEP_RESEARCH_DEFAULT_ROUNDS;
  return Math.min(Math.max(Math.round(n), 1), 10);
}

const CONSTRAINTS = {
  en: {
    intro: "Agent preset mode: Deep Research\n\n###### When the user asks for research/investigation, follow these steps:\n",
    heading: "Constraints:",
    subagentsOn: (n) => `- Parallel subagents: up to ${n} at a time across sub-questions (if host provides \`subagent\`).`,
    subagentsOff: "- Do not dispatch subagents; run searches yourself.",
    rest: [
      "- Language & honesty: write in the topic's language and never invent facts or URLs.",
      "- After delivery, answer follow-ups or revise using the completed report and evidence ledger.",
    ],
  },
  zh: {
    intro: "Agent预设模式：深度研究\n\n###### 用户要求调研/研究等时，按以下步骤执行：\n",
    heading: "执行约束：",
    subagentsOn: (n) => `- 子代理并发：最多同时派发 ${n} 个（若宿主提供 \`subagent\` 工具）。`,
    subagentsOff: "- 不要派发子代理；请自行完成检索。",
    rest: [
      "- 语言与真实性：与主题语言一致，不得编造事实或 URL。",
      "- 交付后若用户继续追问或要求修订，基于已完成报告与证据账本回答或更新。",
    ],
  },
  "zh-TW": {
    intro: "Agent預設模式：深度研究\n\n###### 使用者要求調研/研究等時，按以下步驟執行：\n",
    heading: "執行約束：",
    subagentsOn: (n) => `- 子代理併發：最多同時派發 ${n} 個（若宿主提供 \`subagent\` 工具）。`,
    subagentsOff: "- 不要派發子代理；請自行完成檢索。",
    rest: [
      "- 語言與真實性：與主題語言一致，不得編造事實或 URL。",
      "- 交付後若使用者繼續追問或要求修訂，基於已完成報告與證據帳本回答或更新。",
    ],
  },
  ru: {
    intro: "Режим пресета агента: Глубокое исследование\n\n###### Когда пользователь просит провести исследование, следуйте шагам:\n",
    heading: "Ограничения:",
    subagentsOn: (n) => `- Субагенты: не более ${n} параллельно по подвопросам (если доступен \`subagent\`).`,
    subagentsOff: "- Не запускайте субагентов; выполняйте поиск самостоятельно.",
    rest: [
      "- Язык и достоверность: пишите на языке темы, не выдумывайте факты или URL.",
      "- После передачи отчёта отвечайте на вопросы и вносите правки по готовому отчёту и реестру доказательств.",
    ],
  },
};

function normalizeLang(lang) {
  const value = String(lang ?? "").trim().toLowerCase().replaceAll("_", "-");
  if (value === "zh-tw" || value === "zh-hk" || value === "zh-mo" || value.startsWith("zh-hant")) return "zh-TW";
  if (value === "en" || value.startsWith("en-")) return "en";
  if (value === "ru" || value.startsWith("ru-")) return "ru";
  return "zh";
}

export function buildDeepResearchPromptSection({
  lang = "en",
  methodsText,
  subagents = DEEP_RESEARCH_DEFAULT_SUBAGENTS,
} = {}) {
  const code = normalizeLang(lang);
  const rawMethods = String(methodsText ?? "").trim();
  const isDefaultEn = rawMethods === "" || rawMethods === DEEP_RESEARCH_METHODS.en;
  const methods = isDefaultEn ? DEEP_RESEARCH_METHODS[code] : rawMethods;
  const n = clampDeepResearchSubagents(subagents);
  const c = CONSTRAINTS[code];
  return [
    c.intro,
    methods,
    "",
    c.heading,
    n > 0 ? c.subagentsOn(n) : c.subagentsOff,
    ...c.rest,
  ].join("\n");
}
