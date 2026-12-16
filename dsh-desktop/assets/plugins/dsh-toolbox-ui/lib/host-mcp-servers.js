// 宿主管辖的 MCP 服务器：**只读**来源。
//
// 0.3 起 DSH 自带 `ctx.mcpManager`（`@deepseek-ai/dsh-mcp-manager`）：它把配置里的 `servers`
// 与插件 `register()` 注册的条目统一挂载，并向管理面提供 `list()`、`restart()`、`probe()` 和
// `mcp-manager/status` 事件。本插件自己的连接（全局 loader 条目 + 项目连接）仍由本插件管理；
// 这里只把**别人的**那些如实列出来，绝不接管：
//
//   · 不注册、不重启、不改配置、不写 loader 条目——写操作一律拒绝（HOST_MANAGED_READ_ONLY）；
//   · 状态只来自 `list()`（`McpManagedServerStatus`）；工具数按"唯一命名空间归属"数出来，
//     仅用于展示，**不参与归属判定**（归属仍按定义身份，见 tool-catalog）；
//   · 与自有连接同名时自有行优先（自有行可写），并在自有行上标 `hostShadowed`，
//     让用户知道"还有一个宿主管辖的同名服务器"，而不是静默藏掉一条。
//
// 这一层**不产出给人看的文案**：错误原因只带结构化 code + 宿主原始 detail，
// 中/英/俄三语文案由客户端词典按 code 映射（B5）。
import { toolCatalogFor } from "./tool-catalog.js";

/**
 * 工具名 → 服务器名的**唯一**归属（与 tool-search-runtime.uniqueOwner、mcp-registry 同一条规则）：
 * 前缀命中且只有一个候选。serverName 含 `__` 时裸前缀会误伤（mcp__a__b__x 同时像 a 与 a__b）。
 */
export function uniqueServerOf(name, serverNames) {
	let owner;
	for (const serverName of serverNames) {
		if (!name.startsWith(`mcp__${serverName}__`)) continue;
		if (owner !== undefined) return undefined;
		owner = serverName;
	}
	return owner;
}

/**
 * 宿主的 `McpConnectionStatus` / `McpManagedServerStatus` → 面板的 phase + status。
 *
 * 两套词表刻意分开：`phase` 是"连接机在干什么"（与自有行的 fiber 状态同义），`status` 是
 * "用户该看到什么"。映射只在这里做一次——与 mcp-rows 的 deriveMcpPhase 保持同一套取值。
 */
const HOST_STATES = {
	connected: { phase: "connected", status: "connected" },
	connecting: { phase: "loading", status: "loading" },
	reconnecting: { phase: "loading", status: "loading" },
	"waiting-credentials": { phase: "waiting", status: "loading" },
	"waiting-authorization": { phase: "waiting", status: "loading" },
	failed: { phase: "failed", status: "failed" },
	closed: { phase: "stopped", status: "stopped" },
	disabled: { phase: "stopped", status: "disabled" },
};

/**
 * 宿主的 `lastError` 原文 + 失败原因码（**不在这里写中文默认文案**）。
 *
 * `lastErrorCode` 只从稳定的状态/reason 推导，客户端按 code 查词典；`lastError` 永远只保留
 * 宿主原始字符串或 null——两者拼起来才是完整诊断（有原文时展示原文，没有时展示词条默认理由）。
 * 已知 reason 里只有 `status.reason` 是宿主的稳定枚举；未知 reason 保留原始日志。
 */
function lastErrorOf(status) {
	if (status?.state === "disabled" || status?.state === "connected") return { code: null, detail: null };
	const raw = typeof status?.lastError === "string" && status.lastError !== "" ? status.lastError : null;
	if (status?.state === "failed") {
		if (status.reason === "gave-up") return { code: "HOST_RECONNECT_GAVE_UP", detail: raw };
		if (status.reason === "reconnect-disabled") return { code: "HOST_RECONNECT_DISABLED", detail: raw };
		if (status.reason === "unclosed-generation") return { code: "HOST_UNCLOSED_GENERATION", detail: raw };
		if (status.reason === "load") return { code: "HOST_LOAD_FAILED", detail: raw };
		if (status.reason === "cleanup") return { code: "HOST_CLEANUP_FAILED", detail: raw };
		return { code: null, detail: raw };
	}
	if (status?.state === "waiting-credentials") return { code: "HOST_MCP_CREDENTIALS_MISSING", detail: raw };
	return { code: null, detail: raw };
}

/**
 * 读一次宿主的服务器清单。宿主没有 `mcpManager`（精简组合、旧宿主）时返回
 * `absent:true` 而不是抛错：面板多一栏"宿主管辖"是增益，不是启动前置条件。
 *
 * 三种失败/缺席状态必须分得清：
 *   · `absent:true`：根本没有 `mcpManager` 服务（正常的老宿主/精简组合），不是错误；
 *   · `error.code === "HOST_MCP_LIST_FAILED"`：服务在，但 `list()` 抛错（带宿主原始 detail）；
 *   · `error.code === "HOST_MCP_LIST_INVALID"`：服务在，但 `list()` 没返回数组。
 * 后两种都是需要 UI 显式提示的故障，不能静默吞成"没有宿主服务器"。
 *
 * @param {object} ctx cordis 上下文
 * @returns {{available: boolean, absent: boolean, error: {code: string, detail: string|null}|null, rows: object[]}}
 */
export function hostMcpServers(ctx) {
	let manager;
	try {
		manager = typeof ctx?.get === "function" ? ctx.get("mcpManager") : undefined;
	} catch {
		manager = undefined;
	}
	if (manager === undefined || manager === null) {
		try {
			manager = ctx?.mcpManager;
		} catch {
			manager = undefined;
		}
	}
	if (typeof manager?.list !== "function") {
		return { available: false, absent: true, error: null, rows: [] };
	}
	let views;
	try {
		views = manager.list();
	} catch (error) {
		return {
			available: false,
			absent: false,
			error: { code: "HOST_MCP_LIST_FAILED", detail: String(error?.message ?? error) },
			rows: [],
		};
	}
	if (!Array.isArray(views)) {
		return {
			available: false,
			absent: false,
			error: { code: "HOST_MCP_LIST_INVALID", detail: "mcpManager.list() did not return an array" },
			rows: [],
		};
	}

	const named = views.filter((view) => typeof view?.name === "string" && view.name !== "");
	const serverNames = named.map((view) => view.name);
	// 工具计数：按唯一归属分组。目录读不到就是 0 个（状态仍来自宿主自己的 toolCount）。
	const counts = new Map();
	try {
		for (const definition of toolCatalogFor(ctx).definitions(undefined)) {
			const owner = uniqueServerOf(String(definition?.name), serverNames);
			if (owner === undefined) continue;
			counts.set(owner, (counts.get(owner) ?? 0) + 1);
		}
	} catch { /* 目录不可读时退化为宿主上报的 toolCount */ }

	const rows = named.map((view) => {
		const status = view.status ?? {};
		const mapped = HOST_STATES[status.state] ?? { phase: "unknown", status: "unknown" };
		const counted = counts.get(view.name);
		const lastError = lastErrorOf(status);
		return {
			serverName: view.name,
			enabled: status.state !== "disabled",
			managed: false,
			conflict: false,
			transport: "?",
			phase: mapped.phase,
			toolCount: counted ?? (status.state === "connected" && typeof status.toolCount === "number" ? status.toolCount : 0),
			toolCountAmbiguous: false,
			toolRevision: "",
			scope: "global",
			// 面板据此隐藏写操作：这些服务器由宿主（profile / 其它插件 / 设置页）配置。
			origin: "host",
			readOnly: true,
			// 宿主保留的清理残留记录：配置里已移除，但释放未确认。UI 必须显式标示。
			configured: view.configured !== false,
			hostState: status.state,
			hostReason: status.reason ?? null,
			// 宿主的 list() 不给配置值；详情页据此显示"配置在宿主侧"而不是伪造字段。
			configKnown: false,
			status: mapped.status,
			lastErrorCode: lastError.code,
			lastError: lastError.detail,
		};
	});
	return { available: true, absent: false, error: null, rows };
}

/** 宿主管辖的服务器名集合（写操作拒绝用）。 */
export function hostMcpServerNames(ctx) {
	return new Set(hostMcpServers(ctx).rows.map((row) => row.serverName));
}

/**
 * 合并自有行与宿主管辖行（唯一的合并点）。
 *
 * 同名时自有行优先并在它上面标 `hostShadowed`：面板以 `serverName` 作 key，出现两行同名
 * 会让 React 静默重复渲染；而静默藏掉宿主那条又会让用户以为"宿主里没这台"。所以
 * 一行 + 一个标记，两类事实都不丢。
 *
 * `host` 摘要只透传 `{ available, absent, error }`（error 由客户端按 code 词典渲染）。
 *
 * @param {object[]} ownedRows 本插件管理的行
 * @param {{available: boolean, absent?: boolean, error?: {code: string, detail: string|null}|null, rows: object[]}} host
 * @returns {{servers: object[], host: {available: boolean, absent: boolean, error: {code: string, detail: string|null}|null}}}
 */
export function mergeHostRows(ownedRows, host) {
	const hostRows = Array.isArray(host?.rows) ? host.rows : [];
	const ownedNames = new Set(ownedRows.map((row) => row.serverName));
	const servers = ownedRows.map((row) => ({
		...row,
		hostShadowed: hostRows.some((hostRow) => hostRow.serverName === row.serverName),
	}));
	for (const row of hostRows) if (!ownedNames.has(row.serverName)) servers.push({ ...row, hostShadowed: false });
	return {
		servers,
		host: {
			available: host?.available === true,
			absent: host?.absent === true,
			error: host?.error ?? null,
		},
	};
}

/**
 * 写操作前的守卫：**不是我们自己的条目**、但宿主在管辖 ⇒ 拒绝。
 * 同名自有条目存在时允许写自己那条（自有行在 list 里优先，用户点的也是它）。
 */
export function rejectHostManaged(ctx, name, isOwned) {
	if (typeof isOwned === "function" && isOwned(String(name))) return;
	const hostNames = hostMcpServerNames(ctx);
	if (!hostNames.has(String(name))) return;
	const error = new Error(`"${name}" 由宿主的 MCP 管理器管辖，本面板只读：请到 DSH 设置或 profile 里修改它`);
	error.code = "HOST_MANAGED_READ_ONLY";
	throw error;
}
