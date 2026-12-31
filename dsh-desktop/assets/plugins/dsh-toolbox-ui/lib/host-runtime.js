import { interpolate } from '@deepseek-ai/cordis-plugin-loader'
import { resolveDshHome, resolveAgentsHome } from '@deepseek-ai/dsh-home-paths'
import { selectRegisteredWorkspacePaths } from './workspace-registry.js'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 从别的 loader 条目里读配置，**只解析调用方真正会读的叶子值**。
 *
 * 为什么不是"把这个条目的 config 求值一次"：根 include 条目的 config 是
 * `{ path, patches }`，`patches` 里装着整棵组合补丁树，每行的 `!!js` 只在自己那个
 * fiber 的作用域里成立（`ctx.webStartup.host`、`ctx.get('profileContext')` 之类）。
 * 用 include 的作用域去求值整棵树，等于替别的行执行它们的表达式：撞上没有声明的服务
 * 注入时整条调用链一起失败（MCP 列表因此读不出来）。叶子粒度的求值让"只读 path"
 * 真的只读 path。
 *
 * 作用域取条目自己的 fiber ctx —— 它才带着该条目声明过的注入；退回调用方 ctx 只用于
 * 没有 fiber 的替身夹具。
 */
function resolveConfigLeaf(entry, ctx, key) {
  const config = entry.fiber?.config ?? entry.options?.config ?? {}
  if (!Object.hasOwn(config, key)) return undefined
  const scope = entry.fiber?.ctx ?? entry.ctx ?? ctx
  try {
    // 该叶子内部仍可能是数组/对象（例如 customSkillDirs 的每一项都是表达式），
    // 所以在叶子这一层递归求值，而不是只认顶层 `{ __jsExpr }`。
    return interpolate(scope, config[key])
  } catch (error) {
    const id = entry.id ?? entry.options?.id ?? '<unknown>'
    throw new Error(`toolbox: cannot resolve "${key}" of loader entry ${id}: ${error?.message ?? error}`, { cause: error })
  }
}

/** 技能 provider 真正被本插件消费的配置键；其余字段与插件无关，求值它们只会引入无关失败面。 */
const SKILL_PROVIDER_KEYS = ['dshHome', 'agentsHome', 'customSkillDirs', 'bundledSkillDir', 'includeDefaultRoots']

export function loaderOf(ctx) {
  try {
    if (ctx?.loader !== undefined && ctx?.loader !== null) return ctx.loader
  } catch {
    // Cordis ctx without `inject: ['loader']` throws on property access; fall back to ctx.get().
  }
  if (typeof ctx?.get === 'function') {
    const value = ctx.get('loader')
    if (value !== undefined && value !== null) return value
  }
  return undefined
}

export function skillProviderConfigs(ctx) {
  const entries = [...(loaderOf(ctx)?.entries?.() ?? [])].filter(entry =>
    (entry.options?.name === '@deepseek-ai/dsh-skill-filesystem' || entry.moduleNamespace?.name === 'skill-filesystem')
    && !(typeof entry.disabled === 'boolean' ? entry.disabled : entry.options.disabled === true))
  if (!entries.length) return [{}]
  return entries.map(entry => {
    const config = {}
    for (const key of SKILL_PROVIDER_KEYS) {
      const value = resolveConfigLeaf(entry, ctx, key)
      if (value !== undefined) config[key] = value
    }
    return config
  })
}

export function skillHomeRoots(config, env = process.env) {
  return { dshHome: resolveDshHome(config.dshHome, env), agentsHome: resolveAgentsHome(config.agentsHome, env) }
}

export function registeredSkillWorkspaces(ctx, requested, registrySnapshot) {
  if (!requested.length) return []
  return selectRegisteredWorkspacePaths(ctx, requested, registrySnapshot ?? null).paths
}

export function profilePatchPath(ctx) {
  // Entry.options.id is local to each Include tree; only the fully qualified
  // root id identifies the Host-owned configuration include.
  const loader = loaderOf(ctx)
  if (!loader || typeof loader.entries !== 'function') throw new Error('toolbox: loader service is unavailable')
  const includes = [...loader.entries()].filter(entry => entry.id === 'include' && entry.options?.name === 'cordis:include')
  if (includes.length !== 1) throw new Error('toolbox: exactly one Host root include is required')
  const path = resolveConfigLeaf(includes[0], ctx, 'path')
  if (typeof path !== 'string' || path === '') throw new Error('toolbox: root include config.path is missing')
  const filename = path.startsWith('file:') ? fileURLToPath(path) : path
  if (!isAbsolute(filename)) throw new Error('toolbox: root include path must be absolute')
  return join(dirname(filename), 'cordis.patch.yml')
}
