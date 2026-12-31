export const RECALL_TOOL_NAME = 'output_recall'
export const DEFAULT_TOOL_SEARCH_NAME = 'tool_search'

/**
 * 本插件动态注册的非 MCP 工具。宿主没有通用来源接口，因此这里只声明插件真正拥有
 * 的工具；其他来源仍需留在“其他插件与未识别”，不能按名字猜成宿主内置。
 */
export function toolboxToolIdentity(name, { runtimeSearchName = null, ownsCompactorTool = null } = {}) {
  if (name === RECALL_TOOL_NAME && typeof ownsCompactorTool === 'function' && ownsCompactorTool(name)) {
    return { label: '回读原文' }
  }
  if (typeof runtimeSearchName === 'string' && runtimeSearchName !== '' && name === runtimeSearchName) {
    return { label: '工具发现' }
  }
  return null
}
