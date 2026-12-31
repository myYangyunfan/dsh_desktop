// `tools:sdk` 手册（PTC 绑定段）的渲染器：**按宿主代次懒解析**，不静态导入任何代次专有包。
//
// 为什么不能静态导入：0.3 的渲染器在 `@deepseek-ai/dsh-tool-registry-ptc`，而 DSH 0.2 **没有这个包**
// （对应的是 `dsh-tool-executor-ptc`）。静态 `import` 会让同一个插件在 0.2 上模块解析失败、
// 整个入口起不来——这正是"单包双代"必须先修的那类阻断。
//
// 两条纪律：
//   1. 渲染器必须用**宿主那一份**（语言/格式/转义规则与宿主手册一致），经 `ctx.loader.import`
//      解析；loader 缺席的单测里，0.3 形状才退回本包依赖，0.2 形状明确 unsupported（不猜）。
//   2. 裁剪前先自检 `render(全集) === 宿主原文`：不等就不裁（沿用宿主原文）并记诊断。
//      它检测的是"输入/后处理不一致"（别的插件改写了段、我们的定义集不全），不是版本漂移。
//
// 语言差异（0.2 保留旧行为，不静默删）：0.2 同时有 TypeScript 与 Python 渲染器
// （`renderToolsSdk`/`renderToolsSdkPy`、`jsonSchemaToTs`/`jsonSchemaToPy`）；0.3.0-rc.1 只有 TS。
// 所以渲染入口显式收 `language`，由调用方传宿主 PTC 运行时的真实语言，而不是在这里假设 TS。

import { TOOLS_SHAPE, detectToolsShape, ptcRendererModules, toolsServiceOf } from './host-generation.js'
import { SDK_DISCOVERED_PREFIX } from './tool-search-state.js'

export { SDK_DISCOVERED_PREFIX }

/**
 * 建立 SDK 渲染器（异步解析宿主模块，调用方 await `ready` 或读 `status()`）。
 *
 * @param {object} ctx 插件 context（需要 `ctx.loader.import` 与 tools 服务）
 * @param {{shape?: string}} [options] 已判定的 tools 形状；省略则按 ctx 现判（只判一次）
 * @returns {{ready: Promise<void>, render: Function|undefined, typeOf: Function|undefined, status: Function}}
 */
export function createSdkRenderer(ctx, options = {}) {
  const shape = options.shape ?? detectToolsShape(toolsServiceOf(ctx)).shape
  const candidates = ptcRendererModules(shape)
  const state = { module: undefined, shape, source: 'pending', reason: undefined }
  const ready = (async () => {
    if (candidates.length === 0) {
      state.source = 'unsupported-shape'
      state.reason = `unknown host tools shape: ${shape}`
      return
    }
    const loader = ctx?.loader
    const failures = []
    if (typeof loader?.import === 'function') {
      for (const name of candidates) {
        try {
          const module = await loader.import(name)
          // 宿主给了模块就用它——即使里面没有渲染器（那是宿主缺陷，如实报 unsupported，
          // 不拿本包另一份实现顶替：渲染规则必须与宿主手册同源）。
          if (module !== null && typeof module === 'object') {
            state.module = module
            state.source = 'host-loader'
            return
          }
          failures.push(`${name}: empty module`)
        } catch (error) {
          failures.push(`${name}: ${error?.message ?? String(error)}`)
        }
      }
    }
    // 只有 0.3 形状允许退回本包依赖：那正是本包的 devDependency；0.2 的渲染器包不在本包依赖里，
    // 凭 cargo-cult 去 import 只会在运行时变成一次假成功。
    if (shape === TOOLS_SHAPE.REGISTRY) {
      try {
        state.module = await import('@deepseek-ai/dsh-tool-registry-ptc')
        state.source = 'plugin-dependency'
        state.reason = failures.join('; ') || 'host loader did not resolve the PTC registry package'
        return
      } catch (error) {
        failures.push(`plugin dependency: ${error?.message ?? String(error)}`)
      }
    }
    state.source = 'unresolved'
    state.reason = failures.join('; ')
  })()

  const render = (schemas, programFormat, language) => {
    const module = state.module
    const fn = language === 'python' && typeof module?.renderToolsSdkPy === 'function'
      ? module.renderToolsSdkPy
      : module?.renderToolsSdk
    if (typeof fn !== 'function') return undefined
    return programFormat === undefined ? fn(schemas) : fn(schemas, programFormat)
  }
  const typeOf = (schema, language) => {
    const module = state.module
    const fn = language === 'python' && typeof module?.jsonSchemaToPy === 'function'
      ? module.jsonSchemaToPy
      : module?.jsonSchemaToTs
    return typeof fn === 'function' ? fn(schema) : undefined
  }
  return {
    ready,
    render,
    typeOf,
    status: () => ({
      state: typeof state.module?.renderToolsSdk === 'function' ? 'ready' : 'unsupported',
      shape: state.shape,
      source: state.source,
      languages: typeof state.module?.renderToolsSdkPy === 'function' ? ['typescript', 'python'] : ['typescript'],
      ...state.reason === undefined ? {} : { reason: state.reason },
    }),
  }
}

/**
 * 裁剪判定。**纯函数**：同样输入同样输出，不发请求、不做缓存。
 *
 * 顺序即正确性：
 * 1. 没有 schema → 放弃（`no-schemas`）；
 * 2. `render(全集, format?)` 与宿主原文逐字节比，不等 → `premise-mismatch`；
 * 3. 过滤掉 `drop` 里的名字；一个都没少 → `no-drop`；
 * 4. 重渲染子集 → 成功。
 *
 * @param {{hostText: string, schemas: object[]|undefined, drop: Set<string>, render: Function, programFormat?: string, cachedFullText?: string}} options
 * @returns {{ok: true, text: string, dropped: number}
 *         | {ok: false, reason: 'no-schemas'|'premise-mismatch'|'no-drop'|'render-threw'}}
 */
export function trimSdkText({ hostText, schemas, drop, render, programFormat, cachedFullText }) {
  if (!Array.isArray(schemas) || schemas.length === 0) return { ok: false, reason: 'no-schemas' }
  const renderWith = (list) => (programFormat === undefined ? render(list) : render(list, programFormat))
  if (typeof cachedFullText === 'string') {
    if (cachedFullText !== hostText) return { ok: false, reason: 'premise-mismatch' }
  } else {
    let full
    try { full = renderWith(schemas) } catch { return { ok: false, reason: 'render-threw' } }
    if (typeof full !== 'string' || full !== hostText) return { ok: false, reason: 'premise-mismatch' }
  }
  const kept = schemas.filter((entry) => !drop.has(entry?.name))
  if (kept.length === schemas.length) return { ok: false, reason: 'no-drop' }
  let text
  try { text = renderWith(kept) } catch { return { ok: false, reason: 'render-threw' } }
  if (typeof text !== 'string') return { ok: false, reason: 'render-threw' }
  return { ok: true, text, dropped: schemas.length - kept.length }
}

// 0.3 的 section 级 append-only 协议把基础 `tools:sdk` 与单工具增量段分开：
// 基础段只含非受管绑定（字节锁定），每个已发现受管工具单独成段。
// Note: Section-level append-only contract and per-tool SDK deltas — .agents/notes/implemented/2026-12-15-toolsearch-append-only-sections.md

const compareCodeUnits = (left, right) => (left < right ? -1 : left > right ? 1 : 0)

/** Map / Set / 数组统一成字符串名字列表。 */
function namesOf(value) {
  if (value instanceof Map) return [...value.keys()].filter((name) => typeof name === 'string')
  if (value instanceof Set) return [...value].filter((name) => typeof name === 'string')
  if (Array.isArray(value)) return value.filter((name) => typeof name === 'string')
  if (value !== null && typeof value === 'object' && typeof value[Symbol.iterator] === 'function') {
    return [...value].filter((name) => typeof name === 'string')
  }
  return []
}

/** Map / Set / 数组 / 可迭代名字集合的成员判断。 */
function hasName(value, name) {
  if (value instanceof Map || value instanceof Set) return value.has(name)
  return namesOf(value).includes(name)
}

/**
 * 单工具 SDK 段撤回时的 replacement 话术（唯一真相源）。
 *
 * 只依据当前快照的确定事实分流，绝不把已并回基础段或已消失的绑定说成"再调搜索入口"。
 *
 * @param {{name: string, reason: 'evicted'|'merged-to-base'|'removed'|'non-ptc', toolName?: string}} options
 * @returns {string}
 */
export function discoveredSdkWithdrawalNotice({ name, reason, toolName } = {}) {
  const tool = typeof toolName === 'string' && toolName !== '' ? toolName : 'tool_search'
  const quoted = JSON.stringify(name)
  switch (reason) {
    case 'evicted':
      return `The deferred SDK binding for ${quoted} is no longer loaded; call ${tool} to load it again before calling it.`
    case 'merged-to-base':
      return `The SDK binding for ${quoted} is now included in the base tools:sdk section; call it directly.`
    case 'removed':
      return `The deferred SDK binding for ${quoted} is no longer available in this session.`
    case 'non-ptc':
      return `The deferred PTC SDK binding for ${quoted} no longer applies outside PTC mode.`
    default:
      throw new Error(`unknown SDK withdrawal reason: ${String(reason)}`)
  }
}

/**
 * 撤回原因判定：其余函数共用这一条规则。
 * @param {string} name
 * @param {{mode?: string, requireDiscovery?: boolean, splitActive?: boolean, managed?: unknown, availableNames?: unknown}} context
 * @returns {'evicted'|'merged-to-base'|'removed'|'non-ptc'}
 */
function withdrawalReasonFor(name, context) {
  if (context?.mode !== 'ptc') return 'non-ptc'
  if (!hasName(context.availableNames, name)) return 'removed'
  if (context.requireDiscovery === true && context.splitActive === true && hasName(context.managed, name)) {
    return 'evicted'
  }
  return 'merged-to-base'
}

/**
 * 统一差集防漏撤：对会话已提交、仍 active 但当前 sections 里没有的
 * `tools:sdk:discovered:*` 段补发空文本撤回。
 *
 * 无命中或差集为空时返回原数组引用（零分配，保持呈现层的引用相等不变量）。
 *
 * @param {object[]} sections
 * @param {Iterable<string>} activeSections
 * @param {{mode?: string, requireDiscovery?: boolean, splitActive?: boolean, managed?: unknown, availableNames?: unknown, toolName?: string, sdkOrder?: number}} context
 * @returns {object[]}
 */
export function withdrawStaleDiscoveredSdkSections(sections, activeSections, context) {
  const activeDiscovered = []
  for (const name of namesOf(activeSections)) {
    if (name.startsWith(SDK_DISCOVERED_PREFIX)) activeDiscovered.push(name)
  }
  if (activeDiscovered.length === 0) return sections
  const list = Array.isArray(sections) ? sections : []
  const presentNames = new Set()
  for (const section of list) {
    if (typeof section?.name === 'string') presentNames.add(section.name)
  }
  const stale = [...new Set(activeDiscovered)]
    .filter((name) => !presentNames.has(name))
    .sort(compareCodeUnits)
  if (stale.length === 0) return sections
  let order = 5001
  if (Number.isFinite(context?.sdkOrder)) {
    order = context.sdkOrder + 1
  } else {
    const sdkSection = list.find((section) => section?.name === 'tools:sdk')
    if (Number.isFinite(sdkSection?.order)) order = sdkSection.order + 1
  }
  const withdrawals = []
  for (const activeName of stale) {
    const name = activeName.slice(SDK_DISCOVERED_PREFIX.length)
    withdrawals.push({
      name: activeName,
      order,
      text: '',
      interpolate: false,
      replacement: discoveredSdkWithdrawalNotice({
        name,
        reason: withdrawalReasonFor(name, context),
        toolName: context?.toolName,
      }),
    })
  }
  return [...list, ...withdrawals]
}

function extractLegacyToolFragment(lines) {
  const argsStart = lines.indexOf('interface ToolArgsMap {')
  const outputStart = lines.indexOf('interface ToolOutputMap {')
  if (argsStart < 0 || outputStart < 0) return undefined
  const argsEnd = lines.indexOf('}', argsStart + 1)
  const outputEnd = lines.indexOf('}', outputStart + 1)
  if (argsEnd < 0 || outputEnd < 0) return undefined
  if (argsEnd <= argsStart + 1 || outputEnd <= outputStart + 1) return undefined
  if (outputStart !== argsEnd + 2 || lines[argsEnd + 1] !== '') return undefined
  if (lines[outputEnd + 1] !== '' || lines[outputEnd + 2] !== 'type ToolName = keyof ToolOutputMap') return undefined
  const argsBlock = lines.slice(argsStart, argsEnd + 1).join('\n')
  const outputBlock = lines.slice(outputStart, outputEnd + 1).join('\n')
  return { kind: 'declaration-maps', text: `${argsBlock}\n\n${outputBlock}` }
}

const SDK_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/
const SECTION_HEADING_PREFIX = 'Available `run_code` tool `'

function headingForTool(name) {
  const display = String(name).replace(/\s+/g, ' ').trim().replaceAll('`', '\\`')
  return `${SECTION_HEADING_PREFIX}${display}\`:`
}

function bindingPrefixForTool(name) {
  return SDK_IDENTIFIER.test(name)
    ? `tools.${name}: `
    : `tools[${JSON.stringify(name)}]: `
}

function sectionPrefixForTool(schema) {
  const heading = headingForTool(schema.name)
  const description = String(schema.description ?? '').replace(/\s+/g, ' ').trim().replace(/^(?:#|```)/, '\\$&')
  return description.length > 0 ? `${heading}\n\n${description}` : heading
}

function compareToolNames(left, right) {
  return left < right ? -1 : left > right ? 1 : 0
}

function sectionedSdkParts(hostText) {
  if (typeof hostText !== 'string' || hostText === '') return undefined
  const lines = hostText.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n')
  const starts = []
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].startsWith(SECTION_HEADING_PREFIX) && lines[index].endsWith(':')) starts.push(index)
  }
  if (starts.length === 0) return { preamble: lines.join('\n'), blocks: [] }
  if (starts[0] !== 0 && (starts[0] < 2 || lines[starts[0] - 1] !== '')) return undefined
  const blocks = []
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index]
    const next = starts[index + 1]
    if (next !== undefined && (next < 2 || lines[next - 1] !== '')) return undefined
    const blockLines = lines.slice(start, next === undefined ? lines.length : next - 1)
    const fence = blockLines.indexOf('```ts')
    if (fence < 2 || blockLines.at(-1) !== '```') return undefined
    if (blockLines.filter((line) => line === '```ts').length !== 1) return undefined
    if (blockLines.filter((line) => line === '```').length !== 1) return undefined
    const code = blockLines.slice(fence + 1, -1).join('\n')
    if (!code.startsWith('tools.') && !code.startsWith('tools[')) return undefined
    blocks.push({
      heading: blockLines[0],
      prefix: blockLines.slice(0, fence).join('\n'),
      text: blockLines.join('\n'),
      code,
    })
  }
  return {
    preamble: starts[0] === 0 ? '' : lines.slice(0, starts[0] - 1).join('\n'),
    blocks,
  }
}

/**
 * 从 0.4 的权威 `tools:sdk` 原文拆出公共前言、逐工具 section 与签名。
 * 输入 schema 只用于核对宿主排序和工具名，不从 schema 重渲染；因此不会复制宿主的
 * confinement/投影逻辑。文本或顺序不符时返回 `undefined`，由调用方走安全回退。
 *
 * @param {string} hostText
 * @param {readonly object[]} schemas
 * @returns {{preamble: string, sections: Map<string, string>, signatures: Map<string, string>}|undefined}
 */
export function parseSectionedSdk(hostText, schemas) {
  if (!Array.isArray(schemas)) return undefined
  const parsed = sectionedSdkParts(hostText)
  if (parsed === undefined || parsed.blocks.length !== schemas.length) return undefined
  if (schemas.length === 0) {
    return { preamble: parsed.preamble, sections: new Map(), signatures: new Map() }
  }
  if (parsed.preamble === '') return undefined
  const ordered = [...schemas].sort((left, right) => compareToolNames(left?.name, right?.name))
  const sections = new Map()
  const signatures = new Map()
  for (let index = 0; index < ordered.length; index += 1) {
    const schema = ordered[index]
    const block = parsed.blocks[index]
    if (typeof schema?.name !== 'string' || sections.has(schema.name)) return undefined
    if (block.heading !== headingForTool(schema.name)) return undefined
    if (block.prefix !== sectionPrefixForTool(schema)) return undefined
    const prefix = bindingPrefixForTool(schema.name)
    if (!block.code.startsWith(prefix) || block.code.length === prefix.length) return undefined
    sections.set(schema.name, block.text)
    signatures.set(schema.name, block.code.slice(prefix.length))
  }
  return { preamble: parsed.preamble, sections, signatures }
}

function extractSectionedToolPresentation(lines) {
  const parsed = sectionedSdkParts(lines.join('\n'))
  if (parsed === undefined || parsed.blocks.length !== 1) return undefined
  return { kind: 'tool-sections', text: parsed.blocks[0].text }
}

/**
 * 识别宿主单工具 SDK 文本。0.3 是 declaration maps；0.4 起是逐工具 fenced 段。
 * 格式不符返回 `undefined`，由调用方回退单段 `trimSdkText`，不猜也不修文本。
 *
 * @param {string} singleSdkText
 * @returns {{kind: 'declaration-maps'|'tool-sections', text: string}|undefined}
 */
export function extractSdkToolPresentation(singleSdkText) {
  if (typeof singleSdkText !== 'string' || singleSdkText === '') return undefined
  const lines = singleSdkText.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n')
  return extractLegacyToolFragment(lines) ?? extractSectionedToolPresentation(lines)
}

/**
 * 提取单工具可独立下发的 SDK 片段。
 *
 * 0.3 返回两个 declaration merging 块；0.4 起返回该工具的完整 fenced section。
 * 严格校验结构，格式不符返回 `undefined`。**纯函数**：不猜语言、不修复宿主文本。
 *
 * @param {string} singleSdkText
 * @returns {string|undefined}
 */
export function extractSdkToolFragment(singleSdkText) {
  return extractSdkToolPresentation(singleSdkText)?.text
}

/**
 * 包装单个已发现工具段。片段来自宿主对单工具 schema 的真实渲染。
 * @param {string} name
 * @param {string} singleSdkText
 * @returns {string|undefined}
 */
export function renderDiscoveredSdkSection(name, singleSdkText) {
  const presentation = extractSdkToolPresentation(singleSdkText)
  if (presentation === undefined) return undefined
  if (presentation.kind === 'tool-sections') {
    return [
      `Loaded deferred SDK binding for \`${name}\` (uses the shared declarations above):`,
      '',
      presentation.text,
    ].join('\n')
  }
  return [
    `Loaded deferred SDK binding for \`${name}\` (extends \`ToolArgsMap\` and \`ToolOutputMap\` above):`,
    '',
    '```ts',
    presentation.text,
    '```',
  ].join('\n')
}

/**
 * PTC 的拆段决策。**纯函数**：同样输入同样输出，不发请求、不做缓存。
 *
 * 顺序即正确性：
 * 1. 无 schema / 渲染抛错 / 全集自检不符 → 交由调用方沿用宿主原文；
 * 2. 渲染基础段（`managed.size > 0` 摘全部受管；否则摘搜索入口）；
 * 3. 每个已发现且受管的工具产出独立段；任何提取失败整体返回 `split-unsupported`，
 *    由调用方回退单段 `trimSdkText`；
 * 4. 会话曾 active 但已不再有效的单工具段逐一生成为空文本撤回段。
 *
 * @param {{hostText: string, schemas: object[]|undefined, managed: Map<string, object>|Set<string>, discovered: Map<string, number>|Set<string>, activeSections?: Iterable<string>, render: Function, programFormat?: string, sdkOrder?: number, toolName?: string, requireDiscovery?: boolean, cachedBase?: {fullText: string, baseText: string|null}, renderDiscovered?: (name: string, schema: object, hostSection?: string) => string|null}} options
 * @returns {{ok: true, baseText: string, sections: object[], signatures?: Map<string, string>}
 *         | {ok: false, reason: 'no-schemas'|'premise-mismatch'|'render-threw'|'split-unsupported', fullText?: string, baseText?: string}}
 */
export function splitSdkSections({
  hostText,
  schemas,
  managed,
  discovered,
  activeSections,
  render,
  programFormat,
  sdkOrder,
  toolName,
  requireDiscovery = true,
  cachedBase,
  renderDiscovered,
}) {
  if (!Array.isArray(schemas) || schemas.length === 0) return { ok: false, reason: 'no-schemas' }
  const renderWith = (list) => (programFormat === undefined ? render(list) : render(list, programFormat))

  const managedNames = new Set(namesOf(managed))
  const discoveredNames = new Set(namesOf(discovered))
  const schemaByName = new Map()
  for (const schema of schemas) if (typeof schema?.name === 'string') schemaByName.set(schema.name, schema)
  const renderBase = (fullText) => {
    try {
      if (managedNames.size > 0) {
        const text = renderWith(schemas.filter((schema) => !managedNames.has(schema?.name)))
        return typeof text === 'string' ? { ok: true, text } : { ok: false }
      }
      if (typeof toolName === 'string' && schemas.some((schema) => schema?.name === toolName)) {
        const text = renderWith(schemas.filter((schema) => schema?.name !== toolName))
        return typeof text === 'string' ? { ok: true, text } : { ok: false }
      }
      return { ok: true, text: fullText }
    } catch {
      return { ok: false }
    }
  }
  const sectioned = parseSectionedSdk(hostText, schemas)
  let baseText
  let sectionedSections
  let signatures
  if (sectioned !== undefined) {
    const kept = schemas.filter((schema) => !managedNames.has(schema?.name)
      && !(managedNames.size === 0 && typeof toolName === 'string' && schema?.name === toolName))
    const keptSections = [...kept]
      .sort((left, right) => compareToolNames(left?.name, right?.name))
      .map((schema) => sectioned.sections.get(schema.name))
    if (keptSections.some((section) => typeof section !== 'string')) {
      return { ok: false, reason: 'split-unsupported', fullText: hostText }
    }
    const cacheMatches = cachedBase !== undefined
      && cachedBase !== null
      && typeof cachedBase === 'object'
      && cachedBase.fullText === hostText
    const cached = cacheMatches && typeof cachedBase.baseText === 'string' ? cachedBase.baseText : undefined
    if (cached !== undefined) {
      baseText = cached
    } else {
      let preamble = sectioned.preamble
      if (schemas.some((schema) => schema?.name === 'bash') && !kept.some((schema) => schema?.name === 'bash')) {
        let empty
        try { empty = renderWith([]) } catch { return { ok: false, reason: 'render-threw' } }
        const parsedEmpty = parseSectionedSdk(empty, [])
        if (parsedEmpty === undefined) return { ok: false, reason: 'split-unsupported', fullText: hostText }
        preamble = parsedEmpty.preamble
      }
      baseText = keptSections.length === 0 ? preamble : [preamble, ...keptSections].join('\n\n')
    }
    if (cachedBase !== undefined && !cacheMatches) {
      return { ok: false, reason: 'premise-mismatch', fullText: hostText, baseText }
    }
    sectionedSections = sectioned.sections
    signatures = sectioned.signatures
  } else if (cachedBase !== undefined) {
    if (cachedBase === null || typeof cachedBase !== 'object' || cachedBase.fullText !== hostText) {
      return { ok: false, reason: 'premise-mismatch' }
    }
    if (typeof cachedBase.baseText === 'string') {
      baseText = cachedBase.baseText
    } else {
      const base = renderBase(cachedBase.fullText)
      if (!base.ok) return { ok: false, reason: 'render-threw' }
      baseText = base.text
    }
  } else {
    let full
    try { full = renderWith(schemas) } catch { return { ok: false, reason: 'render-threw' } }
    if (typeof full !== 'string') return { ok: false, reason: 'premise-mismatch' }
    if (full !== hostText) {
      const base = renderBase(full)
      return {
        ok: false,
        reason: 'premise-mismatch',
        fullText: full,
        ...(base.ok ? { baseText: base.text } : {}),
      }
    }
    const base = renderBase(full)
    if (!base.ok) return { ok: false, reason: 'render-threw' }
    baseText = base.text
  }

  const validNames = [...discoveredNames]
    .filter((name) => managedNames.has(name) && schemaByName.has(name))
    .sort(compareCodeUnits)
  const order = Number.isFinite(sdkOrder) ? sdkOrder + 1 : 5001
  const sections = []
  const unsupported = () => ({ ok: false, reason: 'split-unsupported', fullText: hostText, baseText })
  for (const name of validNames) {
    let sectionText
    if (sectionedSections !== undefined) {
      const hostSection = sectionedSections.get(name)
      if (typeof hostSection !== 'string') return unsupported()
      if (typeof renderDiscovered === 'function') {
        try {
          sectionText = renderDiscovered(name, schemaByName.get(name), hostSection)
        } catch {
          return unsupported()
        }
        if (typeof sectionText !== 'string') return unsupported()
      } else {
        sectionText = renderDiscoveredSdkSection(name, hostSection)
        if (sectionText === undefined) return unsupported()
      }
    } else if (typeof renderDiscovered === 'function') {
      try {
        sectionText = renderDiscovered(name, schemaByName.get(name))
      } catch {
        return unsupported()
      }
      if (typeof sectionText !== 'string') return unsupported()
    } else {
      let single
      try { single = renderWith([schemaByName.get(name)]) } catch { return unsupported() }
      if (typeof single !== 'string') return unsupported()
      sectionText = renderDiscoveredSdkSection(name, single)
      if (sectionText === undefined) return unsupported()
    }
    sections.push({
      name: `${SDK_DISCOVERED_PREFIX}${name}`,
      order,
      text: sectionText,
      interpolate: false,
      replacement: '',
    })
  }

  const validSectionNames = new Set(validNames.map((name) => `${SDK_DISCOVERED_PREFIX}${name}`))
  const availableNames = new Set(schemaByName.keys())
  const withdrawals = new Set()
  for (const active of namesOf(activeSections)) {
    if (!active.startsWith(SDK_DISCOVERED_PREFIX) || validSectionNames.has(active)) continue
    withdrawals.add(active)
  }
  for (const activeName of [...withdrawals].sort(compareCodeUnits)) {
    const name = activeName.slice(SDK_DISCOVERED_PREFIX.length)
    sections.push({
      name: activeName,
      order,
      text: '',
      interpolate: false,
      replacement: discoveredSdkWithdrawalNotice({
        name,
        reason: withdrawalReasonFor(name, {
          mode: 'ptc',
          requireDiscovery,
          splitActive: true,
          managed: managedNames,
          availableNames,
        }),
        toolName,
      }),
    })
  }
  sections.sort((left, right) => compareCodeUnits(left.name, right.name))
  return {
    ok: true,
    baseText,
    sections,
    ...(signatures === undefined ? {} : { signatures }),
  }
}
