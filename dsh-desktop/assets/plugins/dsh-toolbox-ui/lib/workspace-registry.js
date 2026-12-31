// Note: Registry lookup and canonical-path ownership is deliberate — see .agents/notes/implemented/2026-12-12-workspace-registry-boundary.md
import { realpathSync } from "node:fs";
import { isAbsolute } from "node:path";

function registryError(code, message, cause) {
	const error = new Error(`mcp-manager: ${message}`, { cause });
	error.code = code;
	return error;
}

export function canonicalWorkspacePath(path) {
	if (typeof path !== "string" || path.trim() === "") throw new Error("缺少 workspace 路径");
	if (!isAbsolute(path)) throw new Error(`workspace 路径必须是绝对路径：${path}`);
	try { return realpathSync(path); } catch { return path; }
}

function workspaceNotRegisteredError(path) {
	const error = new Error(`目标工作区不在已注册的工作区列表里（project skill target is not a registered workspace）：${path}；请先在 DSH 中打开它一次`);
	error.code = "WORKSPACE_NOT_REGISTERED";
	error.path = path;
	return error;
}

function recordField(record, key, index) {
	try { return record[key]; }
	catch (cause) {
		throw registryError(
			"WORKSPACE_REGISTRY_INVALID",
			`workspaceRegistry.list() 第 ${index + 1} 条记录的 ${key} 不可读取`,
			cause,
		);
	}
}

function recordHas(record, key, index) {
	try { return key in record; }
	catch (cause) {
		throw registryError(
			"WORKSPACE_REGISTRY_INVALID",
			`workspaceRegistry.list() 第 ${index + 1} 条记录的 ${key} 形状不可判定`,
			cause,
		);
	}
}

function environmentProjection(registry, index) {
	let environments;
	try { environments = registry.environments; }
	catch (cause) {
		throw registryError(
			"WORKSPACE_ENVIRONMENT_PROJECTION_UNAVAILABLE",
			`workspaceRegistry.environments 不可读取，无法解析第 ${index + 1} 条工作区的默认环境`,
			cause,
		);
	}
	let mainDirectory;
	try { mainDirectory = environments?.mainDirectory; }
	catch (cause) {
		throw registryError(
			"WORKSPACE_ENVIRONMENT_PROJECTION_UNAVAILABLE",
			`workspaceRegistry.environments.mainDirectory 不可读取，无法解析第 ${index + 1} 条工作区的默认环境`,
			cause,
		);
	}
	if (typeof mainDirectory !== "function") {
		throw registryError(
			"WORKSPACE_ENVIRONMENT_PROJECTION_UNAVAILABLE",
			`workspaceRegistry 未提供 environments.mainDirectory()，无法解析第 ${index + 1} 条工作区的默认环境`,
			new TypeError("workspaceRegistry.environments.mainDirectory must be a function"),
		);
	}
	return (environmentId) => {
		let path;
		try { path = mainDirectory.call(environments, environmentId); }
		catch (cause) {
			throw registryError(
				"WORKSPACE_ENVIRONMENT_UNRESOLVED",
				`workspaceRegistry.list() 第 ${index + 1} 条工作区的默认环境 ${environmentId} 无法解析为主目录`,
				cause,
			);
		}
		return path;
	};
}

/** Read and validate the Host registry once for both strict authorization and loose navigation views. */
export function readWorkspaceRegistry(ctx) {
	let get;
	try { get = ctx?.get; }
	catch (cause) { throw registryError("WORKSPACE_REGISTRY_LOOKUP_FAILED", "获取 workspaceRegistry 服务失败，无法确认目标工作区", cause); }
	if (typeof get !== "function") {
		throw registryError(
			"WORKSPACE_REGISTRY_MISSING",
			"宿主没有提供 workspaceRegistry 服务，无法确认目标工作区",
			new TypeError("Host Context does not provide get(name)"),
		);
	}

	let registry;
	try { registry = get.call(ctx, "workspaceRegistry"); }
	catch (cause) { throw registryError("WORKSPACE_REGISTRY_LOOKUP_FAILED", "获取 workspaceRegistry 服务失败，无法确认目标工作区", cause); }
	if (registry == null) {
		throw registryError(
			"WORKSPACE_REGISTRY_MISSING",
			"宿主没有提供 workspaceRegistry 服务，无法确认目标工作区",
			new Error("workspaceRegistry service is not registered"),
		);
	}

	let list;
	try { list = registry.list; }
	catch (cause) { throw registryError("WORKSPACE_REGISTRY_INVALID", "workspaceRegistry.list 不可读取", cause); }
	if (typeof list !== "function") {
		throw registryError(
			"WORKSPACE_REGISTRY_INVALID",
			"workspaceRegistry 未提供 list() 方法",
			new TypeError("workspaceRegistry.list must be a function"),
		);
	}

	let records;
	try { records = list.call(registry); }
	catch (cause) { throw registryError("WORKSPACE_REGISTRY_READ_FAILED", "读取 workspaceRegistry.list() 失败，无法确认目标工作区", cause); }
	if (!Array.isArray(records)) {
		throw registryError(
			"WORKSPACE_REGISTRY_INVALID",
			"workspaceRegistry.list() 返回了无效数据，无法确认目标工作区",
			new TypeError("workspaceRegistry.list() must return an array"),
		);
	}

	const projected = records.map((record, index) => {
		if (record === null || typeof record !== "object") {
			throw registryError(
				"WORKSPACE_REGISTRY_INVALID",
				`workspaceRegistry.list() 第 ${index + 1} 条记录无效，无法确认目标工作区`,
				new TypeError("workspace registry record must be an object"),
			);
		}
		const usesEnvironment = recordHas(record, "defaultEnvironmentId", index);
		let pathSource;
		if (usesEnvironment) {
			const environmentId = recordField(record, "defaultEnvironmentId", index);
			if (typeof environmentId !== "string" || environmentId.trim() === "") {
				throw registryError(
					"WORKSPACE_REGISTRY_INVALID",
					`workspaceRegistry.list() 第 ${index + 1} 条记录没有有效的 defaultEnvironmentId`,
					new TypeError("workspace defaultEnvironmentId must be a non-empty string"),
				);
			}
			pathSource = environmentProjection(registry, index)(environmentId);
		} else {
			pathSource = recordField(record, "path", index);
		}
		let path;
		try { path = canonicalWorkspacePath(pathSource); }
		catch (cause) {
			throw registryError(
				"WORKSPACE_REGISTRY_INVALID",
				`workspaceRegistry.list() 第 ${index + 1} 条记录没有有效的绝对路径`,
				cause,
			);
		}
		const rawId = recordField(record, "id", index);
		const rawTitle = recordField(record, "title", index);
		const id = typeof rawId === "string" && rawId !== "" ? rawId : "";
		const title = typeof rawTitle === "string" ? rawTitle : "";
		return {
			id,
			title,
			path,
			key: id !== "" ? `workspace:${id}` : `workspace-path:${path}#${index}`,
			sourceShape: usesEnvironment ? "environment" : "path",
		};
	});
	const counts = new Map();
	for (const record of projected) counts.set(record.path, (counts.get(record.path) ?? 0) + 1);
	const normalized = projected.map((record) => Object.freeze({
		...record,
		sharedConfig: counts.get(record.path) > 1,
	}));
	return {
		records: normalized,
		paths: [...new Set(normalized.map((record) => record.path))],
	};
}

export function registeredWorkspacePaths(ctx) {
	return readWorkspaceRegistry(ctx).paths;
}

export function assertRegisteredWorkspace(ctx, wsPath) {
	const canonical = canonicalWorkspacePath(wsPath);
	if (!readWorkspaceRegistry(ctx).paths.includes(canonical)) throw workspaceNotRegisteredError(canonical);
	return canonical;
}

/**
 * Normalize and authorize an explicit project selection against one registry snapshot.
 * Empty selections deliberately short-circuit without reading the registry.
 */
export function selectRegisteredWorkspacePaths(ctx, requested, snapshot = null) {
	const raw = Array.isArray(requested) ? requested.map(String).filter((path) => path !== "") : [];
	if (!raw.length) return { paths: [], snapshot: null };
	const current = snapshot ?? readWorkspaceRegistry(ctx);
	const known = new Set(current.paths);
	const paths = [...new Set(raw.map(canonicalWorkspacePath))];
	for (const path of paths) {
		if (!known.has(path)) throw workspaceNotRegisteredError(path);
	}
	return { paths, snapshot: current };
}
