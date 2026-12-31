# 设计与限制

**中文** | [English](design.en.md)


这份文档回答「它为什么这么设计、边界在哪」。日常使用请看 [README](../README.md)、[安装与升级](installation.md) 与 [JSON 导入](json-import.md)。

- [项目 MCP 的共享连接模型](#项目-mcp-的共享连接模型)
- [连接状态语义](#连接状态语义)
- [入口显示偏好](#入口显示偏好为什么不能两个都关)
- [更新提示](#更新提示这次变了什么为什么要本地写一份)
- [已知限制](#已知限制)
- [兼容性与依赖细节](#兼容性与依赖细节)
- [工作区复制与导出的边界](#工作区复制与导出的边界)
- [设计约束](#设计约束)
- [包结构](#包结构)

## 项目 MCP 的共享连接模型

同一项目的多个会话**共用一份**项目 MCP 连接：

- 每个 `(项目目录, serverName)` 在整个 `dsh web` 进程内只启动**一份** `mcp-client` 实例，因此 `serverName` 只登记一次，**并发会话不会撞名**（并发建连与释放/重建均做了串行化：建连 promise 先入表、释放保留占位直到连接完全销毁）。
- 该连接注册出的工具会投射进**每个属于该项目的会话**自己的工具层，所以每个会话都能看到并调用；其他项目的会话看不到（隔离保留，默认不可见、显式投射，不依赖“事后屏蔽”）。
- 引用计数管理生命周期：该项目第一个会话建立连接，最后一个会话结束后释放；会话销毁与插件卸载都会等到连接真正关闭。
- **引用所有权完全交给 cordis**：每一份引用由一个 `agentCtx.effect()` 唯一持有。因此两个边界情形都不需要本插件另建一套存活性判定：会话在建连期间被销毁时（`dsh-agent-loop` 的 `raceAbort` 会抛弃 setup 但不取消它），`effect()` 的 `assertActive()` 当场抛出，引用当场归还；会话正常结束时由 cordis 跑 disposer，并因为它是异步 disposer 而被 `Fiber._unload` 等待。插件 HMR 卸载是另一个纤度的事实（插件代次），由它自己的令牌判定，不与会话存活性共用同一张表。
- **为什么必须共享**：`serverName` 同时是进程内唯一的注册名和模型可见工具名 `mcp__<serverName>__*` 的前缀。「每会话各起一份」既会撞名，也不能靠“每会话换个名字”绕过——换名等于换工具名，会话恢复时的历史工具调用和 prompt 缓存都会失效。

### 与 MCP 规范的关系（按版本说清楚）

- 规范 **2026-07-28** 修订版新增了 Statelessness 一节：服务器 **MUST NOT** 依赖同一连接上的先前请求建立上下文，**SHOULD** 准备好处理来自多个任务/线程/会话的请求，客户端 **SHOULD NOT** 把单个任务/会话当作 stdio 进程的生命周期边界。按这一版，共享连接 + 并发多路复用正是被鼓励的形态，而“每会话一个子进程”反倒是被劝阻的。
- 但随 DSH 分发的 `@modelcontextprotocol/sdk` 目前协商的是 **2025-11-25**，那一版**没有** Statelessness 一节，取而代之的是 Lifecycle Management（含 session control）。也就是说：**按 2025-11-25 实现的服务器完全可以合理地维护连接级会话状态**，这不算它的缺陷。
- 传输层的并发安全是有保障的：一个 `Client` 实例的请求 id 单调唯一（SDK 的 `_requestMessageId++`）、响应按 id 路由，stdio 一次 `write` 写整帧，所以多个会话在同一连接上交织调用不会串线。DSH 是单进程多会话，因此不需要生态里那些代理方案的 shim/broker/socket 和请求 id 重映射。

### 不适合共享的服务器（重要：本插件只提供 shared 一档）

把会话身份隐式绑在连接/进程上的服务器（浏览器自动化、SSH 会话、编辑器缓冲区、按连接建索引等）在多会话共享时会串状态。

生态里的代理方案通常提供 `shared / isolated / session-aware` 三档开关（如 [mcp-mux](https://github.com/thebtf/mcp-mux)、[jasonwarta/mcp-mux](https://github.com/jasonwarta/mcp-mux)、[punt-labs/mcp-proxy](https://github.com/punt-labs/mcp-proxy)）。**本插件目前只提供 `shared` 这一档**（每个 `(项目, serverName)` 一份共享连接）。

关于 `isolated`：在 DSH `0.1.0-rc.7`/`rc.8` 上它确实做不到——那时 `serverName` 全进程唯一，per-session 隔离必须 per-session 换名，而换名会连带换掉模型可见的工具名。但 **DSH 0.1.5 起底层已经支持**：`mcp-client` 按注册作用域判重，同一个 `serverName` 可以在不同会话作用域里各挂一份而互不冲突（本插件的项目级共享作用域吃的就是这个能力）。所以要补 `isolated` 档，缺的只是插件的档位开关与 UI，不再是宿主限制。在那之前，请把这类服务器当作**不支持**，改用下面的做法：

- 这类服务器**在项目作用域下不被支持**。把它挪到全局作用域也没用（那只是从“本项目所有会话共享”变成“所有项目所有会话共享”，隔离更差）；在项目里另起一个 `serverName` 同样无效（`serverName` 区分的是服务器，不是会话）。
- 可行的做法：让该服务器改用 `streamable-http` 并自己按请求参数分区状态，或者用一个外部代理（上面那几个项目）在 DSH 之外做隔离。
- 规范给出的正解是 `session-aware`：状态跨请求时用请求里显式传的标识符引用（2026-07-28 的 “State that needs to span multiple requests MUST be referenced by an explicit identifier the client passes on each request”，实践上就是 `_meta` 里带会话 id，mcp-mux 的 `_meta.muxSessionId` 就是这么做的）。当前 `dsh-mcp-client` 不注入任何 per-request `_meta`，所以共享连接对服务端是**匿名**的；等上游支持按调用注入会话标识后，这一档才能补上。

生态里的同类问题与同方向实践：Claude Code 每会话各起进程导致的内存压力（[claude-code#28860](https://github.com/anthropics/claude-code/issues/28860)，Anthropic 侧的 shared-daemon 提案，已关为 duplicate）、Serena 在多客户端打开同一项目时的重复实例与并发写问题（[serena#1235](https://github.com/oraios/serena/issues/1235)，Serena 自己给多 agent 场景的建议是改用 HTTP/SSE）。DSH 是单进程多会话，能直接在进程内共享，不需要 daemon 或代理。

## 连接状态语义

`@deepseek-ai/dsh-mcp-client` 通过官方结构化状态句柄对外暴露连接状态（0.3 是 `McpClientHost` 返回的句柄，0.2.2 是 `connectionStatusOf(fiber)`；两者同形：`{ current(), onChange(cb), closure() }`）。面板的 phase 直接由句柄的 `current()`（state / reason / toolCount）与挂载/作用域诊断推导（`mcp-observability.deriveMcpPhase`）；日志只用来补失败原因的文案，不参与判定。

- **已连接（connected）**：句柄 `current().state === 'connected'` 即已连接（工具数由目录/连接视图另行给出，不再用「工具数 > 0」反推握手成功）。没有句柄（旧宿主或未激活）时显示 unknown，不猜。
- **连接失败（failed）**：句柄状态为 `failed`（含宿主的 `reason`，如 `gave-up` / `reconnect-disabled` / `load` / `cleanup`）。具体原因取宿主 status 的 reason / lastError 与 mcp-client 最近的日志（通过 `ctx.logger.exporter` 订阅并按 `mcp-client(<serverName>)` 过滤），例如 `connection attempt failed: ECONNREFUSED`、`giving up after 10 consecutive failed reconnect attempts`；拿不到日志时就如实写“未注册任何工具”。
- **连接中（loading）**：`connecting` / `reconnecting` / `waiting-credentials` / `waiting-authorization` 等过渡态。不猜测成功也不猜测失败。
- **已停止（stopped/disabled）**：`closed` / `disabled`，或没有句柄/没有 fiber（全局意为条目未加载；项目语境里意为「这条共享连接还没建立」），面板显示为「尚未建立连接（新会话自动挂载）」。

关闭结果同样来自官方句柄的 `closure()`：返回 `{ closeConfirmed, cleanupError? }`。只有 `closeConfirmed === true` 且没有 `cleanupError` 才算确认关闭；`undefined` 只表示「从未注册过连接」；句柄存在但拿不到有效确认时一律视为未确认——保留记录、标 `blocked`、阻止替换，手动重连是唯一解除入口（`projectConnectionsView` 如实报告 `state: "blocked"` 与 `blockReason`）。

全局与项目行走的是**同一个判定函数**（`mcp-observability.deriveMcpPhase`）与同一个取值域，只有文案不同。**项目行刻意把两件独立的事分开说**，不合成一个状态：

- **连接在不在** —— 由上面那套判定给出：`已连接` / `连接中…` / `连接失败` / `尚未建立连接（新会话自动挂载）`。连接按空闲策略保留（见「生效时机语义表」），所以"当前没有会话在用"不会显示成"没连上"。
- **几个会话在用** —— `refs`：`已连接 · N 个会话在用 · M 工具` / `已连接 · 当前无会话使用（连接保留，下次直接用）`。

早先的文案把两者压成一句「待会话挂载」，用户读成"还没连上/排队中"，而事实常常是"连接在、只是当前没会话用"——这正是它被改掉的原因（文案推导现在是模块作用域的纯函数 `wsSub`，由 `test/client-behavior.test.mjs` 直接断言）。**三类**失败分开告知，不混为一谈：

- **挂载失败**（`mountFailed`）：本插件在**会话挂载阶段**（`agent/created` 串行监听器）就挂不上（配置里的 `${VAR}` 求值为空、`failOnStartupError: true` 下启动失败、`serverName` 被占用、工具注册被拒等）。记账口径只有一条：**官方 fiber 拒绝时的原始错误原样带上**（`recordWorkspaceMountError` 是唯一成形这段文本的地方），面板横幅给出首条原因、行与详情给出各条全文——我们自己的措辞只用于「确实拿不到原因」的兜底。
- **连接失败**（`status === 'failed'`）：mcp-client 那边的事。两者由 Host 分开标记，客户端不再用「lastError 存在」反推挂载失败。
- **`serverName` 被占用**在挂载失败里只有一种来源，且**已被结构挡掉**：官方判重的键是 `scopeOf(ctx) ?? ctx.root`（`mcp-client` 的 serverName effect），而作用域标签是**模块内的 Symbol**——依赖树里 `@deepseek-ai/dsh-scope` 一旦有两份实例，标签就互不相认，owner 退化成整个 app 的 root，`serverName` 于是成了全进程唯一，两个项目的同名条目就会互相占用（第一个项目照常、第二个项目整批起不来）。本插件因此在隔离作用域之外，把这条**回退键**也做成每条连接独有的（`createSharedConnection`：`scoped.ctx.extend({ root: scoped.ctx })`）：标签认得出来时 `??` 短路、它根本不被读到（行为与修复前逐字一致），认不出来时官方拿到的仍是一个只属于本连接的 owner。真机实测（把 dsh-scope 换成第二份实例模拟该安装）：修复前第二个项目整批「未能挂载到会话」，修复后两条连接都 ACTIVE。剩下真正会走到这条错误文本的情形，是宿主根本不按注册作用域判重（更早的 mcp-client 把注册表挂在全进程）——那时文本会补齐「和谁同名」（全局条目 / 其他项目路径）与这条根因，同一形状在 `test/real-host-integration.test.mjs`（真宿主）与 `test/workspace-runtime.test.mjs`（替身注入拒绝）各有用例钉住。
- **作用域故障**（`scopeFailed`）：连接是好的，但工具不在共享作用域层——工具落到了全局层，说明 `@deepseek-ai/dsh-scope` 在宿主与插件之间解析成了两份模块实例（作用域标签是模块内的 Symbol）。这是最隐蔽的故障形态：`tools.schemas(scopeKey)` 认不出标签时会**退回全局层**，面板因此显示「已连接 N 工具」，而工具其实对所有会话、所有项目都可见。所以判定直接对比全局视图（同名前缀的工具出现在全局视图 ⇒ 它们不属于本作用域），并把原因写在 `scopeFailed` 行与 `mcpManager/projectConnections` 的 `scopeError` 上。判定刻意保守：只有「没有同名全局条目、也没有其他项目用同名」时才断言，否则无法与「别人的同名实例的工具」区分；同一连接只判定一次（结论缓存在连接上，不在轮询里重复开销）。

项目 MCP 的工具注册在它自己的共享作用域层里，全局工具视图看不到，所以面板按该作用域枚举（不是走全局 `tools.schemas()`）。

## 生效时机语义表

项目配置的每一种改动各自在什么时候生效，只有一条规则：**写盘即对齐**（`reconcileWorkspaceConnections` 是「配置 → 连接集 → 会话投射」的唯一同步点）。

| 改动 | 生效时机 | 机制 |
|---|---|---|
| 新增 server | **立刻**（含正在运行的会话） | 写盘后 reconcile → 为存活会话 acquire 连接并投射工具 |
| 删除 server | **立刻**（含正在运行的会话） | 连接立刻 retire，指向它的会话投射整批撤掉（不留僵尸工具） |
| 改已有 server 的配置 | **立刻**，就地重载 | 指纹变了就销毁旧连接、按新配置重建，并把所有会话的槽位改指新连接 |
| 屏蔽 / 取消屏蔽（`exclude`） | 立刻 | 重算 `restrict` 写入会话作用域 |
| 手工编辑 `.dsh/mcp.json` | 下一次会话挂载时 | 挂载路径自己会做同一套对齐（没有文件监听器，所以不是"立刻"） |

「改配置就地重载」不是自创的取舍，而是宿主对配置条目的既有语义（`dsh-mcp-client` README：*"Editing the configuration entry reloads the server connection in place, and unchanged names stay unchanged"*），而且它安全：**工具名是 `(serverName, rawName)` 的纯函数**，重载后名字不变，所以会话历史与权限规则不受影响。旧实现选择"复用旧连接 + 面板标 `配置待生效` + 等所有会话结束"，代价是用户改了配置却看不到变化——那条路已删除。

**连接的生命周期跟配置走，不跟会话走**：最后一个会话结束只归还引用并起一个空闲计时器（`idleTimeoutMs`，默认 5 分钟，`0` = 永不回收），连接与 stdio 子进程都留着，下次会话直接复用。这既符合 MCP 规范对 session 的关闭时机（"不再需要（例如用户要离开客户端应用）"），也避免反复起停进程（社区里"重连一次泄漏一个进程"的那类问题）。真正销毁只在：配置删除/改动、面板「重连」、插件卸载、或空闲超时。

### 项目级专有字段（`.dsh/mcp.json` 里每个 server 可写）

这两个键是**本插件的策略**，不属于 mcp-client 的配置 schema（`toMcpClientConfig` 不把它们下发；下发了会被未知字段拒绝）。它们是数字，单位毫秒，`0` 都是有意义的值而不是"未设置"：

| 字段 | 默认 | 语义 | 边界 |
|---|---|---|---|
| `idleTimeoutMs` | `300000`（5 分钟） | 最后一个会话结束后，连接还保留多久；到点才真的销毁 | `0` = 永不自动回收（常驻）。上限 `2147483647`（与宿主其他计时器同口径） |
| `readyTimeoutMs` | `5000` | 挂载时等待这条连接就绪的**共享总预算**；预算内就绪则工具赶在首轮之前进声明 | `0` = 不等就绪（回到纯异步，工具由 `tools/change` 补）。同一次挂载只取各 server 上限的最大值，不逐个相加 |

两者都会被面板的编辑表单原样带回（表单是重建 spec，不渲染的字段必须显式保留），也都在 `normalizeEntry` 里做同一套校验（非负安全整数、不超上限）。`idleTimeoutMs` 尤其**不得**进入 `MANAGED_CONFIG_FIELDS`——那个集合决定哪些字段会被写进全局 profile 补丁，而它是项目级策略。

### 只读诊断接口（排障用）

面板每行只回答得了「这个项目的这个 server 怎么了」。进程级的问题（一共有几条共享连接、有没有引用卡住不归零）由一个只读 RPC 回答：

```
mcpManager/projectConnections → { connections: [{ wsPath, serverName, state, refs, sessions, toolCount, fiberState, configStale, configError, duplicateOwners, scopeError }] }
```

- `state`：`ready`（已就绪）/ `connecting`（建连中，还没有连接态可读）/ `disposing`（释放中，占位未清）。卡在后两种状态不走才是最需要排障的形态，所以它们也如实出现在列表里。
- `refs` 与 `sessions` 是**两个独立事实**：前者是引用计数，后者是真实持有它的存活会话数。健康时二者相等；`refs > sessions` 就是漏了引用（会话已销毁但引用没归还），后果是连接永不释放、配置永远刷不新。接口不把两者合成一个“健康”布尔，判读留给使用者。
- `configStale` 为 `null` 表示无从判定（还没建连，或配置里已经没有这个 server），不伪造 `false`；读配置失败时原因在 `configError`。
- `scopeError` 非空表示作用域视图不可用（工具落到了全局层，见上文的作用域故障）：这是「工具对所有会话可见、而面板看着一切正常」的唯一可见证据。
- 全程只读：不改引用计数、不碰 fiber、不触发建连或释放。面板目前不接线，它是给排障留的接口。

## 入口显示偏好（为什么不能两个都关）

面板只有两个入口：右下角悬浮按钮（`shell.overlay`）与左侧栏底部「工具箱」（`sidebar.footer.action`，0.1.5 起声明）。两个都能单独关掉，但**不能同时关**——真关了两者，面板就再也打不开（只能手改 localStorage 才能回来）。

这条不靠 UI 的禁用逻辑保证，而靠**数据模型**：偏好存的是一个三值枚举（`both` / `fab` / `sidebar`），不是一个入口一个 boolean。「两个都关」这个组合在类型里不存在，所以不需要守卫、灰置的按钮或「至少留一个」的提示文案；`test/client-entry.test.mjs` 直接对那张可见性表断言「每一项至少一个入口可见」，将来新增入口时先在那里红，而不是等用户把自己锁在门外。

两个实现要点值得写下来，因为都是踩过的坑：

- **面板的挂载点与悬浮按钮是同一个 slot 注册**（`shell.overlay`），所以「关掉悬浮按钮」只能是不渲染那个按钮，注册必须留着——侧栏入口只改 `panelVisibility`，真正渲染面板的是这个组件。把整个组件也用偏好门住 = 侧栏入口点了没反应，用户直接锁死。渲染决策抽成纯函数 `overlaySeats()`，就为了把这条能脱离 React 测出来（组件在 node 里渲染不起来，测试替身的 hooks 是空实现）。
- **侧栏入口隐藏用「渲染 null」，不注销注册**：宿主 list 型 slot 把每个条目的组件直接渲染进侧栏的 `.footerActions`（`display:flex`、无 gap/padding），外层 outlet 锚点又是 `display:contents`，所以空子树不占布局、也不留空行（对着 0.1.5-rc.2 的 `dsh-client-ui-renderer` 确认过）。注销注册要多管一份生命周期，换不来任何可观测差别。

偏好存 localStorage（`dsh-mcp-manager-ui/entry`），与悬浮按钮位置（`dsh-mcp-manager-ui/fab-pos`）同一条路。不进 profile 配置：本插件没有 Config 面，客户端半也拿不到插件配置，为一个显示偏好加一条 host→client 投递不划算，而且改配置还要等宿主热加载。localStorage 是外部输入（旧版本写的、手改的、原型链上的键），一律归一化回默认；存储被禁用时本次会话内仍然生效，只是不跨会话记忆。

## 更新提示：「这次变了什么」为什么要本地写一份

升级后第一次打开面板时会弹一张卡片，列出这次的变化并指路（例如「入口」开关在面板右上角）。它存在的理由很直接：新能力如果只写在 README 和 release note 里，用户不会去找——上一个版本的「入口」开关就是这么被忽略掉的。

**触发点是「打开面板」而不是「页面加载」**：提示的本来就是面板里多出来的东西，用户在面板里才用得上；挂在面板里也意味着它随面板挂载，加载时不会用一个弹框把应用挡住（曾经是页面加载触发，实测那样会挡启动，而收益并不更大）。

四个取舍，改它之前先读：

1. **内容真源是 `lib/whats-new.js`，不是 GitHub Releases**。抓远端会让网络、限流、离线决定这条提示出不出得来；而现有的 `updateHint`（「有新版本可用」提示条）已经确立了「纯增值信息、失败静默」的设计，不该再把一条用户点名要的提示压在同一链路上。本地常量还顺带保证同一版本在任何机器上提示的内容完全一致。
2. **`package.json` 的版本必须是这里的最后一条**（`test/whats-new.test.mjs` 钉住）。这是对根因的治理：bump 了版本却没写「变了什么、在哪找」，本地就红，发不出去。
3. **「上次确认过的版本」存客户端**（localStorage，与 `updateHint.dismissed` 同一个惯用法）。它是每台浏览器自己的事实，宿主没有这个视角；所以宿主只给真源与当前版本，判定放客户端的纯函数 `whatsNewFor`。
4. **分不清「新装」和「从还没有这个提示的版本升上来」时，偏向说一次**。两者在 localStorage 里都没记录，而后者正是要覆盖的人；所以没记录时只报当前这一条（不满屏倒历史，也不漏掉这次的变化），代价只是新装用户看到一条本次更新。反过来，认得出上次那版就报它之后的全部，跨版本升级不漏。

落盘时机是**确认关闭**而不是显示：显示即落盘会把用户没看到的提示直接吞掉，确认才代表看过。而「知道了」、点遮罩、Esc 都算确认，而且提示挡住面板时**唯一能出来的路都会确认它**（想不确认只能直接关掉标签页），所以实际观感就是「每个版本弹一次」。

它是**阻塞式**弹框（遮罩盖住面板），这是有意的：要「不会被忽略」就得有分量，代价是升级后首次打开面板会挡一下。另外，因为它不是用户主动打开的，键盘可达性由它自己负责——打开时聚焦「知道了」、Esc 关闭、并用一个 `focusin` 守卫把焦点拦在弹框内。这里不能用「延迟一点再 focus」：宿主应用会把焦点抢到自己的输入框（实测在弹框出现后约 300ms），延迟等于在赌对方的时序；同一个原因，关闭时只能**尽力**把焦点还给应用原本想聚焦的那个节点（节点已被应用重建就算了，不猜选择器）。

## 已知限制

- **首轮就绪**：挂载时会在**共享就绪预算**内等待连接就绪（`readyTimeoutMs`，默认 5s，`0` = 不等），所以首轮请求里就有工具——这是宿主自己的契约（`dsh-mcp-client` README：*"The server's tools appear before the harness starts its first turn"*）。超时**不算失败、也不阻断会话**：预算用尽就先开起来，就绪后由 `tools/change` 补投射；连接状态由官方结构化状态句柄如实呈现（见「连接状态语义」）。预算是"这次会话创建"的总预算（取各 server 上限的最大值），不是每个 server 各发一份——否则 5 个连不上的服务器会给每次会话创建加上 5 倍等待。若某个服务器配置了 `failOnStartupError: true`，则按官方语义等它出结论（这条是用户显式选择的等待，不受预算约束）。
- **屏蔽不释放全局实例**：「屏蔽」全局 MCP 只隐藏它的工具，该 serverName 的全局实例仍在运行（占用它自己那个作用域）。DSH 0.1.5 起项目可以直接用同名服务器独立连接，不需要先把全局那份禁用；更早的宿主按全进程唯一判定，那时同名会启动失败。
- **同名按注册作用域隔离（0.1.5 起）**：`mcp-client` 按**注册作用域**判定 `serverName` 唯一性（`scopeOf(ctx) ?? ctx[Context.root]`，旧版为 `ctx.root`），而本插件给每个 `(项目, serverName)` 一个独立作用域，所以项目之间、全局与项目之间同名都是合法配置，各自独立连接、各自注册工具（实测：同一作用域内同名仍被拒绝）。**这条不变量由结构保证，且不依赖依赖树是否干净**：作用域标签认不出来时（`@deepseek-ai/dsh-scope` 有两份实例），判重回退键是根上下文，本插件同时覆写 `ctx.root` 与 `Symbol.for('cordis.root')` 让它对每条连接保持独有（见上文「`serverName` 被占用」）。同一根因的另一面是工具泄漏到全局层——那条仍会如实报出来（`作用域隔离失败`）。
- **共享连接按配置就地重载**：见上文「生效时机语义表」——改配置立刻重载连接并改指会话槽位；连接不再随会话结束而销毁（空闲保留）。
- **连接进入终态后要有人拉一把**：mcp-client 的重连有次数上限，耗尽后它注销工具并停止，只能靠重载配置或重启宿主恢复（它的 README 明写）。项目 MCP 不是常驻服务（VS 重启、脚本结束都会让它消失），所以这个终态几乎必然出现：挂载路径会在下次有人用时把已死的连接拆掉重建，面板的「重连」按钮提供立即出口。
- **不支持 per-session 隔离**：见上文「不适合共享的服务器」。
- **会话结束后不再需要"等旧连接销毁"**：连接不随会话结束而销毁（空闲保留），所以"关掉最后一个会话后立刻重开"不会撞上释放窗口——直接复用同一条连接。只有真正重建（改配置、点重连、空闲回收后重建）时才需要等旧连接 teardown，这段等待取决于 MCP 服务端退出的快慢。**上界约 9 秒**：MCP SDK 的 stdio 关闭本身最多等 2s（stdin 关掉）+ 2s（SIGTERM）再 SIGKILL，mcp-client 对关闭确认又有 5 秒上限。同一会话的多个 server 是并行释放的，不累加。实测正常服务器远低于这个上界（Windows、SDK 1.30.0）：`transport.close()` 对 `@modelcontextprotocol/server-memory` 35ms、`mcp-deepwiki` 43ms、`fast-context-mcp` 34ms、`serena` 167ms；整个 `dsh web` 进程的优雅退出（同时拆 4 个 stdio + 2 个 HTTP 连接）约 0.5s。慢的前提是服务器不理 stdin EOF，见下一条。
- **Windows：忽略 stdin EOF 的 stdio 服务器会漏孙进程**。stdio 服务器在 Windows 上通常是一条进程链（`npx` 解析成 `npx.cmd`，于是 `dsh → cmd.exe → node`），而 MCP SDK 的 `StdioClientTransport.close()` 只对**直接子进程**发 SIGTERM/SIGKILL（`sdk/dist/esm/client/stdio.js` 的 `close()`），没有 job object，孙进程不在射程内。实测常见服务器（memory、deepwiki、fast-context、serena、chrome-devtools）都在 stdin EOF 时自行退出，因此 DSH 正常退出与被强杀都**不残留进程**；但这份干净来自服务器行为，不是 transport 的保证——故意忽略 stdin EOF 的服务器会让 `close()` 吃满 4 秒（2s + 2s）并留下一个孤儿孙进程。遇到这类服务器请让它自己处理退出，或改用 `streamable-http`。
- **DSH 的退出宽限是 5 秒**：官方启动器在 SIGINT/SIGTERM 后只给整棵插件树 5 秒（`dsh/lib/profile-boot-*.js` 的 `PROCESS_SHUTDOWN_TIMEOUT_MS`），超时就 `process.exit()`。正常情形绰绰有余（实测 ~0.5s），但若同时有多个“退得慢”的服务器，退出可能在 teardown 完成前被强行截止。
- **来源导入只取用户级 `mcpServers`**：`~/.claude.json` 里的 `projects[*].mcpServers` 不展开（那会把每个历史项目都铺出来）；项目级配置请从项目标签导入 `.mcp.json`。单文件超过 8 MB 的来源会被跳过。
- **插件重装会重新接管存活会话**。完整卸载会撤回项目工具投射并释放连接。重新安装时，插件通过 `agents.list()` 查找存活 Agent，按当前有效配置重新挂载。正常完成后可在原会话继续使用。接管前已捕获的请求快照保持原样。配置读取或限制同步失败时，需核对实际请求声明。
- **0.3 上「隐藏」的落点按来源分开，且两批都需要真隐藏**：0.3 的原生声明就是注册集合——项目工具由本插件按发现集注册/撤销（注册级隐藏，见 `syncSessionProjectTools`）；全局/继承层工具（全局 Loader MCP、宿主管辖 MCP、按需内置工具与条件工具）由每个存活 0.3 Native Agent 上独立的 `agent.ctx.tools.restrict({ deny })` 隐藏（与 `workspace exclude` 的 restrict 分离、由宿主取交集；观察到该 Agent 为 PTC 时立即释放，PTC 绑定保持完整）。被 restrict 的工具仍走完整管线到 `tools.guard`，盲调会拿到自愈提示而不是 UNKNOWN_TOOL，且不触发审批；发现提交后撤销对应 deny，下一步声明出现。0.2.2 的项目工具全量注册进会话作用域，隐藏完全由 `systemPrompt.assemble` 返回值上的装饰桥（声明遮罩）+ `tools:sdk` 裁剪 + `guard` 承担；PTC 下两代都保留全部绑定、只裁 `tools:sdk` 文本。
- **英文变体有三处如实边界**：界面文案、MCP 市场文案、文档都有英文版，但——① 技能市场的**分类名**来自上游 `api.skillhub.cn`，它只给中文，英文界面下分类行显示中文；② 安全扫描结论（`statusText`，如「安全，无风险」）上游也只有中文，没有对应英文字段；③ 「这次变了什么」弹窗的内容在 `lib/whats-new.js`，本身是中英双语，俄语界面下按 `ru → en` 回退显示英文。三处都选择**显示已有语言而不是留空**——空文案比中文更难用。

## 兼容性与依赖细节

DSH 宿主 API 通过 `peerDependencies` 与 `engines.dsh` 以 `>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-rc.1` 声明；`@deepseek-ai/cordis` 是 `>=4.2.1`，`@deepseek-ai/cordis-plugin-loader` 是 `>=1.2.1`。发布矩阵实测验证 `0.3.0-rc.5`、`0.4.0-rc.1`、`0.4.0-rc.2`，当前开发基线为 `0.4.0-rc.1`（见 [ADR 0037](adr/0037-forward-open-dsh-admission.md)）。

**为什么是三个实测版本加前向开放范围**：`0.3.0-rc.5` 对应 Cordis 4.2.1 / Loader·Include 1.2.1，`0.4.0-rc.1` 与 `0.4.0-rc.2` 对应 Cordis 4.3.0 / Loader·Include 1.3.0。三版共用下面的公开能力与运行时形状检测；`0.3.0-rc.4`、`0.3.0-rc.3` 与 `0.4.0` alpha/beta 明确排除，后续版本不再被版本范围写死为不兼容。CI 只在三条实测隔离腿中加载同一份候选 tgz；新增实测腿仍需修改预设、manifest、矩阵和豁免，但用户不必等待插件发版才能安装一个没有破坏性变更的新宿主。

1. **per-agent 的呈现判据**：同一个进程里可以有 native 与 ptc 两种会话，而装配点只能读到部署默认层，所以判据必须下移到 per-agent。当前统一由步骤快照（`ToolStep.declarations` 是否含 `run_code`）与 per-viewer 的注册集合（`getAll(scope)` / 目录定义）表达；模式只缓存权威步骤观测，无步骤期的试探结果绝不写死进缓存。
2. **PTC 手册段 `tools:sdk`**：PTC 下模型看的是宿主渲染的声明文本，插件能改 `assembly.sections` 才有省字可能。渲染器仍住在 `dsh-tool-registry-ptc`，但 0.4-alpha 改了文本布局；适配器按宿主实际输出识别 declaration maps 或逐工具 fenced section，并复用宿主导出的 schema 投影，不在业务层按版本号分叉。
3. **会话投影 `ctx.sessionProjections`**：PTC 的搜索发生在程序内部，只留 `tool/ptc-dispatch` 事件（不是 surface 事件，`deriveMessages()` 看不到），投影是唯一能恢复发现集的正当路径。

三个实测版本之外的后续版本只要满足准入范围且运行时能力兼容即可使用：范围同时写入 `engines.dsh` 与每个 DSH peer；`0.3.0-rc.3`、`0.3.0-rc.4`、`0.2.2` 等旧宿主可继续用 npm 上的历史版本（`0.3.0-rc.3` 用 `2.2.0`，`0.2.2` 与 `0.3.0-rc.2` 用 `2.1.0`，`0.2.1` 及更早用 `1.16.4`）。

### 版本范围怎么定（以及它管不到什么）

三条取舍规则，改动范围前先读这里：

1. **实测逐版固定，安装准入前向开放**。DSH 自称「开发者预览…未来将出现破坏兼容性的变更」，所以发布矩阵仍逐版验证 `0.3.0-rc.5`、`0.4.0-rc.1`、`0.4.0-rc.2`；但版本范围只排除已知不兼容的 `0.3.0-rc.4` 与 `0.4.0` alpha/beta，`0.4.0-rc.3`、正式版及后续补丁/预发布不再被写死拒绝，避免明明能力兼容却阻塞安装。真正的兼容判断由宿主能力探测与漂移任务承担。

   **宿主闸门与 npm/pnpm 是两套评估器**。`dsh-app-boot` 的 `evaluatePluginCompatibility` 在清单存在 `engines.dsh` 时只看它，并带 `includePrerelease: true`；不合规 bundle 会被跳过并打印 `skipping profile bundle …`。npm 的默认 peer 规则不接受未显式列出的未来元组预发布（如 `0.4.1-alpha.1`）；因此未来稳定版在 DSH 与 npm 两侧都不会被版本闸门阻塞，未来预发布以 DSH 的 `engines.dsh` 闸门为准。同一份声明在三个入口分别由 `test/package-contract.test.mjs` 的真实 DSH 判定、npm semver 与宿主矩阵验证。
2. **预发布仍明确处理**。范围里的 `<0.4.0-0` 与 `>=0.4.0-rc.1` 前缀排除 `0.4.0-alpha.*`、`beta.*` 和 `0.3.0-rc.4`；`0.4.0-rc.3`、`0.4.0`、`0.4.1` 及以后稳定版进入，`0.4.1-alpha.1` 等后续预发布在 DSH 闸门下也进入。新增实测腿必须同时修改预设、manifest、矩阵和豁免；范围放宽的是**安装准入**，不等于承诺每个未来版本都无需验证即可使用。

3. **范围回答不了「装上还对不对」，而 CI 也只能盖住一半**。`0.1.6-alpha.2` 把 typert strict codec 从 `schema:`（zod v4 实例）换成 `create()`（进程内 realm 的懒工厂，registry 用 `record.value ??= record.create()` 物化）就是这么一次历史反例：它落在当时声明的范围内，兼容性声明天生拦不住，2026-09-21 的漂移任务因此变红。真正的保护分两层：**(a) 运行时契约**由 [`.github/workflows/upstream-drift.yml`](../.github/workflows/upstream-drift.yml) 每周把宿主整套换到 `latest` / `next` / `alpha` 三个渠道跑契约用例（`test/*.test.mjs` 去掉 `package-contract`，因为那份断言的是 pin 本身）；**(b) 宿主侧的加载期契约**（`lib/typert.js` 的形状由宿主 loader 校验，不由我们校验）由 `test/typert-manifest.test.mjs` 覆盖：它直接调宿主自己的 `validateTypertManifest` 验这份产物，形状一变就红；同一文件里还有一条**不依赖 loader 版本**的形状断言，钉住「strict codec 同时带 `schema` 与 `create()`」。`@deepseek-ai/dsh-typert-loader` 只进 `devDependencies`、不进 peer，因为校验发生在宿主进程里，插件运行时不 import 它。

4. **当前实测矩阵是三条腿**。`0.2.0` / `0.2.1` / `0.2.2`、`0.3.0-rc.2` / `0.3.0-rc.3` / `0.3.0-rc.4` 与 `0.4.0-alpha.*` 只作为**过去的窗口**留在历史记录里，不是当前准入；CI 矩阵逐版本列腿（`0.3.0-rc.5`、`0.4.0-rc.1`、`0.4.0-rc.2`），每条腿按该版宿主自己声明的 Cordis/Loader/Include 组合在独立安装树上跑全量。下面这段是**历史**：换的那层不在 dsh-\* 的 API 面上——`@deepseek-ai/dsh@0.2.1-rc.2` 只是把依赖声明改成了 `cordis ~4.0.5` / `cordis-plugin-loader ~1.0.6`（0.2.0 是 `~4.0.2` / `^1.0.3`），破坏性全都在 `cordis-plugin-loader` 1.0.3 → 1.0.6 的重构里。实测两处差异，都在插件侧做了显式适配，各有一条**不依赖宿主版本**的常驻用例（`test/loader-compat.test.mjs`）：

   矩阵脚本不再删除固定的用户路径：不传 `--dir` 时由 `mkdtemp` 分配独占临时叶目录；显式 `--dir` 始终保留。脚本只清理本次创建、父目录和解析后路径仍一致、且归属标记令牌未变化的临时目录；失败和 `--keep` 都保留现场。`--no-install` 只复用带匹配宿主组合归属标记、已有真实 `node_modules` 且能取得独占锁的目录；缺少标记的既有目录直接拒绝接管，符号链接/junction 在接管或替换负载前即被拒绝。发布验证可传 `--artifact <tgz>`：脚本只记录并校验这一份文件的 SHA-256，把它解包到每腿并通过 `DSH_RELEASE_PLUGIN_ROOT` 交给制品入口和真实会话用例；不会按腿重写 manifest 后再打包。

   | # | 差异 | 1.0.3（0.2.0） | 1.0.6（0.2.1） | 插件的适配 |
   |---|---|---|---|---|
   | L1 | 启动失败会不会冒到调用方 | `Entry.update()` 里 `throw updateError("apply", …)`，`loader.create()` 自己 reject | 改成 `logger.error/warn`，`create()` **总是 resolve**，错误只挂在 fiber 上 | 创建后 `await entry.fiber.await()`（cordis 4.0.2 与 4.0.5 的实现逐字相同，都会重抛启动错误）。不这么做，`add()` 的回滚分支永远进不去，patch 里留下一条连不上的行 |
   | L2 | dispose 时会不会写盘 | unload 处理器有 `if (fiber.entry._disposing) return;` 早退 | **这行被删了**，`fiber.entry.parent.tree.write()` 真的执行；对 include 子树条目就是 `Include.write()`，写回 base + **其余 patch 行** | 移除条目前先置 `entry.options.disabled = true`——该处理器里唯一还能早退的判据就是它。不这么做，"删一台服务器"会把兄弟服务器的 patch 行烙进 `cordis.yml`，下次启动 base 一份 + patch insert 一份 = 重复条目 |

   **L2 是历史宿主差异，不是我们的写法问题**：同一条路径在 0.2.0 上是干净的（`_disposing` 守卫挡住了）。上游若修回来，`disabled` 这一行仍然无害——它是一个即将被删除的条目，标记 disabled 不改变任何可见语义。当前支持的 Loader/Include 组合已由真 Loader、真 Include 和重启用例覆盖；GUI 的逐条人工点穿仍属于每次发布检查，不把当前工作树的浏览器快照冒充为版本矩阵证据。

   历史验证记录（当时窗口含 `0.2.1-rc.5`；本版起 0.2.1 及更早不再支持）：验证方式就是本仓库自己的漂移方法：隔离副本 + `pnpm add` 把 11 个 peer 宿主包整套换到目标版本，**再**按该 dsh 自己声明的 `dependencies.@deepseek-ai/cordis` / `cordis-plugin-loader` 换掉这两代（`upstream-drift.yml` 现在两件事都做）。0.2.1-rc.2 + cordis 4.0.5 + loader 1.0.6 的稳态是 **748/748**（`node --test`，去掉按定义会红的 `package-contract`）；0.2.1-rc.3 + 同一对 cordis/loader 在 2026-10-24 复跑是 **785/785**（仓库 1.8.3，套件已比上面那次长；首次跑的唯一一条红是环境问题——该用例读 `process.env.HOME`，而 PowerShell 只设 `USERPROFILE`，补上 `HOME` 即绿，同一份用例在 0.2.0-rc.2 基线上同样红）；0.2.1-rc.5 + 同一对 cordis/loader 在 2026-10-30 复跑是 **812/812**（仓库 1.9.0；同样只有那条 `HOME` 环境用例首跑红，补上 `HOME` 即绿）；0.2.0-rc.2 基线是 **796/796**。0.2.2 的两条腿在 2026-11-19（仓库 1.13.0，`scripts/host-matrix.mjs`）复跑：`0.2.2-rc.3` 与 `0.2.2-rc.5` 各 **1130 项 / 1097 通过 / 33 跳过 / 0 失败**；同一轮的 `0.2.1-rc.5` 是 **1130 项 / 1123 通过 / 7 跳过 / 0 失败**（跳过集合按代次能力各不相同：0.2.1 腿少跳 26 条，多跑的是它自己那代才有的用例）。

   **为什么 strict codec 两个键都写，以及 0.2 之后还剩不剩意义**（`lib/typert.js` 与 `lib/client.js` 各一份，`client-lifecycle.test.mjs` 钉住两者一致）：宿主在两个渠道上查**不同的键**，且都忽略对方的键——`0.1.5-rc.x`（= 当时的 `latest` / `next`，也就是 `npx` 默认装到的那条）查 `codec.schema.parse` 必须是 zod v4 实例；`0.1.6-alpha.2` 起查 `typeof codec.create === 'function'`。少写 `schema` 会在最新 RC 上加载即拒，少写 `create` 会在 alpha 上加载即拒；`mode: 'src-json'` 不是出路（loader 强制 invocation 的 codec 必须是 strict）。拿三个版本的 loader 直接跑自己的产物：

| codec 形状 | loader `0.1.5-rc.2` | loader `0.1.6-alpha.1` | loader `0.1.6-alpha.2` |
|---|---|---|---|
| 只有 `schema` | PASS | PASS | 拒：`has no create() factory` |
| 只有 `create()` | 拒：`is not backed by a zod v4 schema` | 拒 | PASS |
| **双写** | PASS | PASS | PASS |
| `mode: 'src-json'` | 拒 | 拒 | 拒 |

历史验证记录：`0.2.0-rc.2` 与 `0.2.1-rc.2` 的 loader 都与 `0.1.6-alpha.2` 同列，只有 `create()` 通过、只有 `schema` 被拒。双写两个 codec 键仍保留，因为历史宿主可能检查不同键；这不是当前发布准入集合的承诺。当前矩阵覆盖 `0.3.0-rc.5`（Loader 1.2.1）与 `0.4.0-rc.1` / `0.4.0-rc.2`（Loader 1.3.0），形状由 `test/typert-manifest.test.mjs` 与匹配宿主契约共同验证。

浏览器半（`@deepseek-ai/dsh-typert-registry` 的 `lib/client.js`）做同一份校验，所以 `lib/client.js` 里的 codec 必须同步改——只改 host 那份会变成「面板能加载，一调用就炸」。

漂移任务怎么读（分层信号）：

- **稳定/候选通道（`baseline` / `latest` / `next`）阻断失败（红灯）** → 承诺支持面或即将发布的 RC 候选契约真的变了，按失败点修插件，或在破坏性新代进入 `next`（如 `0.2.3-rc.1`）时切主版本适配并淘汰旧代（不同时维护三代分支）。
- **预览通道（仅挂 `alpha` 标签的版本与 `source HEAD`）非阻塞预警（`continue-on-error` + Job Summary / warning）** → 每周照常完整跑完测试并汇总上游漂移（动态探测 `dsh-tool-executor-*` 与 `dsh-tool-registry-*`），避免未稳定 `alpha` 高频变更造成告警疲劳。
- **宿主工具名册漂移由 `test/fixtures/host-tool-names.json` 与 `scripts/update-host-tool-manifest.mjs` 记录/检查**：运行时可见工具每次从宿主当前注册读取，静态快照只维护用途分类和中文短名，不限制新工具出现；未收录名字仍会显示，但诚实落到“其他插件与未识别”，不会按名字猜分类。快照按固定发行标签与提交 SHA 从 `docs/tool-catalog.md`、发行别名及按包名定位的目录外注册点（CUA、Timeline）生成，当前证据覆盖到 `0.4.0-rc.2`；`upstream-drift.yml` 的 npm 候选按对应发行标签、源码任务按 `source HEAD` 做只读差异检查并写入 Job Summary（预览不阻断运行时验证）。新增/移除名字、别名、包迁移、schema 摘要变化或补充源消失会列在报告里；`test/builtin-tools-sync.test.mjs` 离线双向校验工具页单一展示表与快照。
- **本地 `npm test` 里 `package-contract.test.mjs` 的 pin / lockfile 断言失败** → 宿主可用，去同步 pin：先改 `scripts/host-presets.mjs` 的预设和开发基线，再同步 `package.json` 的 devDeps、`.github/workflows/ci.yml` 的 matrix、`pnpm-workspace.yaml`、锁文件与三语兼容文档，然后 `pnpm install && npm test` 确认全绿。腿清单只有预设一份，矩阵只写宿主版本，`package-contract.test.mjs` 会拦住“只改一处”。

  这一条**不会**由漂移任务报出来：它的 `files` 是 `grep -v 'package-contract'`，pin 断言按定义就不参与漂移判定。所以「漂移任务绿」不等于 pin 没过期——2026-09-10 到 09-24 之间 pin 停在 `0.1.5-rc.2`，而 `latest` 已经是 `0.1.5-rc.3`、`next` 是 `0.1.7-rc.1`，两周无人发现，就是这条缺口。同步 pin 只有两个触发源：人注意到新 RC，或本地跑完整套件。

  改基线、准入范围和实测矩阵时，以 `scripts/host-presets.mjs` 为唯一来源，保持 `engines.dsh`、peer、manifest、矩阵和文档同源；当前准入范围是 `>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-rc.1`，实测集合是 `0.3.0-rc.5`、`0.4.0-rc.1`、`0.4.0-rc.2`。三条实测腿全部重新跑匹配宿主契约之后才能声明发布验证完成。

- **工具页已知工具名缺口** → `node scripts/update-host-tool-manifest.mjs --source <deepseek-harness> --check` 重新生成并与快照比对；把确认的新名字补进 `lib/client/60-tool-loading.js` 的用途表与三语词典，再跑 `test/builtin-tools-sync.test.mjs` 与 `npm run client:write`。

已实测（2026-09-24，漂移任务 [run 35943153431](https://github.com/Imzl-zl/dsh-mcp-manager-ui/actions/runs/35943153431)，三个渠道各 190 项全绿、0 跳过）：

| 渠道 | 宿主 | 结果 |
|---|---|---|
| `latest` | `0.1.5-rc.3` | 190/190 |
| `next` | `0.1.7-rc.1` | 190/190 |
| `alpha` | `0.1.7-alpha.2` | 190/190 |

2026-09-29 推进基线到 `0.2.0-rc.2`（本地实跑，234 项）：232/234 通过，失败的 2 项都是 pin 断言本身（`DEV_BASELINE` 与锁文件版本仍写着旧基线），同步后 233/234，最后 1 项是文档的「已验证至」——它按 `DEV_BASELINE_VERSION` 推导，同样属于 pin，改文档后全绿。也就是说 **0.2.0-rc.2 上没有任何一条契约用例失败**，含真机集成那组（真 cordis + 真 dsh-tools + 真 dsh-scope + 真 dsh-mcp-client + 真 stdio 子进程）。`0.2.0-rc.2` 落在 peer 窗口内也是必然的：`includePrerelease` 让预发布按数值比较，只有 `0.2.0` 正式版才越界（见上文第 2 条）。

更早：`0.1.6-alpha.1` 上契约用例全绿；`0.1.6-alpha.2` 上修复前唯一失败的是 `typert-manifest` 那条，双写后按漂移任务的文件清单 137/137 全绿（复现方式：把宿主整套换到 alpha.2 再跑那份清单）。

**alpha 全绿不等于它进了「已验证」**：这次它绿是因为我们的改动恰好是追加式（codec 双写 + 结构探测 cordis 私有字段），不是因为它稳定。所以兼容性表只写 `0.2.0-rc.2`——那是承诺；alpha 交给漂移任务每周探测，不承诺。这与上文第 2 条（预发布不需要特殊照顾）是同一个取舍。

**这份证据盖不到的地方**：客户端侧是替身测试（组件在 node 里渲染不起来），所以上表证明的是 **slot 注册契约**成立，不是 slot 在 0.2.0-rc.2 宿主上**渲染**正常。而 `0.1.6-alpha.2` 的发布说明里有「客户端 Session 会话支持多实例共存，相关 API 及 slot 有变化」。这类失败的表现是面板白屏、不会让任何用例变红，所以它属于发布前的人工检查（触发条件见 [安装与升级](installation.md#每次发布) 的「每次发布」），不进 CI。推进基线到 `0.2.0-rc.2` 这一次已按该检查单做过真机复核：面板打开、7 个作用域标签、16 条全局 MCP 正常渲染。

开发基线（`devDependencies`）使用 `0.4.0-rc.1`，并按官方约定**镜像每一个 peer 依赖**（含 `@deepseek-ai/cordis`）；唯一的例外是 `@deepseek-ai/dsh-typert-loader`，它只供测试用（见上文第 3 条），不是运行期宿主契约。这条镜像不是冗余：`dsh plugin ... add <本地目录>` 是 `link:` 安装，Node 会从插件自己的路径向上解析，插件若只声明 peer 而没有本地副本，连它自己那份宿主依赖都找不到；反过来本地副本的传递依赖缺一个（例如旧配置遗漏 `@deepseek-ai/cordis`），整个插件树会在启动时直接加载失败。升级 DSH 后用 `pnpm install && npm test` 验证。

两个不在 `@deepseek-ai/dsh-*` 契约面里、但在真实安装中位于宿主模块层的依赖，值得点名：

- `@deepseek-ai/cordis-plugin-loader`（当前 peer `>=1.2.1`，开发基线 1.3.0，三条实测腿由发布矩阵验证）：`reveal` 用它的 `interpolate` 求值 `!!js` 配置节点。它是 vendor 包，靠 profile 的模块回退解析得到（与 `@deepseek-ai/cordis` 同一条路径）。
- `@deepseek-ai/cordis` 的私有字段：`LoggerService.exporter()` 的 disposer 删的是「当时的最大 ID」而不是注册时的 ID（`lib/index.js` 的 `return () => this.exporters.delete(this._snExporter)`），热重载会误删其他插件的 exporter。本插件因此直接读写 `logger.exporters` / `logger._snExporter` 这对私有字段，peer 范围前向开放为 `>=4.2.1`（开发基线 4.3.0，三条实测腿由发布矩阵验证）；字段形状一变就退回 `exporter()` 通道并明确告警。

peer 怎么被解析到也很关键：官方 profile 的 `pnpm-workspace.yaml` 带 `nodeLinker: hoisted` + **`autoInstallPeers: false`**（`initProfile` 写入，注释写明理由：让缺失的 peer 走 `profiles/node_modules` 安装回退层，「so every plugin shares the installation's single cordis instance instead of a duplicate」）。因此本插件的 12 个 peer **不会**被 pnpm 装进 profile 的 `node_modules`，而是与宿主共用同一份包实例——这一点对 `@deepseek-ai/dsh-scope` 是硬要求：作用域标签是模块内的 `Symbol`，两份实例会让工具投射静默失效（见「连接状态语义」的作用域故障）。如果面板报「作用域隔离失败」，先确认这个配置没被改掉。

## 从本机客户端导入的读边界
来源导入是 Host 唯一一处去读「用户没有通过本插件指定过的路径」（其他客户端自己的配置文件）。边界钉在三处，改动前先读这里：

1. **文件名由来源表固定，目录只来自既有作用域参数**：全局位置从 `HOME` 与各客户端自己的环境变量（`CODEX_HOME`、`CLAUDE_CONFIG_DIR`、`XDG_CONFIG_HOME`…）推出，项目位置只往 `wsPath` 后面接固定文件名。浏览器送的是 `sourceId` + `scope`（项目作用域再带既有的 `wsPath`），没有「读哪个文件」这个参数，所以接口面不会变成通用文件读取器。
2. **值不出 Host**：扫描回给浏览器的是名称、传输、掩码字段名三类投影；`maskedSourceFields` 复用列表投影的掩码规则，只报字段名不报值。导入时由 Host 重读文件取真值，不然用户主目录里的密钥就进了浏览器会话。
3. **内容指纹**：预览返回文件内容的 sha256，导入必须回传且一致——没有它，「预览的是 A、导入的是 B」只差一次文件改动。

写盘路径没有新增：全局来源导入复用 `applyManagedImport`，项目来源导入复用 `applyWorkspaceImport`，与粘贴 JSON 是同一个函数。

导入进来的环境变量引用必须是个**总值表达式**（`!!js (process.env.X ?? "")`）：裸引用在变量缺失时求值为 `undefined`，而 mcp-client 的 Config 只接受字符串，会让宿主在启动时整棵树加载失败。这条边界适用于任何新增的导入路径。

同一个地方还要保证**同一作用域内 `serverName` 唯一**：官方 mcp-client 按注册作用域预留 `serverName`，同作用域重名会让插件加载直接抛（`mcp-client: serverName "x" is already in use`，整棵树起不来），项目层则会被 `mcpServers` 的对象键静默覆盖、丢条目。处理方式是**保留先出现的那条、跳过其余**，并把跳过的名字写进预览与导入结果：同批里一条重名不该让其余条目一条也导不进来。名字被 bundle / Agent preset 占用（外部层）是同一类问题，走同一取舍——跳过并提示，而不是整批失败。**读一份项目配置文件时相反**：文件自相矛盾就整份拒绝，静默少一条更糟。

这条规则收在 `lib/import-admission.js` 的 `admitImportedServers` 里，并由两个写盘入口（`applyManagedImport` / `applyWorkspaceImport`）各自调用一次（幂等）：写盘口不依赖调用方记得做，以后新增的导入器也不会漏。`normalizeMcpImport` 只负责归一化与**检测**同名（`duplicateServerNames`），不做策略——策略属于知道赌注的那个边界。

**但「写盘时不许造出同名」不等于「加载时不会出现同名」**：bundle 自带的 patch、Agent preset、被历史 bug 写脏的 `cordis.yml`（见上文 L2 那一行的 `Include.write()`）都能让同名条目绕过所有写盘口出现在 loader 里。所以面板上「这台服务器能不能改」与「有没有同名条目」必须是**两个判据**：

- **能不能改**：只看 `entry.options.id` 是否等于 profile patch 里那一行的 id（`resolveManagedEntry`）。名字只用于在我们自己这一层定位那条配置，不参与身份判定。曾经这里还要求「全场只有一条同名条目」，结果是别人多一条同名条目就把自己那条锁死——真机上表现为「一行、两条条目、编辑/停用/移除全灰」。
- **有几条同名**：`summarize()` 的 `conflict` 与 `duplicates: [{ id, phase, disabled }]`，只作展示。行上必须点出另一条的 id 与状态，因为 mcp-client 在 apply 期按作用域判重、同名条目里只有一条连得上——用户看到「连接失败」时必须能分清失败的是哪一条、另一条是谁的。

两条配套的诚实要求：移除后若还剩下别层的同名条目，note 要把「剩下的是谁、要重启宿主才会重新连接」写出来（否则删完仍看到失败日志，用户会以为移除没生效）；而**导入**路径维持上面的跳过语义不变——那是"要不要再写一行进去"，写下去就是第三条同类条目，与"改自己那条"不是一件事。

`!!js` 语法只在 `lib/env-expression.js` 里实现（生成 / 校验 / 抽取变量名 / 反转模板 / 求值）。**不要在其他文件里另写解析**：接受面比产出面宽一格，就足以让裸引用直通、把宿主拖下水。

## 工作区复制与导出的边界

「复制到另一个工作区」与「导出 JSON」看起来是同一件事（都是把配置弄到别处），但它们的**泄密面不同**，边界因此也分开定：

- **复制**：源配置在 Host 内读出来、直接写进目标，浏览器只送 `{from, to, names, overwrite}`，拿回名字清单与计数（`added` / `updated` / `skipped` / `targetCount` / `changed`；写盘那次还多一个 `note`），配置值一律不出 Host。值的投影纪律与列表投影一致，所以同机搬运不需要任何新的信任假设。
- **导出**　界面按所选作用域请求完整配置，字面凭据也会出现在结果里。项目导出 `exportWorkspaceJson` 先检查工作区登记，读取对应的项目文件。全局导出 `exportGlobalJson` 读取 profile patch。两条路径都不写文件，均保留 `mcpServers`。按需查看有效运行值仍使用 `reveal`。

**项目读写都要确认登记。** `lib/workspace-registry.js` 的 `readWorkspaceRegistry` 将旧版 `path` 和新版默认环境的主目录转换成同一种记录。列表读取失败携带可重试错误，正常空列表为成功。项目详情、导出、复制源和目标均需登记。MCP 写操作通过 `withRegisteredWorkspaceWrite` 在排队前、锁内读配置前及提交前复核。Skill 使用相同的登记来源解析项目根，当前仍需补齐文件提交前的复核。已有会话的工作目录只用于会话归属。

**同名处理刻意与导入不同**：复制默认**跳过**（保留目标现有条目），显式 `overwrite` 才覆盖；而导入的「合并」是**同名更新**（incoming 胜）。两个默认值不同是有意的，各自贴合自己的意图：

- 导入「合并」说的是"照这份 JSON 改这个项目"——用户手上那份就是目标状态，所以同名更新；
- 复制说的是"把这几条也拿过去"——目标项目里同名的那条是**目标自己的**配置，凭什么被源覆盖，所以"改动目标已有配置"必须由用户明确选一次。

「哪些名字算新增 / 更新 / 移除」只有一份规则（`classifyMerge`），它同时供**判定**与**物化**两个形态使用。判定只有一份：`mergePreview` 退化成纯格式化（拼 warnings/conflicts），不再自己数名字——所以"结果文案与文件内容对不上"不是靠约定避免的，是没有第二种可能。物化有**两份**，因为落盘对象不同：整份配置形态（项目 `<工作区>/.dsh/mcp.json`）走 `planMerge(existing, incoming, { replaceAll, onExisting })`，服务项目导入与跨工作区复制；profile patch 形态（带 entry id 的 YAML 增量）走 `updateManagedMcpPatch`，服务全局导入与单条增删改。策略由调用点给出（导入的合并传 `onExisting: 'replace'`、复制按开关传 `'skip'`/`'replace'`；`replaceAll` 只管落盘结果、不管清单），incoming 侧的重名由 `firstByName` 收成一条规则（与 `import-admission` 同一取舍）。**预览与写盘也共用一份解析**（`resolveWorkspaceCopy`）：面板给用户看的"这次会新增/覆盖/跳过什么"就是写盘那次要执行的那个计划，所以不可能出现"预览说跳过、实际却覆盖"。客户端那一侧也不放过这个时间差：预览结果与算出它的输入（目标 / 勾选 / 跳过-覆盖）绑定（`lib/client.js` 的 `copyPlanKey` / `copyPlanReady`），选择一变旧结果立即失效、重算完成前确认按钮不可按——宿主侧的同源拦不住"按着旧预览点确认"这个窗口。唯一的时间差是预览与写入之间目标被别的会话改过——写盘在写锁内重新解析一次，以最新配置为准。改同名语义时：判定改一处（`classifyMerge`），物化按形态各改一处（`planMerge` / `updateManagedMcpPatch`）——别照着一份实现推断另一条路径照此办理。目标项目的 `exclude` 不在搬运范围里：它是那个项目对全局 MCP 的可见性决定，不是配置数据。

**全部被跳过时不写文件**：一次什么都没变的复制不该刷新目标配置的 mtime（那会连带让配置缓存失效、白跑一遍连接对齐）。写盘之后的对齐照旧在写锁外做，失败也只记日志——与两条导入路径同一条纪律。**边界要说清**：这条捷径只在"全部被跳过"时成立；选了「覆盖」时即使目标那份与源逐字段相同，也会照常重写文件（`changed` 只看有没有命中同名，不比对内容）——用户显式要求覆盖，重写是诚实的。

## 设计约束

`dsh-toolbox-ui` 是 Web Host 单实例插件。固定的 Remote namespace 和 UI slot id 是有意设计；重复加载属于配置错误，插件会明确失败，而不是静默忽略。多个 MCP server 则由 `@deepseek-ai/dsh-mcp-client` 的不同 `serverName` 实例管理。

## 面板样式：双主题令牌层与 DSH 主题契约

DSH 的 `ui-theme` 拥有全部颜色、几何与字体，插件只消费语义令牌。这不是风格偏好而是硬契约，规范正文在 `docs/web-styling.md`：

> Use `--dsw-alias-*` semantic tokens in feature components. **Do not copy static palette values or write literal colors there.**
> Keep theme selectors out of feature component CSS. **Light/dark overrides belong to the theme owner.**

UD-0025 在 `MCP_CSS` 顶部增加了自己的双主题工作室令牌层（`--tb-*`，只在 `body` 的 Porcelain Light Studio 与 `body[data-ds-dark-theme]` 的 Midnight Obsidian Studio 成对声明，自动跟随 DSH 原生明暗切换、不另造主题开关）。组件规则里仍然没有任何 `@media (prefers-color-scheme: dark)`、没有任何字面色值——所有表面/描边/文字都走 `--tb-*` 别名，`--mcp-*` 仍挂 `body` 并只指向真实 DSH 令牌或已声明的 `--tb-*`。`test/theme-contract.test.mjs` 同时校验浅/暗两套 `--tb-*` 令牌集合完全一致、所有 `--dsw-*`/`--ds-*` 令牌存在（详见 `docs/adr/0025-dual-theme-studio-palette.md`）。

交互控件同样统一在共享层：所有下拉都走自定义 `Select` 原子（按钮触发器 + 主题化弹层，不再使用原生 `<select>`）；长说明收进 `?` 的 `HintMarker` 悬停提示，不铺成正文；精简页过滤器分类默认折叠。MCP 标题栏的「导入 MCP」「导出」成对常驻（空列表也显示并可导出空模板）。

> 引用边界：`packages/extensions/cordis-client-runner` 的 `CLIENT_NOTES` 里有同一句话，但那个包服务的是**动态包**（用户在面板里即时求值的代码，走 `styles.insert`），不是预构建插件。预构建插件的契约是 `docs/web-styling.md` 加 `docs/ui-radius.md`，别把动态包沙箱的说明当成通用规范引用。

落地方式是在 `MCP_CSS` 顶部一层别名：把要用的令牌一次性收成 `--mcp-*`，之后一千多行规则只引用别名。换主题、调刻度都只改这一处。

### CSS 怎么进页面：跟官方构建器保持一致

预构建插件的样式由官方构建器 `packages/client/tsdown.client.ts` 的 `styleInjectionModule()` 生成注入代码，形如：

```js
const tag = document.createElement('style')
tag.dataset.plugin = id          // 模块加载器认领/清理的凭据
tag.dataset.pluginCss = tagId    // 插件自己的去重键
tag.textContent = css
document.head.appendChild(tag)
```

本插件是手写 bundle（没有走 tsdown 预设），所以 `__injectCss` 自己实现同一件事，**两个属性都要盖**：

- `data-plugin` 是加载器认领样式的依据。`entry-lifecycle.ts` 的 `removeOwnedStyles()` **只删 `data-plugin === 插件 id` 的标签**；`system.ts` 的 `claimStyles()` 只有一条兜底——认领「materialize 期间新出现的未打标 style」。
- 因此只盖 `data-plugin-css` 时，正常路径靠兜底也能被清掉（所以它长期没暴露），但**在认领窗口之外插入的标签会变成孤儿**，HMR 反复替换时累积泄漏。

`test/client-lifecycle.test.mjs` 钉住了这两个属性，且经变异验证（去掉 `data-plugin` 该测试立刻变红）。

### 别名层为什么挂在 `body`

两个约束同时成立才安全，而且**两个方向都踩过一次**：

1. **必须是三个 slot 子树的公共祖先。** 插件同时往 `shell.overlay`（悬浮按钮）、`sidebar.footer.action`（侧栏入口）和面板自己渲染，它们没有公共祖先。最初别名挂在 `.dsh-mcp-wrap` 上——把圆角改走 `--mcp-r-*` 之后，悬浮按钮的圆角与阴影当场解析失败。
2. **必须与主题令牌同层。** `ui-theme` 把 `--dsw-alias-*` 定义在 **`body`** 上（`design-platform.css` 的 `body{}` 与 `body[data-ds-dark-theme]{}`；`ui-layout` 也是 `body.setAttribute('data-ds-dark-theme','')`）。自定义属性在声明处就完成替换、不参与"向上查找"，所以挂在 `:root`（`body` 的祖先）会取到空值——整片颜色别名失效，卡片与面板背景全部变透明。

`test/theme-contract.test.mjs` 钉住了这条：`aliasHost()` 要求别名宿主是 `body`（真实样式表上断言 `=== 'body'`，违规样本上断言 `:root` 会被照实报出来），`subtreesMissingLabelColor()` 另外要求三个 slot 子树各自都能取到 `--dsw-alias-label-primary`。

### 四条对齐官方 spec 的规则

判据直接对齐 DSH 自己的 spec（`packages/client/ui-theme/tests/`），语义逐条对应，上游收紧时可直接比对：

| 规则 | 判据 | 违反后果 |
|---|---|---|
| 全圆角配对 | `50%`/`100%`/`≥99px` 必须同规则配 `corner-shape: round` | `corner-shape.css` 在 `@supports` 里用通用选择器 `*` 给整个文档套 `superellipse(1.5)`，没配对的圆点被压方、药丸被削平两端 |
| 圆角走刻度 | 不得写字面值，只引用 `--dsw-radius-*` | 官方 spec 把「>4px 且 <99px 的字面圆角」判为违规（≤4px 算绘图细节）；刻度是 `xs:4 / sm:8 / md:12 / lg:16 / xl:20 / panel:28` |
| 抬升表面用阴影不用边框 | `border: 0` + `--dsw-elevation-prominent` | 中性边框与 elevation 阴影并用会画两遍轮廓，且边框宽度撑动布局 |
| 等宽走 `--ds-font-family-code` | 带 fallback，不写字面栈 | 这个是 `ui-theme` 真正定义过的（`base.css` 的 `:root`，官方 51 处用它）。名字很像的 `--dsw-font-mono` 全仓无定义（`dsh-market` 误用了它的 alias 形态 `--dsw-alias-font-mono`），引用它等于永远命中 fallback，等宽字形跟宿主代码块对不上 |

`corner-shape` 那条只在支持该特性的引擎上显形（Chromium 实测 `CSS.supports('corner-shape','superellipse(1.5)') === true`），jsdom 渲染不出来，所以只能扫样式表文本——这也是上游 ui-theme 的做法。

`scripts/theme-spec.mjs` 是这套判据的唯一实现，`test/theme-contract.test.mjs` 用它断言。测试刻意分两侧写，缺一不可：

- **「抓得到错」**——每个扫描器都有一组必须命中的违规样本。否则扫描器退化成"永远通过"时，另一侧全是空的。
- **「不误报」**——在真实样式表上必须全零。否则一个满屏误报的扫描器会被当成噪声关掉。

写这套判据时用变异测试核过一遍：人为在真实 CSS 上制造八类错误（去掉一处 `corner-shape`、圆角换成 `14px`、抬升表面加中性边框、别名层写死颜色、硬编码等宽栈、别名指向不存在的令牌、宿主改回 `:root`、删掉某子树的 label 色），最初只抓到 6/8——漏掉的两条都是**本仓库最常见形态**：规则里写的是别名 `var(--mcp-line)` 而非 `--dsw-alias-border-*`，以及别名层被整体排除后写死颜色无人管。两条都补进了判据。

### 令牌存在性：为什么需要一份快照

「别名指向的令牌真的存在吗」是这套判据里最容易做成空的一条——第一版就是：只对 `--dsw-radius-*` 查清单，其余 `--dsw-*` **只查前缀**。于是 `--mcp-accent:var(--dsw-alias-brand-typo)` 这种名字被静默放行，而上面的八类变异里恰好有一类是"别名指向不存在的令牌"，它在当时其实**没有**被真正抓到（那轮变异把它误记为已捕获）。前缀合法的错名字正是最危险的形态：`--dsw-alias-font-mono` 看着完全像真的，`var()` 却取到空值，面板当场丢色，而 jsdom 渲染不出来。

存在性必须查清单，所以仓库里带一份生成物：

- `scripts/sync-theme-tokens.mjs` 从**宿主源码树**的 ui-theme 样式表抽出全部 `--dsw-*` / `--ds-*` 定义，写出 `scripts/dsh-theme-tokens.mjs`（408 个令牌）。宿主更新时手工重放一次，diff 里能直接看出上游增删了哪些令牌。
- 快照口径是所有**定义**处，不论在哪个选择器下——真机全局扫描只能看到 407 个，少的那个是 `--dsw-focus-ring-color`（定义在 `:focus-visible` 上，只在聚焦元素可见）。存在性检查关心"这个名字有没有人定义"，宽一点才对；收窄会开始误报。
- 不覆盖 `--dsh-*`：那是各包自己的运行时变量，全仓分散、没有单一所有者，不属于主题契约。将来真要用，先扩生成器的采集范围，**不要退回去放行前缀**。

`test/theme-contract.test.mjs` 两头都钉：违规样本必须被抓到，且快照本身要有规模与关键成员（否则清单退化成空表时，存在性检查会反过来变成"任何令牌都不存在"而让另一侧的断言失去意义）。

## 技能能力面：为什么与 MCP 面并列而不是合并

面板有**三个能力面**（MCP / 技能 / 工具），由顶部枚举切换，共享同一个悬浮窗与侧栏入口。技能面必须是独立的宿主服务（理由如下）；工具面由 `mcpManager` 提供——它本来就是工具加载策略的 owner，不新开服务。

- **`skills` 不能进 MCP gateway 的 `static inject`**。Cordis 的 `inject` 是**依赖声明**——服务缺失时
  fiber 只是保持不激活并等待，**不报错**。而宿主的内置插件 `dsh-skill` 是可被用户禁用的，
  一旦把 `skills` 加进现有 gateway 的 inject，那些 profile 会连 **MCP 面板一起静默失效**。
  所以 `SkillsManagerGateway` 是独立子插件、自带 `inject = ["skills"]`，未满足时只影响技能面。
- **两个服务必须在同一个 patch 条目内挂载**：`cordis.patch.yml` 只有一条，且
  `package-contract` 断言该 id 与 name 各出现恰好 1 次，所以子插件由现有插件的构造函数
  `ctx.plugin()` 挂载。
- **契约必须并进同一个 `MCP_CONTRIBUTION`**：`typert.remotes.register()` 按 `contribution.package`
  去重，第二次 `$mount` 会抛 `Remote package "…" is already registered`，插件在 mount 阶段
  激活失败、**面板整体消失**。descriptor 只按 endpoint（namespace/method）与 id 去重，
  一个 contribution 天然支持多 namespace。同理 `SKILLS_CSS` 必须与 `MCP_CSS` **合并成一次**
  `__injectCss` 调用（那个函数的 id 写死，二次调用会覆写同一 `<style>`）。

### 技能的「位置」从哪来（根 + 磁盘条目）

`ctx.skills` **不暴露 `roots()`**（公开面只有 list/get/snapshot/collect/register），而启停与删除
必须精确到**一个文件**。所以位置从 summary 的 `resourceBase` 与 `path` 反推——但要分成两件事：

- **根**：目录捆绑取 `dirname(resourceBase.path)`，扁平取 `resourceBase.path` 本身。
  这是宿主给的**展示路径**，也正是写盘要用的那个。
- **磁盘条目**：目录捆绑取 `resourceBase.path` 的末段（宿主固定构造 `directory = <根>/<条目>`，
  所以末段就是磁盘目录名）；扁平则在根下**扫一遍、按 realpath 匹配宿主报的 `path`** 查出那个名字。

⚠️ **技能名（frontmatter 的 `name`）不参与定位**。宿主允许磁盘条目名与它不一致，按名字拼路径会让
这类技能在面板里所有操作都失败。两个路径字段的**口径也不同**（`resourceBase.path` 是展示路径、
`path` 是 realpath），链接下必然分叉，所以不能拿它们互相做路径比较。
推不出位置就**不填**——猜错会让启停/删除作用在错误的目录上，是本层最危险的失败模式。

### 启停为什么写 frontmatter，而不是改名

DSH 的技能没有 `disabled` 字段（MCP 有、技能没有）。但宿主原生的**两个调用面字段**组合起来
就是「停用」，而且这正是 VS Code / Copilot 官方文档里叫 “Disabled skills” 的那一档：

```
disable-model-invocation: true   # 模型不自动调用
user-invocable: false            # 你也不能手动调用
```

于是「停用」= 写这两个字段，「启用」= 都回到缺省。好处是**结构性的**：

- 技能仍在磁盘原处，宿主**照样报告它**（`list` 是调用无关的）→ 面板不必自己扫盘
  → 没有第二真值来源，也就没有「同一身份两行」「链接目录扫不到」那一类缺陷；
- 不再产生 `SKILL.md.disabled` 这个**任何规范都不认识**的形态。用户的技能常在
  `~/.agents/skills`——Agent Skills 标准的共享位置，VS Code / Codex 都扫它；
  把它改名等于为了本面板的一个开关，在**别的工具里**把用户的技能弄坏。

⚠️ 代价（写在这里免得下次当成 bug）：**「启用」会把两个调用面都恢复成可调用**。
用户原本若手工设过 `disable-model-invocation: true`（只想要「仅手动可调用」那一档），
一次「停用→启用」往返会重置它。所以详情页把两个面**各自**做成一个独立的可写开关
（`setModelInvocable` / `setUserInvocable`，共用 `setSkillInvocationFace` 一处实现）——
重置了也能在面板上拨回来，不必去编辑文件。「停用」只是「两个都关」这一个组合的快捷动作。

⚠️ 1.6.x 用的是「改名成 `SKILL.md.disabled`」那套自创机制。`scanDisabledSkills` 保留为
**一次性迁移读取**：把用户磁盘上（我们自己写下的）那些残留列出来并允许恢复，
它在下一个大版本可以整体删除——它不是第二个真值来源。

### 许可门禁为什么逐技能判定（2026-10-10 已下线）

这一节是决策记录：**逐技能许可门禁已随内置精选目录一起下线**，本节保留当年的推理。

当年判定的是本插件自维护的内置精选目录。同一个仓库里既有 Apache-2.0 的技能，也有禁止
「在服务之外保留副本」的专有许可技能（`anthropics/skills` 的文档技能就是后者）。按仓库聚合
两个方向都会错：要么把能装的毙掉，要么把不能装的放进来。所以目录里记录的是**事实**（许可是
什么、证据在哪个文件），「能不能装」由 `classifyLicense()` 在生成目录时算出——门禁只有一处实现。

2026-10-10 下线，两条理由：

- **没有可判定的对象**：目录不再自维护、生成物被删，判定链路上的东西一起没了；
- **上游不给许可信息**：今天唯一的来源（skillhub.cn）条目里**没有 license 字段**，无从查证，
  也不编一个出来。

所以今天的安全边界不是那条硬闸门，而是「外部源不做许可判定 + 披露 + 一次显式确认」。
「逐技能而非按仓库聚合」这条推理本身仍然成立——将来任何引入第三方目录的方案都要面对它。

### 为什么直连 skillhub.cn 上游，而不是复用第三方插件的路由

DSH 已经有一个接 skillhub 的第三方插件（`@cocofhu/skillhub`），它暴露的是自己注册的同源路由
`/skillhub`。我们没有复用它，两个理由：

- 那是它的**私有协议**，不是宿主契约：它换版本或被卸载，这条路就断了；而且那个插件同时握着
  装/重启 DSH 插件的权限，把它当数据源等于把市场绑死在它身上。
- 上游本身**公开且无鉴权**：`GET /api/skills`（搜索/列表）、`/api/v1/skills/<slug>`（详情）、
  `/api/v1/download?slug=`（302 跳 zip）、`/api/v1/categories`；基址可用 `DSH_SKILLHUB_BASE`
  指到镜像。直连还换来一条实质好处：**落点由面板选**（复用同一套「安装到」＝全局/项目 ×
  `.dsh`/`.agents`），而不是由上游替用户决定。

请求全在**宿主侧**发出，面板本身不联网——既避开浏览器 CORS（那多半正是第三方插件要服务端代理的
原因），也让「面板不开新网络依赖」这条约束继续成立。

上游条目**没有许可字段**，所以外部源只做披露 + 显式确认（发布方企业认证、腾讯 keen/sanbu
扫描结论、是否需 API Key）。确认由**服务端**校验：`acknowledged` 必须上 wire，UI 的勾选框
只是它的界面。下载只落到临时 zip，安装仍交给既有的 `importSkill`——外部源与「从本机导入」
因此走**同一条写入路径**，大小上限、zip slip、符号链接这些守卫只有一处实现。

一个易错点：新版面板跑在**老宿主进程**上时 `skillHubSearch` 这个 endpoint 根本不存在（wire 404）。
把它显示成「连接 skillhub.cn 失败」是误报——上游一次都没被访问过。所以面板对这两种情况给的是
不同的话：宿主进程是旧的 → 提示重启宿主；上游真挂了 → 在结果区给告警 + 重试。

## 写盘与运行中：一条链路

用户点一次「保存」，面板要说清两件事：**写进配置了吗**、**运行中的连接真按新配置起来了吗**。
这两件事以前共用一句「已更新」，于是出现两类静默错误：

- 宿主的更高层配置（home patch / CLI overlay）压着同一个条目：盘上写了、运行中没变，用户看到「成功」；
- 插件自己拼的 loader 条目与 patch 里的行不是同一个事实源：面板读一处、运行时走另一处。

现在只有一条路（`lib/profile-composition.js`）：

1. **读**当前 profile 的完整有序组合（bundle → profile → home → CLI overlay → telemetry），
   用官方 `readProfilePatches`；
2. **改**profile patch 文件的对应行（原子写 + 版本校验，仍是唯一写盘函数）；
3. **判**这一行在**最终有效配置**里算不算数——官方 `composeEntries`，被覆盖或被禁用就当场失败；
4. **应用**整份组合——官方 `reconcileProfilePatches(root, patches, name, requiredIds)`，
   条目由宿主自己挂起来/移除/重启，插件不再调用 `loader.create` / `entry.update` / `parent.remove`；
5. **验**运行中的条目（live owner 数量；`setDisabled` 另验启用态），失败就把盘上内容写回上一份并再应用一次，
   然后把"两份失败原因"一起报给调用方。

结果是所有变更型 RPC 都返回同一组字段：`persisted`（`applied` / `unchanged` / `rolled-back`）、
`live`（`applied` / `unchanged` / `skipped` / `failed`）、`diagnostics`。没有 profile 启动器的部署
（拿不到 `profileContext` 或官方组合 API）如实报 `live: 'skipped'` + 原因，绝不假装热生效。

### 两个必须知道的细节

- **根 context**：官方组合 API 认的是启动器挂 include 时用的那个根 `ctx`（内部 `WeakMap<Context, Entry>`），
  插件自己的派生 ctx 取不到；本层统一用 `ctx.root`。
- **移除前先标 `disabled`**：`cordis-plugin-loader@1.0.6`（0.2.1 那一代，已不在支持窗口内）在插件卸载时会
  `fiber.entry.parent.tree.write()`，对 include 子树条目就是 `Include.write()`——而它写的是
  **已应用树**（base + patch 行），于是"删一台服务器"可能把兄弟服务器的行烙进 `cordis.yml`。
  卸载钩子唯一的早退判据是 `fiber.entry.disabled`，所以行在 reconcile 之前先置位。
  0.2.2 的 include 换成 journal（按 patch/文件归属回写），这个补丁在那里不需要，但无害。

### 契约与产物：同一份定义

RPC 的四张脸（宿主 `@Remote`、`lib/typert.js`、`lib/client.js` 的 descriptor、网关原型）
只允许有一份定义：`lib/rpc-contract.js`。`scripts/rpc-contract.mjs` 从它**生成**中间两张、
**校验**第一张的顺序，第四张由测试比对；CI 跑 `npm run contract:check`，手改生成物或加了方法
没重生成都会当场失败。客户端按能力面拆成若干部件，`lib/client.js` 仍是单文件产物，
由 `scripts/build-client.mjs` 生成并校验（`--check`）。

## 工具加载策略

**一个真相源：`toolLoading` 的 `mode / groups / tools` 三层。** 每个工具的结果由同一条优先级链
决定（实现只有一处：`lib/tool-loading-policy.js`）：

```
保护名单（tool_search / run_code）
  → 总开关 DSH_MCP_TOOL_SEARCH=off
  → mode = all-resident
  → 项目逐工具 → 全局逐工具
  → 自定义分组（同页用户建的分组，可省略策略 = 纯组织）
  → 项目组   → 全局组
  → 旧 defer（true / false）
  → mode 默认（recommended 时 MCP 按需，否则常驻）
```

**一个概念一个写入口。** MCP 列表的行内芯片与批量按钮写 `groups`（整台默认，**唯一**入口）；
工具页写 `tools`（逐工具）与 `customGroups`（自定义分组，与 `toolLoading` 平级的兄弟键，
所以芯片那条整份重写策略的路径碰不到它）。`mode` 没有 UI，只由配置文件决定；
被它压住时页面给横幅说明“设置保留但不生效”。旧 `defer` **只读**：它仍是策略链的一层输入
（老配置不因升级变行为），但没有任何界面再写它；因此「跟随」永远可逆（删覆盖键，不写一个与
当前值相同的值）。

**批量与自定义分组（全页）。** 工具页的每一行（内置 / MCP / 其他）都可勾选；顶部动作条作用于
**勾选集合**，没有勾选时作用于**当前筛选结果**，两者都没有时不出现（不提供“全部工具一键”）。
动作条可一键设常驻/按需/跟随，也可「存为分组」把这一批保存成名分组——若这批刚被设成同一个值，
该值会**上提**为组策略并删掉逐工具覆盖，否则组策略会被覆盖压住、组头点了没反应。分组可收任意
工具，成员**优先于系统分组显示**（原段标注「N 个在自定义分组里」），一个工具只属于一个组；
组级策略位于逐工具之下、服务器组之上。分组是**全局**配置，项目作用域只读，写项目策略会明确拒绝。

**工具页按用途与服务器分组，内置在前。** 已知的宿主内置工具按用途分类（文件 / 命令与终端 / 桌面操作 / 网络 / MCP 资源 / 任务与后台 / 子代理与团队 / 消息 / 技能与交互 / 定时 / 代码与工作区 / 宿主与插件 / 其他内置）排在**最前**——MCP 的整台默认在 MCP 页的芯片上管，来工具页通常是给内置工具做逐工具配置；本插件实际注册并确认归属的非 MCP 工具单列「工具箱插件」，不与宿主名单或未知第三方混淆；MCP 服务器按 `serverName` 分组（组头只读、可折叠）排在其后，用来处理某台服务器的逐工具例外。名单外的非 MCP 工具单列「其他插件与未识别」——宿主没有公开的通用 provenance 接口，分不清新内置与第三方，所以不猜。归不到唯一服务器的 `mcp__*` 工具单列「未归属」，`tool_search` / `run_code` 只读。每个组头显示「整台默认 + 实际分布 + 单独设置条数」三件事，逐工具行显示「跟随服务器 / 宿主默认 / 跟随全局（当前值）/ 常驻 / 按需」。

**作用域。** 全局策略写插件自己的 `config.toolLoading`；项目策略写 `.dsh/mcp.json` 的
`toolLoading`（与全局同形）。项目页的「跟随」是删项目键，回落全局组 / 旧 `defer` / 模式。
搜索参数（`maxResults` / `maxDiscovered` / `extraProtection` / `maxCatalogChars`）是 `toolSearch` 的另一件事，
固定在工具页**顶部**的「搜索设置」里，默认可见——它是核心配置，不折叠、不藏到列表末尾。

为什么非 MCP 工具默认常驻：宿主没有公开的工具来源接口，默认藏任何一个都可能藏掉用户的日常
工具；要不要搜索由用户点名。

**内置 Computer Use 的独立操作说明跟随按需入口加载。** DSH 0.3 的 `computer-use:dsh-cua` 与 `cua_run_code` 工具由宿主两个独立注册面管理；把 CUA 入口设成按需时，仅当当前 Agent 的所有 CUA 入口都按需且未发现，插件才用 DSH 的 Agent-scoped 同名 section override 隐藏长 API 说明。发现后移除 override，宿主原始说明恢复；不复制或重写安全/权限文案，也不改授权和审批行为。PTC 同程序搜索后调用时，说明尚未进入下一次模型请求，guard 会要求先结束程序等待下一顶层请求；会话日志确认说明已准入后不再因 LRU 淘汰重复注入。工具策略变更沿用 `resyncAllLiveAgents` 同步此 scoped override。

**MCP 服务器的独立说明跟随该服务器的工具加载。** 同样在 DSH 0.3 上，全局/Profile 服务器的 `mcp:<server>` 说明只在这台服务器当前可见的每个入口都按需且未发现时，用同一个 Agent 作用域的 `systemPrompt.section()` 注册同名空 section 遮住；任一入口被发现、转为常驻或这段说明已经进入过一次模型请求，就移除遮罩并逐字恢复宿主原文，LRU 淘汰不会重新遮或重复追加。项目连接的说明注册在兄弟作用域，本来就不进当前 Agent 的提示词；`mcp:<server>:tools`（官方按需加载器的工具清单）不是服务器说明，不参与判定。没有“带 resources 就保留”的例外——宿主列出的资源清单包含所有已注册 provider，无法据此区分能力；确实需要说明常驻的服务器请把它设为常驻。目录组头仍保留服务器名、工具数与一句用途。PTC 同一程序里发现后立即调用会在说明进入下一次请求之前执行；MCP 工具没有对应的 guard，说明晚一个顶层请求到达。

**没有可搜的工具时，搜索入口不出现**：延迟集为空（一台延迟的服务器都没有，或全部已发现）时，
`tool_search` 与目录段一起从模型可见的工具里消失——它虽然仍注册在宿主里，但"此刻搜什么都是空的"，
发出去只会让模型白搜一轮（issue #9）。这一条与"搜索入口不可被用户策略隐藏"不冲突：前者是
"没有东西可搜"，后者是"用户不能把它关掉"。

**旧 `defer` 的读法**：`true` = 延迟、`false` = 明确常驻、没写 = 跟随其它设置。它仍在
`groups` 都缺席时决定整台的默认值；一旦用户在芯片/组头上显式设过，`groups` 就压过它。

## 上下文观测面

**为什么要有这一面**：工具页原来有一块「目录体检」，回答的是"目录多大"；而用户真正要问的是
"下一轮请求里，上下文被谁占着"。前者是一段文字，后者需要一张图。所以它自成一个能力层，并且
把目录体检**吸收进来**——观测归一处，工具页只负责配置。

**信息架构的分界是"配置 vs 观测"**：工具页写参数、定加载方式、分组（改了会发生什么）；上下文页
读现在的状态（现在是什么样）。同一条读数只在一个页面出现，因为两处显示同一件事，就必然有一天
对不上。用户的原话是"既然都有专门显示这个上下文的页面，那也应该显示这里吧"。

**只观测运行中的会话**。这个面板回答"下一轮请求里上下文被谁占着"——没有请求就没有上下文。
所以它只读**活着的会话**（`ctx.agents` 的 session，以及 `ctx.sessions` 里已加载的 Session），
不翻磁盘上的历史记录。

这条边界是产品决策：早期版本会扫 `~/.dsh/sessions` 把几十个历史会话列成一排按钮，用户的原话是
"会话太多了，我看你不知道啥策略，有的工作区好几个、有的没有"。一个观测面不该变成一个需要人做
选择的会话列表——那是宿主侧栏的职责。

删掉磁盘路径同时删掉了一整条降级链：zstd 多帧解码、两阶段解析（先读 64KB 摘要再按需完整解析）、
"字符 vs token"的量纲换算、`DSH_HOME` 路径解析。活会话永远有 Session 对象，于是 tokenMeter 的
价格是标准路径，构成天然是 token 级。

**没有会话在跑不是错误**：那份空报告由宿主返回 `{ empty: true }`（而不是抛错），因为面板每 3 秒
轮询一次，抛错会让错误条反复闪。空状态只有一种说法（"现在没有会话在运行"），不点名任何会话：
一个入口覆盖所有工作区，把某个会话拎出来说等于暗示"面板属于它"。宿主**不记**"你问过哪个会话"，
所以早先那个 `requested` 字段已经删掉——它从没被读过，而文档曾据此写出两种空状态。

**点选的会话没了就退回总览**：宿主挑不到 `sessionId` 时会退回最近活跃的那个，于是回带的
`session.id` 与客户端请求的不一致。此时面板**不**把这份数字挂到用户点的那个标题下面（那是"标题
写 A、数字是 B"），而是回到"全部会话"总览。判定只需一次字符串比较，不需要宿主配合。

**报告里没有一句给人看的文字**：分类 id、条目 id、工具名、计数、轮次、token / 字符数——只有事实。
`label` / `sublabel` 曾经在宿主侧拼成中文（"×37"、"8 条消息"、"未知工具"），中文界面看不出问题，
切成 English 后三处原样漏中文，而两边单测各自都是绿的。判据是：这里出去的中文，客户端再也翻不了。
所以措辞全在客户端（`t()` 只在那里），宿主只回答"是什么、多少"。

**构成只在"每一类都有价格"时换算成总量**（宿主 `totals.measured`）。缺一类的价还照换算，剩下
几类会被 `已用 / 已量总和` 放大：图仍铺满、数字仍加得起来，但每个数都偏大，偏的正好是缺失那一类
的份额（工具定义常见 10~20%）。这是把"未知"算成"零"的变体，还伪装成完整——宁可数字是估算原值、
缺口留在图上。

**长会话要封顶**：条目按轮增长（真机 400+ 轮）。明细一次最多 20 行、块图每列最多 6 块，被折叠的
条数写成"其余 N 项"——封顶可以，"悄悄少画"不行。顺序仍由宿主给（分类固定顺序，分类内按大小
降序），客户端不重排：重排就是第二个排序真相源。

**工具定义的价格只有一个来源，而且它是两层的**：工具 schema 不在 surface 上（它不是消息），所以
`measure()` 的节点价格里没有它；唯一的口径是宿主的 `contextBreakdown` 投影，由 tokenMeter 用同一套
估算器算出。这个投影的 **state 是外层**：`{ systems, surfaceTokens, claim?, breakdown: { systemTokens,
toolsTokens, messageTokens } }`，要读的 `toolsTokens` 在里层。装配处（`lib/index.js`）负责只在这一处
拆开它——2026-11-19 的 1.13.1 就是漏了这一步：把整个 state 传给了纯函数，于是工具卡的「占上下文」
一直是「—」，而纯函数用例喂的是内层对象，两边各自都绿。回归用例在
`test/context-report-host.test.mjs`，喂的是**宿主真实形状**，钉的就是这条接缝。

顺带记一条风险：宿主把这个投影的读取方式标成了 deprecated——`ctx.sessionProjections.stateOf(session,
key)` 仍在（历史 `0.3.0-rc.3` / `rc.5` 与 `0.4.0-alpha.1` 上形状一致，且每个 key 只 warn 一次），但官方推荐的是
「awaited registration 的 handle」。宿主侧没有别的公开读法（`tokenMeter` 只暴露 `measure` /
`contextPressure` / `estimateMessage`），所以这里继续用两参形式；哪天宿主把它删掉，表现会是「占上下文」
又回到「—」（`try` 里接住错误、只打一条 warn），不会让面板崩——所以每次升基线时，工具卡那一格要人眼
过一遍。

**构成与总量的分工**：`measure()` 的节点价格是**估算构成**（宿主固定"每 4 字符 1 token +
结构开销"），`contextPressure()` 的 `pressureTokens` 是**真实总量**（提供方报告）。两者本来就不
相等（CJK 与 JSON schema 会被低估），把构成放大成总量或把总量摊给构成，都是给用户一个看起来
精确的假数。面板的做法是：treemap 用**等比换算**把构成缩放到真实总量（构成内的比例不变，各处
数字加起来与上面的总量对得上）——**换算只在每一类都有价格时做**（`totals.measured`），缺一类的
价就不换算，宁可数字是估算原值、缺口留在图上。界面**不写口径说明**：单位（token / 字符）与
"图例数字加起来等于上面那个总量"本身就把这件事说完了，再补一段解释是给实现者看的。

**为什么自己写排布**：网格（等分格）会让小格子看起来和大格子差不多大，而这面板的意义正是
"谁大谁小一眼看出来"；全局 squarified treemap 又会让小分类被大分类挤成一条看不见的细线。
所以做法是**按分类分列**：每类一列、**列宽就是值的占比**，列内条目按大小降序竖排。顺序固定为
system → tools → tool-result → attachment → conversation → 剩余空间——真机反馈的原话是"剩余的
为啥显示在左边啊，有点反直觉"，那是纯按面积降序的必然结果（剩余最大就跑到最左）。固定顺序之后，
"图里第几列"与"图例第几项"永远对得上，剩余空间也稳定落在最右。

**列宽不许撒谎**：曾经把小分类抬到 68px 再归一化。但 420px 的悬浮面板里六列数学上给不到 68px
（6×68 > 388），归一化又把它收回去——结果既没拿到可见宽度，面积也不再等比例（附件 2K 与系统
提示词 29K 看着一样宽）。一张面积不按值的图比没有图更糟，所以现在的规则是：列宽 = 占比，只给
小于 1.2% 的类留一条 **2~8px** 的可见边（"这一类存在"），精确大小一律读图例与明细。窄列放不
下标签就不放——图例就是那张对照表，悬停的 title 带全名。

**逐轮明细不铺在明细里**：明细里"第 N 轮 / 6 条消息 / 13K"这样的行有 400 条也长得一样，而
"每轮用掉多少"那张柱图才是时间维度的正确形状。所以「全部」视图把会话内容**合成一行**
（"会话内容 · 400 轮"），点「会话内容」筛选才逐轮展开。

**报告必须随会话长度收敛**：明细按轮增长，而这一面每 3 秒走一次 wire。真机 1500 轮的会话不封顶时
一份报告是 **287KB**（items 1504 条 + turns 1500 条），开着面板约 95KB/s 外加一次 1500 条的 JSON
解析。所以宿主侧封顶：每类明细最多 `MAX_ITEMS_PER_KIND`（24）条、逐轮最多 `TURN_HISTORY_LIMIT`（120）
轮，超出部分用 `kinds[].folded` 与 `turnTotal` **如实上报**；`totals` 仍按全量算——客户端拿它当
换算分母，用封顶后的和会把缺口摊到剩下的条目上。实测 287KB → **16KB**。

**"没有会话服务"不是空状态**：两种情况的界面长得一模一样，但一个是"你还没开会话"、一个是
"这台宿主给不出会话"。后者必须报错（面板会永远空着，用户以为插件坏了），所以两个来源
（`agents` / `sessions`）都取不到时宿主直接抛错，面板显示错误条。

**分类只有五类，且都是宿主真有的东西**：系统提示词（`system/message`）、工具定义（请求头
`tools` + `developer/message`）、工具结果（`tool/result`）、附件（消息里的 `image` 块）、
会话内容（user/assistant 的文本与推理）。宿主**没有**"记忆"这个维度——没有任何事件或块类型
标出它——所以这里也不造一类假的出来：想按记忆/文件细分，得先有宿主侧的标记，否则只能靠文件名
猜，那是假精确。附件从"会话内容"里按**字符占比**剥离，节点价格也按同一比例分摊（总和守恒）。

**两种视图，两个问题**：块图回答"谁大谁小"，网格回答"一共多少格、填了多少"（空格子看得见）。
网格每格是自动取的整量（2K/5K/10K…），格子数随用量增长、超过上限就放大每格——每格的量写在那一段的标题旁（"每格 5K，共 326 格"）。

**量纲必须对齐**：构成在"有价格"时是 token、在只有字符账时是字符，而 `remaining` 与
`budget.window` 永远是 token。直接混排会让 549K token 的剩余被 861K 字符的会话内容压成一小块
（真机就是这样，网格视图里更明显：容量按 token 算、格数却按字符铺，326 格 × 5K = 1.63M 远超
1M 的容量）。所以有一个 `toDisplay()` 出口：只有字符账时把 token 值乘 `字符总和 / 已用 token`
换算到字符尺度，块图、图例、网格容量、每格注释全部走它。

**会话归属**以宿主的 `assistant/message.data.turn` 为准，不用 `turn/start` 游标：fork/恢复过的
会话可能只有一条 `turn/start`（真机：424 个 step、turn 编号到 15，却只有一条 turn/start），
而 `user/message` 不带 turn 字段——只信游标会把所有用户消息塞进第 1 轮。**这条解析只有一处**
（`foldSurfaceEvents`）：曾经有节点价格的那条路自己写 `Number(event.data.turn ?? 0)`，于是同一份
日志在两条路上给出不同的轮次。

## 包结构

- `package.json`：声明 `dsh.bundle` 和 Web `dsh.client`
- `cordis.patch.yml`：插入唯一的 Host 插件实例
- `lib/index.js`：`mcpManager` Host Remote
- `lib/context-report.js`：上下文构成与用量的纯函数组装（不碰 ctx，可脱离宿主测试）
- `lib/mcp-registry.js`：loader 中 MCP 条目的枚举与工具归属推断
- `lib/workspace-runtime.js`：项目配置读写状态、按 `(项目, serverName)` 引用计数的共享 mcp-client 连接，以及把其工具投射进每个会话作用域
- `lib/workspace-config.js`：项目级 `.dsh/mcp.json` 的读写与转换
- `lib/mcp-config.js`：JSON 规范化与 YAML patch 结构化读写
- `lib/own-property.js`：按用户可控名字建映射的唯一赋值原语（`setOwn` / `hasOwn`），零依赖
- `lib/mcp-import-sources.js`：本机其他客户端的来源表（位置 + 格式转换）与按条目容错的归一化
- `lib/env-expression.js`：受限 `!!js` 表达式的唯一实现（生成 / 校验 / 抽取 / 反转 / 求值）
- `lib/import-admission.js`：导入结果的写盘前准入（同作用域 `serverName` 唯一、环境变量引用归一为总值形式）
- `lib/mcp-observability.js`：连接状态判定与 mcp-client 日志格式化
- `lib/skills-registry.js`：宿主 `ctx.skills` 的投影（source / 作用域 / 根 + 磁盘条目推导）、安装目标能力表、物理位置去重
- `lib/skills-file-ops.js`：技能文件动作（启停 = 写 frontmatter 两个调用面字段、删除、导入、旧机制残留的迁移读取），按 `(根, 磁盘条目)` 精确定位、找不到即报错不回退
- `lib/skills-archive.js`：压缩包安全解包（防 zip slip、拒符号链接、按**实际解出字节**卡限额）
- `lib/skills-frontmatter.js`：frontmatter 校验与逐条诊断（判定逐字照抄宿主，宿主只 warn+skip，用户看不到）
- `lib/client.js`：响应式 Web UI、Remote 客户端和生命周期清理（由 `lib/client/` 若干部件拼成，见 `scripts/build-client.mjs`）
- `lib/profile-composition.js`：写盘 + 应用的唯一入口（官方 profile 组合 API 的适配层，含回滚与结构化结果）
- `lib/rpc-contract.js`：RPC 契约的唯一定义（其余三面由它生成或校验）
- `lib/typert.js`：Remote 契约描述（生成物：`npm run contract:write`）
- `scripts/theme-spec.mjs`：面板样式对 DSH 主题契约的判据（全圆角配对、圆角刻度、抬升表面、字面色值、等宽字体、别名宿主、别名令牌存在性），由 `test/theme-contract.test.mjs` 断言
- `scripts/dsh-theme-tokens.mjs`：DSH 主题令牌清单（生成物），存在性判据的数据源
- `scripts/sync-theme-tokens.mjs`：从宿主源码树重放上面那份清单

`scripts/` 与 `test/` 都不进发布包（`package.json` 的 `files` 只收 `lib`、`docs/*.md` 与几个根文件），它们是开发期的契约闸门。

`lib/` 是预构建产物，GitHub、tarball 和 npm 安装均不需要执行构建脚本。
