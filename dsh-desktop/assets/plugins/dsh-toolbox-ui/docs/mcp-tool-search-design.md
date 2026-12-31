# ToolSearch 的现行行为

本文记录两轮实现后的现行行为。第二轮的可执行清单已收敛到[修复记录](agents/toolsearch-plan.md)。早期方案、旧版配置、历次测试和 §12 的修订保留在[历史设计记录](history/mcp-tool-search-design.md)，仅供追溯。

## 按问题查阅

| 要核对的行为 | 主要入口 | 相关决定 |
| --- | --- | --- |
| 哪些工具可见、何时挂载 | [加载策略](../lib/tool-loading-policy.js)、[工作区挂载](../lib/workspace-runtime.js) | [项目定义归属](adr/0003-project-tool-definition-ownership.md)、[宿主准入](adr/0007-toolsearch-host-prompt-authority.md)、[存活 Agent 接管](adr/0033-toolsearch-live-agent-takeover.md) |
| 目录、用途和搜索结果 | [用途引用](../lib/tool-discovery-cues.js)、[检索](../lib/tool-search-index.js)、[浏览](../lib/tool-search-browse.js) | [通用用途](adr/0002-toolsearch-generic-purpose-hints.md)、[来源与浏览](adr/0009-toolsearch-source-browse.md)、[证据分流与完整引用](adr/0034-toolsearch-evidence-loading-and-bounded-metadata.md)、[稳定来源用途](adr/0035-toolsearch-stable-source-cues.md) |
| 发现、淘汰与恢复 | [运行时](../lib/tool-search-runtime.js)、[发现状态](../lib/tool-search-state.js)、[投影](../lib/tool-search-projections.js) | [恢复与回执](adr/0008-toolsearch-recovery-and-ptc-receipts.md)、[绑定定义身份](adr/0036-toolsearch-definition-bound-discovery.md) |
| 系统段、SDK 和说明 | [呈现](../lib/tool-search-presentation.js)、[SDK](../lib/tool-search-sdk.js)、[遮罩](../lib/prompt-shadow.js) | [稳定提示](adr/0017-toolsearch-append-only-sections.md)、[CUA](adr/0018-cua-guidance-deferral.md)、[MCP](adr/0019-mcp-instruction-deferral.md) |

## 可见性与准入

工具箱按用户配置决定哪些工具按需，最终可用集合受当前 Agent 和步骤的宿主准入限制。Native 模式对继承工具应用 Agent 级限制，项目自有工具通过项目投射控制。检查实际声明时，比较同一 Agent 的最新有效请求头和模型适配器收到的请求。配置值或已发现计数无法单独证明限制已经挂载。

- 项目 MCP 的按需策略在**第一次会话投射前**写入 `agentWorkspaceStates.toolLoading`：`syncSessionProjectTools` 先注册工具以取得 root 准入证据，再按 ToolSearch 的受管集隐藏；策略若晚一轮写入，deferred 工具会在首个请求里先被声明、等下一次发现触发重算才撤销。策略提交与连接成败无关，连接仍逐台容错并单独记账。
- 完整插件重装先安装 ToolSearch、策略 provider 和 Native 可见性钩子，再订阅 `agent/created` 并枚举当前 app root 的存活 Agent。同代按 Agent 合并挂载任务；任务在配置等待、建连与销毁边界后复核代次和 Agent 存活性。`Service.init` 等待发现投影、工具目录就绪与首次枚举产生的任务，默认 `ToolboxPlugin` 入口把这份就绪承诺传出去后再返回；迟到 `agents` 注入把新任务接入该代当前 readiness，服务缺席不会无限等待。目录未就绪优先区分“仍在初始化”与“初始化已失败”。
- 接管、项目配置与限制分别记账。全局按需策略先于项目配置读取同步，因此项目文件损坏时全局限制仍生效，同时接管报告 `failed/project-config-invalid` 与 `projectConfig.status=invalid`；修复配置并重同步会重试。每个 Agent 的可见性只通过一个完整重算事务提交：工具变化、项目 exclude、插件接管、搜索发现与失败恢复共用入口；证据过期时先撤下本插件限制读取宿主真实准入，失败则恢复原限制并保留 `evidenceStale`。下一次搜索（`refreshToolSearchEvidence`）、配置同步或新的请求准备阶段都可重试，不依赖下一次外部工具注册。工具视图不可读、搜索入口读取失败是“未知”，不是空集或明确未准入：已挂载限制保留，只有宿主明确不在搜索入口准入集合时才释放。guard 不把旧缓存直接当成授权：工具代次仍一致时可复用完整视图；代次已变或不可信时按当前策略分类该工具，并用 `get()`/绑定注册表中的当前定义重新计算身份，只有身份仍匹配才发现放行，受管但无法证明的定义失败关闭。替换限制时先挂新限制再释放旧限制；disposer 释放失败仍由限制所有者保留，新代接管、下一次同步与 Agent 销毁继续重试并报告诊断；插件卸载时只有确实释放失败的句柄随存活 Agent 移交，全部成功后会话记录才删除。
- 项目连接、workspace 项目排除、第三方 restrict 与 ToolSearch restrict 各自拥有 disposer；workspace exclude 与 ToolSearch 共用同一套限制槽模型：`disposer` 只描述当前生效项，`key/denied/basis` 只描述该生效项，释放失败的 disposer 留在 retired 队列，全部释放成功后才清空 key。宿主工具视图外部变更会凭证据失效标记重读，外部变更之后、重新确认之前的旧继承准入记录不再用来补候选。重新观察在同步事务中完成，失败则立即恢复原 deny，不把未知宽度写回目录或候选。事务期间本插件释放/重挂限制产生的 `tools/change` 只算本事务回声，不再排队下一轮；确有外部队列写入时才安排新一轮，并在直接 resync 或事件 flush 的 depth 归零处统一排空，避免持续读取失败时饿死事件循环。
- 目标宿主 rc.2 在 `agent.ts` 中先执行 `ToolStep.capture`，再执行 `systemPrompt.assemble`，最后派发 `agent/pre-step`。插件无法通过公开后置钩子改写已捕获的在途快照。核对接管效果应从就绪后首个新快照开始，同时检查后续请求。
- 现代宿主不保留本次实际注册的 ToolSearch 引导时（例如 `complete: true`），不追加目录、用途提示或 PTC 手册。只有同一步准入中被宿主完整声明的定义才无需再经本插件发现，其他宿主守卫不变。全部准入定义都已直发且 native root 确实声明过搜索入口时，用 per-agent restrict 撤掉本插件的 native 搜索入口；complete persona 结束后恢复普通按需限制。PTC 或宿主仍延迟的工具保留显式搜索路径。旧宿主在 waterfall 后自行恢复独占段，既有加载行为不改。

## 实际加载状态诊断

- `runtime.loadStateFor(agent, step?)` 读取最近一次组装的观测值，包含运行时实例、模式、投影、目录字符数、计数和声明差集。视图不可读、入口不可用、guidance 丢失与 managed 为空分别报告；未知计数保留为 `null`，不能当成零。
- 存活 Agent 枚举、工具页、报告和诊断共用当前 Cordis root 的唯一入口。`contextReport().toolSearch` 直接把报告实际选中的同一 Agent 交给诊断，不按 sessionId 二次查找；同进程两个 root 使用相同 sessionId 时不会串 cwd、声明或限制。组装 `load` 带独立 `observedAt`，查询时的 `workspace` 仍可能来自另一时刻，报告不把它们描述成同一步快照。

## 目录与用途

- 完整 schema 继续按需搜索加载。除名字目录外，增加**非穷尽、最多 800 个 UTF-16 字符**的用途提示（包含标题、名称和 JSON 转义）；仅整条选择/省略，不裁切文字。
- 用途统一引用当前 agent / step 允许且仍受管（managed）的实际元数据，不随 discovered 过滤：只取前导 Markdown 结构之后的首个完整非空段落，且整段不超过 160 字符；长段不取首句、不裁前缀，直接省略。没有工具名单、身份/描述哈希门控、人工用途表、已知工具优先或 embeddings。
- 同一来源、策略和预算下，是否追加一条工具用途例只由发布方完整原文能否放入组头决定；当前遮罩状态不参与。被遮罩且不能完整引用的长说明仍允许每 owner 至多一条工具例子，恢复可见后也不撤回该稳定选择。按来源先各给一次机会，再追加宿主例子；实际装不下的首例可尝试同源后续完整例子，不额外限制三台服务器。总预算仍为 800 字符，不判断说明质量。
- 服务器组头跳过宿主标题、Markdown 结构行与空行，预算 80 字符内时引用全部剩余正文，否则整段省略；不再裁到 80 字符或只留标题。短说明因此可能把完整操作限制带入组头，这是有限、原文且有预算的展示；超过预算时只由工具自身短用途提供线索。
- 有限提示可以省略工具；完整目录、全文描述索引与原 schema 均保留。元数据不是调用契约或授权，短段落也不是语义摘要的保证。**没有真实模型证据证明通用准确率提升；只验证了确定性和字符成本。**
- 名字、用途和说明证据来自同一 Agent 的当前作用域。预检、provider 重注册后的观察与实际组装只更新该 Agent 的来源缓存；每次异步观察分配递增序号，说明缓存与引导保留状态由同一个提交入口在序号仍有效时一起写入，晚返回的旧观察不能覆盖已提交的新结果。采样时把当时实际挂着的遮罩集合随该次组装绑定，异步返回后按采样时刻归因，因此发布方主动替换为空的说明会清除旧证据，不会被误当成本插件的空遮罩。宿主 `retire` 通知、未被本插件遮罩的空段和来源缺席会清除旧证据，本插件遮罩造成的空段不会。另一个 Agent 的同名来源、等长更新或销毁不能改写本会话目录。`chars` 和 `budget` 仅衡量名字目录，`capabilityChars`、`capabilityCount` 和 `discoveryChars` 也不代表完整请求或计费 token。

## 查询与加载

- 普通关键词或 `+server` 查询默认最多加载 10 个完整 schema，排名窗口为本次上限加 8。完整公开名、由权威 owner 证明的完整裸名、`owner.bare` 与 `owner bare` 连接写法由同一个精确解析器处理；决策顺序固定为逐字公开名优先，其次大小写兼容的公开名、owner 限定名或裸名，再对已确定的身份应用 `+server` 来源约束。完整公开名或 owner 限定名与来源约束冲突时直接返回无匹配，不借用其他来源的同裸名也不回退 BM25；只有没有完整身份的裸词才允许在 `+server` 范围内按关键词检索。排序分数只负责 BM25 排名，不再充当精确身份证据；未知 owner 不从最后一个 `__` 或任意后缀猜裸名。
- `select:` 显式批次不受结果上限截断。传入的 `max_results` 必须是 1 到配置上限的安全整数，非法值报错且不提交发现。基础保留沿用 `maxDiscovered` 的有效值，默认 20 项，受批次承诺保护；额外保护默认 4、可设 0–4，只在原本要淘汰近期成功使用过的工具时按需占用，不扩充普通搜索或多留未调用结果。名字目录默认全列，`maxCatalogChars` 只限制名字行。见[ADR 0039](adr/0039-toolsearch-elastic-retention.md)、[搜索设置](../lib/tool-search-settings.js)和[运行时](../lib/tool-search-runtime.js)。
- 搜索与查询共用通用标识符拆词；原工具名、完整描述和调用 schema 不改，参数索引排除 JSON Schema 结构词、保留真实字段和注释/值。TF/DF/长度统计绑定目录快照；runtime 的 `+server` 使用真实 owner 过滤，不把工具名包含服务器词误当归属。没有 embedding、词典或额外模型部署。
- 稳定引导只增加两个确定性动作：精确名字逐字复制；单一明确目标可设 `max_results: 1`。工具描述说明 search 会完整加载、browse 只读；参数说明是三种查询形态和严格范围的唯一真源，并就空 `select:`、非空 `+server` 后缀无检索词、部分命中、同名异源、零命中与已加载近名给出下一步，不复制一整份规则到常驻描述。
- `select:` 支持同一套公开名、完整裸名和合法连接写法，先把每个请求解析为完整命中或缺失，再按首次命中去重并保留请求顺序。不同来源同裸名返回多项，即使 `max_results: 1`；歧义说明取自去重前的全部来源事实，不随两个请求的先后顺序变化。部分命中只为 `found:false` 项给出纠正指引；本批成功项和已发现项都不进入 `nearMatches` 或未加载尾部候选。
- `tool_search` 的显式 `mode: "browse"` 可省略 query 或按普通词面过滤；它不解释 `select:` 或 `+server` 控制语法，来源只由单独的 `server` 字段精确限定。cursor 绑定会话、内容版本、过滤与 owner。返回值包含完整名字、来源原文完整短用途和前十个声明参数名：按稳定广度优先遍历对象分支，解码本地 `$ref` URI fragment，并把显式 `required` 字段纳入声明名。它不是完整 schema、不加载或执行，也不会写 v3 恢复状态。已加载项可直接调用；尚未加载的完整定义才需要 `select:`。游标失效时要求保留 query/server 重开；说明不足返回 null。无外部事实或操作需求时可直接回答，探索足够即停止。
- 混合搜索批次的淘汰保护按**本批返回总数**计算；默认值、普通装配的作用域/加载守卫、native/PTC 绑定和恢复协议不变。

## 发现集恢复与调用方式

- 基础发现集从会话投影的 v3 有序身份快照恢复，并同时恢复 `activeSections`（`stateVersion: 7`）。每项保存 `{name, identity}`；身份由当前准入定义的名称、完整说明、输入/输出 schema 和唯一权威 owner 计算，对象键序规范化而数组次序保留，不使用库存 revision 或对象地址。发现只在该名字的当前身份仍相同时生效；一项变化只失效一项并从该视图的发现集、回执和配额中移除，同契约重连、库存换序、对象键换序、暂时不可见和无关增删保留其余项、LRU 与批次承诺。额外保护是运行期状态，不写入恢复快照；重装、权限撤回或转常驻后不得借保护恢复旧权限。
- 近期使用证据只来自真实工具成功执行后的 `tools/result`（PTC 嵌套派发同样经过该结果管线）；guard 放行和失败结果只处理准入/承诺，不刷新使用证据。额外保护按最近成功调用优先，重新进入基础集合时释放名额。
- v1/v2 名字投影和模型正文里的旧名字仍可解析，但不能证明过去的 schema/来源，因此不授予发现权限。投影缺席时不再从派生消息恢复发现；运行期仍可搜索，运行时重装或进程恢复需要重新发现。用户历史会话不被改写。宿主准入和审批仍与发现门槛独立。
- 现代投影在 `register()` 的 thenable 交付有效句柄后才算就绪，即使 thenable 本身可调用也一样。异步装配和搜索等待终态；同步守卫在等待期间不会把暂时读不到当成永久空状态。首次恢复读取遇到瞬态 `read-failed` 时保持未恢复并在后续 `stateFor` 重试，只有读到完整状态或明确不可用才结束恢复。恢复完成前只允许浏览读取、禁止所有发现提交：搜索返回明确的可重试错误，不能生成空或部分替换快照覆盖历史发现；恢复完成后通知可见性重算，旧发现无需重新搜索即可继续生效。发现、承诺、LRU 淘汰与本次返回的 v3 替换快照由状态层一次提交操作产出。清理可等待注册与释放；旧版同步 disposer 保持同步。
- PTC 回执和守卫指向 `run_code` 内的 SDK 绑定（如 `await tools["<exact name>"](args)`）。签名继续用宿主的类型渲染，只合并布局换行，不修改键或枚举字面量。签名是附加信息：渲染失败会记录诊断并返回仍完整的 schema，不让一次可选字段失败把已提交发现变成调用失败。native 保留按确切名称直调的指引。

## 系统段、说明与增量更新

- 基线层包括 `tool-search:guidance`、`tool-search:catalog` 和 `tool-search:capabilities`。引导和目录按完整受管集驱动。即使所有工具均已发现，只要 `managed.size > 0`，仍保留搜索入口和目录。受管集变空后撤回此前有效的动态段，并从 PTC 手册移除入口。
- [ADR 0017](adr/0017-toolsearch-append-only-sections.md) 要求稳定库存下发现和淘汰不改写基线，[ADR 0035](adr/0035-toolsearch-stable-source-cues.md) 消除了长说明恢复可见这一例外。来源是否能完整进入组头、是否保留一条工具用途例，只由同一来源的发布方原文和预算决定；发现、淘汰与遮罩释放不改变 `tool-search:capabilities`。发现只恢复宿主拥有的 `mcp:<server>` 原文。非空目录、用途段与重开的引导带 `replacement: ''` 静默对齐；显式撤回由宿主提供通知。
- DSH 0.3 PTC 使用 L2 单工具增量层：基础 `tools:sdk` 只渲染非受管工具并保持字节锁定；每个已发现受管工具独立产出 `tools:sdk:discovered:<name>`（位于基础段 order 之后），正文是从宿主 `render([schema], programFormat)` 提取并通过严格锚点校验的 `ToolArgsMap` / `ToolOutputMap` declaration merging 块。片段提取失败（非 TS 或格式漂移）记录 `SDK_SPLIT_UNSUPPORTED` 并安全回退到单段 `trimSdkText`；历史版本 0.2.2 保持单段 `trimSdkText`，但同样采用 `hasManaged` 判据。
- DSH 0.3 内置 CUA 指引可跟随按需 `cua_run_code` 延迟：仅在 `computerUse.providerName === 'dsh-cua'` 且该 Agent 的所有 CUA 入口均按需、未发现时，在同一个 Agent key 的 `systemPrompt.section()` scope 注册同名空 section 遮住原始 CUA 文案；发现后 dispose 遮罩并让宿主逐字恢复其当前原文。不复制 CUA 安全/API 手册、不改权限或审批。无 durable projection/provider 身份时 fail-open 常驻。PTC 同程序搜索后立即调用会在 `computer-use:dsh-cua` 真正被 `system/message` 准入前被 guard 拒绝，指导它结束程序并等待下一次顶层请求；CUA 准入的唯一事实源是当前有效上下文中已提交的非空 `computer-use:dsh-cua`（投影 `activeSections`），工具发现与 LRU 不改写它，compact/rebuild 或显式撤回后该段不在当前头部即失去准入。提示词覆盖在 Agent 创建、宿主 section registry 变化与 ToolLoading live-write 上同步，特定 Agent 生命周期随其 scope 释放。
- 全局或 Profile MCP 服务器的 `mcp:<server>` 说明可跟随该服务器的工具一起按需：仅当 0.3 registry 代次、`requireDiscovery` 开启、投影就绪，且**该服务器当前可见的每个入口都在受管集里、都还没被发现**时，通过同一个 Agent 作用域的 `systemPrompt.section()` 注册同名空 section 遮住原文；任一入口被发现即释放遮罩，宿主逐字恢复当前原文。已准入过（投影 `activeSections` 含该精确段名）的说明不再重新遮，LRU 淘汰不反口。项目连接的 section 在兄弟作用域、本来不进 Agent prompt；`mcp:<server>:tools`（官方 on-demand 工具清单）不是说明，不参与判定。没有“带 resources 就保留”的例外：宿主 `mcp-resource-servers` 列出的是所有 provider，无法据此判断能力；要让说明常驻，用既有的加载策略把该服务器设为常驻。目录组头的“名称、工具数与说明摘录”从遮罩前的组装缓存，遮罩生效后仍保留。
- 遮罩生命周期只有一份：`lib/prompt-shadow.js` 同时服务 CUA 与 MCP 说明（Agent 记录、provider 重注册后的重新观察与重申、`system/message` 变化后的策略重算、Agent 销毁与插件卸载清理）；运行时只提供“本步该遮谁”的纯计划。观察 provider 当前原文时短暂撤下本插件遮罩，再在同一同步回合由策略重挂；每个 Agent 的来源缓存互不共享，宿主退休通知不会被缓作原文。遮罩注册失败、取不到 section API 或宿主给出 non-finite order 时一律 fail-open 并记诊断，绝不抛进宿主事件链。
- 显式撤回状态真值住在 `discoveryProjection`（`stateVersion: 7`）：它从 `system/message` 的 `source.sections` 折叠 `activeSections`（`tool-search:catalog`、`tool-search:capabilities`、`computer-use:dsh-cua`、`mcp:<server>`、`tools:sdk:discovered:*`）；不再保存 `cuaGuidanceLoaded` 第二事实源，CUA/MCP 说明的准入直接由当前 `activeSections` 是否包含该精确段名决定。同份状态还保存 v3 `{name, identity}` 有序发现证据，二者互不覆盖。支持空文本、`retired` 与 `source.reset`，无变化时返回原 state 引用。撤回提交后下一步不再重发，compaction rebuild 的新 head 只含当前存活段，不留空文本墓碑。不使用已废弃的同步会话事件读取 API。

### SDK 撤回与缓存

- 单工具 SDK 撤回话术由 `discoveredSdkWithdrawalNotice` 单一真值按事实分流：`evicted`（仍在延迟池与绑定中，仅退出 discovered）、`merged-to-base`（关闭 defer / 转为常驻 / `requireDiscovery: false` / 回退单段 / premise-mismatch）、`removed`（断连、移除或本步不准入）、`non-ptc`（PTC→Native 或非 PTC 模式），不再在工具已并回基础段或已消失时误导模型再调搜索入口。
- 统一防漏撤由 `withdrawStaleDiscoveredSdkSections` 在最终 sections 上做差集补撤：`splitSdkSections` 与 `presentAssembly` 共用同一撤回原因判定；`presentAssembly` 在 `trimSdk` 之后无条件执行一次（覆盖未执行拆段、拆段成功幂等跳过、回退单段、前提失配、抛错与 PTC→Native 切换），无命中或差集为空时返回原数组引用（零分配）。协议前缀 `SDK_DISCOVERED_PREFIX` 归零内部依赖的 `tool-search-state.js` 所有，`tool-search-sdk.js` 导入并 re-export，状态层不再反向依赖渲染层。
- SDK 拆段使用稳态缓存：运行时按 `(revision, mode, language, programFormat, toolName)` 缓存基础段 `{ fullText, baseText }`（32 条 FIFO），按 `(revision, mode, language, 实际 format, name)` 缓存单工具最终段正文或提取失败 `null`（512 条 FIFO），并按 agent 缓存回退单段最终文本（16 条 FIFO，键含 `revision/mode/language/programFormat/toolName/state.version`）。前提失配与拆段失败会把已渲染的规范化全集/基础段回填缓存，`trimSdkText` 支持复用已校验的 `cachedFullText` 跳过全集重渲染。稳态重复组装（含前提持续失配与 `split-unsupported` 回退单段路径）不调用宿主 `render`，连续发现只对新发现工具或新回退文本各渲染一次；`revision` 变化后立即重建缓存。

## 验证边界

- 通用性回归见[跨库存用途测试](../test/tool-discovery-generic-hints.test.mjs)、[来源边界](../test/tool-discovery-source-boundaries.test.mjs)、[检索留出对照](../test/tool-search-index-generic.test.mjs)、[只读浏览](../test/tool-search-browse.test.mjs)和[提示预算](../test/tool-search-awareness.test.mjs)。源码中的合成样本只验证算法与边界，不当作陌生真实库存的总体分布。
- [Native 生命周期](../test/tool-search-03-native-hide.test.mjs)检查请求声明、最新有效 `request/header`、盲调拒绝、搜索和真实调用。第二轮真实宿主用例还覆盖损坏项目配置、候选视图失败后的限制保留、同服务器名说明的 Agent 隔离、两个 Cordis root 的同名会话报告、同名 schema 替换、含双下划线的 `+server` 精确查询以及真实 schema 变化后的调用。工作区运行时单独验证销毁、旧代、迟到服务和同代并发。
- 版本与定向测试批次见[交接记录](../memory.md)。两族 672 题来自同一个生成器，只反映词面排序对合成分布的敏感度。生产默认仍为 BM25。16 工具样例的字段、完整回执和下一请求声明分别计量，见 [ADR 0034](adr/0034-toolsearch-evidence-loading-and-bounded-metadata.md)。这些结果无法证明真实模型首次正确调用率或跨轮任务总成本改善。
