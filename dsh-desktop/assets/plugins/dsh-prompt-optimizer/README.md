<div align="center">
  <img src="docs/assets/logo.svg" alt="dsh-prompt-optimizer" width="76" height="76" />

  <h1>dsh-prompt-optimizer</h1>

  <p>
    <strong>DeepSeek Harness 提示词优化插件</strong><br />
    在发送栏旁一键诊断与改写草稿 — SSE 流式上屏、上下文感知、可随时撤回。
  </p>

  <p>
    <a href="https://github.com/Y1X1n/dsh-prompt-optimizer/releases/latest"><img src="https://img.shields.io/github/v/release/Y1X1n/dsh-prompt-optimizer?style=flat-square&label=Release&color=4D6BFE" alt="Release" /></a>
    <a href="https://github.com/Y1X1n/dsh-prompt-optimizer/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Y1X1n/dsh-prompt-optimizer/ci.yml?style=flat-square&label=CI" alt="CI" /></a>
    <a href="https://www.npmjs.com/package/@y1x1n/dsh-prompt-optimizer"><img src="https://img.shields.io/npm/v/@y1x1n/dsh-prompt-optimizer?style=flat-square&label=npm&color=cb3837" alt="npm" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square" alt="License: MIT" /></a>
    <a href="https://github.com/Y1X1n/dsh-prompt-optimizer/stargazers"><img src="https://img.shields.io/github/stars/Y1X1n/dsh-prompt-optimizer?style=flat-square&logo=github" alt="Stars" /></a>
    <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square" alt="PRs Welcome" /></a>
  </p>

  <p>
    <strong>简体中文</strong> ·
    <a href="README.en.md">English</a> ·
    <a href="README.simple.md">🐣 小白三分钟指南</a>
  </p>

  <p>
    <a href="#快速安装">快速安装</a> ·
    <a href="#核心特性">核心特性</a> ·
    <a href="#界面预览">界面预览</a> ·
    <a href="#配置说明">配置说明</a> ·
    <a href="#工作原理">工作原理</a> ·
    <a href="#兼容性">兼容性</a> ·
    <a href="#常见问题">常见问题</a>
  </p>
</div>

<br />

<div align="center">
  <img src="docs/screenshots/optimize-panel.png" alt="结果面板：五维诊断与优化稿流式上屏，支持替换、撤回与复制" width="100%" />
  <p><sub>完整模式实拍：输入草稿 → 点击发送栏 <strong>✨ 优化</strong> → SSE 流式输出五维诊断与改写稿，徽章实时展示实际路由与耗时。</sub></p>
</div>

> [!TIP]
> **第一次使用 DSH 插件？** 直接查看 [🐣 小白三分钟指南](README.simple.md) — 全程大白话，三步装好即用。

---

## 为什么需要它

在输入框里随手写一句「帮我写个请假条」或「帮我把刚才的暗号写成提示语」，往往要么过于笼统导致模型反问三连，要么手动补全结构太打断心流。`dsh-prompt-optimizer` 直接嵌入 DeepSeek Harness 输入栏，不切页面、不弹窗，默认复用当前会话的模型路由，把随手草稿变成结构清晰、忠于原意的提示词：

| 场景 | 你的草稿 | 优化策略与效果 |
| --- | --- | --- |
| **新会话 / 无上下文** | `帮我写个请假条` | **结构模板改写**：自动补全任务目标、必填要素、约束与输出格式；缺失的姓名/日期等信息以 `[待补充…]` 标注，绝不替你编造。 |
| **多轮对话 / 有上下文** | `帮我把这个暗号写成一句好记的提示语` | **意图提炼 + 顺势润色**：自动结合近期对话（如前文提到的暗号「蓝鲸7734」），保留原始表达框架直接打磨，不硬套模板，也不重提已否决的方向。 |

---

## 快速安装

安装前可运行 `dsh --version` 确认版本。DSH `0.4.0-rc.1` 的 npm CLI 要求 Node.js `^24.22.3 || >=26.13.1`；官方桌面端请使用应用自带的 CLI 与 `desktop` profile。

### 1. 从 npm 安装（推荐，最简）

**Web 版（npm CLI）**

```sh
dsh plugin --profile web add @y1x1n/dsh-prompt-optimizer
```

重启 `dsh web` 并刷新浏览器页面即可看到输入框旁的 **✨ 优化** 按钮。

**官方桌面端（Windows PowerShell 示例）**

桌面应用首次启动初始化 `desktop` profile 后，**完全退出应用**，使用应用安装目录自带的 CLI 安装后再重新打开（请将 `E:\Deepseek-Harness` 替换为你的实际安装目录；macOS / Linux 请使用对应应用目录内的 CLI，不要用 npm 版 CLI 管理 `desktop` profile）：

```powershell
& 'E:\Deepseek-Harness\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add @y1x1n/dsh-prompt-optimizer
```

### 2. 从 GitHub Release 安装（tarball，免构建）

前往 [Releases 页面](https://github.com/Y1X1n/dsh-prompt-optimizer/releases/latest) 下载 `y1x1n-dsh-prompt-optimizer-<版本号>.tgz`，在下载目录执行：

```sh
dsh plugin --profile web add ./y1x1n-dsh-prompt-optimizer-<版本号>.tgz
```

<details>
<summary><strong>更多安装方式（GitHub 源码 / 本地构建）与卸载</strong></summary>

#### 从 GitHub 安装

```sh
dsh plugin --profile web add github:Y1X1n/dsh-prompt-optimizer
```

本包通过 `prepare` 脚本自包含构建（仅需 Node，不依赖 monorepo）。pnpm ≥10 首次安装会拦截构建脚本，按终端提示将包名加入对应 profile 的 `pnpm-workspace.yaml` `allowBuilds` 后重试即可。建议锁定 commit：`github:Y1X1n/dsh-prompt-optimizer#<sha>`。

#### 本地源码构建为 tarball 安装

```sh
cd dsh-prompt-optimizer
npm install --legacy-peer-deps   # prepare 钩子自动构建 lib/
npm pack                          # 产出 y1x1n-dsh-prompt-optimizer-<version>.tgz
dsh plugin --profile web add ./y1x1n-dsh-prompt-optimizer-<version>.tgz
```

> **Windows 注意**：`dsh plugin add ./目录` 通过 pnpm `link:` 安装时会将盘符冒号误解析为协议分隔符，导致生成失效符号链接、插件不加载。Windows 本地安装请使用上方的 `.tgz` tarball；目录链接形式在 macOS / Linux 正常。

#### 卸载

```sh
dsh plugin --profile web remove @y1x1n/dsh-prompt-optimizer
```

卸载或升级后需**重启 `dsh web`**（桌面端需重启应用）并刷新页面生效。

</details>

---

## 核心特性

### 顺手无打断的流式交互
- **原生内嵌，实时上屏**：发送栏工具行右侧新增 **✨ 优化** 按钮（空输入禁用、运行中带呼吸动画）；点击后在输入框上方展开 Dock 面板，SSE 逐段流式推送，实时展示当前阶段（等待模型响应 / 分析诊断 / 输出优化稿）与已用秒数。
- **优化稿先行，快慢自选**：默认开启**快速模式**（仅输出优化稿，输出 token 与等待时间约减半）；切换为**完整模式**时先流式输出优化稿，随后补上五维诊断（目标清晰度 / 上下文 / 约束 / 结构 / 输出规格），等待期即可复制取走。
- **安全回填与一键撤回**：支持**替换输入框**（替换后支持一键**撤回**，继续手动编辑时撤回入口自动失效）、**复制**、**重新优化**与**关闭**；发送消息或清空输入框时面板自动收起。
- **Esc 取消不丢内容**：流式生成中按 `Esc` 立即定格并保留已生成内容，可直接审阅、复制或重新优化；非加载态按 `Esc` 关闭面板。
- **细节打磨**：按会话隔离不串页；流式输出自动贴底滚动（向上翻阅自动暂停，滚回底部恢复）；全面采用 Harness 官方 `--dsw-alias-*` 设计令牌，自动跟随明暗主题与中/英文界面语言。

### 双策略改写与保真引擎
- **上下文感知双策略**：空会话或关闭上下文时走**结构模板**（角色 / 任务 / 约束 / 输出格式）；有近期对话时自动切换为**提炼目的 + 顺势润色**——抓取最近 ≤8 条 / 1600 字符对话（**用户消息优先保底**，防止 agentic 工具步骤挤掉你的真实诉求），保留原草稿框架，不重复追问已知信息，且绝不重提**已否决方向**。上下文仅供理解意图，元提示词明确禁止模型直接回答对话。
- **保真纪律**（借鉴 `Fishsb/dsh-prompt-enhancer`）：坚守语义等价底线，推断处以「如无特别说明 / 默认」清晰标注；输出前逐要素**保真自检**防漂移，且自检优先于长度纪律（简单任务目标 500 字符内，不复述原稿、不加多余解释），并附 few-shot 示例稳定输出风格。
- **轻量记忆链**：在插件产出的优化稿上继续修改后再点「优化」，自动携带上一轮结果作为延续参考（沿用已确认决策，只围绕改动处调整）；同文重试、跨会话、完整模式格式退化结果不携带，发送或关闭面板后自然归零（跟随「携带上下文」开关）。
- **斜杠命令安全**：输入 `/goal 帮我……` 时仅优化正文，替换输入框时自动拼回命令前缀；仅有命令无正文时直接提示并拦截无效请求。

### 模型路由与容错韧性
- **灵活路由与自动回退**：默认每次点击实时读取当前会话的 `provider/model`，也可在设置卡固定模型；支持配置**回退模型**，主路由零产出失败时自动 failover，并在徽章标注「已回退」及悬停失败原因；内置**测试连接**（32 token / 20s 探活）。
- **推理模型与长草稿友好**：默认将推理强度钳制到**最低档**（显著缩短推理模型首字空等）；默认开启**输出上限自适应**（按本地 token 估算自动抬升上限，完整模式 ×2 / 快速模式 ×1.5，最高 32768），真截断时仍展示已生成内容并给出提示。
- **格式容错与超时看门狗**：兼容标记空白变体（如 `<<< ANALYSIS >>>`）；快速模式对不输出标记的第三方/免费模型完全友好，原始流实时逐字预览且不弹误报警示；客户端内置**超时看门狗**（配置超时 + 5s 余量），避免网络黑洞导致无限转圈。

---

## 界面预览

| DSH 0.4 浅色主题 · 上下文感知优化 | DSH 0.4 原生设置卡与连通性探活 |
| :---: | :---: |
| ![DSH 0.4 浅色主题上下文感知优化](docs/screenshots/dsh-040-rc1-optimize.png) | ![DSH 0.4 设置页与连接测试](docs/screenshots/dsh-040-rc1-settings.png) |
| **深色主题 · 发送栏空闲态** | **深色主题 · 上游错误完整透传** |
| ![发送栏空闲态：优化按钮位于模型选择旁](docs/screenshots/composer-idle.png) | ![面板错误态：上游模型错误完整透传并支持一键重试](docs/screenshots/panel-error.png) |

---

## 配置说明

**设置入口**：
- **DSH 0.3 / 0.4**：左侧栏 **插件 → 已安装插件 → 提示词优化**
- **DSH 0.2**：**设置 → 内置插件 → 提示词优化**
- **DSH 0.1**：**设置 → 插件配置 → 提示词优化**

所有字段均采用 `.volatile()` 原位更新，**修改设置无需重启插件**；设置卡底部支持撤销当前页面会话内最近 20 次修改。

| 分组 | 设置项 | 默认值 | 可选值 / 范围 | 说明 |
| --- | --- | --- | --- | --- |
| **模型** | 优化用模型 | 跟随当前会话 | 模型目录任意路由 | 留空时每次点击实时读取会话模型；支持手动 `↻ 刷新` 目录 |
| **模型** | 回退模型 | 无 | 模型目录任意路由 | 主路由未产出任何内容即失败时自动切换，面板徽章显示原因 |
| **模型** | 模型连通性 | — | 一键「测试连接」 | 按当前生效路由发送 32 token / 20s 探活，显示实际路由与耗时 |
| **调用参数** | 输出语言 | `中文` | `中文` / `English` | 优化结果与诊断使用的语言（界面文案自动跟随 DSH 语言） |
| **调用参数** | 优化模式 | `快速` | `快速` / `完整` | 快速仅输出优化稿（耗时与 token 约减半）；完整额外输出五维诊断 |
| **调用参数** | 推理强度 | `最低档` | `最低档` / `跟随会话` | 最低档按强度序数钳制，大幅缩短推理模型首字前空等 |
| **调用参数** | 最大输出 Token | `8192` | `1024`–`32768` | 单次优化调用的基础输出上限 |
| **调用参数** | 超时时间（秒） | `120` | `10`–`600` | 单次调用总时长上限（客户端看门狗另加 5s 余量） |
| **调用参数** | 采样温度 | `0.2` | `0`–`2` | 优化属格式化任务，低温输出更稳定，通常无需调整 |
| **上下文** | 携带上下文 | `开启` | 开 / 关 | 抓取近期会话作为参考（最多 8 条 / 1600 字符），关闭后仅看草稿 |
| **上下文** | 输出上限自适应 | `开启` | 开 / 关 | 长草稿按估算 token 自动抬升上限（最高 32768），减少截断 |

---

## 工作原理

- **Host 侧**（`src/index.ts`）：注册 `POST /dsh-prompt-optimizer/optimize`（SSE 流式）与 `POST /dsh-prompt-optimizer/test-model`（探活）两条路由，通过 `ctx.llm` 执行「改写 + 诊断」。
- **Client 侧**（`src/client/`）：通过 `conversation.input.right` 挂载发送栏按钮、`conversation.input.dock` 挂载结果面板，并按宿主版本自动适配设置页槽位。

```mermaid
flowchart TD
    A["点击发送栏 ✨ 优化"] --> B["Client：拆分斜杠前缀 · 读取会话模型 · 抓取近期上下文"]
    B --> C["POST /dsh-prompt-optimizer/optimize（SSE）"]
    C --> D{"Host 路由解析与策略分叉"}
    D -->|"无上下文"| E1["结构模板策略：角色 / 任务 / 约束 / 输出格式"]
    D -->|"有上下文"| E2["意图润色策略：提炼诉求 · 不套模板 · 排除已否决方向"]
    E1 --> F["ctx.llm.stream()：低温 · 最低推理档 · 零产出自动回退"]
    E2 --> F
    F --> G["SSE 实时流式推送：优化稿先行 · 完整模式追加五维诊断"]
    G --> H["结果面板：一键替换（可撤回）· 复制 · 续改记忆链 · Esc 保留进度"]
```

---

## 兼容性

声明支持的 DSH 版本范围：`>=0.1.0-rc.7 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0`（当前最新版本 **v0.8.0**，类型基线钉版至 DSH `0.4.0-rc.1` / Cordis `4.3` / Schemastery `3.20` / React `19`）。

| DSH 系列 | 优化路由与流式 | 设置页与模型目录 | 会话上下文 | 鉴权与关键适配 | 适配详情 |
| --- | --- | --- | --- | --- | --- |
| **0.4.x**（`0.4.0-rc.1`） | ✅ 真实模型 E2E 验证 | ✅ 插件详情页；优先 `remote:models` | ✅ 会话事件窗口 | 需宿主登录 + 来源围栏 | [0.4.0-rc.1 适配记录](docs/dsh-040-rc1-diff.md) |
| **0.3.x**（`rc.1`–`rc.4`） | ✅ Web E2E + 回落回归 | ✅ 插件详情页；回落 `remote.models` | ✅ 会话事件窗口 | 需宿主登录 + 来源围栏 | [0.3.0-rc.4](docs/dsh-030-rc4-diff.md) · [rc.2](docs/dsh-030-rc2-diff.md) · [rc.1](docs/dsh-030-rc1-diff.md) |
| **0.2.x**（`0.2.0`–`0.2.2-rc.5`） | ✅ Web + 桌面端实测 | ✅ `settings.plugins.tab`；旧 RPC 目录 | ✅ 会话事件窗口（v0.6.0+） | 来源围栏 + `--trusted-host` | [0.2.2-rc.5](docs/dsh-022-rc5-diff.md) · [rc.3](docs/dsh-022-rc3-diff.md) · [rc.1](docs/dsh-022-rc1-diff.md) |
| **0.1.x**（`0.1.0-rc.7`–`0.1.5`） | ✅ Web 实测 | ✅ `settings.plugin.item` / 旧设置 API | 降级（无 `ctx.sessions`） | 来源围栏 | [v0.3.17](docs/release-v0.3.17.md) |

<details>
<summary><strong>展开完整逐版本兼容性矩阵（15 个历史版本）</strong></summary>

| dsh 版本 | 优化路由 / 模型调用 | 设置页（含 GitHub 入口） | 发送栏按钮 / 结果面板 | 携带会话上下文 |
| --- | --- | --- | --- | --- |
| **0.4.0-rc.1（Web）** | ✅ 真实模型流式优化，32.5s 产出优化稿 | ✅ 插件详情设置卡、模型目录下拉与刷新、连接测试、GitHub 链接 | ✅ 优化按钮、结果面板、替换、撤回、Esc 关闭与取消 | ✅ 用户与助手消息 |
| **0.3.0-rc.4（Web）** | ✅ 真实模型回归（4.2s）+ 模拟模型验证 | ✅ 插件详情、连接测试 | ✅ 替换、撤回与 Esc 取消 | ✅ 用户与助手消息 |
| **0.3.0-rc.2（Web）** | ✅ 本地模拟模型，真实 SSE | ✅ 插件详情、固定模型与连接测试 | ✅ 替换、撤回与 Esc 取消 | ✅ 用户与助手消息 |
| **0.3.0-rc.1（Web）** | ✅ 本地模拟模型，真实 SSE | ✅ 插件详情页、持久化、连接测试 | ✅ 替换和撤回 | ✅ 用户与助手消息 |
| **0.2.2-rc.5（Web + rc.5 CLI）** | ✅ 实测（成功产出优化稿） | ✅ 实测（标签页 + 设置卡读写 + 连接测试） | ✅ 实测 | ✅ 契约核对 |
| **0.2.2-rc.3（Web + 桌面端运行时）** | ✅ 实测（v0.6.5，成功产出优化稿） | ✅ 实测（标签页 + 设置卡读写） | ✅ 实测 | ✅ 契约核对 |
| **0.2.2-rc.1（Web + 桌面端运行时）** | ✅ 实测（v0.6.4，成功产出优化稿） | ✅ 实测（标签页 + 设置卡读写） | ✅ 实测 | ✅ 契约核对 |
| **0.2.1-rc.5（Web + 桌面端运行时）** | ✅ 实测（成功产出优化稿） | ✅ 实测（标签页 + 设置卡渲染） | ✅ 实测 | ✅ 契约核对 |
| **0.2.1-rc.3（Web + 桌面端运行时）** | ✅ 实测（路由 / SSE / 错误态） | ✅ 实测（标签页 + 设置卡读写） | ✅ 实测 | ✅ 契约核对 |
| **0.2.1-rc.2（Web + 官方桌面端）** | ✅ 产物核对 | ✅ 产物核对（含槽位注册修复） | ✅ 产物核对 | ✅ 新增可用 |
| **0.2.0-rc.2（Web + 官方桌面端）** | ✅ 实测 | ✅ 实测 | ✅ 实测 | ✅ |
| **0.1.5-rc.2 / 0.1.5-rc.1** | ✅ 实测 | ✅ 实测 | ✅ 实测 | 降级（无 `ctx.sessions`） |
| **0.1.2-rc.1 / 0.1.2-alpha.5** | ✅ 实测 | ✅ 实测 | ✅ 实测 | 降级（无 `ctx.sessions`） |
| **0.1.1-rc.2 及以下（0.1.0-rc.7+）** | ✅ 实测 | ✅ 实测 | ✅ 实测 | 降级（无 `ctx.sessions`） |

</details>

<details>
<summary><strong>展开跨版本工程适配与架构说明</strong></summary>

- **DSH 0.4 模型目录服务键（v0.8.0）**：0.4 将 Cordis 关联服务键由点号改为冒号分隔，设置卡优先 `ctx.get('remote:models')`，缺席回落 `remote.models`，两者皆无才走旧 `session/modelCatalog` RPC；会话模型实时查询沿用 `ctx.modelDirectories.directoryFor(sessionId).load()`。
- **DSH 0.2+ 挥发配置与双槽位守卫（v0.4.0 / v0.6.0）**：Config 全字段声明 `.volatile()` 原位更新，修改设置不重挂载插件；各版本设置槽位（`plugins.bundle.config`、`settings.plugins.tab`、`settings.plugin.item`）分别独立 `slots.inject`，避免旧槽位被移除时触发同步抛错。
- **会话历史事件窗口（v0.6.0）**：DSH 0.2+ 通过 `ctx.sessions.binding(sessionId).eventSource` 读取宿主尾部事件页并提炼最近 4 条用户消息 + 4 条助手回复（独立可选 inject，0.1.x 静默降级）。
- **发送即关闭语义（v0.6.4）**：接入 DSH 0.2.2 `InputState.phase === 'sending'`，点击发送立即关闭面板，旧宿主自动保持原判定。
- **opencode 会话头兜底（v0.4.0 / v0.5.0）**：优化请求携带真实 `sessionId` 供 Host 标注（计量归属准确）；宿主未向槽位投递 `sessionId` 时 Host 自动兜底 `prompt-optimizer-one-shot`，探活标注固定合成 id，满足 `opencode-go` 的 `x-opencode-session` 请求头要求。
- **HTTP 载体与反向代理**：Host 同时通过 `ctx.inject` 探测 `webServer` / `httpServer`（不做静态硬依赖，避免拖垮宿主启动）；前端使用相对路径兼容 `--public-url` 子路径；反代部署需使用 `dsh web --trusted-host <域名>` 并保留原始 `Host` 与登录 `Cookie`。
- **前后端同版本要求**：SSE 协议为插件内部约定，升级后请重启 `dsh web` 并刷新浏览器页面。

</details>

---

## 常见问题

<details>
<summary><strong>点了「优化」没有反应？</strong></summary>

打开浏览器 Console 查看 `[dsh-prompt-optimizer]` 开头的日志。常见原因：尚未在 **设置 → 模型** 配置任何提供方，或面板依赖的上游槽位尚未就绪（刷新页面即可）。
</details>

<details>
<summary><strong>提示「未找到可用模型」？</strong></summary>

当前会话未选择可路由的模型，且设置卡中也未固定模型，补齐其一即可。也可打开插件设置卡点击 **测试连接** 确认路由连通。
</details>

<details>
<summary><strong>模型目录加载失败？</strong></summary>

确认 DSH 已正常登录且 Host / Client 为同一版本。DSH 0.3 / 0.4 的 `models/catalog` 由 `dsh-api-settings-controller` 提供，自定义 profile 需包含该组件；修复后点击 **↻ 刷新**。
</details>

<details>
<summary><strong>优化结果被截断？</strong></summary>

面板会提示已触及上限。默认开启的「输出上限自适应」已按草稿长度自动抬升上限；若仍不足，可在设置卡中调高 **最大输出 Token**（最高 `32768`）。
</details>

<details>
<summary><strong>切换会话模型后没生效？</strong></summary>

每次点击都会实时查询当前会话模型。请先确认设置卡中的 **优化用模型** 处于「跟随当前会话」（固定模型会覆盖会话选择）；若仍异常，请检查 Console 是否有 `会话模型查询失败` 警告（此时会回退到宿主默认模型）。
</details>

<details>
<summary><strong>偶发超时或 RATE_LIMIT 失败？</strong></summary>

瞬态错误重试由宿主在**提供方层**统一管理（DSH 0.1.1+ 默认覆盖 `RATE_LIMIT / SERVER / TIMEOUT / TRANSPORT / EMPTY_RESPONSE`）。请前往 **设置 → 模型 → 对应提供方** 调整重试次数与退避策略；本插件的「超时时间」仅限制单次调用的总时长。
</details>

<details>
<summary><strong>opencode（opencode-go）模型仍提示「缺少请求头」？</strong></summary>

需同时满足插件 **v0.5.0+** 与 DSH **0.2+**（pi-ai 适配器才会按 `GenerateOptions.sessionId` 注入 `x-opencode-session`）。运行 `dsh plugin --profile <profile> list` 确认版本，升级后重启宿主并刷新页面。
</details>

<details>
<summary><strong>找不到插件设置卡，或卸载后按钮还在？</strong></summary>

- **设置卡位置**：DSH 0.3 / 0.4 在左侧 **插件 → 已安装插件 → 提示词优化**；DSH 0.2 在 **设置 → 内置插件**；DSH 0.1 在 **设置 → 插件配置**。
- **卸载 / 安装未生效**：插件集合变更必须**重启 `dsh web`**（桌面端需完全退出重开），仅刷新网页不够。
</details>

---

## 测试与验证

### 最新端到端验证（v0.8.0）
- **DSH `0.4.0-rc.1` Web（真实模型，17/17 通过）**：在独立临时 `DSH_HOME` + 无头 Chrome 下实测 `remote:models` 目录（70 项）、固定模型与刷新、连通性探活、流式优化、携带会话上下文（抓包验证 `context` 含上一轮 `user`/`assistant` 对话）、替换/撤回、Esc 关闭与流式取消、GitHub 入口 `href`，以及未登录 `401`、跨站 `403`、空文本 `400`；插件零告警、控制台零报错。
- **DSH `0.3.0-rc.4` Web（真实模型回归，7/7 通过）**：验证同一 v0.8.0 包在 0.3 下无缝回落 `remote.models` 与完整优化链路。
- 详见 [DSH 0.4.0-rc.1 适配与实测记录](docs/dsh-040-rc1-diff.md)。

### 自动化测试（5 套 / 106 项检查，CI 覆盖 Ubuntu & macOS）

| 测试套件 | 检查项 | 覆盖范围 |
| --- | :---: | --- |
| `test/smoke.mjs` | 38 | Host 路由、0.3/0.4 鉴权、模型路由优先级与回退、SSE 流与错误隔离、并发 429、截断/超时、推理钳档、来源围栏与 `trustedHosts` |
| `test/prompt.test.mjs` | 25 | 元提示词策略分叉、标记变体与双顺序解析、思考块剥离、流式实况与缓冲压缩、CJK token 估算、上下文预算与记忆链 |
| `test/controller.test.mjs` | 29 | 客户端状态机、SSE 帧解析与容错、撤回流转、斜杠前缀保留、取消保留、超时看门狗、用户消息保底取样、发送即关闭 |
| `test/slot-guard.test.mjs` | 6 | 基于上游真实 `SlotCore` 验证跨 0.1 / 0.2 / 0.3 / 0.4 多槽位独立注册与防重挂载 |
| `test/upstream-contract.test.mjs` | 8 | 24 个钉版类型包 + `dsh-llm` 版本守卫、composer / 插件详情 / 会话窗口契约与新旧模型目录回落优先级 |

<details>
<summary><strong>展开历史版本实测归档（v0.3.9 – v0.7.2）</strong></summary>

- **v0.7.2**（DSH `0.3.0-rc.4` Web / Edge）：本地模拟模型验证插件详情、连接测试、流式优化、替换/撤回、Esc 取消、发送即关闭与会话上下文（[记录](docs/dsh-030-rc4-diff.md)）。
- **v0.6.7**（反代 + `--trusted-host`）：真实 HTTP 围栏验证，已声明域名放行并成功产出优化稿，未声明 Host / 跨站 Origin 仍 403，冗余 `:443` 不再误判（[记录](docs/release-v0.6.7.md)）。
- **v0.6.3 – v0.6.6**（DSH `0.2.1-rc.5` / `0.2.2-rc.1` / `0.2.2-rc.3` / `0.2.2-rc.5`）：真实 Web 端到端产出优化稿（2.6s–13.4s），设置读写持久化到 `cordis.patch.yml`，零控制台错误（[0.2.2-rc.5](docs/dsh-022-rc5-diff.md) · [rc.3](docs/dsh-022-rc3-diff.md) · [rc.1](docs/dsh-022-rc1-diff.md) · [0.2.1-rc.5](docs/dsh-021-rc5-diff.md)）。
- **v0.6.2**（DSH `0.2.1-rc.3`）：官方桌面端运行时实测槽位、设置落盘与 SSE 上游错误透传（[记录](docs/dsh-021-rc3-diff.md)）。
- **v0.3.9 – v0.4.0**（DSH `0.1.0-rc.8` – `0.2.0-rc.2` + 第三方无标记免费模型）：完成全链路实测与 macOS 自动化实测。

</details>

---

## 安全说明

- **鉴权要求**：优化与连通性探活均可能产生真实模型费用。DSH 0.3 / 0.4 两条接口均强制要求登录且仅接受宿主所有者身份（旧版宿主无此层校验）。
- **来源围栏（防 CSRF / DNS Rebinding）**：携带 `Origin` 头的浏览器 POST 必须与 `Host` 同源，且 `Host` 须为回环地址、本机实际地址或经 `--trusted-host` 声明的域名，否则返回 `403`；不带 `Origin` 的命令行调用不受影响。
- **反代与公网部署**：使用自定义域名反代时请配置 `dsh web --trusted-host <域名>`，同时妥善保护登录链接、启用 TLS，并在反代层配置额外认证与限流。
- **并发与连接保护**：优化路由限制同时最多 **3** 个在途调用（超出直接 `429`）；SSE 阶段每 **15 秒**发送 `: ping` 注释帧心跳，防止反代/隧道空闲掐断。
- **零密钥持有**：插件不保存任何 API Key，所有调用均经由 Harness 已配置的 `ctx.llm` 路由发出。

---

## 本地开发

```sh
npm install --legacy-peer-deps   # 安装依赖并触发 prepare 构建
npm run sync:types               # 同步 DSH 客户端类型包
npm run typecheck                # TypeScript 类型检查 (tsc --noEmit)
npm run build                    # 构建 lib/{index,client,prompt,controller}.js
npm test                         # 运行全部 5 套测试（106 项检查）
```

<details>
<summary><strong>展开开发细节（sync:types 原理、实证探针与目录结构）</strong></summary>

#### 提示词实证探针

运行 `node scripts/prompt-probe.mjs 0` 可对本地运行中的实例发起一次真实优化（支持 `PROBE_ROUTE=provider/model` 指定路由）。DSH 0.3 / 0.4 请将 `dsh web` 输出的完整登录地址临时放入环境变量 `PROBE_WEB_URL`，用后清除，切勿写入仓库或日志。

#### 关于 `sync:types`

上游 monorepo 仅发布了部分 `@deepseek-ai/*` 包（其余为 `publishConfig: restricted`），无法直接通过 npm 解析客户端类型传递依赖。`scripts/sync-types.mjs` 会：
1. 对已发布的 24 个钉版包执行 `npm pack` 并直接解压至 `node_modules`；
2. 扫描 `.d.ts` 中引用的未发布包（如 `dsh-type-meta`），生成最小可解析占位包。

这些包仅用于编译期类型检查；运行期 `react` 与 `@deepseek-ai/*` 均由 Harness 宿主提供。

#### 目录结构

```text
dsh-prompt-optimizer/
├── package.json                 # dsh.bundle + dsh.client 双 manifest
├── cordis.patch.yml             # 组合层：挂载 Host 插件
├── locale/                      # 插件包元信息中英文文案
├── src/
│   ├── index.ts                 # Host 插件：Config schema + 两条 HTTP 路由 + llm 调用/回退链
│   ├── prompt.ts                # 元提示词、双策略、标记解析、token 估算（纯函数）
│   └── client/
│       ├── index.tsx            # Client 入口：跨版本槽位注册
│       ├── controller.ts        # 按钮/面板共享状态机与 SSE 消费（独立构建，可单测）
│       ├── host-faces.ts        # 宿主服务最小结构面（跨版本稳定）
│       ├── settings-face.ts     # 设置读写统一适配层（configForms / settingsScope）
│       ├── i18n.ts              # 界面中英文字典，跟随 DSH 语言切换
│       ├── OptimizeButton.tsx   # 发送栏 ✨ 优化按钮
│       ├── ResultDock.tsx       # 输入框上方结果面板（流式实况 + 替换/撤回）
│       ├── SettingsCard.tsx     # 原生风格设置卡（模型 / 调用参数 / 上下文）
│       ├── SparkleIcon.tsx      # 手绘双四芒星 ✨ 图标
│       └── GitHubIcon.tsx       # 设置页底部仓库入口图标
├── scripts/
│   ├── build.mjs                # esbuild：Host ESM + Client lazy-CJS + 测试产物
│   ├── sync-types.mjs           # 上游类型基线同步脚本
│   └── prompt-probe.mjs         # 提示词效果实证探针
└── test/                        # smoke / prompt / controller / slot-guard / upstream-contract
```

</details>

---

## 贡献者与致谢

感谢以下贡献者为本项目提交改进（欢迎阅读 [贡献指南](CONTRIBUTING.md) 参与共建）：

- [@mazongYY](https://github.com/mazongYY) — 适配 DSH 0.4.0-rc.1 模型目录服务键与版本范围（[#25](https://github.com/Y1X1n/dsh-prompt-optimizer/pull/25)）
- [@ruijiaang-lab](https://github.com/ruijiaang-lab) — 贡献指南与 macOS 跨平台 CI 验证（[#2](https://github.com/Y1X1n/dsh-prompt-optimizer/pull/2)、[#3](https://github.com/Y1X1n/dsh-prompt-optimizer/pull/3)）

保真纪律设计借鉴自 [Fishsb/dsh-prompt-enhancer](https://github.com/Fishsb/dsh-prompt-enhancer)。

## License

[MIT](LICENSE)
