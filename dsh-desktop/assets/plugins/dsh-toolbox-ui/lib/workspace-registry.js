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

	const paths = records.map((record, index) => {
		if (record === null || typeof record !== "object") {
			throw registryError(
				"WORKSPACE_REGISTRY_INVALID",
				`workspaceRegistry.list() 第 ${index + 1} 条记录无效，无法确认目标工作区`,
				new TypeError("workspace registry record must be an object"),
			);
		}
		try { return canonicalWorkspacePath(record.path); }
		catch (cause) {
			throw registryError(
				"WORKSPACE_REGISTRY_INVALID",
				`workspaceRegistry.list() 第 ${index + 1} 条记录没有有效的绝对路径`,
				cause,
			);
		}
	});
	return { records, paths };
}

export function registeredWorkspacePaths(ctx) {
	return readWorkspaceRegistry(ctx).paths;
}
