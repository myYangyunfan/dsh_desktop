# dsh-free-search

[![ci](https://github.com/DDDMUC/dsh-free-search/actions/workflows/ci.yml/badge.svg)](https://github.com/DDDMUC/dsh-free-search/actions/workflows/ci.yml)
[![stars](https://img.shields.io/github/stars/DDDMUC/dsh-free-search?style=flat&label=Stars&color=f59e0b)](https://github.com/DDDMUC/dsh-free-search/stargazers)
[![npm](https://img.shields.io/npm/v/dsh-free-search?label=npm)](https://www.npmjs.com/package/dsh-free-search)
[![downloads](https://img.shields.io/npm/dm/dsh-free-search?label=downloads)](https://www.npmjs.com/package/dsh-free-search)
[![contributors](https://img.shields.io/badge/contributors-39-brightgreen.svg)](https://github.com/DDDMUC/dsh-free-search/graphs/contributors)
[![sources](https://img.shields.io/badge/sources-127-0ea5e9.svg)](./docs/engines.md)
[![MITNC verified](https://mitncpulse.dev/badges/1334384058.svg)](https://mitncpulse.dev/#repo/DDDMUC/dsh-free-search)

**DeepSeek Harness 的多引擎网页搜索与抓取插件：免 key 免费引擎开箱即可用，也支持可选扩展引擎、学术检索、图片搜索和独立 MCP server。**
**Multi-engine web search and fetching for DeepSeek Harness: keyless engines work out of the box, with optional keyed extensions, academic search, image search and a standalone MCP server.**

> **如果这个插件帮到你了，顺手点一颗 ⭐ Star 吧！**  
> ——年底冲刺 3000 ing  
> *If this plugin helps you, a ⭐ Star would mean a lot — aiming for 3,000 before 2026 ends!*

[中文](#中文) · [English](#english)

![设置页总览（6-Tab 分页）](https://raw.githubusercontent.com/DDDMUC/dsh-free-search/master/assets/ui-overview.png)

![图片搜索面板](https://raw.githubusercontent.com/DDDMUC/dsh-free-search/master/assets/ui-image-search.png)

![扩展与诊断](https://raw.githubusercontent.com/DDDMUC/dsh-free-search/master/assets/ui-extensions.png)

| ![右侧栏 · 搜索动态](https://raw.githubusercontent.com/DDDMUC/dsh-free-search/master/assets/ui-rightbar-activity.png) | ![右侧栏 · 搜索设置](https://raw.githubusercontent.com/DDDMUC/dsh-free-search/master/assets/ui-rightbar-session.png) |
| :---: | :---: |
| 右侧栏 · 搜索动态（含引擎耗时、来源与模型可见正文入口） | 右侧栏 · 搜索设置（来源识别、全局规则命中与临时排除） |

---

## 中文

### 主要特性

- **核心内置 37 个引擎**：21 个免 key 引擎（DuckDuckGo HTML/Lite、Bing、SearXNG、Degoog、AnySearch、Exa、Tavily、Keenable、Firecrawl、Parallel、You.com、Antigravity CLI、8 个 HTML SERP 引擎，含 360 搜索/百科/图片/新闻等）和 16 个需要 key 的引擎；由统一的 `ENGINE_REGISTRY` / `KEY_SLOTS` 驱动。
- **引擎成本标签**：**免 KEY** = 免费 + 即使没有 Key 也可用 + 无法通过填 Key 提升额度；**选 KEY** = 免费 + 即使没有 Key 也可用 + 可以通过填 Key 提升额度；**需 KEY** = 必须填 Key 后才能使用。
- **15 个可选扩展引擎 + 1 个研究工具扩展**：12 个 keyed 搜索（`webz`、`brave`、`outcrawl`、`tinyfish`、`jina`、`baidu`、`kimi`、`aliyun`、`bocha`、`linkup`、`specstream`、`tapline`）、3 个模型内置搜索（`openai`、`gemini`、`claude`）与 `deepresearch` 深度研究工具按需安装，不默认打进核心。
- **自动回退与冷却**：搜索失败会按失败类别（quota / auth / bot-wall / transient / invalid-response）分类，自动换下一个引擎并做进程内冷却；支持 `fallbackOn` 与单引擎尝试超时上限（`engineTimeoutMs`），防止单个卡住的源耗尽总预算。
- **证据摘要与每轮硬停预算**：`web_search`、`advanced_search`、`multi_search` 会自动附带零额外请求的确定性 `Evidence:` 摘要（结果数 / 独立域名数 / 去重簇数 / 日期覆盖与范围 / 查询词覆盖率，并在存在多引擎来源标记时提示 `seenIn` 不等于独立交叉证实）。「抓取与性能」新增三个默认 `0`（不限制）的每轮硬停上限：`maxSearchesPerTurn`、`maxFetchesPerTurn`、`maxCharsPerTurn`；达到上限后 `tools/pre-execute` 拒绝本轮后续联网搜索与抓取调用（本地 `file_search` / `cache_search` 不受影响），`turn/end` 自动重置。
- **工具**：核心 `web_search` / `web_fetch`，插件提供 `advanced_search`、`multi_search`、`image_search`（**7 个图搜引擎**：`auto` 智能按意图与成本分层路由——番剧截图提示词优先 `tracemoe`（要求相似度 `≥85%`，不足或失败自动回退）；偏二次元/插画/同人优先 `saucenao`（免费 `SAUCENAO_API_KEY`，Key+IP 自动冷却）→ `iqdb`（免 Key 字节上传）→ `google-vision` → `deepseek-image` → `baidu-shitu`；通用图优先 `deepseek-image` → `google-vision`（`GOOGLE_VISION_API_KEY`，`x-goog-api-key` 请求头，GCP 需绑卡，月免 1,000 次）→ `baidu-shitu`（免 Key）；`google-lens`（via SerpApi，复用 `SERPAPI_API_KEY`，免绑卡月免 250 次 / 429 停手，仅公网 URL 且错误严格脱敏）仅在显式指定或前序无结果时兜底；`tracemoe` 也支持显式指定 `engine="tracemoe"`）、`research`、`cache_search`、`file_search`（本地文本文件只读搜索）、`domain_search`、`scholar_fulltext`、`scholar_citations`、`platform_search`、`video_search`、`weather`、`free_search_test`、`parallel_fetch`。
- **工具箱模式（toolbox）**：打开后长尾工具（weather、video_search、domain_search、multi_search、image_search、research、cache_search、file_search、platform_search、free_search_test、scholar_fulltext、scholar_citations）不再各自向模型声明 schema，改由一个 `extra_search({ mode, args })` 工具到达；调用仍由被映射工具自己的定义执行，行为不变。`advanced_search` 保持独立工具。详见 [docs/tools.md](./docs/tools.md)。
- **会话与来源级引擎排除（`sessionEnginePolicy`）**：按定时调度来源（`schedule`）或 `sessionId` / 工作区 `cwd` / `agentPreset` 规则硬排除指定引擎——发起请求前直接跳过（不请求、不冷却、不计费，回退链也不会捡回，显式点名同样跳过）。全局规则在设置页「行为 → 按定时/会话排除引擎」保存后即时生效；右侧栏 `Free Search` 面板顶部可切换「搜索动态」（含 Payload 视图，可完整查看模型收到的正文与注入上下文）与「搜索设置」（查看当前会话识别来源、命中规则、最终排除项，并设置仅对当前会话生效的临时排除，重启失效）。
- **输入栏搜索引擎热切换与禁搜开关**：在 DeepSeek Harness 输入栏模型切换器左侧提供下拉菜单，无需打开设置或输入命令即可按会话切换。**「禁搜」与每个引擎均支持悬浮/点击二级菜单（「单轮」 / 「持久」）**，且不会修改全局 `provider` 或改动顶部 `systemPrompt.section`（零前缀缓存破坏）：
  - **单轮**：仅本轮生效；本轮结束（`turn/end`）后自动切回上一状态。
  - **持久**：在当前会话内长期保持（跨重启保留，记录在 `~/.dsh/free-search-web-mute.json`），直到手动切换。
  - **单次切换提醒**：每次实际发生切换或单轮恢复时，通过宿主 `runtime-context`（`agent.ctx.systemPrompt.context`，尾部 `<system-reminder>`）向模型注入一次简短提醒，注明轮次、目标模式/引擎（或禁用）以及「单轮 / 持久」，不修改系统提示词。
  - **禁搜与工具定义说明**（「禁搜」同时拦截所有联网搜索工具与 **`web_fetch`**，仅保留本地 `file_search` / `cache_search`）：
    - 在**首次对话发送前**选择「禁搜 → 持久」时，会弹窗提醒并支持通过 `agent.ctx.tools.restrict` 省略联网搜索工具定义以节省 Token（开启工具箱模式时会一并省略 `extra_search`，含其 `cache` / `file` 子模式）；若后续在本会话重新开启搜索，工具定义会被重新注入，**会破坏前缀缓存（Prefix Cache）**。
    - 在**对话已开始后**切换为「禁搜 → 持久」，或选择「禁搜 → 单轮」，仍仅在工具执行前（`tools/pre-execute`）硬拦截调用，**不会撤销工具定义**，从而保护前缀缓存不被破坏。
- **学术检索**：`domain_search engine=scholar` 跨源聚合（OpenAlex / Crossref / arXiv / Semantic Scholar / PubMed / Europe PMC / OpenAIRE / DOAJ / ChinaXiv 等）、OA 全文提取、参考文献与被引关系。详见 [docs/academic.md](./docs/academic.md)。
- **抓取质量链与安全**：直连 → 浏览器 / 原生 `Moli` 后端（含短文本回退）→ 可选元宝网页解析增强版（`fetchProTier`，默认 `off`，可选 `afterBrowser` / `beforeExa`，复用 `TENCENTCLOUD_WSA_APIKEY`，支持 JS 渲染与 ≤30MB PDF，失败不计费）→ Exa / Firecrawl / Crawl4AI → 可选 DeepSeek 兼容端点；支持可选外部 CLI 正文抽取（`extractCommand` / `extractArgs`）、可选 GitHub URL 前缀代理（`githubPrefix`）。`web_fetch` 内置 SSRF 校验（含 30s DNS 短缓存与 singleflight 去重，代理模式下消除重复校验）、代理与 PDF 处理。Parallel 兜底默认 `ask` 模式（失败后由模型先询问用户，同意才发送 URL；也可设为 `off` 关闭，MCP/stdio 仍默认 `off`）。
- **额度页签**：该页签可以只读查询引擎剩余额度或余额，但目前仅支持 **SerpApi、SearchApi、SerpBase、Tavily、Firecrawl、You.com、Linkup** 7 个引擎。设置页「额度」与右侧栏 Free Search 面板均可查看；打开时查询一次，也可手动刷新，服务端缓存 5 分钟；卡片可直接填写并保存 Key，左侧显示成本标签，右侧提供控制台链接。
- **网页设置页（7 个顶层 Tab）**：`引擎与 Key`（含 `网页搜索 / 图片搜索 / 数据源` 二级切换与 `auto` 图搜路由流图）、`工具与提示词`（工具开关、`extra_search` 工具箱、提示词四段分页）、`路由`（回退优先级、等宽对齐 `p/q` 位序、Key 故障切换、语言池）、`行为`（黑名单、安全搜索、Bing 市场、定时/会话排除、访问策略）、`抓取与性能`（概览「结果缓存」卡片可直接跳转定位）、`额度`、`扩展与诊断`（扩展安装/卸载、深度研究配置与集中收口的诊断/测速/导出/恢复默认/更新卡片）；底部保存栏精简为实色贴底（版本 + 撤销 + 保存）。
- **MCP server（stdio）**：独立 npx 运行，16 个工具（含 `image_search`），按需懒加载引擎模块，支持加载可选扩展引擎包，详见 [docs/mcp.md](./docs/mcp.md)。

### 安装

要求 **DSH 0.2.1-rc.2 到 0.4.x**（`engines.dsh` = `>=0.2.1-rc.2 <0.5.0-0`；0.4 线已在 0.4.0-alpha.1 上实测）。

```sh
# 从 npm 安装核心插件
dsh plugin --profile web add dsh-free-search

# 或者从本地 clone 安装
git clone https://github.com/DDDMUC/dsh-free-search.git
dsh plugin --profile web add /path/to/dsh-free-search
```

安装后重启：

```sh
dsh web
```

插件会对未设置或仍是官方默认的 `web.searchProvider` / `web.fetchProvider` 自动接管；如果你显式指定了其他 provider，它不会抢占。卸载前请清理 profile 里 `web` 条目的 provider 配置，详见 [docs/settings.md](./docs/settings.md)。

### 可选扩展引擎

以下 15 个需要 key 的引擎以独立 npm 扩展包提供（另有 `deepresearch` 研究工具扩展），可在设置页「扩展」区安装/卸载，也可以用一条命令装核心 + 多个扩展：

| id | 扩展包 | 需要凭据 | 时间过滤 | 说明 |
|---|---|---|---|---|
| `webz` | `dsh-free-search-engine-webz` | `WEBZ_API_TOKEN` | 支持 | Webz.io 全球新闻检索 |
| `brave` | `dsh-free-search-engine-brave` | `BRAVE_API_KEY` | 支持 | Brave 官方 Search API |
| `outcrawl` | `dsh-free-search-engine-outcrawl` | `OUTCRAWL_API_KEY` | 不支持 | Outcrawl 网页搜索 |
| `tinyfish` | `dsh-free-search-engine-tinyfish` | `TINYFISH_API_KEY` | 支持 | TinyFish 搜索 |
| `jina` | `dsh-free-search-engine-jina` | `JINA_API_KEY` | 不支持 | Jina Search |
| `baidu` | `dsh-free-search-engine-baidu` | `BAIDU_API_KEY` | 支持 | 百度千帆 AI 搜索 |
| `kimi` | `dsh-free-search-engine-kimi` | `MOONSHOT_API_KEY` | 不支持 | Kimi（Moonshot）搜索 |
| `aliyun` | `dsh-free-search-engine-aliyun` | `DASHSCOPE_API_KEY` | 不支持 | 阿里云百炼 EnhancedSearch |
| `openai` | `dsh-free-search-engine-openai` | `OPENAI_API_KEY` | 不支持 | OpenAI Responses `web_search`，按次计费，显式专用 |
| `gemini` | `dsh-free-search-engine-gemini` | `GEMINI_API_KEY`（兼容 `GOOGLE_API_KEY`） | 不支持 | Gemini Grounding with Google Search，按次计费，显式专用 |
| `claude` | `dsh-free-search-engine-claude` | `ANTHROPIC_API_KEY` | 不支持 | Claude 服务端 `web_search`，按次计费，显式专用 |
| `bocha` | `dsh-free-search-engine-bocha` | `BOCHA_API_KEY` | 支持 | 博查 AI 网页搜索（含摘要） |
| `linkup` | `dsh-free-search-engine-linkup` | `LINKUP_API_KEY` | 支持 | Linkup Agent 搜索（支持日期过滤与溯源） |
| `specstream` | `dsh-free-search-engine-specstream` | `SPECSTREAM_API_KEY` | 不支持 | SpecStream 网页搜索，按次计费，显式专用 |
| `tapline` | `dsh-free-search-engine-tapline` | `TAPLINE_API_KEY` | 支持 | Tapline Brave Search，按次计费，显式专用 |

```sh
# 核心 + 单个扩展
dsh plugin --profile web add dsh-free-search dsh-free-search-engine-brave

# 核心 + 多个扩展（含模型内置搜索扩展）
dsh plugin --profile web add dsh-free-search dsh-free-search-engine-openai dsh-free-search-engine-gemini dsh-free-search-engine-claude
```

- 1.3.0 起 `brave` / `outcrawl` / `tinyfish` / `jina` / `baidu` / `kimi` / `aliyun` 默认不在核心中；1.3.3 起 `openai` / `gemini` / `claude` 也改为扩展包。安装对应扩展后自动发现，设置页显示 `EXT` 标记。
- **模型内置搜索扩展**：`openai` / `gemini` / `claude` 标记为显式专用，即使安装也不进默认回退链、Auto 路由、语言池或自动 Multi，必须显式选择；支持 `openaiModel` / `openaiBaseUrl`、`geminiModel` / `geminiBaseUrl`、`claudeModel` / `claudeBaseUrl` 旧配置字段透传。
- **升级自动迁移**：后续版本把某个内置引擎移出核心时，只要新版包内的迁移清单声明了对应扩展，插件内一键升级会在核心升级成功后检查凭据中心 / 旧设置字段 / 环境变量：已为该引擎配置过 key 的，会自动在同一个 profile 安装对应扩展；安装失败不阻断核心升级，可在扩展区手动补装。迁移只在跨过该引擎的 `movedIn` 版本时触发一次，主动卸载后不会再被自动装回。
- **旧 key 兼容**：`BRAVE_API_KEY`→`braveApiKey`、`OUTCRAWL_API_KEY`→`outcrawlApiKey`、`TINYFISH_API_KEY`→`tinyfishApiKey`、`JINA_API_KEY`→`jinaApiKey`、`BAIDU_API_KEY`→`baiduApiKey`、`MOONSHOT_API_KEY`→`kimiApiKey`、`DASHSCOPE_API_KEY`→`aliyunApiKey`、`OPENAI_API_KEY`→`openaiApiKey`、`GEMINI_API_KEY`→`geminiApiKey`、`ANTHROPIC_API_KEY`→`claudeApiKey` 等旧配置字段仍会被外部引擎读取，无需重新填 key。
- 完整引擎列表、额度分层和扩展安装细节见 [docs/engines.md](./docs/engines.md)。

### MCP server（stdio）

同仓库自带独立 MCP server，不依赖 DSH 运行时：

```sh
npx -y -p dsh-free-search dsh-free-search-mcp
```

提供 16 个工具：`web_search`、`advanced_search`、`web_fetch`、`multi_search`、`image_search`、`domain_search`、`scholar_fulltext`、`scholar_citations`、`platform_search`、`video_search`、`research`、`cache_search`、`file_search`、`free_search_test`、`doctor`、`weather`。

#### MCP 扩展引擎

MCP server 会从自身旁边的 `node_modules` 或 `MCP_EXTENSIONS_DIR` 发现带 `dsh.freeSearch` 的扩展包，并把扩展引擎加入工具 schema 和路由：

```sh
npx -y -p dsh-free-search -p dsh-free-search-engine-brave dsh-free-search-mcp
npx -y -p dsh-free-search -p dsh-free-search-engine-openai dsh-free-search-mcp
```

```sh
MCP_EXTENSIONS_DIR=/path/to/profile/node_modules npx -y -p dsh-free-search dsh-free-search-mcp
```

扩展引擎缺 key 时只报该引擎缺少凭据，不阻断其他引擎；模型内置搜索扩展需要显式指定 engine。Claude Desktop 配置、环境变量列表和扩展发现规则见 [docs/mcp.md](./docs/mcp.md)。

### 文档

| 文档 | 内容 |
|---|---|
| [docs/engines.md](./docs/engines.md) | 内置与扩展引擎列表、额度分层、官网/key 链接 |
| [docs/settings.md](./docs/settings.md) | 设置页、配置文件、提示词分页、失败分类、抓取接管、正文抽取、代理 |
| [docs/tavily-key-failover.md](./docs/tavily-key-failover.md) | Tavily 配额错误分类、Key 冷却与同请求轮换 |
| [docs/tools.md](./docs/tools.md) | 搜索/抓取/研究/平台/视频/缓存/本地文件搜索工具、时间过滤、本地切换工具 |
| [docs/academic.md](./docs/academic.md) | 学术源、`scholar` 聚合、`scholar_fulltext`、`scholar_citations` |
| [docs/mcp.md](./docs/mcp.md) | MCP server 工具、环境变量、扩展引擎加载 |
| [docs/tests.md](./docs/tests.md) | 离线断言、覆盖范围、数据安全 |
| [docs/security.md](./docs/security.md) | 出站网络统一守卫、路径矩阵与残余风险 |
| [docs/engine-quota-tiers.md](./docs/engine-quota-tiers.md) | 逐引擎额度事实与默认池建议 |
| [docs/prompt-injection-preview.html](./docs/prompt-injection-preview.html) | 提示词注入预览 |

### 快速提示

- 初装默认优先免 key 引擎，无需任何 API key 即可搜索。
- 需要付费/模型内置引擎时在设置页填 key 或写入凭据中心 `~/.dsh/.credentials.yaml`；凭据优先级：凭据中心 > 设置页 > 环境变量。
- 修改 `web-search-free` 的配置请优先用设置页或 `/free-search-engine`，避免手改 YAML 出错。
- 测试：`npm test`（192 scripts, 2,616 checks，并行运行）；`npm run test:e2e`（Playwright 离线浏览器 E2E，11/11）。
- 生态移植：[any-free-search](https://github.com/DDDMUC/any-free-search)（Pi Roam 原生 UI 移植版）。
- 问题反馈：设置页底部「导出诊断」会下载已脱敏的诊断文本（隐藏本机路径、不含 API key），提交 issue 时请附上。
- 源码：`src/client/`、`src/server/` 经 `npm run build` 生成 `lib/client.js`、`lib/index.js`。

---

## English

### Highlights

- **37 built-in engines**: 21 keyless engines (DuckDuckGo HTML/Lite, Bing, SearXNG, Degoog, AnySearch, Exa, Tavily, Keenable, Firecrawl, Parallel, You.com, Antigravity CLI, 8 HTML SERP engines including 360 Search/Baike/Images/News, etc.) and 16 keyed engines, driven by a unified `ENGINE_REGISTRY` / `KEY_SLOTS`.
- **Engine cost tags**: **No key** = free + works without a key + adding a key cannot increase quota; **Optional key** = free + works without a key + adding a key can increase quota; **Needs a key** = a key is required before use.
- **15 optional extension engines + 1 research tool extension**: 12 keyed search engines (`webz`, `brave`, `outcrawl`, `tinyfish`, `jina`, `baidu`, `kimi`, `aliyun`, `bocha`, `linkup`, `specstream`, `tapline`), 3 model-built-in search engines (`openai`, `gemini`, `claude`), and `deepresearch`, installed only when needed.
- **Automatic fallback and cooldown**: failures are classified (quota / auth / bot-wall / transient / invalid-response), fallback moves to the next engine and cools failing engines per process; configurable with `fallbackOn` and per-engine attempt timeout (`engineTimeoutMs`) so one hung source cannot exhaust the search budget.
- **Evidence summary & per-turn hard-stop budget**: `web_search`, `advanced_search`, and `multi_search` attach a zero-request deterministic `Evidence:` summary line (results / unique domains / deduped clusters / date coverage & range / query coverage, plus a note that `seenIn` reflects multi-engine hits rather than independent corroboration). **Fetch & Perf** adds three per-turn hard-stop caps defaulting to `0` (unlimited): `maxSearchesPerTurn`, `maxFetchesPerTurn`, and `maxCharsPerTurn`; once hit, `tools/pre-execute` denies further online calls for that turn (local `file_search` / `cache_search` stay exempt) and counters reset on `turn/end`.
- **Tools**: core `web_search` / `web_fetch`; plugin tools `advanced_search`, `multi_search`, `image_search` (**7 engines**: cost-aware `auto` routing — anime screenshot hints try `tracemoe` first (`similarity ≥85%`, falling back otherwise); anime/illustration queries prefer `saucenao` (free `SAUCENAO_API_KEY`, key+IP cooldown) → `iqdb` (keyless byte upload) → `google-vision` → `deepseek-image` → `baidu-shitu`; general images prefer `deepseek-image` → `google-vision` (`GOOGLE_VISION_API_KEY` via `x-goog-api-key` header, GCP Billing required, 1,000 free/mo) → `baidu-shitu` (keyless); `google-lens` via SerpApi (reuses `SERPAPI_API_KEY`, no card, 250 free/mo, stops cleanly at HTTP 429, public URLs only, strict `api_key` redaction) runs explicitly or as a 0-hit final fallback; `tracemoe` also supports explicit `engine="tracemoe"`), `research`, `cache_search`, `file_search` (read-only local text file search), `domain_search`, `scholar_fulltext`, `scholar_citations`, `platform_search`, `video_search`, `weather`, `free_search_test`, `parallel_fetch`.
- **One-Tool Toolbox (`toolbox`)**: with the option on, the long-tail tools (weather, video_search, domain_search, multi_search, image_search, research, cache_search, file_search, platform_search, free_search_test, scholar_fulltext, scholar_citations) no longer declare their schemas to the model one by one; a single `extra_search({ mode, args })` tool reaches them, and each call still runs the mapped tool's own definition, so behaviour is unchanged. `advanced_search` stays a top-level tool (see [docs/tools.md](./docs/tools.md), Chinese).
- **Per-session / source engine exclusion (`sessionEnginePolicy`)**: hard-excludes engines for scheduled turns (`schedule` source) or rules matching `sessionId` / workspace `cwd` / `agentPreset` before any request — never called, cooled down, billed or used as fallback, even when named explicitly. Edit persistent rules under Settings → Behavior → Exclude engines by schedule or session (`.volatile()`, applies immediately). In the right sidebar `Free Search` panel, switch between "Search activity" (including a payload view showing the full model-visible search text and injected contexts) and "Search settings" to inspect detected source, matched rules and final exclusions, and apply temporary manual exclusions scoped to that session only (reset on restart).
- **Composer search-engine switcher & web-access mute**: adds a dropdown immediately left of the model selector in the DeepSeek Harness composer to switch per session without opening Settings or typing slash commands. **Both "Block web" and every engine expose a hover/click submenu with "This turn" and "Persistent"**, without mutating the global `provider` or rewriting the top `systemPrompt.section` (zero prefix-cache breakage):
  - **This turn**: applies only to the current/next turn and automatically restores the previous state on `turn/end`.
  - **Persistent**: stays active for that session (persisted across restarts in `~/.dsh/free-search-web-mute.json`) until manually switched.
  - **One-shot switch reminder**: whenever an actual switch or single-turn restore occurs, a short note is projected via DSH's `runtime-context` (`agent.ctx.systemPrompt.context`, tail `<system-reminder>`) stating the turn number, target mode/engine (or disabled), and scope (**This turn** / **Persistent**), leaving the system prompt untouched.
  - **Mute & tool-schema note** (**Block web** blocks every online search/fetch tool **including `web_fetch`**, leaving local `file_search` / `cache_search` available):
    - Selecting **Block web → Persistent** **before the first message** prompts for confirmation; once confirmed, online search tool definitions are omitted via `agent.ctx.tools.restrict` to save tokens (including `extra_search` and its `cache` / `file` modes when toolbox mode is on). Re-enabling search later in that session re-injects tool definitions and **breaks the prefix cache**.
    - Switching to **Block web → Persistent** **after a conversation has started**, or selecting **Block web → This turn**, enforces a hard denial at execution time (`tools/pre-execute`) **without removing tool schemas**, keeping the prefix cache intact.
- **Academic search**: `domain_search engine=scholar` aggregates OpenAlex / Crossref / arXiv / Semantic Scholar / PubMed / Europe PMC / OpenAIRE / DOAJ / ChinaXiv; `scholar_fulltext` and `scholar_citations` cover open-access full text and citation graphs (see [docs/academic.md](./docs/academic.md), Chinese).
- **Fetch quality chain & safety**: direct → browser / native `Moli` backend (with short-text browser fallback) → optional Yuanbao `FetchPro` tier (`fetchProTier`, defaults to `off`, options `afterBrowser` / `beforeExa`, reuses `TENCENTCLOUD_WSA_APIKEY`, JS rendering + PDFs up to 30MB, failures unbilled) → Exa/Firecrawl/Crawl4AI → optional DeepSeek-compatible endpoint; supports opt-in external CLI content extraction (`extractCommand` / `extractArgs`) and optional GitHub URL-prefix proxy (`githubPrefix`). `web_fetch` includes SSRF protection (with a 30s DNS cache and singleflight coalescing, skipping duplicate checks under proxy), proxy support and PDF handling. The Parallel fallback defaults to `ask` (prompts the user after a failed fetch before sending the URL; can be set to `off`, and MCP/stdio still defaults to `off`).
- **Quota tab**: read-only lookup of remaining quota or balance for engines — currently only **SerpApi, SearchApi, SerpBase, Tavily, Firecrawl, You.com, and Linkup** (7 engines). Available in both Settings → Quota and the right-sidebar Free Search panel; queried once on open or manually refreshed, with a 5-minute server-side cache; each card lets you enter and save a key, shows the cost tag on the left, and links to the provider console on the right.
- **Web settings (7 top-level tabs)**: **Engines & Keys** (with **Web Search / Image Search / Data Sources** sub-tabs and a visual `auto` image-routing flow), **Tools & Prompts** (tool toggles, `extra_search` toolbox, paged prompt editor), **Routing** (fallback priority with aligned `p/q` grid, key failover, language pools), **Behaviour** (blocklist, safe search, Bing market, schedule/session exclusions, access policy), **Fetch & Perf** (reachable directly from the Overview **Result cache** card), **Quota**, and **Extensions & Diag** (extension install/remove, deep research settings, and a dedicated Diagnostics & Maintenance card); solid sticky footer keeps only version, Discard, and Save.
- **MCP server (stdio)**: standalone via npx, 16 tools (including `image_search`), lazy on-demand engine module loading, loads optional extension engine packages (see [docs/mcp.md](./docs/mcp.md), Chinese).

### Installation

Requires **DSH 0.2.1-rc.2 through 0.4.x** (`engines.dsh` = `>=0.2.1-rc.2 <0.5.0-0`; the 0.4 line is tested on 0.4.0-alpha.1).

```sh
# From npm
dsh plugin --profile web add dsh-free-search

# Or from a local checkout
git clone https://github.com/DDDMUC/dsh-free-search.git
dsh plugin --profile web add /path/to/dsh-free-search
```

Restart afterwards:

```sh
dsh web
```

The plugin takes over an unset or still-default `web.searchProvider` / `web.fetchProvider`; an explicitly selected other provider is left alone. Clean provider references from the profile before uninstalling (see [docs/settings.md](./docs/settings.md), Chinese).

### Optional extension engines

These 15 keyed engines ship as separate npm extension packages (plus the `deepresearch` tool extension). Install them from the Settings → Extensions area or with one command:

| id | Package | Credential | Time filter | Notes |
|---|---|---|---|---|
| `webz` | `dsh-free-search-engine-webz` | `WEBZ_API_TOKEN` | yes | Webz.io global news search |
| `brave` | `dsh-free-search-engine-brave` | `BRAVE_API_KEY` | yes | Official Brave Search API |
| `outcrawl` | `dsh-free-search-engine-outcrawl` | `OUTCRAWL_API_KEY` | no | Outcrawl web search |
| `tinyfish` | `dsh-free-search-engine-tinyfish` | `TINYFISH_API_KEY` | yes | TinyFish search |
| `jina` | `dsh-free-search-engine-jina` | `JINA_API_KEY` | no | Jina Search |
| `baidu` | `dsh-free-search-engine-baidu` | `BAIDU_API_KEY` | yes | Baidu Qianfan AI Search |
| `kimi` | `dsh-free-search-engine-kimi` | `MOONSHOT_API_KEY` | no | Kimi (Moonshot) search |
| `aliyun` | `dsh-free-search-engine-aliyun` | `DASHSCOPE_API_KEY` | no | Aliyun Bailian EnhancedSearch |
| `openai` | `dsh-free-search-engine-openai` | `OPENAI_API_KEY` | no | OpenAI Responses `web_search`, billed per search, explicit-only |
| `gemini` | `dsh-free-search-engine-gemini` | `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) | no | Gemini Grounding with Google Search, billed per search, explicit-only |
| `claude` | `dsh-free-search-engine-claude` | `ANTHROPIC_API_KEY` | no | Claude server-side `web_search`, billed per search, explicit-only |
| `bocha` | `dsh-free-search-engine-bocha` | `BOCHA_API_KEY` | yes | Bocha AI web search with summaries |
| `linkup` | `dsh-free-search-engine-linkup` | `LINKUP_API_KEY` | yes | Linkup agent search with date filtering and grounded results |
| `specstream` | `dsh-free-search-engine-specstream` | `SPECSTREAM_API_KEY` | no | SpecStream web search, billed per search, explicit-only |
| `tapline` | `dsh-free-search-engine-tapline` | `TAPLINE_API_KEY` | yes | Tapline Brave Search, billed per call, explicit-only |

```sh
# Core + one extension
dsh plugin --profile web add dsh-free-search dsh-free-search-engine-brave

# Core + several extensions (including model-built-in search extensions)
dsh plugin --profile web add dsh-free-search dsh-free-search-engine-openai dsh-free-search-engine-gemini dsh-free-search-engine-claude
```

- Since 1.3.0 these 7 engines are not bundled in the core; since 1.3.3 `openai`, `gemini` and `claude` are extensions too. Install the matching extension and it is discovered automatically (shown with an `EXT` badge).
- **Model-built-in search extensions**: `openai` / `gemini` / `claude` are marked explicit-only; even when installed they stay out of the default fallback chain, Auto routing, language pools and automatic Multi routing. Legacy `openaiModel` / `openaiBaseUrl`, `geminiModel` / `geminiBaseUrl` and `claudeModel` / `claudeBaseUrl` config fields are forwarded as non-secret options.
- **Automatic migration on upgrade**: when a later release moves a built-in engine out of core and its package manifest declares the replacement extension, the in-plugin upgrade checks the credential center, legacy settings fields and environment variables after the core upgrade; if the engine's key is configured, it installs the extension into the same profile automatically. A failed extension install does not fail the core upgrade and can be retried from the Extensions area. Migration only triggers when crossing that engine's `movedIn` version, so a manually removed extension is not reinstalled later.
- Existing saved keys keep working through legacy config fields (`braveApiKey`, `baiduApiKey`, `openaiApiKey`, `geminiApiKey`, `claudeApiKey`, etc.).
- Full engine list, quota tiers and extension details: [docs/engines.md](./docs/engines.md) (Chinese).

### MCP server (stdio)

The repo ships a standalone stdio MCP server that does not need the DSH runtime:

```sh
npx -y -p dsh-free-search dsh-free-search-mcp
```

Tools (16): `web_search`, `advanced_search`, `web_fetch`, `multi_search`, `image_search`, `domain_search`, `scholar_fulltext`, `scholar_citations`, `platform_search`, `video_search`, `research`, `cache_search`, `file_search`, `free_search_test`, `doctor`, `weather`.

#### MCP extension engines

The MCP server discovers extension packages with `dsh.freeSearch` from its sibling `node_modules` or `MCP_EXTENSIONS_DIR`, and adds them to tool schemas and routing:

```sh
npx -y -p dsh-free-search -p dsh-free-search-engine-brave dsh-free-search-mcp
npx -y -p dsh-free-search -p dsh-free-search-engine-openai dsh-free-search-mcp
```

```sh
MCP_EXTENSIONS_DIR=/path/to/profile/node_modules npx -y -p dsh-free-search dsh-free-search-mcp
```

A missing key for one extension only fails that engine. Model-built-in search extensions stay explicit-only. Claude Desktop config, environment variables and discovery rules: [docs/mcp.md](./docs/mcp.md) (Chinese).

### Documentation

| Document | Contents |
|---|---|
| [docs/engines.md](./docs/engines.md) | Built-in and extension engines, quota tiers, links |
| [docs/settings.md](./docs/settings.md) | Settings page, config file, prompts, failure classes, fetch takeover, extraction, proxy |
| [docs/tavily-key-failover.md](./docs/tavily-key-failover.md) | Tavily quota classification, per-key cooldown and same-request rotation |
| [docs/tools.md](./docs/tools.md) | Search/fetch/research/platform/video/cache/local file search tools, time filters, local switcher |
| [docs/academic.md](./docs/academic.md) | Academic sources, `scholar` aggregation, `scholar_fulltext`, `scholar_citations` |
| [docs/mcp.md](./docs/mcp.md) | MCP tools, environment variables, extension loading |
| [docs/tests.md](./docs/tests.md) | Offline assertions and coverage |
| [docs/security.md](./docs/security.md) | Unified outbound network guard, path matrix and residual risks (Chinese) |
| [docs/engine-quota-tiers.md](./docs/engine-quota-tiers.md) | Per-engine quota facts and default pool guidance |
| [docs/prompt-injection-preview.html](./docs/prompt-injection-preview.html) | Prompt injection preview |

### Quick notes

- First install uses keyless engines; no API key is required to search.
- Credential priority: credentials center (`~/.dsh/.credentials.yaml`) > settings page > environment variables.
- Prefer the settings page or `/free-search-engine` over editing YAML by hand.
- Tests: `npm test` (192 scripts, 2,616 checks, parallel runner); `npm run test:e2e` (offline Playwright browser E2E, 11/11).
- Ecosystem port: [any-free-search](https://github.com/DDDMUC/any-free-search) (Pi Roam port with native UI).
- Bug reports: the settings page footer's "Export diagnostics" downloads a redacted report (local paths hidden, no API keys); please attach it to issues.
- Sources: `src/client/` and `src/server/` build `lib/client.js` and `lib/index.js` via `npm run build`.

[![dshq](https://raw.githubusercontent.com/DDDMUC/dsh-free-search/gh-pages/dshq.svg)](https://github.com/DDDMUC/dsh-free-search/actions/workflows/ci.yml)

## 贡献者 / Contributors

<a href="https://github.com/DDDMUC"><img src="https://github.com/DDDMUC.png?size=48" width="48" height="48" alt="DDDMUC"></a> <a href="https://github.com/chirag127"><img src="https://github.com/chirag127.png?size=48" width="48" height="48" alt="chirag127"></a> <a href="https://github.com/elexstra"><img src="https://github.com/elexstra.png?size=48" width="48" height="48" alt="elexstra"></a> <a href="https://github.com/Gongkddz"><img src="https://github.com/Gongkddz.png?size=48" width="48" height="48" alt="Gongkddz"></a> <a href="https://github.com/Troomor"><img src="https://github.com/Troomor.png?size=48" width="48" height="48" alt="Troomor"></a> <a href="https://github.com/georgeatparallel"><img src="https://github.com/georgeatparallel.png?size=48" width="48" height="48" alt="georgeatparallel"></a> <a href="https://github.com/AstrumPine"><img src="https://github.com/AstrumPine.png?size=48" width="48" height="48" alt="AstrumPine"></a> <a href="https://github.com/1411430556"><img src="https://github.com/1411430556.png?size=48" width="48" height="48" alt="1411430556"></a> <a href="https://github.com/gabsferreira"><img src="https://github.com/gabsferreira.png?size=48" width="48" height="48" alt="gabsferreira"></a> <a href="https://github.com/qirh"><img src="https://github.com/qirh.png?size=48" width="48" height="48" alt="qirh"></a> <a href="https://github.com/ToBeUnkn0wn"><img src="https://github.com/ToBeUnkn0wn.png?size=48" width="48" height="48" alt="ToBeUnkn0wn"></a> <a href="https://github.com/bibbycodes"><img src="https://github.com/bibbycodes.png?size=48" width="48" height="48" alt="bibbycodes"></a> <a href="https://github.com/gezi-wen"><img src="https://github.com/gezi-wen.png?size=48" width="48" height="48" alt="gezi-wen"></a> <a href="https://github.com/jkzero87"><img src="https://github.com/jkzero87.png?size=48" width="48" height="48" alt="jkzero87"></a> <a href="https://github.com/qzhengpyuan"><img src="https://github.com/qzhengpyuan.png?size=48" width="48" height="48" alt="qzhengpyuan"></a> <a href="https://github.com/Chsw-CC"><img src="https://github.com/Chsw-CC.png?size=48" width="48" height="48" alt="Chsw-CC"></a> <a href="https://github.com/BuvkB"><img src="https://github.com/BuvkB.png?size=48" width="48" height="48" alt="BuvkB"></a> <a href="https://github.com/openviking-superagent"><img src="https://github.com/openviking-superagent.png?size=48" width="48" height="48" alt="openviking-superagent"></a> <a href="https://github.com/winson-young"><img src="https://github.com/winson-young.png?size=48" width="48" height="48" alt="winson-young"></a> <a href="https://github.com/soffits"><img src="https://github.com/soffits.png?size=48" width="48" height="48" alt="soffits"></a> <a href="https://github.com/starfallhour"><img src="https://github.com/starfallhour.png?size=48" width="48" height="48" alt="starfallhour"></a> <a href="https://github.com/bigmalove"><img src="https://github.com/bigmalove.png?size=48" width="48" height="48" alt="bigmalove"></a> <a href="https://github.com/Specstreamai"><img src="https://github.com/Specstreamai.png?size=48" width="48" height="48" alt="Specstreamai"></a> <a href="https://github.com/SxyLao1"><img src="https://github.com/SxyLao1.png?size=48" width="48" height="48" alt="SxyLao1"></a> <a href="https://github.com/gardenerHan"><img src="https://github.com/gardenerHan.png?size=48" width="48" height="48" alt="gardenerHan"></a> <a href="https://github.com/heydryft"><img src="https://github.com/heydryft.png?size=48" width="48" height="48" alt="heydryft"></a> <a href="https://github.com/taohaoran01-bit"><img src="https://github.com/taohaoran01-bit.png?size=48" width="48" height="48" alt="taohaoran01-bit"></a> <a href="https://github.com/negineri"><img src="https://github.com/negineri.png?size=48" width="48" height="48" alt="negineri"></a> <a href="https://github.com/traveller1974"><img src="https://github.com/traveller1974.png?size=48" width="48" height="48" alt="traveller1974"></a> <a href="https://github.com/lingdiansr"><img src="https://github.com/lingdiansr.png?size=48" width="48" height="48" alt="lingdiansr"></a> <a href="https://github.com/kirito0000001"><img src="https://github.com/kirito0000001.png?size=48" width="48" height="48" alt="kirito0000001"></a> <a href="https://github.com/qikairo7"><img src="https://github.com/qikairo7.png?size=48" width="48" height="48" alt="qikairo7"></a> <a href="https://github.com/googio"><img src="https://github.com/googio.png?size=48" width="48" height="48" alt="googio"></a> <a href="https://github.com/Soulize"><img src="https://github.com/Soulize.png?size=48" width="48" height="48" alt="Soulize"></a> <a href="https://github.com/HuanLinOTO"><img src="https://github.com/HuanLinOTO.png?size=48" width="48" height="48" alt="HuanLinOTO"></a> <a href="https://github.com/dvchd"><img src="https://github.com/dvchd.png?size=48" width="48" height="48" alt="dvchd"></a> <a href="https://github.com/tom613951"><img src="https://github.com/tom613951.png?size=48" width="48" height="48" alt="tom613951"></a>

## License

[MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE)
