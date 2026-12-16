// 项目共享连接 → `McpClientHost`（0.3 的官方挂载入口）。
//
// 为什么不再直接 `ctx.plugin(mcp-client)`：
//   · 官方 Host 把"校验 → 挂载 → 授权"收在一处，并返回**结构化状态句柄**
//     （`current()/closure()/onChange()`），比"读 fiber 状态 + 猜日志"精确；
//   · Host 的服务名是固定的 `mcpClientHost`，所以每个连接作用域必须用
//     `ctx.isolate('mcpClientHost', label)` 隔开——只换 scope 不隔离标签会撞名
//     （W0 E3 实测：`a new scope alone must not isolate the fixed mcpClientHost service name`）；
//   · 关闭结果带 `closeConfirmed`，能区分"关了"与"以为关了"。
//
// 作用域仍是唯一的工具隔离单位：Host 在隔离上下文里挂载，工具按该上下文的 scope key
// 注册，因此 (wsPath, serverName) 之间同名互不可见。
//
// **代次边界**：`McpClientHost` 只在 DSH 0.3 存在（0.2 的 `dsh-mcp-client` 根本没有这个导出，
// 静态 `import` 会让 0.2 在链接期 `SyntaxError` 起不来）。所以这个模块**不**静态导入它：
// 类由代次适配实现经宿主 loader 取到后**注入**（`HostClass`）。0.2 的连接走
// `mcp-connection-fiber.js` 的公开生命周期实现，产出同样的 `current()/dispose()` 归一化句柄。

/** 每个连接标签独立；label 只是隔离命名空间的身份，不参与工具归属。 */
const isolationLabel = (serverName, wsPath) => Symbol(`dsh-toolbox-ui:mcp:${wsPath}\u0000${serverName}`);

/**
 * 在给定连接上下文上挂一个官方 Host 实例。
 *
 * @param {object} options
 * @param {object} options.connectionCtx 已准备好的连接作用域上下文
 * @param {object} options.clientConfig 已求值的 mcp-client 配置
 * @param {string} options.serverName 服务器名（用于隔离标签与诊断）
 * @param {string} options.wsPath 项目路径（用于隔离标签）
 * @param {typeof McpClientHost} options.HostClass 代次适配实现注入的 0.3 Host 类（经宿主 loader 解析）
 * @returns {{ host: object, instance: object, ready: Promise<object>, dispose: () => Promise<object|undefined>, isolation: symbol }}
 */
export function createHostedConnection({ connectionCtx, clientConfig, serverName, wsPath, HostClass }) {
	if (typeof HostClass !== "function") throw new Error("createHostedConnection: McpClientHost is unavailable in this host (0.2 must use the fiber lifecycle implementation)");
	// 身份一致性：连接上下文必须真的是"宿主那份 tools/mcp-client 认的作用域"。
	// 这一条由调用方（workspace-runtime.prepareConnectionContext）保证；这里只做 Host 自检。
	if (typeof connectionCtx?.isolate !== "function") throw new Error("createHostedConnection: connection context has no ctx.isolate()");
	const isolation = isolationLabel(serverName, wsPath);
	const isolated = connectionCtx.isolate("mcpClientHost", isolation);
	const host = new HostClass(isolated);
	if (typeof host.validate !== "function" || typeof host.mount !== "function") throw new Error("createHostedConnection: the mounted host does not expose validate()/mount()");
	const resolved = host.validate(clientConfig, ["servers", serverName]);
	const instance = host.mount(resolved);
	return {
		host,
		instance,
		ready: instance.ready,
		dispose: () => instance.dispose(),
		isolation,
	};
}

/**
 * 官方状态 → 面板既有的 fiber 状态代号（0 waiting / 1 loading / 2 connected / 3 failed / 4 stopped）。
 *
 * 为什么要这一层：行的 phase 词表（`mcp-rows` 的 PHASE_TEXT + `deriveMcpPhase`）与客户端已经按
 * 这套代号工作。迁移到官方 Host 后**真相源变成状态句柄**，但对外仍要给同一个代号——只在这里
 * 换算一次，别处不再各自猜测。
 *
 * @param {string|undefined} state `McpConnectionStatus.state`
 * @returns {number|undefined} 无状态时为 undefined（面板显示 stopped，而不是伪造 connecting）
 */
export function phaseCodeOf(state) {
	switch (state) {
		case 'connected': return 2;
		case 'connecting':
		case 'reconnecting':
		case 'waiting-credentials':
		case 'waiting-authorization': return 1;
		case 'failed': return 3;
		case 'closed': return 4;
		default: return undefined;
	}
}

/**
 * 官方状态句柄 → 面板的 phase/连接态词表。
 *
 * 只在这里映射一次：`workspaceConnectionStatus` 与行投影都读它，避免两处各写一套。
 * 与 mcp-rows 的 `deriveMcpPhase` 同源取值（connected/loading/waiting/failed/stopped）。
 *
 * @param {{current: () => object}|undefined} handle
 * @returns {{state: string, connected: boolean, phase: string, lastError: string|null, toolCount: number|undefined, attempt: number|undefined, reason: string|undefined}}
 */
export function connectionStatusOf(handle) {
	if (typeof handle?.current !== "function") return { state: "unknown", connected: false, phase: "unknown", lastError: null, toolCount: undefined, attempt: undefined };
	let status;
	try {
		status = handle.current();
	} catch (error) {
		return { state: "unknown", connected: false, phase: "unknown", lastError: String(error?.message ?? error), toolCount: undefined, attempt: undefined };
	}
	const state = String(status?.state ?? "unknown");
	const phase = state === "connected" ? "connected"
		: state === "connecting" || state === "reconnecting" ? "loading"
			: state === "waiting-credentials" || state === "waiting-authorization" ? "waiting"
				: state === "failed" ? "failed"
					: state === "closed" ? "stopped" : "unknown";
	const lastError = typeof status?.lastError === "string" ? status.lastError : null;
	return {
		state,
		connected: state === "connected",
		phase,
		lastError,
		reason: typeof status?.reason === "string" ? status.reason : undefined,
		toolCount: typeof status?.toolCount === "number" ? status.toolCount : undefined,
		attempt: typeof status?.attempt === "number" ? status.attempt : undefined,
	};
}

