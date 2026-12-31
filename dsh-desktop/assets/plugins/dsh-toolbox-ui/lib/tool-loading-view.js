// Read model shared by the global and workspace settings endpoints. Everything below
// belongs to this read: changing a policy, a registration or a scope needs no cache invalidation.
import { allMcpEntries } from './mcp-registry.js'
import { combinedGlobalEntries, deferTableFor, serverDeferTable, toolSearchDisabled } from './tool-search-config.js'
import { uniqueOwner } from './tool-search-runtime.js'
import { groupStatesOf, protectedToolNames, runtimeSearchToolName } from './tool-loading-policy.js'
import { TOOL_LOADING_CONFIG_KEY } from './tool-search-settings.js'
import { toolboxToolIdentity } from './toolbox-tool-identity.js'
import { COMPACTOR_SERVICE } from './rpc-contract.js'
import { toolSearchRestrictionDiagnosticsFor } from './workspace-runtime.js'

export function readToolSearchDiagnostics(ctx, runtime, selected) {
  if (selected === undefined || selected === null || typeof runtime?.loadStateFor !== 'function') return null
  try {
    return {
      load: runtime.loadStateFor(selected) ?? null,
      workspace: toolSearchRestrictionDiagnosticsFor(ctx, selected),
    }
  } catch (error) {
    ctx?.logger?.warn?.(`dsh-toolbox-ui: ToolSearch 加载状态读取失败：${error?.message ?? error}`)
    return null
  }
}

export function readToolLoadingView(gateway, { wsPath, projectPolicy } = {}) {
  const { ctx, globalToolLoading: global } = gateway
  const entries = allMcpEntries(ctx)
  const available = gateway.collectAvailableTools({ entries, wsPath, metadataOnly: true })
  const agent = wsPath === undefined ? undefined : { session: { header: { cwd: wsPath } } }
  const globalEntries = combinedGlobalEntries(ctx, entries)
  const table = serverDeferTable(ctx, agent, globalEntries)
  // Global group headings describe profile defaults only. Effective rows also include
  // project connections, just as the runtime does when no project is selected.
  const groupDefaults = agent === undefined ? deferTableFor({ globalEntries }) : table
  const serverNames = new Set(table.keys())
  const owners = new Map(available.map(({ name }) => [name, uniqueOwner(name, serverNames)]))
  const policy = projectPolicy ?? { ...global, groups: { ...global.groups }, tools: { ...global.tools } }
  const options = {
    policy: global, projectPolicy, serverNames, ownerOf: (name) => owners.get(name),
    legacyDeferServers: [], legacyResidentServers: [],
  }
  for (const [name, value] of table) {
    if (value === true) options.legacyDeferServers.push(name)
    else if (value === false) options.legacyResidentServers.push(name)
  }

  // Each tool reads only its own name in the override table. Removing all overrides
  // of this layer in one batch is equivalent to removing just this key for each row.
  const effective = gateway.loadingPolicy(agent, available, options).entries
  const inherited = Object.keys(policy.tools).length === 0 ? effective : gateway.loadingPolicy(agent, available, {
    ...options, [agent === undefined ? 'policy' : 'projectPolicy']: { ...policy, tools: {} },
  }).entries
  const runtimeSearchName = runtimeSearchToolName(gateway.toolSearchRuntime)
  const protectedNames = protectedToolNames(runtimeSearchName)
  const compactor = typeof ctx.get === 'function' ? ctx.get(COMPACTOR_SERVICE) : undefined
  const ownsCompactorTool = typeof compactor?.ownsTool === 'function'
    ? (name) => compactor.ownsTool(name) === true
    : null
  const tools = []
  for (const { name, description } of available) {
    const owner = owners.get(name)
    if (agent === undefined && name.startsWith('mcp__') && owner === null) continue
    const actual = effective.get(name)
    const parent = inherited.get(name)
    const identity = toolboxToolIdentity(name, { runtimeSearchName, ownsCompactorTool })
    tools.push({
      name, owner, kind: owner === null ? 'builtin' : 'mcp', description: description ?? '',
      ...(identity === null ? {} : { source: 'toolbox', displayName: identity.label }),
      protected: protectedNames.includes(name), policy: actual.policy, reason: actual.reason,
      inheritedPolicy: parent.policy, inheritedReason: parent.reason,
    })
  }
  const groups = groupStatesOf({
    owners: tools.map((tool) => tool.owner).filter((owner) => owner !== null),
    ownPolicy: policy, inheritedPolicy: global, inheritedProjectPolicy: projectPolicy,
    legacyOf: (name) => groupDefaults.get(name),
  })
  return {
    ...(wsPath === undefined ? {} : { wsPath }), policy, tools, groups,
    customGroups: gateway.customGroups, customGroupsDiagnostics: gateway.customGroupsDiagnostics ?? [],
    masterSwitch: toolSearchDisabled() ? 'off' : 'on', configKey: TOOL_LOADING_CONFIG_KEY,
  }
}
