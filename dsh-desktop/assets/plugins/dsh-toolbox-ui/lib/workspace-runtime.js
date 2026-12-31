import { resolve as resolveEsm } from "import-meta-resolve";
import { mkdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { withFileLock, writeFileAtomic } from "@deepseek-ai/dsh-atomic-write";
import { allMcpEntries, entriesForName, MCP_NAME, toolInventory } from "./mcp-registry.js";
import { catalogAvailability, toolCatalogFor } from "./tool-catalog.js";
import { hostMcpServerNames } from "./host-mcp-servers.js";
import { connectionStatusOf, createHostedConnection, phaseCodeOf } from "./mcp-connection-host.js";
import { readWorkspaceConfig, readWorkspaceConfigSource, toMcpClientConfig, workspaceConfigVersion, writeWorkspaceConfig, WORKSPACE_CONFIG_REL } from "./workspace-config.js";
import { HostState } from "./host-state.js";
import { rootContextOf } from "./host-context.js";
import { assertRegisteredWorkspace, canonicalWorkspacePath, readWorkspaceRegistry } from "./workspace-registry.js";
import { definitionIsDerivedFrom } from "./tool-search-host.js";


// ---------- workspace 项目层运行时 ----------
// 项目配置的读写状态，以及 agent setup 时把项目 MCP 挂到 agent scope 的装饰器。
// 只依赖 mcp-registry 与 workspace-config，不认识 profile patch，因此可被 index.js 单向依赖。

// ---------- 模块级状态的键约定（全模块唯一一份，不要再引入第三种）----------
//   属于某个 dsh app 实例的状态 → 以 appRoot(ctx) 为键存进 WeakMap，app 消失即随之回收
//     （官方 mcp-client 的 serverName 注册表用的也是 `WeakMap keyed by ctx.root`）。
//   属于某个项目目录的状态       → 以 canonical wsPath 为键（文件路径本就全进程唯一）。
function appRoot(ctx) {
	const root = rootContextOf(ctx);
	if (!root || typeof root !== "object") throw new TypeError("mcp-manager: 需要一个 cordis context 才能定位 app root");
	return root;
}
// 本实例的可变状态与它的唯一清理点（R7）。键约定见上；owner 只有一个：登记它的那次安装。
// 两张表刻意**不**进 HostState，理由写在各自定义处（它们的事实属于项目/agent，不属于某个 app）。
const hostStates = new WeakMap(); // appRoot -> HostState
function hostStateOfRoot(root) {
	let state = hostStates.get(root);
	if (!state) {
		state = new HostState(root, {
			ownStores: [
				{ release: (key) => { workspaceMountErrors.delete(key); } },
				{ release: (key) => { workspaceScopeErrors.delete(key); } },
				{ release: (key) => { workspaceRestrictErrors.delete(key); } },
			],
		});
		hostStates.set(root, state);
	}
	return state;
}
function hostStateOf(ctx) { return hostStateOfRoot(appRoot(ctx)); }
/** 测试接缝：本实例的状态计数（只报数，不泄露内容）。与 checkForUpdate 同一惯例。 */
function hostStateFacts(ctx) { return hostStateOf(ctx).facts(); }

function markToolSearchEvidenceStale(ctx) {
	const state = hostStateOf(ctx);
	for (const agentState of agentWorkspaceStates.values()) {
		if (agentState.root !== state.root) continue;
		agentState.toolSearchEvidenceStale = true;
		agentState.toolSearchEvidenceEpoch += 1;
	}
}

// 一次自有写入通常只产生一个同步 tools/change。多于一个说明事件监听器又做了外部写入；
// 不能把它当成本插件自己的回声吞掉，必须让准入证据失效并进入下一轮完整重读。
function withOwnToolMutation(ctx, operation) {
	const state = hostStateOf(ctx);
	const counter = { events: 0 };
	state.toolMutationStack.push(counter);
	try {
		return operation();
	} finally {
		state.toolMutationStack.pop();
		if (counter.events > 1) {
			markToolSearchEvidenceStale(ctx);
			// 自有写入期间出现了额外交互写入：当前事务结束时必须确认一次，不能吞掉真实外部变化。
			if (state.toolsChangeResyncDepth > 0) state.toolsChangeResyncDirty = true;
			else if (state.toolsChangeFlush === undefined) scheduleToolsChangeFlush(ctx, state);
		}
	}
}

// 配置缓存按 app root 隔离（多 app 同进程时互不串读），每 app 内按插入序有上限。
// 配置缓存住在 HostState 里（per app root，条数上限见 HostState.cacheLimit）。
// 某个项目目录的写序：既要串行化 read→modify→write（与全局 withPatchWrite 对称，防止并发写
// 丢更新），又要给配置缓存一个「写入代号」——写盘后自增，缓存条目记下读取时的代号，失效因此
// 不需要枚举所有 app 的缓存桶（WeakMap 不可枚举），也顺带盖住「同一 mtime 粒度内改回同样
// 字节数」这种骗过 stat 的情况。两者是同一个不变量的两面，放一张表，不各存一份。
// ⚠️ 这张表**不进** HostState，而且卸载时**不删**：它是"同一份文件的读-改-写串行化"，
// 本质是文件锁 —— 两个 app 实例同时写同一个 .dsh/mcp.json 时必须排在一条队列上，
// 删掉条目会让两条队列并存，于是并发丢更新（比"多留一条空闲队列"严重得多）。
// 它的键是文件路径，不属于任何 app；空闲条目只是一次 Promise，没有实例引用。
const workspaceWriteState = new Map(); // canonicalWsPath -> { queue: Promise, stamp: number }
function workspaceWriteEntry(wsPath) {
	let state = workspaceWriteState.get(wsPath);
	if (!state) { state = { queue: Promise.resolve(), stamp: 0 }; workspaceWriteState.set(wsPath, state); }
	return state;
}
function workspaceWriteStamp(wsPath) { return workspaceWriteState.get(wsPath)?.stamp ?? 0; }
// 会话记录：本模块对该会话的项目层记账（属于哪个项目、restrict 当前展开成什么）。
// 它**不是**任何存活性凭据：会话是否还活着由 cordis 的 agentCtx.effect() 判定，
// 本代挂载器是否还在管事由 installAgentRuntime 的 generation 令牌判定。
// ⚠️ 也**不**进 HostState：它的键是 agent（不是 app root），而 agent → root 的映射并不存在，
// 所以它只能是一张可按当前 app root 枚举的记录表（WeakMap 做不到）。
// 它的 owner 机制已经存在且是两层的：会话销毁走 agentCtx.effect 的 disposer 删自己那条，
// 插件卸载由 cleanup() 按 state.root 过滤后逐条删。它是本模块里唯一"记录者与清除者都对"
// 的旧表，搬进 HostState 只会把一个正确的机制拆成两半。
const agentWorkspaceStates = new Map(); // agent -> { root, wsPath, workspaceRestrict, toolSearchRestrict, generation, ... }；随 agent scope 清理
// 当前活着的挂载器代次（按 app root）：reconcile 与挂载用同一个令牌，于是「插件已卸载」在
// 两处是同一个事实，而不是各写一套判定。
// 项目 MCP 挂载失败（serverName 冲突/启动/连接失败）的可观测记录：Host 无法直接看到 agent 层
// 注册，因此把 setup 阶段的失败显式呈现给用户，避免“静默缺失”。
// 这两张表按 wsPath 而不按 app root 分桶：诊断对象是「某项目的某个 server」，而项目路径本身
// 就全进程唯一；即使两个 app 同时读同一项目，结论也应该是同一份。
// ⚠️ 三张诊断表**不进** HostState：键是项目路径，事实属于"这个项目的那台服务器"，
// 不属于某个 app 实例。但它们的**写入**必须登记给 HostState（`hostStateOf(ctx).own(wsPath)`），
// 于是"我写过哪些键"与"卸载时删哪些"由同一份登记驱动 —— 这正是 R7 要补的那一半：
// 在 R7 之前 cleanup() 不碰它们，HMR 重装后面板会继续点名一个已不属于任何实例的失败。
const workspaceMountErrors = new Map(); // wsPath -> Map<serverName, errorMessage>
const workspaceRestrictErrors = new Map(); // wsPath -> { deny, error, ts }
// 作用域身份失效的可观测记录：宿主工具视图读失败，或工具落到了全局层而不是共享作用域层。
// 这一类失败在面板上原本只能表现为「0 工具」→「连接失败」，根因（作用域标签认不出来）完全不可见。
const workspaceScopeErrors = new Map(); // wsPath -> Map<serverName, message>
// 诊断日志按「内容变化」打一次：面板每 5s 轮询会重复走到同一条路径，按次打会把日志刷爆，
// 而一次次都不打就等于把故障留在暗处。
// 诊断日志去重：按「内容变化」打一次（面板每 5s 轮询会重复走到同一条路径），住在 HostState 里
// —— 它是"这个实例已经告过什么"，卸载后应当回到空白，否则重装的新代再也告不出同一条故障。
const WORKSPACE_REGISTRY_WARNING_KEY = "workspaceRegistry.list()";
function warnDiagnosticOnce(ctx, key, message) {
	const warned = hostStateOf(ctx).warned;
	if (warned.get(key) === message) return;
	if (warned.size >= HostState.warnLimit && !warned.has(key)) warned.clear();
	warned.set(key, message);
	ctx?.logger?.warn?.(message);
}
function clearDiagnosticWarning(ctx, key) {
	hostStateOf(ctx).warned.delete(key);
}
// cordis FiberState.ACTIVE 的代号：建连完成前读空集是正常中间态，不是故障信号。

/**
 * 一个 loader 条目**真的在跑**吗（不是“配置里存在”）。
 *
 * 为什么这个区别不能省：`disabled: true`、import 失败（没有 fiber）、apply 失败（state=FAILED）
 * 三种情形下条目都在 `loader.entries()` 里，但一行代码都没执行——拿“存在”当“在跑”会
 * 把死条目当成活的对手（真机教训：0.2.2-rc.2 的 `@deepseek-ai/dsh-web-app` 内置了
 * `@deepseek-ai/dsh-mcp-manager` 且启动失败，让位检测据此把入口完全让掉）。
 *
 * @param {{statusHandle?: object}} entry 共享连接条目
 * @returns {boolean} 激活结束（connected / failed / closed）才算在跑
 */
export function entryIsActive(entry) {
	// 0.3：连接的真相源是官方 Host 的状态句柄（`current()`），不再是"读我们自己那根 fiber 的状态"。
	// `mcp-client` 的 apply 只在首次 connect + tools/list 结束（或落到终态失败）后完成，
	// 所以"激活结束"= connected / failed / closed 三者之一。
	const { state } = entryConnection(entry);
	return state === "connected" || state === "failed" || state === "closed";
}

/** 一条共享连接的规范化状态（无句柄时给 unknown，不伪造 connecting）。 */
function entryConnection(entry) {
	return connectionStatusOf(entry?.statusHandle);
}

/**
 * loader 条目的激活判定（fiber 状态代号 2 = ACTIVE）。
 *
 * 与 {@link entryIsActive} 是**两种东西**，不要互换：
 *   · loader 条目由用户的 profile 配置挂载，条目上带 fiber（`entry.fiber.state`）；
 *   · 共享连接条目由本插件在隔离作用域里创建，状态只从官方 Host 的句柄读。
 * 把它们混成一个函数会让"让位检测"对连接条目判真/对 loader 条目判假（本轮就踩过：
 * skills-host 的三条让位用例全部红）。
 */
export function loaderEntryActive(entry) {
	return entry?.fiber?.state === 2;
}

// ---------- 项目 MCP 共享连接（每 (wsPath, serverName) 一份实例）----------
// 官方 mcp-client 的 serverName 在 ctx.root（=整个 app）内唯一，而且它同时是模型可见工具名
// `mcp__<serverName>__*` 的前缀。所以「每会话各挂一份」既会撞名，也无法用「每会话换个名字」
// 规避——换名等于换工具名，会话恢复时的历史工具调用与 prompt 缓存会一起失效。
// 改为：每 (wsPath, serverName) 只挂一份 mcp-client 到我们自建的隔离作用域上（serverName 只
// 登记一次），再把它注册出的工具定义原样投射进每个会话自己的 own 层——多个会话共享
// 同一份连接、各自可见、互不干扰。
//
// 同一 connKey 的生命周期必须串行化，否则两条异步窗口都会重新撞名：
//   1. 建连：check→await→set 之间并发 setup 会各建一份连接（serverName 在 apply 的 effect
//      里同步登记，第二个实例必抛 already in use）。解法：建连 promise 先入表，并发者共享结果。
//   2. 释放：teardown 是异步的（quiesceFiber → fiber unload），若立即删表并新建，新连接可能
//      撞上尚未归还的旧名。解法：释放后保留「disposing」占位，acquire 等它完成再新建。
//      （cordis 的 fiber unload 是 `Promise.all(_disposables)` 并行释放，serverName 实际上比 stdio
//       子进程更早归还；这里等整条 teardown 比必要更保守，换取不依赖官方内部的释放顺序。）
// 共享单连接对合规服务端无语义损失（依据见 README 的「共享连接模型」一节）；这里要解决的
// 是纯插件层的命名/生命周期串行化问题。
// ConnCell 始终记着对应的工作区、服务器与有效配置。三个状态互斥：
//   { entry }        —— 就绪：refs 计数在 entry 上，acquire 直接复用
//   { pending }      —— 建连中：并发 acquire 共用，失去配置所有权即不能发布
//   { disposing }    —— 释放中：teardown 完成前保留占位，acquire 等待后重建
//
// 引用所有权（本模块最关键的不变量）：一份引用由**一个 cordis effect** 唯一持有。
// acquire 返回后立刻用 `agentCtx.effect()` 把「归还」登记给会话作用域，此后所有权完全在
// cordis 手里：
//   * 会话作用域已销毁 → effect() 的 assertActive() 当场抛 INACTIVE_EFFECT，我们在 catch 里
//     归还。dsh-agent-loop 的 setupAndPublish 用 raceAbort 抛弃 setup 但不取消它，会话完全
//     可能在我们 await 建连时已经销毁——这个窗口由官方的 assertActive 关掉，不需要本模块
//     再自建一套「作用域是否还活着」的判定。
//   * 会话正常结束 → cordis 跑 disposer；重复/并发 dispose 由 effect wrapper 的 runner.epoch
//     幂等；异步 disposer 被 Fiber._unload 的 `await runDisposable(dispose)` 等待，于是会话
//     销毁不早于 MCP 连接关闭完成。
// 下面这张索引表因此**不是所有权凭据**，只是两个遍历需求的视图：tools/change 时要找到所有
// 存活 slot 补投射；HMR 卸载时要撤回所有投射。摘除与否都不影响引用是否归还。
// ProjectSlot: { key, entry, ctx, agentCtx, agent, projected: Map<name, { definition, dispose }>, release, disposed }

function connKeyOf(wsPath, serverName) { return `${wsPath}\u0000${serverName}`; }
function sharedConnBucket(ctx) { return hostStateOf(ctx).connections; }
function toolsServiceOf(ctx) {
	const get = typeof ctx.get === "function" ? ctx.get.bind(ctx) : null;
	return (get && get("tools")) || ctx.tools || null;
}
function agentsServiceOf(ctx) {
	const get = typeof ctx.get === "function" ? ctx.get.bind(ctx) : null;
	try {
		const injected = get?.("agents");
		if (injected) return injected;
	} catch { /* 属性读取仍可能来自无注入能力的轻量夹具。 */ }
	try {
		return ctx.agents ?? null;
	} catch {
		return null;
	}
}
async function loadScopeModule(ctx) {
	// 通过宿主 loader 解析 dsh-scope：与宿主 dsh-tools 用同一份模块（Node ESM 按解析路径缓存），
	// createScope 造出的作用域才会被宿主的 ToolRuntime 认得。
	const root = appRoot(ctx);
	let pending = hostStateOfRoot(root).scopeModule;
	if (!pending) {
		pending = ctx.loader.import("@deepseek-ai/dsh-scope");
		hostStateOfRoot(root).scopeModule = pending;
		// 解析失败不缓存失败态，下次重试。
		pending.catch(() => { hostStateOfRoot(root).scopeModule = undefined; });
	}
	return pending;
}
// 配置指纹：直接对「实际下发给 mcp-client 的配置」取指纹，而不是对原始 spec 列字段：
//   —— 字段集不会漏（无需手工维护一份清单，日后 mcp-client 加字段自动跟上）；
//   —— 包含 `${VAR}` 求值后的结果，环境变量变了同样算“配置变了”。
// 同一 (wsPath, serverName) 的连接由首个 acquire 的配置建立。配置变更**不**沿用旧连接：
// 挂载与写盘共用 reconcileWorkspaceConnections，按有效配置原地重载，
// 依据是宿主对配置条目的既有语义（mcp-client README：编辑条目就地重载连接、名字不变）。
// `configStale` 因此只是瞬时状态（正常情况下恒为 false），留着是为了在重载失败/未及重载时
// 仍能看出差异，而不是一条长期存在的提示。
function stableStringify(value) {
	if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
	if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
	return JSON.stringify(value) ?? "null";
}
// 「一份下发配置的指纹怎么算」只有这一个地方知道；下面那个按 server 的版本只是把"当前配置"
// 求值出来再交给它（求值失败返回 undefined，由建连路径抛真正的错误，不在这里伪造指纹）。
function fingerprintOfConfig(clientConfig) {
	return stableStringify(clientConfig);
}
function configFingerprintOf(server, wsPath) {
	try { return fingerprintOfConfig(toMcpClientConfig(server, wsPath)); } catch { return undefined; }
}
// 创建一份共享连接（每个 (wsPath, serverName) 全 app 只执行一次，由 acquire 串行化）。
// serverName 在 mcp-client apply 的 effect 里同步登记，因此这条路径不能并发执行。
// clientConfig 由调用方传入：保证指纹与真正下发的配置是同一次求值的结果，不会发散。
// Resolve through the same Host module loader as import(). The native leg is
// checked against the already loaded entry below: different conditional exports
// must fail explicitly, never substitute the plugin's own dependency tree.
async function resolveHostModule(ctx, name, parentUrl) {
	const internal = ctx.loader.internal;
	if (internal?.version === "v1") return (await internal.resolve(name, parentUrl, {})).url;
	if (internal?.version === "v2") return internal.resolveSync(parentUrl, { specifier: name, attributes: {} }).url;
	if (internal) throw new Error("toolbox: unsupported Host module loader identity API");
	if (!parentUrl) throw new Error("toolbox: Host module identity requires a loader baseUrl");
	return resolveEsm(name, parentUrl);
}

async function prepareConnectionContext(ctx, connectionCtx, scopeKey, scopeMod, mcpClient) {
	const mismatch = (participant) => new Error(`toolbox: Host dsh-scope module identity mismatch (${participant})`);
	if (typeof scopeMod.scopeOf !== "function" || scopeMod.scopeOf(connectionCtx) !== scopeKey) throw mismatch("scope creator");
	const parentUrl = ctx.baseUrl ?? ctx.loader.context?.baseUrl;
	const toolsName = "@deepseek-ai/dsh-tools";
	const [mcpUrl, toolsUrl] = await Promise.all([
		resolveHostModule(ctx, MCP_NAME, parentUrl), resolveHostModule(ctx, toolsName, parentUrl),
	]);
	const [resolvedMcp, resolvedTools] = await Promise.all([ctx.loader.import(mcpUrl), ctx.loader.import(toolsUrl)]);
	const HostClass = resolvedMcp.McpClientHost;
	if (typeof HostClass !== "function") throw mismatch("McpClientHost");
	// Cordis traces methods with proxies; their prototype still carries the real
	// constructor. Check the service actually provided, not a loader candidate.
	const toolsConstructor = toolsServiceOf(ctx)?.constructor?.prototype?.constructor;
	if (toolsConstructor !== resolvedTools.default) throw mismatch("Tools provider");
	const peerUrls = await Promise.all([mcpUrl, toolsUrl].map(url => resolveHostModule(ctx, "@deepseek-ai/dsh-scope", url)));
	const peers = await Promise.all(peerUrls.map(url => ctx.loader.import(url)));
	const [mcpScope, toolsScope] = peers;
	if (typeof toolsScope.scopeOf !== "function" || toolsScope.scopeOf(connectionCtx) !== scopeKey) throw mismatch("Tools peer");
	if (typeof mcpScope.scopeOf !== "function") throw mismatch("MCP peer");
	// A second MCP peer can own a real child scope without replacing the app
	// root. Its context inherits the Tools tag and adds the MCP tag for the same
	// key; Cordis makes outer disposal await this child and its MCP connection.
	const preparedCtx = mcpScope.scopeOf(connectionCtx) === scopeKey ? connectionCtx : mcpScope.createScope(connectionCtx, scopeKey).ctx;
	if (mcpScope.scopeOf(preparedCtx) !== scopeKey || toolsScope.scopeOf(preparedCtx) !== scopeKey) throw mismatch("nested scope");
	return { context: preparedCtx, HostClass };
}

async function createSharedConnection(ctx, cell, server, clientConfig, isCurrent) {
	const [scopeMod, mcpClient] = await Promise.all([loadScopeModule(ctx), ctx.loader.import(MCP_NAME)]);
	const { key, wsPath, configFingerprint } = cell;
	if (!isCurrent() || sharedConnBucket(ctx).get(key) !== cell) return undefined;
	const scopeKey = { dshMcpProjectConn: true, wsPath, serverName: server.name };
	const scoped = scopeMod.createScope(ctx, scopeKey);
	let connectionCtx = scoped.ctx;
	let hosted;
	try {
		const prepared = await prepareConnectionContext(ctx, connectionCtx, scopeKey, scopeMod, mcpClient);
		connectionCtx = prepared.context;
		// Identity resolution awaits imports: a removal/unload can overtake it.
		if (!isCurrent() || sharedConnBucket(ctx).get(key) !== cell) {
			await scoped.dispose();
			return undefined;
		}
		hosted = createHostedConnection({
			connectionCtx,
			clientConfig,
			serverName: server.name,
			wsPath,
			HostClass: prepared.HostClass,
		});
	} catch (error) {
		await scoped.dispose();
		throw error;
	}
	// idleTimeoutMs 是插件自己的生命周期策略（不下发给 mcp-client —— 那是未知字段），
	// 随建连时的配置固定下来，与 configFingerprint 同源。defer（ToolSearch 延迟开关）同理，
	// 且**故意不进 clientConfig**：它不是 mcp-client 字段，进指纹会让"改个延迟开关"触发
	// 一次重连。它是活值——每次对齐按当前配置刷新。
	// 建 scope 与发布 entry 在同一同步阶段：删除能看到 pending（还未建）或可销毁的 entry。
	const entry = { key, scopeKey, scoped, hosted, statusHandle: undefined, refs: 0, serverName: server.name, wsPath, configFingerprint, defer: server.defer === true, idleTimeoutMs: cell.idleTimeoutMs, idleTimer: undefined, createdAt: Date.now(), hadTools: false };
	cell.entry = entry;
	cell.pending = undefined;
	// 一个连接只观察一次官方启动结果，不让被替换的旧 fiber 清除新版的诊断。
	entry.ready = hosted.ready.then(
		(handle) => { entry.statusHandle = handle; if (!entry.released) clearWorkspaceMountError(wsPath, server.name); },
		(error) => {
			if (entry.released) return;
			recordWorkspaceMountError(ctx, wsPath, server.name, error);
			ctx.logger?.warn?.(`mcp-manager: 项目 MCP ${server.name} 启动失败: ${error?.message ?? error}`);
		},
	);
	armIdleRetire(ctx, entry);
	return entry;
}
// 当前活着的项目级共享连接（(wsPath, serverName, defer) 表）。项目连接是 connectionCtx.plugin()
// 建出来的，**不在 ctx.loader.entries() 里**，所以 ToolSearch 的配置桥必须从这里取第二来源——
// 否则项目服务器的 defer 开关在运行时是个静默 no-op。
//
// `wsPath` 必须一起带出去：同名服务器可以在不同项目里各配一份（DSH 0.1.5 起合法），
// 丢掉项目这一维就等于把 A 项目的偏好套到 B 项目上。
export function projectMcpServers(ctx) {
	const servers = [];
	for (const cell of sharedConnBucket(ctx).values()) {
		const entry = cell?.entry;
		if (entry && typeof entry.serverName === "string") servers.push({ name: entry.serverName, defer: entry.defer === true, wsPath: entry.wsPath });
	}
	return servers;
}
// mcp-client 的终态：一次故障共享一个 attempt 预算，耗尽后**注销全部工具并停止重连**，只能靠
// 重载插件或重启宿主恢复（README: "After ten consecutive failed reconnect attempts the server's
// tools are removed and reconnection stops until you reload the configuration or restart the
// harness"）。用户的项目 MCP 不是常驻服务（VS 重启、脚本结束都会让它消失），所以这个终态几乎
// 必然出现 —— 插件必须自己把它当"待重建"，而不是等用户重启宿主。
// 判定口径与面板一致：fiber 已 ACTIVE（apply 结束）却一个工具都没有。
// 另外要求 `hadTools`（这条连接**曾经**读到过工具）：mcp-client 耗尽重连时会注销工具，所以
// "有过、现在没了"才是终态的指纹；一个本来就只提供 resources 之类、零工具的服务器不该被
// 每次挂载都拆掉重建（那会每个会话创建都白起一次子进程）。再要求连接已存在一段时间，
// 避免把"刚建连、还在握手"误判成终态。
const DEAD_CONNECTION_AGE_MS = 5_000;
function isDeadConnection(ctx, entry) {
	// 宿主已经给出**终态**时直接按终态判（P4）：不必再用"工具数是 0"去猜。
	// `failed` 是那条连接这一代的重连预算耗尽/清理失败，`closed` 是已经关掉——两者都该重建。
	// 这条也覆盖"一次都没连上就失败"的情形（旧实现因为要求 `hadTools === true` 而永远不重建）。
	const { state } = entryConnection(entry);
	if (state === "failed" || state === "closed") return true;
	if (!entryIsActive(entry)) return false;
	if (entry.hadTools !== true) return false;
	if (Date.now() - (entry.createdAt ?? 0) < DEAD_CONNECTION_AGE_MS) return false;
	// 只数名字：这里要回答的是「还有没有工具」。稳态是一次哨兵 `get()`；哨兵读不到（工具已被
	// mcp-client 注销，正是终态该有的样子）时会退回一次 `schemas(scopeKey)` 深拷贝 —— 这条判定
	// 只在挂载路径上问，不在事件链上。
	// 读不出来不算终态——「读不到」和「刚才还有、现在没了」是两个事实。
	const read = readConnectionTools(ctx, entry);
	return !read.failed && read.definitions.size === 0;
}
// 手动重连也用当前项目配置判归属；没有存活会话时由同一对齐器按空闲策略留住连接。
async function reconnectWorkspaceServer(ctx, wsPath, serverName) {
	if (!hostStateOf(ctx).generation?.active) throw new Error("项目 MCP 挂载器未运行，无法重连");
	const key = connKeyOf(wsPath, serverName);
	const bucket = sharedConnBucket(ctx);
	const blocked = bucket.get(key)?.blocked;
	if (blocked !== undefined) {
		// 手动重连是**唯一**的解除入口：用户显式要求再试一次，就把"未确认关闭"的占位撤掉。
		// 若旧连接其实还活着，宿主会以 already in use 明确拒绝——那正是应该看到的事实。
		bucket.delete(key);
		ctx.logger?.warn?.(`mcp-manager: 手动重连解除 ${serverName} 的"未确认关闭"占位（${blocked.reason}）`);
	}
	const hadLiveConnection = bucket.get(key)?.entry !== undefined;
	const result = await reconcileWorkspaceConnections(ctx, wsPath, { reconnect: serverName });
	return { serverName, hadLiveConnection, ...result };
}
// 同一配置的并发 acquire 共用 pending；释放占位清掉前不得建下一条。
// 调用方必须把拿到的引用交给会话 effect，或者显式归还。
async function acquireSharedConnection(ctx, wsPath, server, isCurrent) {
	const bucket = sharedConnBucket(ctx);
	const key = connKeyOf(wsPath, server.name);
	const clientConfig = toMcpClientConfig(server, wsPath);
	const configFingerprint = fingerprintOfConfig(clientConfig);
	while (isCurrent()) {
		let cell = bucket.get(key);
		// 上一次释放未确认（P3）：旧连接的 serverName/工具可能还没归还，现在新建只会撞名或留下
		// 僵尸工具。**阻止替换并明确报错**，由调用方记进挂载错误；手动重连是唯一的解除入口。
		if (cell?.blocked) {
			throw new Error(`项目 MCP ${server.name} 的上一次连接未确认关闭（${cell.blocked.reason}）：拒绝替换；请确认服务端已退出后手动重连`)
		}
		if (cell?.disposing) {
			await cell.disposing;
			continue;
		}
		if (!cell) {
			const created = { key, wsPath, serverName: server.name, configFingerprint, idleTimeoutMs: server.idleTimeoutMs };
			bucket.set(key, created);
			created.pending = createSharedConnection(ctx, created, server, clientConfig, isCurrent).finally(() => {
				if (!created.entry && !created.disposing && bucket.get(key) === created) bucket.delete(key);
			});
			cell = created;
		}
		const entry = cell.entry ?? await cell.pending;
		if (bucket.get(key) !== cell || !entry || entry.released) continue;
		if (!isCurrent()) return undefined;
		clearIdleRetire(entry);
		entry.refs += 1;
		return entry;
	}
	return undefined;
}
// 连接的空闲回收策略：会话全部结束 ≠「不再需要这份连接」。
//   * MCP 规范里 session 的关闭时机是「客户端不再需要它（例如用户要离开客户端应用）」；
//     一次对话结束显然不是。
//   * 拆掉再建要重新付出握手 + tools/list 的成本，而「用的时候必须已经就绪」是本任务的硬约束；
//     频繁拆建还会让 stdio 服务器反复起停（社区里"重连一次泄漏一个进程"的那类问题）。
// 所以 refs 归零只**起一个空闲计时器**；真正拆除留给：配置删除/改动、面板重建、插件卸载，
// 或空闲超时。默认 5 分钟（与主流客户端的 stdio 空闲超时同量级）；0 = 永不自动回收。
const DEFAULT_IDLE_TIMEOUT_MS = 300_000;
// 同一条策略的两个视角：配置里写的是什么（server）与这条连接当时快照下来的是什么（entry）。
function idleTimeoutOfServer(server) {
	return server.idleTimeoutMs === undefined ? DEFAULT_IDLE_TIMEOUT_MS : server.idleTimeoutMs;
}
function idleTimeoutOf(entry) {
	return entry.idleTimeoutMs === undefined ? DEFAULT_IDLE_TIMEOUT_MS : entry.idleTimeoutMs;
}
function clearIdleRetire(entry) {
	if (entry.idleTimer === undefined) return;
	clearTimeout(entry.idleTimer);
	entry.idleTimer = undefined;
}
function armIdleRetire(ctx, entry) {
	clearIdleRetire(entry);
	const timeoutMs = idleTimeoutOf(entry);
	if (timeoutMs <= 0) return;
	const timer = setTimeout(() => {
		entry.idleTimer = undefined;
		// 期间又被用上、或已被别的路径销毁：什么都不做。
		if (entry.refs > 0 || entry.released) return;
		Promise.resolve(retireSharedConnection(ctx, entry)).catch(() => {});
	}, timeoutMs);
	// 空闲计时器不替宿主把进程吊着（mcp-client 自己的重连计时器同理）。
	timer.unref?.();
	entry.idleTimer = timer;
}
// 归还一份引用（会话结束 / 投射撤回）：只减计数，归零则进入空闲等待，**不拆连接**。
// 返回值保持 undefined —— 没有 teardown 要交给 cordis 等，这也是「会话销毁不再等于连接销毁」。
function releaseSharedConnection(ctx, entry) {
	entry.refs -= 1;
	if (entry.refs > 0 || entry.released) return undefined;
	armIdleRetire(ctx, entry);
	return undefined;
}
// 立刻销毁一份连接：「不再有效」（配置删除/改动、面板重建、插件卸载），而不是「暂时没人用」。
// 返回 teardown promise，让调用方能把它交回 cordis：会话销毁/插件卸载不会早于 MCP 子进程关闭完成。
//
// **关闭必须被确认**（P3）：`hosted.dispose()` 的返回值就是宿主自己的关闭结果
// （0.3 的 `McpCloseResult` / 0.2 `connectionStatusOf(fiber).closure()`，同形：`closeConfirmed` +
// `cleanupError`）。未确认或释放抛错时**保留记录并阻止替换**：把 cell 标成 blocked，后续 acquire
// 明确报错——旧连接的 serverName/工具可能还没归还，此时新建只会撞名或留下僵尸工具。
// `undefined` 只按公开契约解释（"从未注册过连接"），不能拿来吞异常。
function retireSharedConnection(ctx, entry) {
	if (entry.released) return undefined;
	clearIdleRetire(entry);
	// 即刻标记：仍停在 `await cell.pending` 上的并发 acquire 据此放弃这份 entry 并重建，
	// 不会把 refs 从 0 再加回到一份正在 teardown 的连接上。
	entry.released = true;
	const bucket = sharedConnBucket(ctx);
	const cell = bucket.get(entry.key);
	const onError = (error) => { ctx.logger?.error?.(`mcp-manager: 项目 MCP ${entry.serverName} 连接释放失败: ${error?.message ?? error}`); };
	// 先关宿主实例（拿关闭结果），再释放作用域。作用域释放必须放进 finally：
	// hosted.dispose() 抛错时如果跳过 scoped.dispose()，共享作用域与其注册的工具会永久泄漏。
	// 两者都幂等（cordis runner.epoch + dsh-scope 的 disposing 占位），所以失败的路径重试也安全。
	const beginDispose = async () => {
		let closeResult;
		let hostedError;
		const hosted = entry.hosted;
		try {
			if (typeof hosted?.dispose === "function") closeResult = await hosted.dispose();
		} catch (error) {
			hostedError = error;
			throw error;
		} finally {
			try {
				await entry.scoped.dispose();
			} catch (error) {
				onError(error);
				if (hostedError === undefined) throw error;
			}
		}
		return closeResult;
	};
	if (!cell || cell.entry !== entry) {
		// 该 entry 已不在桶内（HMR/异常路径）：直接释放，不留占位。
		return Promise.resolve().then(beginDispose).catch(onError);
	}
	// 转为「释放中」占位：teardown 完成前不删除，期间的 acquire 会等待后重建。
	cell.entry = undefined;
	cell.pending = undefined;
	const disposing = Promise.resolve()
		.then(beginDispose)
		.then((closeResult) => {
			const confirmed = closeIsConfirmed(closeResult);
			entry.closeRecord = { confirmed, closeResult, at: Date.now() };
			if (confirmed === false) {
				const reason = closeResult?.cleanupError
					?? `关闭未确认（closeConfirmed=${String(closeResult?.closeConfirmed)}）`;
				cell.blocked = { reason, closeResult };
				recordWorkspaceMountError(ctx, entry.wsPath, entry.serverName, new Error(`上一次连接释放未确认：${reason}`));
				ctx.logger?.warn?.(`mcp-manager: 项目 MCP ${entry.serverName} 释放未确认（${reason}）；保留记录并阻止替换，直到手动重连`);
				return;
			}
			if (bucket.get(entry.key) === cell) bucket.delete(entry.key);
		})
		.catch((error) => {
			entry.closeRecord = { confirmed: false, error: error?.message ?? String(error), at: Date.now() };
			cell.blocked = { reason: error?.message ?? String(error) };
			recordWorkspaceMountError(ctx, entry.wsPath, entry.serverName, new Error(`连接释放失败：${error?.message ?? error}`));
			onError(error);
		})
		.finally(() => {
			// 释放结束（含 blocked）后必须清掉 disposing 占位：否则诊断会永远显示 disposing，
			// 后续 acquire 也会反复 await 一个已结束的 Promise 而看不到 blocked 状态。
			if (cell.disposing === disposing) cell.disposing = undefined;
		});
	cell.disposing = disposing;
	return disposing;
}

/**
 * 关闭结果只有两种：确认已关 / 未确认（或清理失败）。
 *
 * `undefined` 按公开契约解释为"从未注册过连接"（0.3 `dispose()` 的文档语义 / 0.2.2
 * `connectionStatusOf(fiber)` 尚未注册连接时）→ 视同已关。其余情况下只有
 * `closeConfirmed === true` 且没有 `cleanupError` 才算确认；缺失、false、或未知形状一律
 * 视为未确认并阻断替换。
 *
 * @param {object|undefined} closeResult
 * @returns {boolean}
 */
function closeIsConfirmed(closeResult) {
	if (closeResult === undefined) return true;
	return closeResult?.closeConfirmed === true && closeResult?.cleanupError === undefined;
}
// 就绪连接、在途建连与面板诊断共用实际下发配置的指纹。空闲策略也随连接固定下来。
function isConfigStale(server, wsPath, cell) {
	return configFingerprintOf(server, wsPath) !== cell.configFingerprint || idleTimeoutOf(cell) !== idleTimeoutOfServer(server);
}

function dropConnectionSlots(ctx, entry) {
	for (const slots of [...hostStateOf(ctx).projectSlots.values()]) {
		const slot = slots.get(entry.key);
		if (slot?.entry === entry) slot.release();
	}
}

function retireObsoleteWorkspaceConnections(ctx, wsPath, desired, { reconnect, recoverDead, retired }) {
	const bucket = sharedConnBucket(ctx);
	const teardown = [];
	for (const [key, cell] of [...bucket]) {
		if (cell.wsPath !== wsPath || cell.disposing) continue;
		const { entry, serverName } = cell;
		const server = desired.get(serverName);
		const stale = server && isConfigStale(server, wsPath, cell);
		const exhausted = recoverDead && entry && server && !stale && isDeadConnection(ctx, entry);
		if (server && !stale && !exhausted && serverName !== reconnect) continue;
		if (stale) ctx.logger?.warn?.(`mcp-manager: 项目 MCP ${serverName} 的配置已变化，就地重载共享连接（工具名不变，会话无需重开）`);
		if (exhausted) ctx.logger?.warn?.(`mcp-manager: 项目 MCP ${serverName} 的连接已进入终态（重连耗尽），按需重建`);
		retired.add(serverName);
		// 在途阶段只有 loader promise，尚未创建 scope；摘掉 cell 即取消发布资格，不等 loader。
		if (!entry) { bucket.delete(key); continue; }
		teardown.push(retireSharedConnection(ctx, entry));
		dropConnectionSlots(ctx, entry);
	}
	return teardown;
}

// Note: 待建与就绪连接共用配置所有权，不能让异步建连复活已撤回的配置 —— .agents/notes/implemented/2026-11-23-workspace-config-ownership.md
async function reconcileWorkspaceConnections(ctx, wsPath, { creatingAgent, signal, reconnect } = {}) {
	const { generation, root } = hostStateOf(ctx);
	const active = () => generation?.active && hostStateOf(ctx).generation === generation;
	const retired = new Set();
	let forceReconnect = reconnect;
	let readyDeadline;
	while (active()) {
		let config;
		try {
			config = await readWorkspaceConfigCached(ctx, wsPath);
		} catch (error) {
			if (reconnect !== undefined) throw error;
			const message = String(error?.message ?? error);
			ctx.logger?.warn?.(`mcp-manager: 读取项目配置失败，跳过连接对齐 ${wsPath}: ${message}`);
			return { retired: [...retired], remounted: 0, config: { status: "read-failed", error: message } };
		}
		const isCurrent = () => active() && workspaceSnapshotIsCurrent(ctx, wsPath, config);
		if (!isCurrent()) continue;
		if (config.error) {
			if (reconnect !== undefined) throw new Error(config.error);
			ctx.logger?.warn?.(`mcp-manager: 项目配置无效，跳过连接对齐 ${wsPath}: ${config.error}`);
			return { retired: [...retired], remounted: 0, config: { status: "invalid", error: config.error } };
		}
		const configResult = config.missing ? { status: "absent" } : { status: "valid", version: config.version };
		if (reconnect !== undefined && !config.servers.some((server) => server.name === reconnect)) {
			throw new Error(`项目配置里没有这个 MCP：${reconnect}`);
		}
		const desired = new Map(config.servers.filter((server) => !server.disabled).map((server) => [server.name, server]));
		// 重读新版本不重新发一份等待预算；只有创建中的会话需要这份首轮预算。
		if (creatingAgent && readyDeadline === undefined) {
			const now = Date.now();
			readyDeadline = now;
			for (const server of desired.values()) readyDeadline = Math.max(readyDeadline, now + readyTimeoutOf(server));
		}
		const teardown = retireObsoleteWorkspaceConnections(ctx, wsPath, desired, { reconnect: forceReconnect, recoverDead: creatingAgent !== undefined, retired });
		forceReconnect = undefined;
		if (teardown.length) await Promise.all(teardown);

		let remounted = 0;
		for (const [agent, state] of [...agentWorkspaceStates]) {
			if (!isCurrent()) break;
			if (state.root !== root || state.wsPath !== wsPath) continue;
			const awaitReady = agent === creatingAgent;
			// 没改配置的常规开会话只挂新会话；有变更时也重建已撤回的旧槽位。
			if (creatingAgent && !awaitReady && !retired.size && state.configVersion === config.version) continue;
			await syncWorkspaceForAgent(ctx, agent, state, config, desired, generation, { isCurrent, readyDeadline: awaitReady ? readyDeadline : undefined, signal });
			remounted += 1;
		}
		if (!isCurrent()) continue;
		// 重连空闲服务器时没有会话负责 acquire，直接建好后归还引用；禁用或删掉的条目不建。
		const idle = reconnect === undefined || remounted ? undefined : desired.get(reconnect);
		if (idle) {
			const entry = await acquireSharedConnection(ctx, wsPath, idle, isCurrent);
			if (entry) releaseSharedConnection(ctx, entry);
			if (!isCurrent()) continue;
		}
		return { retired: [...retired], remounted, config: configResult };
	}
	return { retired: [...retired], remounted: 0, config: { status: "cancelled" } };
}
function agentSlotIndex(ctx, agent) {
	const slotsByAgent = hostStateOf(ctx).projectSlots;
	let slots = slotsByAgent.get(agent);
	if (!slots) { slots = new Map(); slotsByAgent.set(agent, slots); }
	return slots;
}
// 提交前由对齐器核对插件代次与配置；会话存活仍由 Cordis 的 effect() 自己判断。
// 如果 effect() 因会话已销毁而抛错，引用还没有交给宿主，调用方当场归还。
function commitSharedConnection(ctx, agentCtx, agent, entry) {
	const existing = hostStateOf(ctx).projectSlots.get(agent)?.get(entry.key);
	if (existing) {
		// 同一会话重复对齐时，原先的 effect 仍是唯一所有者。
		releaseSharedConnection(ctx, entry);
		return existing;
	}
	const slot = {
		key: entry.key, entry, ctx, agentCtx, agent,
		// projected 是「当前投射出去的东西」，同时记住每个名字用的是哪一版定义（身份对账）。
		projected: new Map(),
		release: undefined, disposed: false,
	};
	try {
		slot.release = agentCtx.effect(() => () => disposeProjectSlot(slot), `mcp-manager.projectConn(${entry.serverName})`);
	} catch (error) {
		void releaseSharedConnection(ctx, entry);
		ctx.logger?.warn?.(`mcp-manager: 会话在项目 MCP ${entry.serverName} 建连期间已结束，已归还共享连接引用: ${error?.message ?? error}`);
		return null;
	}
	agentSlotIndex(ctx, agent).set(entry.key, slot);
	return slot;
}
// 撤回一个 slot：撤投射 → 从遍历索引摘除 → 归还引用。返回 teardown promise 供 cordis 等待。
// 幂等由自身 disposed 标志与 cordis effect wrapper 的 runner.epoch 双重保证。
function disposeProjectSlot(slot) {
	if (slot.disposed) return undefined;
	slot.disposed = true;
	for (const { dispose } of slot.projected.values()) { try { dispose(); } catch { /* noop */ } }
	slot.projected.clear();
	const slotsByAgent = hostStateOf(slot.ctx).projectSlots;
	const slots = slotsByAgent?.get(slot.agent);
	if (slots?.get(slot.key) === slot) {
		slots.delete(slot.key);
		if (!slots.size) slotsByAgent.delete(slot.agent);
	}
	// 默认只归还引用（连接进入空闲等待）；插件卸载这类「没人会再复用」的场合由调用方标记 retire。
	return slot.retireOnDispose === true
		? retireSharedConnection(slot.ctx, slot.entry)
		: releaseSharedConnection(slot.ctx, slot.entry);
}
// 把某共享连接当前注册出的工具定义投射进该会话自己的 own 层；工具增减时幂等重算。
// register() 自身会**同步**派发 tools/change（dsh-scope 的 ScopedLayers.onChange 是同步 emit），
// 所以每注册一个工具都会同步再排一轮重算。这里不抑制那批事件（见 reconcileSessionProjectTools），
// 靠的是本条重算的**幂等性**：注册项在 register 返回后立刻落进 projected，重入的一轮因此在哨兵
// 处短路，不会对同一个名字再注册一次。
function admittedDefinitionMap(ctx, agent) {
	const tools = toolsServiceOf(ctx);
	if (typeof tools?.getAll !== "function") return undefined;
	try {
		return new Map(tools.getAll(agent).map((definition) => [definition?.name, definition]));
	} catch {
		return null;
	}
}
function applyProjectVisibility(ctx, slot) {
	const { agent } = slot;
	const visibility = hostStateOf(ctx).toolVisibility;
	const visible = (name) => (typeof visibility === "function" ? visibility(agent, name) : true);
	for (const [name, projected] of slot.projected) {
		if (visible(name)) continue;
		try { withOwnToolMutation(ctx, () => projected.dispose()); } catch { /* noop */ }
		slot.projected.delete(name);
	}
}
function syncSessionProjectTools(ctx, slot) {
	if (slot.disposed || slot.entry.released) return;
	const { entry, agentCtx, agent } = slot;
	const tools = toolsServiceOf(ctx);
	const agentTools = agentCtx.tools;
	if (!tools || !agentTools || typeof agentTools.register !== "function") return;
	const present = new Set();
	let failed = false;
	// 与面板读同一份判定（含归属过滤与作用域故障记账），不另写一套「读空就当没有工具」的启发式。
	const read = readConnectionTools(ctx, entry);
	// 读不到 ≠ 没有工具：读取失败时本轮不增不删，只把原因留在诊断通道里。否则一次宿主视图抖动就会
	// 把会话已注册的项目工具全部 dispose()，等下一轮 tools/change 再装回来 —— 用户看到的是工具时灵时不灵。
	if (read.failed) return;
	// 可见性由 ToolSearch 决定（native 的声明 = 注册集合）：未发现的受管工具**不注册**。
	// 未安装 ToolSearch 时没有钩子，恒为可见。
	const visibility = hostStateOf(ctx).toolVisibility;
	const visible = (name) => (typeof visibility === "function" ? visibility(agent, name) : true);
	// 按名字对账之外还要按**定义身份**对账：重连/就地重载会换一批新定义，旧的那批指向已经关掉的
	// client，只按名字跳过就会把死工具留在会话里。
	for (const [name, def] of read.definitions) {
		if (!visible(name)) continue;
		present.add(name);
		const projected = slot.projected.get(name);
		if (projected !== undefined && projected.definition === def) continue;
		try {
			// 先撤旧定义再注册新定义（同一层里同名不能并存）。
			if (projected !== undefined) {
				slot.projected.delete(name);
				try { withOwnToolMutation(ctx, () => projected.dispose()); } catch { /* noop */ }
			}
			const dispose = withOwnToolMutation(ctx, () => agentTools.register(def));
			slot.projected.set(name, { definition: def, dispose });
		} catch (error) {
			failed = true;
			recordWorkspaceMountError(ctx, entry.wsPath, entry.serverName, error);
			ctx.logger?.warn?.(`mcp-manager: 项目 MCP ${entry.serverName} 工具 ${name} 注册失败: ${error?.message ?? error}`);
		}
	}
	// 注册只把定义放进 Agent 层；它本身不能证明所选 root 会准入这个名字。只有公开的
	// getAll(agent) 里出现同一身份（或带 origin 链的派生副本）时，才形成搜索准入证据。
	const state = agentWorkspaceStates.get(agent);
	if (state && toolCatalogFor(ctx).facts().shape === "registry"
		&& [...slot.projected.values()].some((projected) => state.projectAdmissions.get(projected.definition) !== state.toolSearchEvidenceEpoch)) {
		const admitted = admittedDefinitionMap(ctx, agent);
		for (const [name, projected] of slot.projected) {
			if (state.projectAdmissions.get(projected.definition) === state.toolSearchEvidenceEpoch) continue;
			const visible = admitted?.get(name);
			if (visible !== undefined && sameToolDefinition(visible, projected.definition)) {
				state.projectAdmissions.set(projected.definition, state.toolSearchEvidenceEpoch);
			}
		}
	}
	// 证据刚建立后重算可见性；同一轮内先正常投射、证明准入，再按策略隐藏。
	applyProjectVisibility(ctx, slot);
	// 只在本轮全部成功、且确实拿到了工具时才清除失败记录。放在循环里清会让前一个工具刚记下的
	// 失败被后一个工具的成功抹掉，于是面板看起来一切正常而会话实际缺工具。
	if (!failed && slot.projected.size) clearWorkspaceMountError(entry.wsPath, entry.serverName);
	// 撤掉已从共享连接消失的工具（服务器 tools/list_changed 或断连）。
	for (const [name, projected] of slot.projected) {
		if (present.has(name)) continue;
		try { withOwnToolMutation(ctx, () => projected.dispose()); } catch { /* noop */ }
		slot.projected.delete(name);
	}
}
// ToolSearch 的**可见性钩子**：0.3 的 native 声明 = 注册集合，所以"延迟加载"必须落在投影层。
// 未安装 ToolSearch 时没有钩子，恒为可见（不改变未启用该功能时的行为）。
function setToolVisibility(ctx, visibility) {
	hostStateOf(ctx).toolVisibility = visibility;
}
// 发现集提交后把某个会话的项目工具注册集合对齐一次：新增的注册、被隐藏的撤销。
// 由 ToolSearch 运行时的 `onDiscoveryCommitted` 回调调用（index.js 装配时接线）。
function resyncAgentProjections(ctx, agent) {
	const slots = hostStateOf(ctx).projectSlots.get(agent);
	if (!slots) return;
	for (const slot of slots.values()) syncSessionProjectTools(ctx, slot);
}
// 某个项目当前**候选**的工具定义（连接作用域自己注册的那一层）。
// ToolSearch 的 native 视图必须按候选集算，不能按"会话已注册了什么"算：
// 未发现的工具本来就没注册，用已注册集合当输入会得到空集合（鸡生蛋）。
function workspaceConnectionDefinitions(ctx, wsPath) {
	const bucket = hostStateOf(ctx).connections;
	const out = [];
	if (!bucket || typeof wsPath !== "string" || wsPath === "") return { status: "ready", definitions: out };
	const catalog = toolCatalogFor(ctx);
	let unavailable;
	for (const cell of bucket.values()) {
		const entry = cell.entry;
		if (!entry || entry.released || entry.wsPath !== wsPath) continue;
		const owned = catalog.own(entry.scopeKey);
		// 目录还没拿到宿主 dsh-scope 模块时归属判不了：跳过这条连接，而不是把"判不了"当"没有工具"。
		// 下一次 tools/change 会重算，候选集不是一次性承诺。
		if (!Array.isArray(owned)) {
			unavailable ??= { status: "unavailable", reason: "connection-ownership-unavailable" };
			continue;
		}
		// 与投射/面板同一条归属口径（issue #38）：宿主在连接作用域里注册的三个共享资源工具
		// （list_mcp_resources / list_mcp_resource_templates / read_mcp_resource）按定义身份
		// 会被 `own()` 算进"本作用域自己的注册"，但它们不属于这台服务器。候选集若照单全收，
		// 未发现资源工具就会以 `mcp__<server>__` 之外的裸名进入目录/搜索/守卫，并让
		// `connectionDefinitions` 的代次哨兵退化成跨重连不变的共享定义。
		if (typeof entry.serverName !== "string" || entry.serverName === "") continue;
		for (const definition of serverOwnedDefinitions(owned, entry.serverName)) out.push(definition);
	}
	return unavailable ?? { status: "ready", definitions: out };
}
// 撤回某 app root 下所有存活会话的项目工具投射并释放引用（插件 HMR/卸载时调用）。
// 不撤的话，运行中会话的工具定义仍指向已被销毁的共享连接（僵尸工具）。
// 走每个 slot 自己的 cordis disposer（官方幂等），于是会话之后正常销毁时不会重复释放。
function disposeAllProjectSlots(ctx) {
	const slotsByAgent = hostStateOf(ctx).projectSlots;
	const pending = [];
	if (slotsByAgent) {
		for (const slots of [...slotsByAgent.values()]) {
			for (const slot of [...slots.values()]) {
				try {
					// 插件卸载：本模块即将消失，没有谁会再来复用这些连接 —— 立刻销毁，而不是进入空闲等待。
					slot.retireOnDispose = true;
					const settled = typeof slot.release === "function" ? slot.release() : disposeProjectSlot(slot);
					if (settled) pending.push(Promise.resolve(settled));
				} catch (error) {
					ctx.logger?.error?.(`mcp-manager: 撤回项目 MCP ${slot.entry.serverName} 的会话投射失败: ${error?.message ?? error}`);
				}
			}
		}
	}
	// **没有会话持有**的连接（refs=0 的空闲保留态）在上面那条路里一个 slot 都没有，因此必须
	// 在这里单独收掉 —— 它是本功能特意制造出来的常态（最后一个会话结束 = 连接留着待用）。
	// 漏掉它的后果不是"多留一会儿"：模块级 bucket 会留在进程里，而这条 entry 的 fiber 已经随
	// 插件 fiber 一起被销毁（作用域 fiber 挂在插件 fiber 下），`released` 却仍是 false。
	// 于是 HMR 重装后的 acquire 会命中 `if (cell.entry)` 把这条**已死**的连接发给新会话
	//（fiber 已终态、零工具），而且它永远不会再被回收。所以卸载路径必须按 bucket 兜底。
	for (const cell of [...sharedConnBucket(ctx).values()]) {
		const entry = cell.entry;
		if (!entry || entry.refs > 0) continue;
		try {
			const settled = retireSharedConnection(ctx, entry);
			if (settled) pending.push(Promise.resolve(settled));
		} catch (error) {
			ctx.logger?.error?.(`mcp-manager: 卸载时销毁空闲连接 ${entry.serverName} 失败: ${error?.message ?? error}`);
		}
	}
	return pending.length ? Promise.all(pending) : undefined;
}
// 项目 MCP 是一份长驻共享连接，Host 侧可以枚举它的真实连接态（与全局 MCP 一致）：
// 该 (wsPath, serverName) 的共享作用域里注册了多少个工具、当前有几个会话在用。
// 未建连/建连中/释放中（refs 均为 0，即尚无会话持有）时 mounted=false。
// 传入 server 而不是 serverName：还要拿当前配置与建连时的指纹对比（同一个 isConfigStale），
// 好让诊断视图能如实说出「这条连接是旧配置建的」。注意它现在只是**瞬时**状态：写盘路径会立刻
// 就地重载，所以正常情况下它一直是 false；留着它是为了在重载失败/未及重载时仍能看出差异。
// phase 直接取 cordis fiber 的状态代号，交给 mcp-observability 的 deriveMcpPhase 判定——
// 项目行因此和全局行走同一套规则、同一个真相源，而不是再写一套日志启发式。
function workspaceConnectionStatus(ctx, wsPath, server) {
	const entry = hostStateOf(ctx).connections?.get(connKeyOf(wsPath, server.name))?.entry;
	const duplicateOwners = duplicateServerNameOwners(ctx, wsPath, server.name);
	if (!entry) return { mounted: false, schemas: [], refs: 0, configStale: false, fiberState: undefined, duplicateOwners, scopeError: workspaceScopeErrorOf(wsPath, server.name) };
	const read = readScopedToolSchemas(ctx, entry);
	return {
		mounted: true,
		schemas: read.schemas,
		refs: entry.refs,
		configStale: isConfigStale(server, wsPath, entry),
		fiberState: phaseCodeOf(entryConnection(entry).state),
		// 0.3：原始连接态（connecting / waiting-credentials / failed…）一并给出去，
		// 面板不必从代号反推；unknown 表示句柄还没就绪。
		connectionState: entryConnection(entry).state,
		duplicateOwners,
		scopeError: read.error,
	};
}
function workspaceScopeErrorOf(wsPath, serverName) {
	return workspaceScopeErrors.get(wsPath)?.get(serverName) ?? "";
}
// 跨连接的只读诊断视图。面板每行只看得见自己那一格（某项目某 server 的 refs 与失败原因），
// 看不到进程级的事实：一共有几条共享连接、有没有 refs 卡住不归零的僵尸。模块级表按 app root
// 分桶（WeakMap 本身不可枚举），但桶内是普通 Map，所以按 root 枚举可行，且这条路径全程只读，
// 不 acquire、不 release、不碰 fiber。
// 三种 cell 状态都如实出现：卡在建连中/释放中恰恰是最需要排障的形态，过滤掉就等于看不见。
// refs 与 sessions 分开给而不合成一个「健康」布尔：健康时两者相等；refs > sessions 就是漏了
// 引用（会话已销毁但引用没归还 → 连接永不释放，配置也永远刷不新），判定留给读的人。
async function projectConnectionsView(ctx) {
	const bucket = hostStateOf(ctx).connections;
	if (!bucket) return [];
	const rows = [];
	for (const [key, cell] of [...bucket]) {
		const separator = key.indexOf("\u0000");
		const wsPath = key.slice(0, separator);
		const serverName = key.slice(separator + 1);
		const base = {
			wsPath,
			serverName,
			sessions: sessionSlotCount(ctx, key),
			duplicateOwners: duplicateServerNameOwners(ctx, wsPath, serverName),
		};
		const entry = cell.entry;
		if (!entry) {
			// blocked 是"释放未确认/释放失败"：保留记录并阻止替换，必须如实报告而不是继续 disposing。
			if (cell.blocked) {
				rows.push({
					...base,
					state: "blocked",
					blockReason: cell.blocked.reason,
					refs: 0,
					toolCount: 0,
					fiberState: undefined,
					configStale: null,
					configError: "",
					scopeError: workspaceScopeErrorOf(wsPath, serverName),
				});
				continue;
			}
			// 还没有 entry：要么在建连，要么在释放。两者都没有连接态可读，configStale 无从判定。
			rows.push({ ...base, state: cell.disposing ? "disposing" : "connecting", refs: 0, toolCount: 0, fiberState: undefined, configStale: null, configError: "", scopeError: workspaceScopeErrorOf(wsPath, serverName) });
			continue;
		}
		// configStale 与 toolCount 走面板那条同一个判定（workspaceConnectionStatus），不另写一套
		// 指纹比较——两套判定迟早会对同一条连接给出两种说法。
		const current = await currentServerSpec(ctx, wsPath, serverName);
		const status = current.server ? workspaceConnectionStatus(ctx, wsPath, current.server) : null;
		rows.push({
			...base,
			state: entry.released ? "disposing" : "ready",
			refs: entry.refs,
			// 空闲回收策略与当前是否处于空闲等待：面板据此区分「没人用但连接还在」与「连接没了」。
			idleTimeoutMs: idleTimeoutOf(entry),
			idle: entry.refs === 0 && entry.idleTimer !== undefined,
			toolCount: (status ? status.schemas : projectToolSchemasOf(ctx, entry)).length,
			fiberState: phaseCodeOf(entryConnection(entry).state),
		// 0.3：原始连接态（connecting / waiting-credentials / failed…）一并给出去，
		// 面板不必从代号反推；unknown 表示句柄还没就绪。
		connectionState: entryConnection(entry).state,
			// 配置里已经没有这个 server（刚被移除），或读配置失败 → 无从判定，给 null 并带上原因，
			// 不伪造一个 false 说「配置没变」。
			configStale: status ? status.configStale : null,
			configError: current.error,
			scopeError: status ? status.scopeError : workspaceScopeErrorOf(wsPath, serverName),
		});
	}
	return rows;
}
// 某 connKey 当前被多少个存活会话持有（遍历索引即事实来源：每个 slot 就是一个会话的投射）。
function sessionSlotCount(ctx, key) {
	const slotsByAgent = hostStateOf(ctx).projectSlots;
	if (!slotsByAgent) return 0;
	let count = 0;
	for (const slots of slotsByAgent.values()) if (slots.has(key)) count += 1;
	return count;
}
// 该项目当前磁盘配置里的这个 server（诊断视图专用）。读失败原样带回给调用方，不吞。
async function currentServerSpec(ctx, wsPath, serverName) {
	try {
		const config = await readWorkspaceConfigCached(ctx, wsPath);
		return { server: config.servers.find((server) => server.name === serverName), error: config.error || "" };
	} catch (error) {
		return { server: undefined, error: error?.message ?? String(error) };
	}
}
// 同一 app 内还有哪些项目在用这个 serverName。DSH 0.1.5 起这不是冲突（官方按注册作用域
// 判重，跨作用域同名合法），所以它是一条诊断事实而不是拦截条件；更早的宿主按全进程唯一
// 判定，同名才会真的启动失败——那时「和谁同名」就是根因，值得摆到面板上。
function duplicateServerNameOwners(ctx, wsPath, serverName) {
	const bucket = hostStateOf(ctx).connections;
	if (!bucket) return [];
	const owners = [];
	for (const cell of bucket.values()) {
		const entry = cell.entry;
		if (entry && entry.serverName === serverName && entry.wsPath !== wsPath) owners.push(entry.wsPath);
	}
	return owners;
}
// 某共享连接当前真实注册出的工具。它们在共享作用域层里，全局视图看不到，所以必须按 scopeKey 读 ——
// 这也是面板能枚举项目 MCP 工具的唯一通路（mcp-registry.toolInventory 只认 loader 条目 + 全局视图）。
// 宿主 scoped view 会继承全局定义，前缀只能选候选项，绝不能证明归属。
// 只投射与全局定义身份不同的工具；宿主读取失败时保留诊断，不把读取失败当成空集。
// 对无其他已知归属的全局同前缀工具另做作用域故障诊断，不能靠重新投射来掩盖故障。
// ---- 连接工具视图：一次读 + 按「代次哨兵」失效 ----
// 宿主公开读面只有 `get(name, scope)` 与 `schemas(scope)`：前者每次重建整张表，后者对每个工具的
// parameters 深拷贝。所以这里不「每次事件全量重读」，而是缓存每条连接的 {定义, 哨兵}，用**一个
// 哨兵定义的对象身份**判断代次：mcp-client 每次 tools/list 变化都整批重建定义（connection.ts 的
// generation：先 dispose 旧代再 register 新代），所以「哨兵换人」⇔「这条连接的工具集可能变了」；
// 没换就零读取。新建会话、无关事件、我们自己的投射都不再读工具表 —— 开销与工具数无关。
// 它同时修掉一个真缺陷：重连 / 就地重载后定义对象会换新，只按名字对账会把**旧定义**留在会话层，
// 那些工具调用会打到已经关掉的 client 上。
function toolCacheOf(entry) {
	if (entry.toolCache === undefined) entry.toolCache = { sentinel: undefined, definitions: new Map(), checkedEpoch: undefined };
	return entry.toolCache;
}
// 缓存命中的唯一形状：名字就是 definitions 的键，不再单独存一份（两份表示迟早漂移）。
function cachedConnectionTools(ctx, entry, cache) {
	return { definitions: cache.definitions, error: settleScopeRead(ctx, entry, cache.definitions.size), failed: false };
}
function scopeReadFailed(ctx, entry, cache, error) {
	const message = `读取作用域工具视图失败：${error?.message ?? error}`;
	recordWorkspaceScopeError(ctx, entry.wsPath, entry.serverName, message);
	return { definitions: cache.definitions, error: message, failed: true };
}
function readConnectionTools(ctx, entry) {
	const tools = toolsServiceOf(ctx);
	const cache = toolCacheOf(entry);
	if (!tools) return { definitions: cache.definitions, error: "", failed: false };
	// 空连接躲开哨兵：没有工具就没有哨兵可读，而 `schemas(scope)` 会把**全局层**整个深拷贝一遍。
	// 一轮合并事件里每条连接只探一次就够（同一轮里没有第二次变更）；下一轮会重新探。
	if (cache.sentinel === undefined && cache.checkedEpoch === hostStateOf(ctx).epoch) return cachedConnectionTools(ctx, entry, cache);
	// 代次哨兵：一次 `get()`（公开 API，本身就是一次整表重建，但只有它这一次）。
	if (cache.sentinel !== undefined) {
		let current;
		try {
			current = tools.get(cache.sentinel, entry.scopeKey);
		} catch (error) {
			return scopeReadFailed(ctx, entry, cache, error);
		}
		if (current !== undefined && current === cache.definitions.get(cache.sentinel)) return cachedConnectionTools(ctx, entry, cache);
	}
	try {
		const definitions = connectionDefinitions(ctx, entry);
		cache.definitions = definitions;
		// 哨兵 = 第一个工具的定义身份；空集则没有哨兵（退到上面那条 checkedEpoch 的判定）。
		cache.sentinel = definitions.keys().next().value;
		cache.checkedEpoch = hostStateOf(ctx).epoch;
		return { definitions, error: settleScopeRead(ctx, entry, definitions.size), failed: false };
	} catch (error) {
		return scopeReadFailed(ctx, entry, cache, error);
	}
}
// Note: 按定义身份隔离继承项，不能用前缀或同名条目充当归属 — .agents/notes/implemented/2026-11-23-project-tool-definition-ownership.md
// 0.3：连接作用域自己的注册 = 该作用域可见集合 减去 全局可见集合（按定义身份做差）。
// 这条读法**不依赖名字前缀**——前缀只能选候选，不能证明归属（W0 E2 实测同身份可用）。
//
// 但"连接作用域里的定义"≠"这台服务器的工具"：宿主 `@deepseek-ai/dsh-mcp-resources` 在
// **第一个 resource provider 所在作用域** 顺带注册三个共享资源工具（`list_mcp_resources`、
// `list_mcp_resource_templates`、`read_mcp_resource`），mcp-client 又是在连接作用域里调用
// `mcpResources.register()` 的。按定义身份做差会把它们算成这条连接自己的工具，于是每个项目
// 连接各带一份同名定义，第二条连接把它们投影进 Agent 作用域时必然撞名（issue #38）；
// 而且 `readConnectionTools` 的代次哨兵会取到这三个身份稳定的定义，重连换了一整代定义也
// 判定"没变"，会话继续握着已关闭 client 上的旧工具。
//
// 归属仍按定义身份判（`own()`）；这里再加一条**命名空间**判据：MCP 对模型可见的工具名是
// `mcp__<serverName>__<rawName>` 的纯函数（mcp-client README 的公开契约），连接只为自己的
// 服务器注册工具；共享资源工具不带任何服务器前缀，因此不是任何连接的自有工具。前缀在这里
// 用来**排除明确不属于该服务器的定义**，不是用来推断归属。
//
// 这条过滤是**唯一**一处：会话投射、面板、ToolSearch 候选集（workspaceConnectionDefinitions）
// 都必须走它——少走一处就会让面板干净而候选集仍把宿主工具当项目工具。
function serverOwnedDefinitions(owned, serverName) {
	if (typeof serverName !== "string" || serverName === "") {
		throw new Error("项目 MCP 连接缺少 serverName：无法划分该连接自己的工具命名空间");
	}
	const prefix = `mcp__${serverName}__`;
	return owned.filter((definition) => typeof definition?.name === "string" && definition.name.startsWith(prefix));
}
function connectionDefinitions(ctx, { scopeKey, serverName }) {
	const owned = toolCatalogFor(ctx).own(scopeKey);
	// "读不到"不能当"空集"：空 Map 会被 settleScopeRead 读成"这条连接没有工具"，
	// 进而影响 hadTools/终态判定。抛给调用方的故障路径，由 scopeReadFailed 如实记录。
	if (!Array.isArray(owned)) throw new Error("项目工具归属暂不可读：宿主 dsh-scope 目录模块尚未就绪");
	const definitions = new Map();
	for (const definition of serverOwnedDefinitions(owned, serverName)) definitions.set(definition.name, definition);
	return definitions;
}
// 一次读取的收支，两种投影共用：记「这条连接曾经有工具」，并按作用域隔离结论写/清诊断。
// 分成一处，是因为「谁负责清掉旧错误」散成两份时，总有一份会在新路径上被忘掉。
function settleScopeRead(ctx, entry, count) {
	const verdict = scopeVerdict(ctx, entry);
	// 记下"这条连接曾经有工具"：终态判定（isDeadConnection）靠它区分「重连耗尽把工具注销了」
	// 与「这个服务器本来就没有工具」——后者不该被反复重建。
	if (count > 0) entry.hadTools = true;
	if (!verdict) {
		clearWorkspaceScopeError(entry.wsPath, entry.serverName);
		return "";
	}
	recordWorkspaceScopeError(ctx, entry.wsPath, entry.serverName, verdict);
	return verdict;
}
// 面板路径（5s 轮询）：要的是 schema 字段（详情里的 parameters），由目录按身份投影出来。
// 名字与定义走缓存（哨兵短路），schema 投影的代价留在这条 5s 一次的路上，不进事件链。
function readScopedToolSchemas(ctx, entry) {
	const read = readConnectionTools(ctx, entry);
	if (read.failed) return { schemas: [], error: read.error };
	const catalog = toolCatalogFor(ctx);
	let schemas;
	try {
		schemas = [...read.definitions.values()].map((definition) => catalog.project(definition));
	} catch (error) {
		const message = `读取作用域工具视图失败：${error?.message ?? error}`;
		recordWorkspaceScopeError(ctx, entry.wsPath, entry.serverName, message);
		return { schemas: [], error: message };
	}
	// 面板与会话投射共用定义归属，不能因列表碰巧等长就保留继承项。
	return { schemas, error: read.error };
}
// 某连接的「作用域是否真的隔离」结论，每个连接只算一次（undefined = 还没定论）。
// 文案只在这里成形一次（行、详情、面板横幅读的都是它），措辞按"用户要做什么"来写：
// 先说后果（这批工具对所有项目可见），再说原因（安装树里 dsh-scope 有多份），最后说修法。
function scopeVerdict(ctx, entry) {
	if (entry.scopeVerdict !== undefined) return entry.scopeVerdict;
	// 建连没结束之前定不了：工具还没注册完，此时全局视图里本来就不应该有它们。
	if (!entryIsActive(entry)) return undefined;
	const leaked = leakedGlobalToolNames(ctx, entry);
	entry.scopeVerdict = leaked.length
		? `这批工具对所有项目的会话都可见（它们出现在了全局层：${leaked.slice(0, 3).join("、")}${leaked.length > 3 ? " 等" : ""}）：这台机器的 DSH 安装里 @deepseek-ai/dsh-scope 有多份模块实例，作用域标签互不相认，项目之间因此无法隔离。把安装树收成一份即可（重装该 profile，或清掉多余的 dsh-scope 副本）`
		: "";
	return entry.scopeVerdict;
}
// 全局同前缀的工具若还可能来自其他连接，不能据此判定本连接失去隔离。
// 0.3：全局视图来自目录（它按 scope 解析，不经 root），读不出来就下不了结论。
function leakedGlobalToolNames(ctx, entry) {
	const owners = new Set(allMcpEntries(ctx).map((candidate) => candidate.options.config.serverName));
	for (const { entry: other } of sharedConnBucket(ctx).values()) {
		if (other && other !== entry) owners.add(other.serverName);
	}
	if (owners.has(entry.serverName)) return [];
	const prefix = `mcp__${entry.serverName}__`;
	const otherPrefixes = [...owners].map((name) => `mcp__${name}__`);
	try {
		return toolCatalogFor(ctx).definitions(undefined).map(({ name }) => name)
			.filter((name) => name.startsWith(prefix) && !otherPrefixes.some((other) => name.startsWith(other)));
	} catch { return []; } // 读不出来不下结论；连接工具读取走独立的错误通道。
}
function projectToolSchemasOf(ctx, entry) {
	return readScopedToolSchemas(ctx, entry).schemas;
}
// 枚举某项目 MCP 当前的工具（面板详情用）。优先按 (wsPath, serverName) 精确定位：serverName
// 的全 app 唯一性只在保存路径被校验，手工编辑 `.dsh/mcp.json` 能造出两个项目同名，按名字扫描
// 就会把另一个项目的工具显示到这里。wsPath 缺省时退回按名字取首个匹配（全局条目的调用方没有 wsPath）。
function workspaceToolSchemas(ctx, serverName, wsPath) {
	const bucket = hostStateOf(ctx).connections;
	if (!bucket) return [];
	if (wsPath) {
		const entry = bucket.get(connKeyOf(wsPath, serverName))?.entry;
		return entry ? projectToolSchemasOf(ctx, entry) : [];
	}
	for (const cell of bucket.values()) {
		if (cell.entry?.serverName === serverName) return projectToolSchemasOf(ctx, cell.entry);
	}
	return [];
}

function workspaceCacheGet(ctx, wsPath) { return hostStateOf(ctx).configCache.get(wsPath); }
function workspaceCacheSet(ctx, wsPath, entry) {
	const bucket = hostStateOf(ctx).configCache;
	if (bucket.size >= HostState.cacheLimit && !bucket.has(wsPath)) bucket.delete(bucket.keys().next().value);
	bucket.set(wsPath, entry);
}
function withWorkspaceWrite(wsPath, operation) {
	const state = workspaceWriteEntry(wsPath);
	const run = async () => operation();
	const current = state.queue.then(run, run);
	state.queue = current.catch(() => {});
	return current;
}
// 「和谁同名」：官方 mcp-client 把一个 serverName 当**注册作用域内**唯一的登记名，占用时的错误
// 原文只说 "already in use"，不说被谁占。处置所需的唯一线索就在这里补齐——全局条目（同一个
// serverName 也可能挂在全局层），以及其他项目里已经建了连接的同名条目。
// 它是诊断而不是拦截：0.1.5 起跨作用域同名合法，这条补充只在真出现占用时才有内容。
function nameOwnersOf(ctx, wsPath, serverName) {
	const owners = [];
	if (entriesForName(ctx, serverName).length) owners.push("全局 MCP");
	for (const path of duplicateServerNameOwners(ctx, wsPath, serverName)) owners.push(`项目 ${path}`);
	return owners;
}
const SERVER_NAME_IN_USE = /is already in use/;
// 走到这里说明"一条连接一份 serverName"没成立——而这条不变量本该由结构保证（连接自己的作用域
// 标签，标签认不出来时回退到连接自己的 root，见 createSharedConnection）。所以这条占用本身就能
// 定位到宿主侧：该宿主没有按注册作用域判重（依赖树里 @deepseek-ai/dsh-scope 有两份实例，或
// mcp-client 更早的版本把注册表挂在全进程）。这两条都要用户去核对环境，不是改 MCP 配置能解决的。
const SERVER_NAME_IN_USE_ROOT_CAUSE = "官方按注册作用域判 serverName 唯一性、跨作用域同名合法，而本插件给每条连接一个独有的判重键，所以出现这条占用只能是该宿主没有按注册作用域判重：请核对依赖树里 @deepseek-ai/dsh-scope 是否被解析成了多份实例，以及 DSH 版本";
// 挂载失败的可观测记录：**唯一**成形挂载失败文本的地方。
// 官方 fiber 拒绝时抛出的原始错误是唯一的事实来源，所以默认原样记录——换成我们自己的措辞
// （曾经的「共享连接启动失败（fiber 4）」）等于把用户和维护者都需要的线索丢掉：面板上只剩
// 一句没有原因的话，谁都无法处置。只有确实拿不到原因时，调用方才传兜底错误进来。
function recordWorkspaceMountError(ctx, wsPath, serverName, error) {
	const message = error?.message ?? String(error);
	const owners = SERVER_NAME_IN_USE.test(message) ? nameOwnersOf(ctx, wsPath, serverName) : [];
	let byServer = workspaceMountErrors.get(wsPath);
	if (!byServer) { byServer = new Map(); workspaceMountErrors.set(hostStateOf(ctx).own(wsPath), byServer); }
	byServer.set(serverName, owners.length
		? `${message}（同名条目：${owners.join("、")}）—— ${SERVER_NAME_IN_USE_ROOT_CAUSE}`
		: message);
}
function clearWorkspaceMountError(wsPath, serverName) {
	const byServer = workspaceMountErrors.get(wsPath);
	if (!byServer) return;
	byServer.delete(serverName);
	if (!byServer.size) workspaceMountErrors.delete(wsPath);
}
function workspaceMountErrorsView(wsPath) {
	const byServer = workspaceMountErrors.get(wsPath);
	if (!byServer) return [];
	return [...byServer.entries()].map(([serverName, error]) => ({ serverName, error }));
}
// 作用域故障与挂载失败并列但分开：挂载失败是本插件在 setup 阶段就挂不上，作用域故障是
// 「挂上了但工具不在共享作用域层」——两者的处置完全不同（看 DSH 依赖树 vs 看 MCP 配置）。
function recordWorkspaceScopeError(ctx, wsPath, serverName, message) {
	let byServer = workspaceScopeErrors.get(wsPath);
	if (!byServer) { byServer = new Map(); workspaceScopeErrors.set(hostStateOf(ctx).own(wsPath), byServer); }
	byServer.set(serverName, message);
	warnDiagnosticOnce(ctx, `scope:${wsPath}\u0000${serverName}`, `mcp-manager: 项目 MCP ${serverName} 的作用域工具视图不可用：${message}`);
}
function clearWorkspaceScopeError(wsPath, serverName) {
	const byServer = workspaceScopeErrors.get(wsPath);
	if (!byServer) return;
	byServer.delete(serverName);
	if (!byServer.size) workspaceScopeErrors.delete(wsPath);
}
function workspaceScopeErrorsView(wsPath) {
	const byServer = workspaceScopeErrors.get(wsPath);
	if (!byServer) return [];
	return [...byServer.entries()].map(([serverName, error]) => ({ serverName, error }));
}
// restrict 失败此前只写进一个读不到的 logger，等于静默失败：用户点了屏蔽却毫无反馈，
// 也无从判断是没生效还是宿主拒绝。与挂载失败同样记为可观测状态。
function recordWorkspaceRestrictError(ctx, wsPath, deny, error) {
	workspaceRestrictErrors.set(hostStateOf(ctx).own(wsPath), { deny, error: error?.message ?? String(error), ts: Date.now() });
}
function clearWorkspaceRestrictError(wsPath) {
	workspaceRestrictErrors.delete(wsPath);
}
function workspaceRestrictErrorView(wsPath) {
	return workspaceRestrictErrors.get(wsPath) ?? null;
}
// 该项目当前有多少个会话持有项目作用域。共享连接下它不再是“撞名”的诊断线索（已不可能
// 撞名），而是告知面板「这份连接当前被几个会话共用、何时会释放」——也就是配置何时才能生效。
// 按 wsPath 统计而不区分 app root：与 mountErrors 一致，诊断对象是项目目录本身。
function liveWorkspaceAgentCount(ctx, wsPath) {
	const root = appRoot(ctx);
	let count = 0;
	for (const state of agentWorkspaceStates.values()) if (state.root === root && state.wsPath === wsPath) count += 1;
	return count;
}

// wsPath 的**唯一**合法化出口。拒绝规则在这里表达一次：
//   - 非字符串 / 空 / 纯空白 → 「缺少 workspace 路径」。校验必须在 realpath 之前：
//     Windows 上 `realpathSync("")` 返回宿主进程 cwd 而不抛错（`lib/index.js` 的 setDeferAll
//     曾为此单独写过判空），于是“没传参”会静默变成“对当前目录操作”。
//   - 相对路径 → 拒绝。相对路径按宿主进程 cwd 解析，等于对用户没指定的目录读写。
// 各 RPC 不再各写一遍 `if (!wsPath) throw …`：两套口径必然漏入口
//（previewWorkspaceImport / importWorkspaceJson / revealWorkspaceServer 当年就是这样漏掉的）。
// 注：`"没传 wsPath"` 在 setDeferAll / setDefer / tools 里是合法的“全局族”语义，那三处
// 必须先自己判空、只在真给了路径时才调用这里——不是重复校验。


async function listWorkspaceRecords(ctx) {
	try {
		const registry = readWorkspaceRegistry(ctx);
		clearDiagnosticWarning(ctx, WORKSPACE_REGISTRY_WARNING_KEY);
		return { ok: true, records: registry.records, paths: registry.paths };
	}
	catch (error) {
		const message = error?.message ?? String(error);
		const cause = error?.cause;
		const detail = cause?.message ? `${message}: ${cause.message}` : message;
		warnDiagnosticOnce(
			ctx,
			WORKSPACE_REGISTRY_WARNING_KEY,
			`mcp-manager: 读取工作区注册表失败，项目标签页暂时无法列出项目：${detail}`,
		);
		return {
			ok: false,
			records: [],
			paths: [],
			error: {
				code: typeof error?.code === "string" && error.code !== "" ? error.code : "WORKSPACE_REGISTRY_READ_FAILED",
				detail,
				retryable: true,
			},
		};
	}
}
// 显式项目入口的读取与写入都使用 workspace-registry.js 的同一份规范化和授权；
// listWorkspaceRecords 只负责把故障转换成可重试的结构化状态。

// 所有会落盘 <工作区>/.dsh/mcp.json 的 Remote 的唯一入口（`withWorkspaceWrite` 留在模块内，
// 不再对外导出——它是串行化本身，不构成对"能写哪里"的授权）。校验放在排队之前：未注册的路径
// 连队列都不该进（也省得为一个不存在的目标建一条写队列）。
function withRegisteredWorkspaceWrite(ctx, wsPath, operation) {
	assertRegisteredWorkspace(ctx, wsPath);
	return withWorkspaceWrite(wsPath, async () => {
		assertRegisteredWorkspace(ctx, wsPath);
		const config = await readWorkspaceConfig(wsPath, readFile);
		if (config.error) throw new Error(config.error);
		return operation(config, (changes) => writeWorkspaceConfigFile(
			wsPath,
			config,
			changes,
			() => assertRegisteredWorkspace(ctx, wsPath),
		));
	});
}
async function readWorkspaceConfigCached(ctx, wsPath) {
	const filePath = join(wsPath, ...WORKSPACE_CONFIG_REL);
	for (;;) {
		const stamp = workspaceWriteStamp(wsPath);
		const before = workspaceCacheGet(ctx, wsPath);
		let info;
		try { info = await stat(filePath); }
		catch (error) { if (error?.code !== "ENOENT") throw error; }
		if (workspaceWriteStamp(wsPath) !== stamp) continue;
		if (before && before.stamp === stamp && before.mtimeMs === info?.mtimeMs
			&& before.ctimeMs === info?.ctimeMs && before.size === info?.size && before.ino === info?.ino) return before.config;
		const config = { ...await readWorkspaceConfig(wsPath, readFile), stamp };
		if (workspaceWriteStamp(wsPath) !== stamp || (info === undefined) !== (config.missing === true)) continue;
		const latest = workspaceCacheGet(ctx, wsPath);
		// 并发读取若已经观察到不同内容，重新采样而不是用较早的读取覆盖它。
		if (latest && latest !== before && latest.config.version !== config.version) continue;
		workspaceCacheSet(ctx, wsPath, { stamp, mtimeMs: info?.mtimeMs, ctimeMs: info?.ctimeMs, size: info?.size, ino: info?.ino, config });
		return config;
	}
}

function workspaceSnapshotIsCurrent(ctx, wsPath, config) {
	if (workspaceWriteStamp(wsPath) !== config.stamp) return false;
	const latest = workspaceCacheGet(ctx, wsPath);
	return latest?.config.version === config.version;
}
// Note: 原文、计划与提交版本绑定同一项目快照 —— .agents/notes/implemented/2026-11-23-workspace-config-ownership.md
async function writeWorkspaceConfigFile(wsPath, config, { servers = config.servers, exclude, toolLoading }, beforeCommit) {
	await writeWorkspaceConfig(
		wsPath,
		{ servers, exclude, toolLoading, previous: config.raw },
		(path, text) => withFileLock(path, async () => {
			const current = await readWorkspaceConfigSource(path, readFile);
			if (workspaceConfigVersion(current) !== config.version) {
				throw new Error("FS_STALE_VERSION: 项目 MCP 配置在读取后已更改，请刷新后重试");
			}
			beforeCommit?.();
			await writeFileAtomic(path, text, { mode: 0o600 });
			// 在锁内推进缓存代次，解锁后读者不可能命中写入前的快照。
			workspaceWriteEntry(wsPath).stamp += 1;
		}),
		mkdir,
	);
}

// ---- agent setup 时挂载到 agent scope ----
// exclude 展开成 deny：只认「某工具的唯一 owner 是被排除的 serverName」，归属判定与 toolInventory 一致，
// 避免 serverName 含 `__` 时裸前缀匹配误伤其他服务器的同名工具。
// 公开面拿不到「只要名字」的读法（`schemas()` 会对每个工具深拷贝 parameters），所以缓存：
// 空 exclude 直接短路；一次事件合并后只重算一次，而不是每个存活会话各算一次（issue #8 的另一半放大）。
// 键是 (工具代次, 全局 serverName 集合, exclude)。deny 还依赖全局工具**内容**，那一半由代次近似：
// 每一次 register/dispose/restrict 都会同步派发 tools/change，而这个代次就在派发那一刻前进
// （见 noteToolsChanged），所以任何一次工具集变化都会换 key。前提是没有任何事件被过滤掉 ——
// 本模块现在不做那种过滤。
// 「工具代次」对**外部**消费者（ToolSearch 的 revision 缓存）的可信度，取决于有没有人在听
// tools/change：自增只发生在 noteToolsChanged 里，而它由 installAgentRuntime 订阅的监听器调用。
// 没有那层订阅时（单测只装 ToolSearch 运行时、或宿主没装 MCP 运行时）代次会永久停在 0，
// 拿它当"没变化"就是静默失配。所以这里返回 **undefined = 不可信，请按内容自己判**。
function toolsGenerationOf(ctx) {
	const current = hostStateOf(ctx).generation;
	if (current === undefined || !current.active) return undefined;
	return hostStateOf(ctx).epoch;
}
// 全局工具清单的缓存。一次未缓存的 toolInventory 要付三笔钱：
//   ① `ctx.tools.schemas()` 把每个工具的 parameters 深拷贝一遍（宿主 schemaOf(detach=true)）；
//   ② 逐台 server 做 JSON.stringify + SHA-256（每行的 toolRevision）；
//   ③ 「工具名 → serverName」的前缀归属扫描（每台 server 一遍 startsWith）。
// 本机实测（736 工具 / 1.6–2MB schema）：合计 ~150–220ms/次，而面板每 5s 轮询一次；项目页还要加一份。
// 键是 (appRoot, 代次)。缓存整份（含 schemas）而不只是计数：tools 详情 RPC 要的就是那些
// parameters，而它们已经在手里；代价是稳态多持有一次深拷贝，比每 5s 重算一次便宜。
// ⚠️ 缓存里的 schema 对象是**共享**的：读方不得就地修改（要改先复制）。
// 全局可见工具的快照（目录按 viewer=undefined 解析出的可见集，经 lossless 投影）。
// 面板的可见集与工具清单是**同一份事实**：一次枚举各自算一遍等于把投影付两次。
// revision 来自目录自己的 `tools/change` 计数，与 HostState 的工具代次同源但独立可用
//（目录在 installAgentRuntime 之外也能工作，例如只装 ToolSearch 运行时的单测）。
// ⚠️ 返回的数组与 schema 对象是**共享**的：读方不得就地修改。
function globalToolSchemas(ctx) {
	const state = hostStateOf(ctx);
	const catalog = toolCatalogFor(ctx);
	const revision = catalog.revision();
	const hit = state.schemasCache;
	if (hit !== undefined && hit.revision === revision) return hit.schemas;
	const schemas = catalog.schemas(undefined);
	state.schemasCache = { revision, schemas };
	return schemas;
}
function toolInventoryOf(ctx) {
	const state = hostStateOf(ctx);
	const revision = toolCatalogFor(ctx).revision();
	const hit = state.inventoryCache;
	if (hit !== undefined && hit.revision === revision) return hit.inventory;
	const inventory = toolInventory(ctx, globalToolSchemas(ctx));
	state.inventoryCache = { revision, inventory };
	return inventory;
}
// 全局 MCP 服务器名的**唯一口径**：本插件管理的 loader 条目 ∪ 宿主管辖的 ctx.mcpManager。
// 项目页 exclude、ToolSearch 归属与「工具」页分组都消费这一份，绝不各自只读 half。
function knownGlobalMcpNames(ctx) {
	const names = new Set();
	for (const entry of allMcpEntries(ctx)) names.add(entry.options.config.serverName);
	for (const name of hostMcpServerNames(ctx)) names.add(name);
	return [...names];
}
function denyForExclude(ctx, exclude) {
	if (!exclude.length) return [];
	const globalNames = knownGlobalMcpNames(ctx);
	const state = hostStateOf(ctx);
	const revision = toolCatalogFor(ctx).revision();
	const cacheKey = `${revision}\u0000${globalNames.join("\u0000")}\u0000${exclude.join("\u0000")}`;
	const bucket = state.denyCache;
	const hit = bucket.get(cacheKey);
	if (hit !== undefined) return hit;
	const excluded = new Set(exclude);
	const deny = [];
	for (const schema of globalToolSchemas(ctx)) {
		const owners = globalNames.filter((name) => schema.name.startsWith(`mcp__${name}__`));
		if (owners.length === 1 && excluded.has(owners[0])) deny.push(schema.name);
	}
	deny.sort();
	if (bucket.size > HostState.denyLimit) bucket.clear();
	bucket.set(cacheKey, deny);
	return deny;
}
function createRestrictSlot() {
	return {
		disposer: undefined,
		retired: [],
		key: undefined,
		denied: new Set(),
		basis: new Map(),
	};
}
function clearRestrictSlot(slot) {
	slot.key = undefined;
	slot.denied = new Set();
	slot.basis = new Map();
}
function retryRestrictReleases(slot, wrap = (operation) => operation()) {
	const remaining = [];
	let firstError;
	for (const dispose of slot.retired) {
		try { wrap(dispose); } catch (error) { remaining.push(dispose); firstError ??= error; }
	}
	slot.retired = remaining;
	return firstError;
}
function reconcileRestrictSlot(slot, wrap) {
	const error = retryRestrictReleases(slot, wrap);
	// key/denied/basis describe the restriction the host may still be enforcing.
	// Only after the active disposer and every retired one are gone is it safe to clear them.
	if (error === undefined && slot.disposer === undefined) clearRestrictSlot(slot);
	return error;
}
function retireRestrictSlot(slot, wrap) {
	if (slot.disposer) {
		slot.retired.push(slot.disposer);
		slot.disposer = undefined;
	}
	return reconcileRestrictSlot(slot, wrap);
}
function replaceRestrictSlot(slot, { mount, key, denied, basis = new Map() }, wrap = (operation) => operation()) {
	const previous = slot.disposer;
	// Mount first: if the host rejects the replacement, the old active
	// restriction and its metadata remain untouched.
	const mounted = wrap(mount);
	slot.disposer = mounted;
	slot.key = key;
	slot.denied = new Set(denied);
	slot.basis = new Map(basis);
	if (previous) slot.retired.push(previous);
	return slot.retired.length > 0 ? reconcileRestrictSlot(slot, wrap) : undefined;
}
function applyWorkspaceRestrict(ctx, agentCtx, agent, exclude) {
	const state = agentWorkspaceStates.get(agent);
	if (!state) return false;
	const slot = state.workspaceRestrict;
	const own = (operation) => withOwnToolMutation(ctx, operation);
	const deny = denyForExclude(ctx, exclude);
	// key 基于展开后的 deny 工具名：全局工具集变化或 exclude 变化都会触发重算。
	const key = JSON.stringify(deny);
	const pendingError = reconcileRestrictSlot(slot, own);
	if (slot.disposer !== undefined && slot.key === key) {
		slot.denied = new Set(deny);
		if (pendingError) recordWorkspaceRestrictError(ctx, state.wsPath, deny, pendingError);
		else clearWorkspaceRestrictError(state.wsPath);
		return false;
	}
	if (!deny.length) {
		const hadRestriction = slot.disposer !== undefined || slot.retired.length > 0 || slot.key !== undefined;
		const error = retireRestrictSlot(slot, own);
		if (error) {
			recordWorkspaceRestrictError(ctx, state.wsPath, [], error);
			ctx.logger?.warn?.(`mcp-manager: 释放项目 exclude 限制失败: ${error?.message ?? error}`);
			return true;
		}
		clearWorkspaceRestrictError(state.wsPath);
		return hadRestriction;
	}
	try {
		const releaseError = replaceRestrictSlot(slot, {
			mount: () => agentCtx.tools.restrict({ deny }),
			key,
			denied: deny,
		}, own);
		if (releaseError) {
			recordWorkspaceRestrictError(ctx, state.wsPath, deny, releaseError);
			ctx.logger?.warn?.(`mcp-manager: 旧项目 exclude 限制释放失败，已保留重试: ${releaseError?.message ?? releaseError}`);
		} else {
			clearWorkspaceRestrictError(state.wsPath);
		}
		return true;
	} catch (error) {
		recordWorkspaceRestrictError(ctx, state.wsPath, deny, error);
		ctx.logger?.warn?.(`mcp-manager: restrict(${deny.join(", ")}) 失败: ${error?.message ?? error}`);
		return true;
	}
}
// ---------- 0.3 Native 继承层 ToolSearch 隐藏（per-agent 独立 restrict）----------
// 与 workspace exclude 的 restrict **完全分离**：两条 disposer 各自释放，多条 restrict 由宿主取交集。
// 只处理继承层工具（全局 Loader MCP / 内置 / 条件工具）；项目工具走注册集合（isVisibleFor）。
// 一旦该 Agent 被观测为 PTC 或搜索入口不被宿主 root 准入，立刻释放这条 restrict。
const sameToolDefinition = (left, right) => definitionIsDerivedFrom(left, right) || definitionIsDerivedFrom(right, left);

function readHostRootDefinitions(ctx, viewer) {
	const tools = toolsServiceOf(ctx);
	if (typeof tools?.getAll !== "function") {
		return { status: "unavailable", reason: "tools-get-all-unavailable" };
	}
	try {
		const definitions = tools.getAll(viewer);
		if (!Array.isArray(definitions)) {
			return { status: "failed", reason: "tools-get-all-not-array" };
		}
		return { status: "ready", definitions };
	} catch (error) {
		return { status: "failed", reason: "tools-get-all-failed", error: String(error?.message ?? error) };
	}
}

function catalogParentOf(ctx, agent) {
	const catalog = toolCatalogFor(ctx);
	const info = typeof catalog.parentOf === "function" ? catalog.parentOf(agent) : { available: false };
	return info?.available ? info : null;
}

// 0.3 Native 的候选工具真值：所选 root 当前真准入的定义 + 本插件主动隐藏且仍被 root 准入的
// 继承项 + 可证明 root 会接受的新项目定义。独立目录集合不能当候选，它不包含 root 的 allow 过滤。
function nativeToolCandidates(ctx, agent) {
	const catalog = toolCatalogFor(ctx);
	const facts = catalog.facts();
	if (facts.shape !== "registry") return { status: "unsupported", reason: "tools-shape-not-registry" };
	const availability = catalogAvailability(facts);
	if (availability !== "ready") {
		return availability === "failed"
			? { status: "failed", reason: "tool-catalog-initialization-failed" }
			: { status: "waiting", reason: "tool-catalog-not-ready" };
	}
	const state = agentWorkspaceStates.get(agent);
	const parentInfo = catalogParentOf(ctx, agent);
	if (parentInfo === null) return { status: "unavailable", reason: "scope-parent-unavailable" };
	const actualRead = readHostRootDefinitions(ctx, agent);
	if (actualRead.status !== "ready") return actualRead;
	const baseRead = readHostRootDefinitions(ctx, parentInfo.parent);
	if (baseRead.status !== "ready") return { ...baseRead, reason: "parent-" + baseRead.reason };
	const actual = actualRead.definitions;
	const base = baseRead.definitions;
	const byName = new Map();
	for (const definition of actual) byName.set(definition.name, definition);
	if (state) {
		const excluded = state.workspaceRestrict.denied;
		const active = state.toolSearchRestrict;
		for (const name of [...active.basis.keys()]) {
			if (!active.denied.has(name)) { active.basis.delete(name); continue; }
			if (excluded.has(name) || byName.has(name)) continue;
			const current = base.find((definition) => definition?.name === name);
			if (current === undefined) continue;
			const basis = active.basis.get(name);
			if (!sameToolDefinition(current, basis)) continue;
			byName.set(name, current);
		}
	}
	const projectRead = workspaceConnectionDefinitions(ctx, state?.wsPath ?? null);
	if (projectRead.status !== "ready") return projectRead;
	const projectDefinitions = projectRead.definitions;
	if (state) {
		for (const definition of projectDefinitions) {
			if (state.projectAdmissions.get(definition) !== state.toolSearchEvidenceEpoch) continue;
			const current = byName.get(definition.name);
			// 同名项只采用当前 Agent 实际观察到的身份；项目证明不能把继承项“洗”成另一版。
			if (current === undefined || sameToolDefinition(current, definition)) byName.set(definition.name, definition);
		}
	}
	return { status: "ready", definitions: [...byName.values()] };
}

function noteToolSearchRestriction(state, status, reason, denyCount, error) {
	if (!state) return;
	state.toolSearchRestriction = {
		status,
		reason,
		denyCount: denyCount ?? state.toolSearchRestrict?.denied?.size ?? 0,
		...(error === undefined ? {} : { error: String(error?.message ?? error) }),
	};
}
function denyForToolSearch(ctx, agent, state, deferredNames) {
	const catalog = toolCatalogFor(ctx);
	if (catalog.facts().shape !== "registry") return { deny: [], basis: new Map() };
	if (typeof deferredNames?.has !== "function" || deferredNames.size === 0) return { deny: [], basis: new Map() };
	const parentInfo = catalogParentOf(ctx, agent);
	const inherited = catalog.inheritedDefinitions(agent);
	if (parentInfo === null || !Array.isArray(inherited)) return null; // 父链/目录读不到：保持现状，不猜
	const baseRead = readHostRootDefinitions(ctx, parentInfo.parent);
	const actualRead = readHostRootDefinitions(ctx, agent);
	if (baseRead.status !== "ready" || actualRead.status !== "ready") return null;
	const base = baseRead.definitions;
	const actual = actualRead.definitions;
	const actualByName = new Map(actual.map((definition) => [definition.name, definition]));
	const inheritedByName = new Map(inherited.map((definition) => [definition.name, definition]));
	const baseByName = new Map(base.map((definition) => [definition.name, definition]));
	const projectRead = workspaceConnectionDefinitions(ctx, state.wsPath);
	if (projectRead.status !== "ready") return null;
	const projectDefinitions = projectRead.definitions;
	const excluded = state.workspaceRestrict?.denied ?? new Set();
	const activeRestrict = state.toolSearchRestrict;
	// 当前 restrict 生效时，被本插件隐藏的继承项不会出现在 root 的可见集里。上一轮已经
	// 绑定到同一 base 定义、且仍属于本插件 deny 的项，和实际可见项一样都是本轮观察事实；
	// 不能因此把它们误判为“root 不再准入”并在每轮释放/重挂。
	for (const [name, basisDef] of activeRestrict?.basis ?? []) {
		if (!activeRestrict.denied?.has(name)) continue;
		const current = baseByName.get(name);
		if (current !== undefined && sameToolDefinition(current, basisDef)) actualByName.set(name, current);
	}
	const deny = [];
	const basis = new Map();
	for (const name of deferredNames) {
		if (excluded.has(name)) continue;
		const actualDef = actualByName.get(name);
		if (actualDef === undefined) continue;
		// Agent own 层的项目定义不受 per-agent restrict 影响，由具名可见性钩子负责隐藏。
		if (projectDefinitions.some((definition) => sameToolDefinition(actualDef, definition))) continue;
		const inheritedDef = inheritedByName.get(name);
		const baseDef = baseByName.get(name);
		if (inheritedDef === undefined || baseDef === undefined) continue;
		if (!sameToolDefinition(inheritedDef, baseDef)) continue;
		if (!sameToolDefinition(actualDef, baseDef)) continue;
		deny.push(name);
		basis.set(name, baseDef);
	}
	deny.sort();
	return { deny, basis };
}
function syncToolSearchRestrict(ctx, agent, state, nativeDeferral) {
	if (!state) return false;
	const catalog = toolCatalogFor(ctx);
	const slot = state.toolSearchRestrict;
	const own = (operation) => withOwnToolMutation(ctx, operation);
	let cleanupError = reconcileRestrictSlot(slot, own);
	const note = (status, reason, denyCount, error) => {
		noteToolSearchRestriction(state, status, reason, denyCount, error);
		if (cleanupError !== undefined) {
			state.toolSearchRestriction.releaseError = String(cleanupError?.message ?? cleanupError);
		}
	};
	const release = () => {
		const result = retireRestrictSlot(slot, own);
		if (result === undefined) {
			cleanupError = undefined;
			return true;
		}
		cleanupError = result;
		note("failed", "restrict-release-failed", slot.denied.size, result);
		ctx.logger?.warn?.(`mcp-manager: 释放 ToolSearch 限制失败: ${result?.message ?? result}`);
		return false;
	};
	const applyDeny = (deny, basis, reason) => {
		const key = JSON.stringify(deny);
		if (slot.disposer !== undefined && slot.key === key) {
			slot.denied = new Set(deny);
			slot.basis = new Map(basis);
			note("applied", "unchanged", deny.length);
			return;
		}
		if (!deny.length) {
			if (!release()) return;
			note("applied", reason, 0);
			return;
		}
		try {
			const releaseError = replaceRestrictSlot(slot, {
				mount: () => agent.ctx.tools.restrict({ deny }),
				key,
				denied: deny,
				basis,
			}, own);
			cleanupError = releaseError;
			note("applied", reason, deny.length);
			if (releaseError) {
				ctx.logger?.warn?.(`mcp-manager: 旧 ToolSearch 限制释放失败，已保留重试: ${releaseError?.message ?? releaseError}`);
			}
		} catch (error) {
			note("failed", "restrict-mount-failed", slot.denied.size, error);
			ctx.logger?.warn?.(`mcp-manager: ToolSearch restrict(${deny.join(", ")}) 失败: ${error?.message ?? error}`);
		}
	};
	if (catalog.facts().shape !== "registry") {
		if (!release()) return true;
		note("released", "tools-shape-not-registry", 0);
		return true;
	}
	if (nativeDeferral === undefined) {
		note("waiting", "deferral-unavailable");
		return false; // 投影未就绪/视图不可读：保持现状，等下一轮对齐
	}
	const status = nativeDeferral.status ?? "ready";
	if (status === "waiting" || status === "unavailable" || status === "pending") {
		note("waiting", nativeDeferral.reason ?? status);
		return nativeDeferral.observed === true;
	}
	if (status === "entry-suppressed" && nativeDeferral.mode === "native"
		&& typeof nativeDeferral.suppressToolName === "string" && nativeDeferral.suppressToolName !== "") {
		applyDeny([nativeDeferral.suppressToolName], new Map(), "guidance-not-preserved");
		return true;
	}
	if (nativeDeferral.mode !== "native" || status === "entry-unavailable" || nativeDeferral.entryUnavailable === true) {
		const reason = nativeDeferral.mode !== "native" ? "mode-not-native" : "entry-unavailable";
		if (!release()) return true;
		note("released", reason, 0);
		return true;
	}
	const resolved = denyForToolSearch(ctx, agent, state, nativeDeferral.deferred);
	if (resolved === null) {
		note("waiting", "admission-evidence-unavailable");
		return false;
	}
	const { deny, basis } = resolved;
	applyDeny(deny, basis, deny.length ? "restrict-mounted" : "no-inherited-candidates");
	return true;
}
function setToolSearchRuntimeProvider(ctx, provider) {
	hostStateOf(ctx).toolSearchRuntimeProvider = provider !== null && typeof provider === "object" ? provider : undefined;
}
function toolSearchDeniedNamesFor(agent) {
	return agentWorkspaceStates.get(agent)?.toolSearchRestrict?.denied ?? new Set();
}
function workspaceExcludedToolNamesFor(agent) {
	return agentWorkspaceStates.get(agent)?.workspaceRestrict?.denied ?? new Set();
}
// ToolSearch restrict 与 CUA 指引共用的单一同步实现（两件事各自失败记账、互不短路）。
function syncAgentToolSearch(ctx, agent, state) {
	const provider = hostStateOf(ctx).toolSearchRuntimeProvider;
	if (!state) return false;
	let observed = false;
	if (typeof provider?.nativeDeferralFor === "function") {
		try {
			const deferral = provider.nativeDeferralFor(agent);
			if (deferral !== undefined) observed = syncToolSearchRestrict(ctx, agent, state, deferral);
			else noteToolSearchRestriction(state, "waiting", "deferral-unavailable");
		} catch (error) {
			noteToolSearchRestriction(state, "failed", "deferral-read-failed", state.toolSearchRestrict?.denied?.size ?? 0, error);
			ctx.logger?.warn?.(`mcp-manager: 同步 ToolSearch restrict 失败: ${error?.message ?? error}`);
		}
	} else noteToolSearchRestriction(state, "waiting", "runtime-provider-unavailable");
	try { provider?.syncCuaGuidanceFor?.(agent); } catch (error) {
		ctx.logger?.warn?.(`mcp-manager: 同步 CUA 指引策略失败: ${error?.message ?? error}`);
	}
	return observed;
}
function syncProjectSlotsForAgent(ctx, agent) {
	const slots = hostStateOf(ctx).projectSlots.get(agent);
	if (!slots) return;
	for (const slot of [...slots.values()]) {
		try { syncSessionProjectTools(ctx, slot); } catch (error) {
			ctx.logger?.warn?.(`mcp-manager: 同步项目工具投射失败: ${error?.message ?? error}`);
		}
	}
}
function applyProjectVisibilityForAgent(ctx, agent) {
	const slots = hostStateOf(ctx).projectSlots.get(agent);
	if (!slots) return;
	for (const slot of [...slots.values()]) {
		try { applyProjectVisibility(ctx, slot); } catch (error) {
			ctx.logger?.warn?.(`mcp-manager: 同步项目工具投射失败: ${error?.message ?? error}`);
		}
	}
}
/**
 * One per-agent visibility transaction. A stale host observation is refreshed
 * by retiring the plugin restriction first, syncing project admissions, then
 * recomputing the restriction from fresh evidence. If evidence stays unknown,
 * the previous restriction is restored before returning and stale remains set.
 */
function recomputeAgentToolVisibility(ctx, agent, state) {
	if (!state) return;
	const wasStale = state.toolSearchEvidenceStale === true;
	if (wasStale && state.toolSearchRefreshing === true) return;
	if (!wasStale) {
		syncProjectSlotsForAgent(ctx, agent);
		syncAgentToolSearch(ctx, agent, state);
		return;
	}
	const slot = state.toolSearchRestrict;
	const own = (operation) => withOwnToolMutation(ctx, operation);
	const previousRestriction = {
		key: slot.key,
		denied: new Set(slot.denied),
		basis: new Map(slot.basis),
	};
	state.projectAdmissions.clear();
	if (slot.disposer || slot.retired.length > 0) {
		const released = retireRestrictSlot(slot, own);
		if (released !== undefined) {
			noteToolSearchRestriction(state, "failed", "restrict-release-failed", previousRestriction.denied.size, released);
			ctx.logger?.warn?.(`mcp-manager: 刷新证据前释放 ToolSearch 限制失败: ${released?.message ?? released}`);
			return;
		}
	}
	state.toolSearchRefreshing = true;
	let observed = false;
	try {
		// Project tools are registered before visibility is applied, so their
		// current admissions are observed while the plugin restriction is absent.
		syncProjectSlotsForAgent(ctx, agent);
		observed = syncAgentToolSearch(ctx, agent, state);
	} catch (error) {
		noteToolSearchRestriction(state, "failed", "visibility-recompute-failed", previousRestriction.denied.size, error);
		ctx.logger?.warn?.(`mcp-manager: ToolSearch 可见性重算失败: ${error?.message ?? error}`);
	} finally {
		state.toolSearchRefreshing = false;
	}
	// 释放和重新观察在同一同步事务内；读取不到时立即恢复旧 deny，不留事件循环窗口。
	if (previousRestriction.denied.size > 0
		&& (state.toolSearchRestriction?.status === "waiting" || state.toolSearchRestriction?.status === "failed")) {
		try {
			const releaseError = replaceRestrictSlot(slot, {
				mount: () => agent.ctx.tools.restrict({ deny: [...previousRestriction.denied] }),
				key: previousRestriction.key,
				denied: previousRestriction.denied,
				basis: previousRestriction.basis,
			}, own);
			noteToolSearchRestriction(
				state,
				"waiting",
				state.toolSearchRestriction?.reason ?? "admission-evidence-unavailable",
				previousRestriction.denied.size,
			);
			if (releaseError) state.toolSearchRestriction.releaseError = String(releaseError?.message ?? releaseError);
		} catch (error) {
			noteToolSearchRestriction(state, "failed", "restore-after-refresh-failed", 0, error);
		}
	}
	state.toolSearchEvidenceStale = !observed;
	applyProjectVisibilityForAgent(ctx, agent);
}
/** Retry a stale host-observation refresh from search / request preparation. */
function refreshToolSearchEvidence(ctx, agent) {
	const state = agentWorkspaceStates.get(agent);
	if (!state || state.root !== appRoot(ctx) || state.toolSearchEvidenceStale !== true) return false;
	resyncAllLiveAgents(ctx, { agent });
	return true;
}
/**
 * 单一同步出口：把所有存活 Agent（或指定的 agent/wsPath 子集）的项目工具投射与
 * 0.3 Native restrict 对齐一次。策略写入口、运行时重装与 discovery 提交都只调它。
 */
function resyncAllLiveAgents(ctx, options = {}) {
	const host = hostStateOf(ctx);
	host.toolsChangeResyncDepth += 1;
	try {
		return resyncAllLiveAgentsBody(ctx, options);
	} finally {
		host.toolsChangeResyncDepth -= 1;
		drainToolsChangeResync(ctx, host);
	}
}
function resyncAllLiveAgentsBody(ctx, options) {
	const { agent, wsPath } = options;
	const stateRoot = appRoot(ctx);
	ensureLiveAgentsAdopted(ctx, agent);
	const targets = agent !== undefined ? [agent] : [...agentWorkspaceStates.keys()];
	for (const target of targets) {
		const state = agentWorkspaceStates.get(target);
		if (!state || state.root !== stateRoot) continue;
		if (wsPath !== undefined && state.wsPath !== wsPath) continue;
		recomputeAgentToolVisibility(ctx, target, state);
	}
}
function ensureLiveAgentsAdopted(ctx, agent) {
	const stateRoot = appRoot(ctx);
	const generation = currentAgentRuntimeGeneration(ctx);
	if (generation) {
		const listed = agent !== undefined ? [agent] : liveAgentsForHost(ctx).agents;
		for (const target of listed) {
			if (!target) continue;
			const state = agentWorkspaceStates.get(target);
			const status = generation.agentStatuses.get(target);
			if (!state || state.root !== stateRoot || state.generation !== generation || status?.phase !== "adopted") {
				void adoptAgentForGeneration(ctx, generation, target);
			}
		}
	}
}
// 重算 exclude 并写入会话作用域。工具清单是**每一步**重新组装的（assemblies 读的是作用域视图），
// 所以新的 deny 对运行中的会话在下一轮请求就生效 —— 不需要"等新会话"。
// 这里之所以还要在写盘后主动重算一次：`restrict()` 是**作用域层**上的登记，得有人把它写下去；
// 挂载时算的那一次只覆盖当时已知的工具名（MCP 仍在异步注册时可能还看不到），所以 tools/change
// 到达后也要重算。
// wsPath 省略时重算全部（tools/change 场景：全局工具集变了，所有会话的 deny 都要重新展开）。
// 按 wsPath 分组：同一工作区的会话共用同一份配置，而这个函数每次 tools/change 都会跑一遍全部会话，
// 逐个会话读配置就是 O(会话数) 次 stat（一次 200 个工具的注册会派发 200+ 次事件，issue #8）。
async function reconcileWorkspaceRestricts(ctx, wsPath, options = {}) {
	const root = appRoot(ctx);
	const byPath = new Map();
	const recompute = new Set();
	const onlyChanged = options.onlyChanged === true;
	for (const [agent, state] of agentWorkspaceStates) {
		// 多 app 同进程：别拿其他 app 的全局工具集去展开本 app 会话的 deny。
		if (state.root !== root) continue;
		if (!agent?.ctx) continue;
		if (wsPath ? state.wsPath !== wsPath : false) continue;
		const group = byPath.get(state.wsPath);
		if (group) group.push(agent);
		else byPath.set(state.wsPath, [agent]);
	}
	for (const [path, agents] of byPath) {
		if (typeof path !== "string" || path === ""
			|| agents.every((agent) => !agentWorkspaceStates.get(agent)?.hasWorkspaceConfig)) {
			if (!onlyChanged) for (const agent of agents) recompute.add(agent);
			continue;
		}
		let config;
		try {
			config = await readWorkspaceConfigCached(ctx, path);
		} catch (error) {
			for (const agent of agents) {
				const state = agentWorkspaceStates.get(agent);
				if (!state) continue;
				state.projectConfig = { status: "read-failed", error: String(error?.message ?? error) };
				if (!onlyChanged) recompute.add(agent);
			}
			continue;
		}
		if (config.error) {
			for (const agent of agents) {
				const state = agentWorkspaceStates.get(agent);
				if (!state) continue;
				state.projectConfig = { status: "invalid", error: config.error };
				if (!onlyChanged) recompute.add(agent);
			}
			continue;
		}
		if (!workspaceSnapshotIsCurrent(ctx, path, config)) {
			// Config changed during this read: do not apply a stale snapshot, but
			// still let any stale host evidence finish its visibility transaction.
			if (!onlyChanged) for (const agent of agents) recompute.add(agent);
			continue;
		}
		for (const agent of agents) {
			const state = agentWorkspaceStates.get(agent);
			if (!state) continue;
			let changed = false;
			try {
				state.hasWorkspaceConfig = !config.missing;
				state.projectConfig = config.missing ? { status: "absent" } : { status: "valid", version: config.version };
				changed = applyWorkspaceRestrict(ctx, agent.ctx, agent, config.exclude);
			} catch (error) {
				changed = true;
				ctx.logger?.warn?.(`mcp-manager: 应用项目 exclude 失败，保留当前限制: ${error?.message ?? error}`);
			}
			if (!onlyChanged || changed) recompute.add(agent);
		}
	}
	// Every entry point commits through the same visibility transaction; applying
	// project exclude above only changes input and never performs a second sync.
	for (const agent of recompute) {
		if (agentWorkspaceStates.get(agent)?.root === root) resyncAllLiveAgents(ctx, { agent });
	}
}
// 工具集变化时重算所有存活会话的项目工具投射（共享连接异步就绪/重连/工具增减）。这是生产
// 上的主路径：真实 mcp-client 的 apply 在 cordis 的微任务里才跑、工具要等 connect + tools/list
// 才注册，所以 setup 当场投射到的往往是空集，全靠这里补。
// 投射自身也会派发 tools/change（register() → ScopedLayers.onChange，同步 emit）。这里**不**抑制它：
// emit 是同步派发，别的监听器同样会在这一次派发里注册工具，按「是我自己发的」去吞事件会把别人的
// 变更一起吞掉，而 tools/change 没有载荷，这种过滤只能靠猜。多出来的那一轮由 noteToolsChanged
// 合并吸收，且重算是幂等的（哨兵没换就不注册），所以只多排一轮空转，不会自激。
function reconcileSessionProjectTools(ctx) {
	const slotsByAgent = hostStateOf(ctx).projectSlots;
	if (!slotsByAgent) return;
	for (const slots of [...slotsByAgent.values()]) {
		for (const slot of [...slots.values()]) {
			try { syncSessionProjectTools(ctx, slot); } catch { /* 下一次变化再试 */ }
		}
	}
}
// `tools/change` 没有载荷，而一次 207 个工具的注册会派发 200+ 次。把同一轮微任务里的事件合并成一次
// 重算：重算读的是「当前」状态，合并不会丢变化；返回同一个 promise，`await handler()` 的语义不变。
//
// 这是「工具集可能变了」的**唯一**入口：生产上由 tools/change 监听器调用（宿主每次
// register/dispose/restrict 都在同一 tick 里同步派发），夹具没有事件总线时直接调它，
// 等价于派发了那次事件——所以它导出，而不是藏在模块里。
function noteToolsChanged(ctx, { external = true } = {}) {
	const state = hostStateOf(ctx);
	if (external) markToolSearchEvidenceStale(ctx);
	const pending = state.toolsChangeFlush;
	if (pending !== undefined) return pending;
	// 同步事务内由本插件释放/重挂限制产生的 tools/change 只是自己的回声：事务已经在处理
	// 这次结果，再排一轮相同事务会在持续读取失败时形成无限微任务循环。真正的外部变化
	// （external=true）或事务期间被 withOwnToolMutation 捕获的额外交互仍会进入下一轮。
	if (!external) return Promise.resolve();
	if (state.toolsChangeResyncDepth > 0) {
		state.toolsChangeResyncDirty = true;
		return Promise.resolve();
	}
	return scheduleToolsChangeFlush(ctx, state);
}
function drainToolsChangeResync(ctx, state) {
	if (state.toolsChangeResyncDepth !== 0 || state.toolsChangeResyncDirty !== true) return;
	if (state.toolsChangeFlush !== undefined) return;
	state.toolsChangeResyncDirty = false;
	scheduleToolsChangeFlush(ctx, state);
}
function scheduleToolsChangeFlush(ctx, state) {
	// 代次在**事件发生时**前进，而不是等微任务 flush：工具集在 emit 那一刻就已经变了
	// （宿主每个 register/dispose/restrict 都在同一 tick 里同步 emit），任何紧接着的同步读
	// 都必须看到新代次——否则它会枚举到新清单、却按旧代次缓存下来。
	// 合并批次仍然只前进一次（上面那条 pending 短路），与旧语义「每轮合并一次」相同。
	state.epoch += 1;
	const flush = Promise.resolve().then(async () => {
		state.toolsChangeFlush = undefined;
		state.toolsChangeResyncDepth += 1;
		try {
			// Apply the visibility transaction synchronously from current inputs
			// before awaiting any workspace config I/O; the next request in this
			// tick must not observe a stale half-refreshed restriction.
			resyncAllLiveAgents(ctx);
			await reconcileWorkspaceRestricts(ctx, undefined, { onlyChanged: true });
		} finally {
			state.toolsChangeResyncDepth -= 1;
			drainToolsChangeResync(ctx, state);
		}
	});
	state.toolsChangeFlush = flush;
	return flush;
}
// 挂载时把「等就绪」做成**有预算**的等待：预算内就绪 → 工具赶在首轮组装之前进声明
//（这是宿主自己的契约：mcp-client README 第一句就是 "The server's tools appear before the
// harness starts its first turn"）。超时不算失败、也不阻断会话：连接状态由 fiber 状态 + 工具数
// 如实呈现（面板显示「连接中…」或「连接失败」）。
// 预算是**一次挂载共享的总预算**（取各 server 的上限，而不是逐个相加）：否则 5 个连不上的服务器
// 会给每次会话创建加上 5 倍等待，正好和「不阻断」自相矛盾。按挂载顺序消耗，先到先得。
const DEFAULT_READY_TIMEOUT_MS = 5_000;
function readyTimeoutOf(server) {
	return server.readyTimeoutMs === undefined ? DEFAULT_READY_TIMEOUT_MS : server.readyTimeoutMs;
}
async function waitForConnectionReady(entry, deadline, signal) {
	if (signal?.aborted) return;
	const remaining = deadline - Date.now();
	if (remaining <= 0) return;
	let timer;
	const timeout = new Promise((resolve) => {
		timer = setTimeout(resolve, remaining);
		timer.unref?.();
	});
	let onAbort;
	const aborted = signal && new Promise((resolve) => {
		onAbort = () => resolve();
		signal.addEventListener("abort", onAbort, { once: true });
	});
	// 状态订阅的释放必须幂等且覆盖所有出口（超时、signal.abort、正常终态）：
	// 迟到回调看到 active=false 后直接返回，不会在等待已经结束后再触发一次 resolve。
	let off;
	let active = true;
	const stop = () => {
		if (!active) return;
		active = false;
		try { off?.(); } catch { /* 监听器已随连接释放：清理是幂等的 */ }
		off = undefined;
	};
	// "激活结束"与"业务已连接"是两件事（P5）：`entry.ready` 只表示本插件的挂载流程走完，
	// 真实宿主在激活后还可能处于 connecting/reconnecting/waiting-*。所以先等激活，再按状态
	// 句柄等**业务终态**（connected / failed / closed），而不是"第一次尝试结束了就当就绪"。
	const settled = async () => {
		await entry.ready;
		const handle = entry.statusHandle;
		if (handle === undefined) return;
		const now = connectionStatusOf(handle);
		if (now.connected || now.state === "failed" || now.state === "closed") return;
		await new Promise((resolve) => {
			const finish = () => {
				if (!active) return;
				stop();
				resolve();
			};
			const check = () => {
				if (!active) return;
				const status = connectionStatusOf(handle);
				if (!status.connected && status.state !== "failed" && status.state !== "closed") return;
				finish();
			};
			try {
				off = handle.onChange?.(check);
			} catch {
				off = undefined;
			}
			// 宿主没有可用的状态订阅时立刻返回，退回"只等激活结束"，不白等满预算。
			if (typeof off !== "function") finish();
			else check();
		});
	};
	try {
		await Promise.race([settled(), timeout, ...(aborted ? [aborted] : [])]);
	} finally {
		clearTimeout(timer);
		if (onAbort) signal.removeEventListener("abort", onAbort);
		stop();
	}
}
// 会话记录 + 生命周期归属：同一会话只登记一次。配置变更后的 reconcile 会重跑挂载路径，
// 重复登记会把旧 state 连同它限制槽里的 disposer 一起覆盖成孤儿（再也无人撤销那条 restrict）。
function currentAgentRuntimeGeneration(ctx) {
	const generation = hostStateOf(ctx).generation;
	return generation?.active === true ? generation : undefined;
}
function liveAgentsForHost(ctx) {
	const root = appRoot(ctx);
	const tracked = [...agentWorkspaceStates]
		.filter(([, state]) => state.root === root)
		.map(([agent]) => agent);
	const registry = agentsServiceOf(ctx);
	if (!registry || typeof registry.list !== "function") {
		return { status: "unavailable", reason: "agents-service-unavailable", agents: tracked };
	}
	let listed;
	try {
		listed = registry.list();
	} catch (error) {
		ctx.logger?.warn?.(`mcp-manager: 枚举宿主存活 Agent 失败: ${error?.message ?? error}`);
		return { status: "failed", reason: "agents-list-failed", error: String(error?.message ?? error), agents: tracked };
	}
	if (!Array.isArray(listed)) {
		return { status: "failed", reason: "agents-list-not-array", agents: tracked };
	}
	const agents = new Set(tracked);
	for (const agent of listed) {
		if (!agent || typeof agent !== "object") continue;
		if (agent.ctx && rootContextOf(agent.ctx) !== root) continue;
		agents.add(agent);
	}
	return { status: "ready", agents: [...agents] };
}
function setGenerationAgentStatus(generation, agent, phase, detail = {}) {
	if (!generation || !agent) return;
	generation.agentStatuses.set(agent, { phase, ...detail });
}
function ensureAgentWorkspaceState(ctx, agentCtx, agent, wsPath) {
	const root = appRoot(ctx);
	const existing = agentWorkspaceStates.get(agent);
	if (existing) {
		if (existing.root !== root) throw new Error("mcp-manager: 同一 Agent 不能跨 app root 挂载项目 MCP");
		const generation = currentAgentRuntimeGeneration(ctx);
		if (generation && existing.generation !== generation) {
			// 接管旧代的 Agent 记录时，旧 restrict 的调用时机属于旧代。先释放并让本代重新挂载，
			// 否则旧代随后清理/其调用上下文失效会把新代误以为仍有效的那一条限制带走。
			const own = (operation) => withOwnToolMutation(ctx, operation);
			const projectReleaseError = retireRestrictSlot(existing.workspaceRestrict, own);
			const toolSearchReleaseError = retireRestrictSlot(existing.toolSearchRestrict, own);
			if (projectReleaseError) {
				ctx.logger?.warn?.(`mcp-manager: 接管时释放项目 exclude 限制失败，已保留重试: ${projectReleaseError?.message ?? projectReleaseError}`);
			}
			if (toolSearchReleaseError) {
				ctx.logger?.warn?.(`mcp-manager: 接管时释放 ToolSearch 限制失败，已保留重试: ${toolSearchReleaseError?.message ?? toolSearchReleaseError}`);
			}
			existing.projectAdmissions.clear();
			existing.toolSearchEvidenceEpoch += 1;
			existing.toolSearchEvidenceStale = true;
			existing.toolSearchRefreshing = false;
			existing.generation = generation;
			existing.toolSearchRestriction = {
				status: "pending",
				reason: "generation-adopted",
				denyCount: existing.toolSearchRestrict.denied.size,
			};
		}
		return existing;
	}
	// 不允许缺少 effect()：没有生命周期归属就宁可不挂项目 MCP。
	if (typeof agentCtx.effect !== "function") throw new Error("会话作用域没有 effect()，无法为项目 MCP 建立生命周期归属");
	let state;
	agentCtx.effect(() => () => {
		if (agentWorkspaceStates.get(agent) !== state) return;
		const own = (operation) => withOwnToolMutation(ctx, operation);
		const projectReleaseError = retireRestrictSlot(state.workspaceRestrict, own);
		const toolSearchReleaseError = retireRestrictSlot(state.toolSearchRestrict, own);
		if (projectReleaseError) {
			ctx.logger?.warn?.(`mcp-manager: Agent 销毁时释放项目 exclude 限制失败: ${projectReleaseError?.message ?? projectReleaseError}`);
		}
		if (toolSearchReleaseError) {
			ctx.logger?.warn?.(`mcp-manager: Agent 销毁时释放 ToolSearch 限制失败: ${toolSearchReleaseError?.message ?? toolSearchReleaseError}`);
		}
		state.generation?.agentStatuses?.delete(agent);
		agentWorkspaceStates.delete(agent);
	}, "mcp-manager.workspaceScope");
	state = {
		root,
		generation: currentAgentRuntimeGeneration(ctx),
		wsPath,
		workspaceRestrict: createRestrictSlot(),
		toolLoading: undefined,
		toolSearchRestrict: createRestrictSlot(),
		projectAdmissions: new Map(),
		toolSearchEvidenceEpoch: 0,
		toolSearchEvidenceStale: false,
		toolSearchRefreshing: false,
		projectConfig: {
			status: "unknown",
			reason: "not-read",
		},
		toolSearchRestriction: {
			status: "pending",
			reason: "not-synchronized",
			denyCount: 0,
		},
	};
	agentWorkspaceStates.set(agent, state);
	return state;
}
function isCurrentAgentGeneration(ctx, generation) {
	return generation?.active === true && hostStateOf(ctx).generation === generation;
}
function adoptAgentForGeneration(ctx, generation, agent, options = {}) {
	if (!isCurrentAgentGeneration(ctx, generation) || !agent || typeof agent !== "object") return Promise.resolve({ phase: "cancelled", reason: "stale-generation" });
	if (generation.disposedAgents.has(agent)) return Promise.resolve({ phase: "cancelled", reason: "agent-disposed" });
	const pending = generation.agentAdoptions.get(agent);
	if (pending) return pending;
	const completed = generation.agentStatuses.get(agent);
	if (completed?.phase === "adopted" && agentWorkspaceStates.get(agent)?.generation === generation) {
		return Promise.resolve({ phase: "adopted", deduplicated: true });
	}
	const task = Promise.resolve().then(async () => {
		if (!isCurrentAgentGeneration(ctx, generation) || generation.disposedAgents.has(agent)) {
			return { phase: "cancelled", reason: generation.disposedAgents.has(agent) ? "agent-disposed" : "stale-generation" };
		}
		setGenerationAgentStatus(generation, agent, "pending", { reason: "adopting" });
		try {
			await toolCatalogFor(ctx).ready;
			if (!isCurrentAgentGeneration(ctx, generation)) return { phase: "cancelled", reason: "stale-generation" };
			if (generation.disposedAgents.has(agent)) return { phase: "cancelled", reason: "agent-disposed" };
			const mounted = await mountProjectMcpForAgent(ctx, agent, options);
			if (!isCurrentAgentGeneration(ctx, generation)) return { phase: "cancelled", reason: "stale-generation" };
			if (generation.disposedAgents.has(agent)) return { phase: "cancelled", reason: "agent-disposed" };
			if (agentWorkspaceStates.get(agent) === undefined) return { phase: "cancelled", reason: "agent-disposed" };
			if (mounted?.phase === "failed") {
				setGenerationAgentStatus(generation, agent, "failed", {
					reason: mounted.reason ?? "mount-failed",
					...(mounted.error === undefined ? {} : { error: mounted.error }),
				});
				return mounted;
			}
			if (mounted?.phase === "cancelled") {
				setGenerationAgentStatus(generation, agent, "cancelled", { reason: mounted.reason ?? "cancelled" });
				return mounted;
			}
			setGenerationAgentStatus(generation, agent, "adopted", {
				wsPath: agentWorkspaceStates.get(agent)?.wsPath ?? null,
			});
			return { phase: "adopted" };
		} catch (error) {
			if (isCurrentAgentGeneration(ctx, generation)) {
				setGenerationAgentStatus(generation, agent, "failed", {
					reason: "adopt-failed",
					error: String(error?.message ?? error),
				});
			}
			ctx.logger?.error?.(options.surface === "agent/created"
				? `mcp-manager: agent/created 挂载流程异常（已吞掉，不阻断会话创建）: ${error?.message ?? error}`
				: `mcp-manager: 接管存活 Agent 失败（已隔离到该 Agent，不阻断其他会话）: ${error?.message ?? error}`);
			return { phase: "failed", error: String(error?.message ?? error) };
		} finally {
			if (generation.agentAdoptions.get(agent) === task) generation.agentAdoptions.delete(agent);
		}
	});
	generation.agentAdoptions.set(agent, task);
	return task;
}
function adoptLiveHostAgents(ctx, generation, options = {}) {
	if (!isCurrentAgentGeneration(ctx, generation)) return Promise.resolve([]);
	const read = liveAgentsForHost(ctx);
	const agents = read.agents;
	return Promise.all(agents.map((agent) => adoptAgentForGeneration(ctx, generation, agent, options)));
}
// 本项目配置里的工具加载策略（读侧归一后的形状）。拿不到就是 undefined：
// 调用方按"没有项目覆盖"处理，而不是编一份默认策略出来。
function agentToolLoadingPolicy(agent) {
	return agentWorkspaceStates.get(agent)?.toolLoading;
}
// 面板保存项目策略后，存活会话必须立刻看到新值（视图按 revision 自愈，不需要重连）。
function setAgentToolLoadingPolicy(ctx, wsPath, policy) {
	let changed = 0;
	for (const state of agentWorkspaceStates.values()) {
		if (state.wsPath !== wsPath) continue;
		state.toolLoading = policy;
		changed += 1;
	}
	return changed;
}
// generation 是「本代挂载器还在管事吗」这一事实的唯一载体：installAgentRuntime 建立，
// cleanup（HMR/卸载）置为 false。它与「会话是否还活着」彻底分开——后者归 cordis。
// 挂载点是官方的 agent/created **串行监听器**（`@mode serial`）：宿主在创建事务里 await 它，
// 所有监听器跑完才释放排队输入，所以项目工具一定在首轮组装之前就位。
// 载荷里的 agent 公开 ctx 与 session（dsh-agent 的 Agent 接口），所以这里既能拿 cwd 判项目，
// 也能用 agent.ctx 建立作用域注册与生命周期归属——不再需要碰 agents.create/resume。
// 监听器**绝不抛错**：宿主的语义是「a listener failure rejects」，抛出去等于否决整个会话创建，
// 所以这里任何失败都只记账 + 告警，让会话照常开起来。
async function mountProjectMcpForAgent(ctx, agent, options = {}) {
	const agentCtx = agent?.ctx;
	if (!agentCtx) throw new Error("Agent 缺少公开 ctx，无法挂载项目 MCP 与按需限制");
	const state = ensureAgentWorkspaceState(ctx, agentCtx, agent, null);
	// 全局按需策略不依赖项目配置能否解析，先独立对齐；项目连接和 exclude 随后另行记账。
	recomputeAgentToolVisibility(ctx, agent, state);
	const cwd = agent.session?.header?.cwd;
	if (typeof cwd !== "string" || cwd.length === 0) {
		state.projectConfig = { status: "not-applicable" };
		return { phase: "adopted", reason: "no-workspace" };
	}
	const wsPath = canonicalWorkspacePath(cwd);
	state.wsPath = wsPath;
	const ownerGeneration = state.generation;
	const result = await reconcileWorkspaceConnections(ctx, wsPath, { creatingAgent: agent, signal: options.signal });
	if (agentWorkspaceStates.get(agent) !== state
		|| state.generation !== ownerGeneration
		|| currentAgentRuntimeGeneration(ctx) !== ownerGeneration) {
		return { phase: "cancelled", reason: "generation-superseded" };
	}
	state.projectConfig = result.config ?? { status: "unknown", reason: "connector-returned-no-config" };
	if (state.projectConfig.status === "invalid" || state.projectConfig.status === "read-failed") {
		recomputeAgentToolVisibility(ctx, agent, state);
		return {
			phase: "failed",
			reason: state.projectConfig.status === "invalid" ? "project-config-invalid" : "project-config-read-failed",
			...(state.projectConfig.error === undefined ? {} : { error: state.projectConfig.error }),
		};
	}
	if (state.projectConfig.status === "cancelled") {
		return { phase: "cancelled", reason: "mount-superseded" };
	}
	recomputeAgentToolVisibility(ctx, agent, state);
	return { phase: "adopted" };
}

async function syncWorkspaceForAgent(ctx, agent, state, config, desired, generation, { isCurrent, readyDeadline, signal }) {
	if (agentWorkspaceStates.get(agent) !== state) return;
	const { wsPath } = state;
	const agentCtx = agent.ctx;
	// 项目加载策略必须在**第一次投射**之前就位：`syncSessionProjectTools` 会先注册工具以取得
	// “root 真的准入”的证据，再调用 `applyProjectVisibility` 按 ToolSearch 的受管集隐藏。策略
	// 晚一步写进 state 时，第一次 visibility 计算会把整台服务器当成常驻，工具于是出现在首个
	// 请求里（0.3 Native 首轮实测：deferred 的项目工具仍被声明，直到下一次发现触发重算）。
	// 配置事实与“连接是否挂成功”无关，提前提交不会把挂载失败伪装成成功。
	state.configVersion = config.version;
	state.hasWorkspaceConfig = !config.missing;
	state.projectConfig = config.missing
		? { status: "absent" }
		: { status: "valid", version: config.version };
	state.toolLoading = config.toolLoading;
	for (const server of desired.values()) {
		if (!isCurrent()) return;
		try {
			const entry = await acquireSharedConnection(ctx, wsPath, server, isCurrent);
			if (!entry || !isCurrent() || entry.released) {
				if (entry) releaseSharedConnection(ctx, entry);
				if (!generation.active) ctx.logger?.warn?.(`mcp-manager: 插件已卸载，放弃项目 MCP ${server.name} 的建连`);
				return;
			}
			entry.defer = server.defer === true;
			const slot = commitSharedConnection(ctx, agentCtx, agent, entry);
			if (!slot) return;
			if (readyDeadline !== undefined) {
				if (server.failOnStartupError) await entry.ready;
				else await waitForConnectionReady(entry, readyDeadline, signal);
			}
			if (!isCurrent()) return;
			syncSessionProjectTools(ctx, slot);
		} catch (error) {
			if (!isCurrent()) return;
			recordWorkspaceMountError(ctx, wsPath, server.name, error);
			ctx.logger?.warn?.(`mcp-manager: 项目 MCP ${server.name} 挂载失败: ${error?.message ?? error}`);
		}
	}
	if (!isCurrent() || agentWorkspaceStates.get(agent) !== state) return;
	applyWorkspaceRestrict(ctx, agentCtx, agent, config.exclude);
	recomputeAgentToolVisibility(ctx, agent, state);
}
// 安装：一个 agent/created 串行监听器（挂载）+ 一个 tools/change 监听器（重算投射与 restrict），
// 两者的生命周期都挂在本代 effect 上。
//
// 为什么不包装宿主的 agents.create/resume（那条路已删除）：agent/created 本来就是**被 await 的
// 串行事件** —— 宿主在创建事务里 await 它，所有监听器跑完才释放排队输入，所以「首轮之前就绪」由
// 官方契约保证，不需要改写宿主服务，也不再依赖 cordis 的 proxy 赋值语义（旧实现自己把那条依赖
// 标注为“值得付的代价”）。
// 旧注释曾断言该事件是 fire-and-forget，那是对的结论错的对象：fire-and-forget 的是**同步的**
// `sessions.announce()`；`agents.announce()` 是 `await ctx.serial(carrier, 'agent/created', …)`，
// 并且监听器抛错会否决创建（见下面挂载处的边界处理）。
function installAgentRuntime(ctx) {
	if (typeof ctx.on !== "function") throw new Error("mcp-manager: 宿主 context 没有 on()，无法订阅 agent/created");
	if (typeof ctx.effect !== "function") throw new Error("mcp-manager: 宿主 context 没有 effect()，无法为项目 MCP 挂载器建立生命周期归属");
	// 装配期预热工具目录（订阅 tools/change 与异步建 scope 都在首次调用时启动）：
	// 漏掉启动早期的变化或首读必然未就绪，都会让目录/候选集在首个回合缺工具。
	toolCatalogFor(ctx);
	// 本代挂载器的令牌：飞行中的挂载靠它判断「我还该不该接管资源」（HMR/卸载后即失效）。
	const generation = {
		active: true,
		agentAdoptions: new Map(),
		agentStatuses: new Map(),
		disposedAgents: new WeakSet(),
		agentsFiber: undefined,
		ready: Promise.resolve(),
	};
	let disposeAgentCreated;
	let disposeAgentDisposed;
	let disposeToolsChange;
	const trackReady = (pending) => {
		const prior = generation.ready;
		generation.ready = Promise.all([prior, pending]).then(() => undefined);
		return generation.ready;
	};
	const cleanup = () => {
		if (!generation.active) return undefined;
		generation.active = false;
		try { disposeAgentCreated?.(); } catch { /* noop */ }
		try { disposeAgentDisposed?.(); } catch { /* noop */ }
		try { disposeToolsChange?.(); } catch { /* noop */ }
		let agentsTeardown;
		try { agentsTeardown = generation.agentsFiber?.dispose?.(); } catch { /* noop */ }
		// HMR/卸载：本 app 的会话不再由本模块管理，必须全部撕干净，否则运行中会话会留下指向已
		// 销毁连接的僵尸工具、以及再也无人重算的 restrict（旧模块的 agent 级清理只在会话销毁时
		// 才跑，而那时旧模块已经不在了）。teardown promise 交回 cordis 等待。
		const root = appRoot(ctx);
		// 本 app root 的共享状态（连接、会话记录、投射）**归当前代次所有**，这三件销毁动作
		// 必须共用同一条归属判定，否则就是自相矛盾：挂载器令牌若真会新旧重叠
		// （令牌只删自己那一份就是为了防它），那么被取代的旧代在这里无条件抹掉会话记录与投射，
		// 就把**存活代**的工具连带撕掉了 —— 会话还在跑，却再也读不到项目工具，而且新的那一代
		// 找不到会话记录、reconcile 从此不再对齐（remounted=0）。
		// 所以：令牌已易主且新代仍活着 ⇒ 旧代只收回自己的订阅，不碰共享状态；
		// 新代自己卸载时会走同一段代码把它们收干净（同 app root 的连接也被它继承，不会漏）。
		const current = hostStateOfRoot(root).generation;
		if (current !== undefined && current !== generation && current.active) {
			return agentsTeardown;
		}
		// 只删自己那一份：每个 app root 只有一个令牌槽位，若新旧两代短暂重叠（HMR 先装后卸），
		// 旧代无条件删除会把新代的令牌清掉 —— 症状是配置对齐静默失效（reconcile 找不到代次就早退）。
		if (hostStateOfRoot(root).generation === generation) hostStateOfRoot(root).generation = undefined;
		for (const [agent, state] of agentWorkspaceStates) {
			if (state.root !== root) continue;
			// 另一代仍活跃时只由它拥有；已经失效的旧记录则必须由当前最后一代收走，
			// 不能因“不是我创建的”永久留下孤儿 restrict。
			if (state.generation && state.generation !== generation && state.generation.active) continue;
			const own = (operation) => withOwnToolMutation(ctx, operation);
			const projectReleaseError = retireRestrictSlot(state.workspaceRestrict, own);
			const toolSearchReleaseError = retireRestrictSlot(state.toolSearchRestrict, own);
			if (projectReleaseError) {
				ctx.logger?.warn?.(`mcp-manager: 插件卸载时释放项目 exclude 限制失败: ${projectReleaseError?.message ?? projectReleaseError}`);
			}
			if (toolSearchReleaseError) {
				ctx.logger?.warn?.(`mcp-manager: 插件卸载时释放 ToolSearch 限制失败: ${toolSearchReleaseError?.message ?? toolSearchReleaseError}`);
			}
			const pendingRelease = state.workspaceRestrict.disposer !== undefined
				|| state.workspaceRestrict.retired.length > 0
				|| state.toolSearchRestrict.disposer !== undefined
				|| state.toolSearchRestrict.retired.length > 0;
			if (pendingRelease) {
				// Hand only the failed release handles to the surviving Agent. A new
				// generation retries them during takeover; Agent disposal retries them
				// from the existing effect; a fully released state is still removed.
				state.projectAdmissions.clear();
				state.toolSearchEvidenceStale = true;
				state.toolSearchRefreshing = false;
				state.toolSearchRestriction = {
					status: "failed",
					reason: "pending-release-after-unload",
					denyCount: state.toolSearchRestrict.denied.size,
				};
			} else {
				agentWorkspaceStates.delete(agent);
			}
		}
		// 本实例的全部可变状态一处清（R7）：per-root 的容器、代次、以及"我在进程级表里写过
		// 哪些键"的登记。
		//
		// ⚠️ 顺序是硬的：**先**拆连接（它要从 connections/projectSlots 里取出要拆的条目），
		// **再**清状态。反过来的话 disposeAllProjectSlots 遍历到空表，一条连接都不拆，
		// 而"卸载后把连接留到空闲超时"正是本功能最不能发生的形态（僵尸工具 + 永不回收的 fiber）。
		// 拆连接是异步的（返回 promise 交回 cordis 等待），但它的**同步阶段**已经把条目全部取出，
		// 所以紧接着清容器是安全的；状态清理本身仍然是同步完成的。
		const teardown = disposeAllProjectSlots(ctx);
		hostStateOf(ctx).dispose();
		if (agentsTeardown === undefined) return teardown;
		if (teardown === undefined) return agentsTeardown;
		return Promise.allSettled([teardown, agentsTeardown]).then(() => undefined);
	};
	// 生命周期归属先建立、再订阅事件：反过来的话，effect() 抛出（fiber 已 inactive）就会留下一个
	// 被死插件永久持有的监听器，而且再也没有重新安装的机会。
	const owner = ctx.effect(() => () => cleanup(), "mcp-manager.agentRuntime");
	hostStateOf(ctx).generation = generation;
	try {
		disposeAgentCreated = ctx.on("agent/created", async (payload) => {
			if (!generation.active || hostStateOf(ctx).generation !== generation) return;
			// 边界（显式且必须）：宿主把本监听器的抛错当作「否决这次会话创建」。一个连不上的 MCP
			// 服务器绝不能把用户挡在会话门外，所以这里把一切错误吞成日志——挂载失败本身由
			// mountProjectMcpForAgent 逐 server 记账（面板可见），不靠抛错表达。
			// 载荷**不在参数位置上解构**：解构发生在 try 之前，一个 null/undefined 载荷就会让本
			// 监听器 reject，正好破坏这条边界。签名只声明"有个载荷"，取值放在 try 里面。
			const payloadAgent = payload?.agent;
			try {
				await adoptAgentForGeneration(ctx, generation, payloadAgent, { signal: payload?.signal, surface: "agent/created" });
			} catch (error) {
				ctx.logger?.error?.(`mcp-manager: agent/created 挂载流程异常（已吞掉，不阻断会话创建）: ${error?.message ?? error}`);
			}
		});
		disposeAgentDisposed = ctx.on("agent/disposed", (payload) => {
			if (!generation.active || hostStateOf(ctx).generation !== generation) return;
			const agent = payload?.agent;
			if (!agent) return;
			generation.disposedAgents.add(agent);
			generation.agentStatuses.delete(agent);
			generation.agentAdoptions.delete(agent);
		});
		// 自己投射出来的那一批事件也走这里：合并把它们和真正的外部变更吸收成同一轮，不必也不该按
		// 「是谁发的」过滤（`tools/change` 没有载荷，过滤只能靠猜，而且会连别人的变更一起吞掉）。
		disposeToolsChange = ctx.on("tools/change", () => {
			if (!generation.active || hostStateOf(ctx).generation !== generation) return;
			// Every emitted change invalidates content caches at event time, including
			// coalesced batches and events classified as this plugin's own mutation.
			hostStateOf(ctx).epoch += 1;
			const mutation = hostStateOf(ctx).toolMutationStack.at(-1);
			if (mutation !== undefined) {
				mutation.events += 1;
				return noteToolsChanged(ctx, { external: false });
			}
			return noteToolsChanged(ctx, { external: true });
		});
		// 先订阅创建事件，再枚举公开注册表。两步都进入同一个幂等接管入口：
		// Agent 若恰好落在订阅与枚举之间，只会共享同一份挂载 promise。
		generation.ready = trackReady(adoptLiveHostAgents(ctx, generation));
		if (typeof ctx.inject === "function") {
			try {
				generation.agentsFiber = ctx.inject(["agents"], () => {
					if (!isCurrentAgentGeneration(ctx, generation)) return undefined;
					return trackReady(adoptLiveHostAgents(ctx, generation));
				});
			} catch (error) {
				ctx.logger?.warn?.(`mcp-manager: 等待 agents 服务接管存活 Agent 失败: ${error?.message ?? error}`);
			}
		}
	} catch (error) {
		// 订阅中途失败：先把已经建立的订阅收回去（cleanup 自身置 generation.active = false，
		// 也是幂等的），再让错误浮出去，不静默半装配状态。
		cleanup();
		throw error;
	}
	return cleanup;
}
function agentRuntimeReady(ctx) {
	return hostStateOf(ctx).generation?.ready ?? Promise.resolve();
}
// 只读诊断：运行时据此区分未接管、等待投影、真实空集和限制挂载失败，不重建 schema。
function toolSearchRestrictionDiagnosticsFor(ctx, agent) {
	const host = hostStateOf(ctx);
	const generation = currentAgentRuntimeGeneration(ctx);
	const state = agentWorkspaceStates.get(agent);
	const status = generation?.agentStatuses.get(agent);
	if (generation?.disposedAgents.has(agent)) {
		return {
			phase: "cancelled",
			reason: "agent-disposed",
			evidenceStale: false,
			excludeDeniedCount: 0,
			restriction: { status: "released", reason: "agent-disposed", denyCount: 0 },
		};
	}
	if (!generation) {
		return {
			phase: "not-installed",
			reason: "agent-runtime-not-installed",
			evidenceStale: state?.toolSearchEvidenceStale === true,
			excludeDeniedCount: state?.workspaceRestrict?.denied?.size ?? 0,
			restriction: state?.toolSearchRestriction ?? { status: "released", reason: "unmanaged", denyCount: 0 },
		};
	}
	if (state && state.root === host.root) {
		const current = state.generation === generation;
		const phase = current ? (status?.phase === "pending" ? "adopting" : (status?.phase ?? "pending")) : "claimed-by-previous-generation";
		return {
			phase,
			reason: status?.reason ?? (phase === "adopted" ? "adopted"
				: phase === "failed" ? "adopt-failed"
					: phase === "cancelled" ? "adoption-cancelled"
						: current ? "awaiting-adoption" : "awaiting-generation-takeover"),
			...(status?.error === undefined ? {} : { error: status.error }),
			wsPath: state.wsPath,
			hasWorkspaceConfig: state.hasWorkspaceConfig === true,
			projectConfig: state.projectConfig ?? { status: "unknown", reason: "not-read" },
			evidenceStale: state.toolSearchEvidenceStale === true,
			excludeDeniedCount: state.workspaceRestrict.denied.size,
			restriction: state.toolSearchRestriction ?? { status: "pending", reason: "not-synchronized", denyCount: 0 },
		};
	}
	return {
		phase: status?.phase ?? "unmanaged",
		reason: status?.reason ?? "live-agent-not-adopted",
		...(status?.error === undefined ? {} : { error: status.error }),
		evidenceStale: false,
		excludeDeniedCount: 0,
		restriction: { status: "waiting", reason: "agent-not-claimed", denyCount: 0 },
	};
}

export {
	agentToolLoadingPolicy,
	agentRuntimeReady,
	liveAgentsForHost,
	assertRegisteredWorkspace,
	canonicalWorkspacePath,
	knownGlobalMcpNames,
	setToolSearchRuntimeProvider,
	syncToolSearchRestrict,
	refreshToolSearchEvidence,
	nativeToolCandidates,
	toolSearchDeniedNamesFor,
	toolSearchRestrictionDiagnosticsFor,
	workspaceExcludedToolNamesFor,
	resyncAllLiveAgents,
	installAgentRuntime,
	listWorkspaceRecords,
	liveWorkspaceAgentCount,
	projectConnectionsView,
	readWorkspaceConfigCached,
	reconcileWorkspaceConnections,
	reconcileWorkspaceRestricts,
	reconnectWorkspaceServer,
	globalToolSchemas,
	hostStateFacts,
	noteToolsChanged,
	setAgentToolLoadingPolicy,
	toolInventoryOf,
	toolsGenerationOf,
	setToolVisibility,
	resyncAgentProjections,
	workspaceConnectionDefinitions,
	withRegisteredWorkspaceWrite,
	workspaceConnectionStatus,
	workspaceMountErrorsView,
	workspaceRestrictErrorView,
	workspaceScopeErrorsView,
	workspaceToolSchemas,
};
