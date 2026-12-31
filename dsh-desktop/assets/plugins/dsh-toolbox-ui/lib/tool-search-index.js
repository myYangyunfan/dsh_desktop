// MCP ToolSearch 的检索引擎（纯函数层）。
//
// 职责边界：本模块只做"给定工具 schema 列表 + 查询语句，返回排序后的匹配"，
// 不碰 DSH 服务、不碰遮罩与激活（那些在 tool-search-runtime.js）。
// 这样 BM25 调参、查询语法、CJK 分词全部可单测，不依赖宿主。
//
// 查询语法三形态（照抄 Claude Code v2.1.72 工具描述原文，见设计文档 §3）：
//   - "select:Read,Edit,Grep"  按完整工具名精确取（含不存在的名字，原样回报）
//   - "+server terms"          ownerOf 存在时按真实服务器归属过滤；缺失时保留旧名字约束
//   - "notebook jupyter"       纯关键词，BM25 排序取 top-N
//
// 评分：紧凑 BM25（k1=1.2, b=0.75）over 名字+描述+参数文本，另加精确名字奖励——
// 模型用 select: 拿全量、用关键词拿候选，两类查询都必须在名字命中时明显占优。

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u

/** 同源分词：保留标识符原词并拆驼峰/缩写；Unicode 词与 CJK 二元组无需语言词典。 */
export function tokenize(text) {
  const source = String(text ?? '')
  const tokens = []
  let cjkRun = ''
  let latinBuffer = ''
  const flushCjk = () => {
    if (cjkRun.length === 0) return
    // 单个 CJK 字符成不了二元组，原样入池（两字词如"截图"自身就是二元组）。
    if (cjkRun.length === 1) tokens.push(cjkRun)
    else for (let i = 0; i < cjkRun.length - 1; i++) tokens.push(cjkRun.slice(i, i + 2))
    cjkRun = ''
  }
  const flushLatin = () => {
    if (latinBuffer === '') return
    const original = latinBuffer.toLowerCase()
    tokens.push(original)
    const parts = latinBuffer
      .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
      .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
      .toLowerCase().split(' ')
    if (parts.length > 1) tokens.push(...parts)
    latinBuffer = ''
  }
  for (const char of source) {
    if (CJK.test(char)) {
      flushLatin()
      cjkRun += char
      continue
    }
    flushCjk()
    if (WORD_CHAR.test(char)) latinBuffer += char
    else flushLatin()
  }
  flushCjk()
  flushLatin()
  return tokens
}

/** Exact spellings of a tool that the current authoritative owner can prove. */
export function toolNameVariants(name, owner) {
  const variants = [name]
  if (typeof owner !== 'string' || owner === '') return variants
  const prefix = `mcp__${owner}__`
  if (!name.startsWith(prefix) || name.length === prefix.length) return variants
  const bare = name.slice(prefix.length)
  variants.push(bare, `${owner}.${bare}`, `${owner} ${bare}`)
  return [...new Set(variants)]
}

/**
 * 轻量词干化：只归单复数（s-stemmer，Harman 在 1991 年《How effective is suffixing?》里
 * 提倡的那条轻量路线）。**刻意不做 Porter**——Porter 会砍掉 60+ 种后缀，把
 * references→refer、declared→declar 这类也归掉，实测均名次反而更差（4.87 vs 3.67），
 * 文献也说它 "quite aggressive ... does overstemming"。
 *
 * 为什么值得做：BM25 只做词面匹配，"symbol"（查询常用单数）与 "symbols"（描述常用复数）
 * 会被当成两个词，于是最相关的工具匹配不上。两个真实 MCP 工具集实测
 * （serena 28 工具 / chrome-devtools 32 工具）：serena 核心工具进 top5 从 67% 到 78%、
 * top10 从 94% 到 100%；chrome-devtools 无变化（它的工具名就是查询词，本来就能命中）。
 * 两个数据集上误伤都没有增加——即"有时有效、从不有害"。
 *
 * 不变量：查询侧与文档侧必须用**同一个** stemmer，否则归一半反而更匹配不上。
 */
export function stemToken(token) {
  if (token.length <= 3) return token
  if (token.endsWith('ies') && token.length > 4) return token.slice(0, -3) + 'y'
  if (/(ses|xes|zes|ches|shes)$/.test(token)) return token.slice(0, -2)
  if (token.endsWith('s') && !/(ss|us|is)$/.test(token)) return token.slice(0, -1)
  return token
}

/** 按开关把一组 token 过词干化。开关关闭时原样返回（调用方不必分支）。 */
export function applyStem(tokens, enabled) {
  return enabled ? tokens.map(stemToken) : tokens
}

const SCHEMA_TEXT_FIELDS = new Set(['title', 'description', 'enum', 'const', 'default', 'examples'])
const SCHEMA_PROPERTY_MAPS = new Set(['properties', 'patternProperties'])
const SCHEMA_NAMED_MAPS = new Set([...SCHEMA_PROPERTY_MAPS, '$defs', 'definitions', 'dependentSchemas', 'dependencies'])

/** 只索引 schema 的语义文本；容器/类型/$ref 等结构仍原样保存在 parameters 中。 */
export function schemaText(parameters) {
  const texts = []
  const seen = new WeakSet()
  const pending = [{ value: parameters, literal: false }]
  while (pending.length > 0) {
    const { value, literal } = pending.pop()
    if (value === null || value === undefined) continue
    if (typeof value !== 'object') {
      if (literal) texts.push(String(value))
      continue
    }
    if (seen.has(value)) continue
    seen.add(value)
    if (Array.isArray(value)) {
      for (const item of value) pending.push({ value: item, literal })
      continue
    }
    for (const [key, child] of Object.entries(value)) {
      if (literal) texts.push(key)
      if (!literal && SCHEMA_NAMED_MAPS.has(key) && child && typeof child === 'object') {
        if (SCHEMA_PROPERTY_MAPS.has(key)) texts.push(...Object.keys(child))
        // Named maps are not schemas: a property/definition called "enum" or "title"
        // must not turn the child's structural fields into literal searchable data.
        for (const property of Object.values(child)) pending.push({ value: property, literal: false })
        continue
      }
      pending.push({ value: child, literal: literal || SCHEMA_TEXT_FIELDS.has(key) })
    }
  }
  return texts.join(' ')
}

// A built catalog is a snapshot: schema changes create a new catalog, as the runtime does.
// WeakMap keeps prepared statistics scoped to that snapshot and releases them with it.
const CATALOG_STATISTICS = new WeakMap()

function catalogStatistics(catalog) {
  const cached = CATALOG_STATISTICS.get(catalog)
  if (cached !== undefined) return cached
  const documents = [...catalog.values()]
  const documentFrequency = new Map()
  const prepared = new Map()
  let totalLength = 0
  for (const doc of documents) {
    const frequency = new Map()
    const tokens = doc.documentTokens
    for (const token of tokens) frequency.set(token, (frequency.get(token) ?? 0) + 1)
    for (const token of frequency.keys()) documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1)
    prepared.set(doc, { frequency, length: tokens.length })
    totalLength += tokens.length
  }
  const statistics = { documents, documentFrequency, prepared, averageLength: documents.length === 0 ? 0 : totalLength / documents.length }
  CATALOG_STATISTICS.set(catalog, statistics)
  return statistics
}

/**
 * 构建可检索目录。入参是工具 schema 列表（{ name, description, parameters }），
 * 出参是名字到条目的 Map；重复名后者覆盖（与注册表语义一致）。
 * `stem` 为 true 时名字与文档 token 都过单复数归一。
 * 返回目录及条目按快照使用；schema/目录变更应重建，避免预计算统计量失效。
 */
export function buildCatalog(schemas, stem = false) {
  const catalog = new Map()
  for (const schema of schemas ?? []) {
    if (!schema || typeof schema.name !== 'string' || schema.name === '') continue
    const description = typeof schema.description === 'string' ? schema.description : ''
    const parameters = schema.parameters ?? null
    // 参数名、注释和值参与索引，JSON Schema 的结构关键字不参与。
    const parameterText = schemaText(parameters)
    const document = [schema.name, description, parameterText].join(' ')
    catalog.set(schema.name, {
      name: schema.name,
      description,
      parameters,
      nameTokens: new Set(applyStem(tokenize(schema.name), stem)),
      documentTokens: applyStem(tokenize(document), stem),
    })
  }
  catalogStatistics(catalog)
  return catalog
}

/**
 * 解析查询为内部形态。空查询返回 kind: 'empty'（由调用方决定报错还是回报空）。
 * raw 保留归一化后的原文，供"整条查询恰是工具全名/裸名"的确定性置顶判定。
 */
export function parseQuery(query) {
  const trimmed = String(query ?? '').trim()
  if (trimmed === '') return { kind: 'empty', raw: trimmed }
  if (trimmed.startsWith('select:')) {
    const names = trimmed.slice('select:'.length)
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name !== '')
    return names.length === 0
      ? { kind: 'select', names, raw: trimmed, issue: 'select-empty' }
      : { kind: 'select', names, raw: trimmed }
  }
  const terms = tokenize(trimmed)
  if (trimmed.startsWith('+')) {
    // "+server 关键词"：+ 后第一段是名字硬约束，其余参与排序。
    // 约束段必须走**和工具名同一套**切词规则：serverName 允许 - 与 _
    // （mcp-client SERVER_NAME_PATTERN），而 mcp__<server>__<tool> 的名字按非字母数字
    // 切词，所以 "chrome-devtools" 在名字里是 ['chrome','devtools'] 两个 token。
    // 若约束只取一个拉丁词，含 -/_ 的服务器名永远匹配不上，整条查询静默返回空。
    const head = /^\+(\S+)/.exec(trimmed)
    const requiredTokens = head === null ? [] : [...new Set(tokenize(head[1]))]
    const rest = head === null ? trimmed : trimmed.slice(head[0].length)
    const hasFilterSuffix = rest.trim() !== ''
    const searchText = rest.trim()
    const searchTerms = tokenize(rest)
    const hasSearchTerms = contentTerms(searchTerms).length > 0
    // 约束段的词干化在 searchCatalog 里做（那里才知道 stem 开关），这里只负责切词。
    const result = {
      kind: 'filter',
      requiredServer: head?.[1] ?? '',
      requiredTokens,
      terms: searchTerms,
      hasFilterSuffix,
      hasSearchTerms,
      searchText,
      raw: trimmed,
    }
    // `+source` 本来就是只限定来源；但后面明明写了非空文本、切词/过滤后却没有
    // 任何检索意图时，不能把它悄悄当成“列出该来源全部工具并加载前 N 个”。
    if (hasFilterSuffix && !hasSearchTerms) result.issue = 'filter-missing-terms'
    return result
  }
  return { kind: 'keywords', terms, raw: trimmed }
}

const BM25_K1 = 1.2
const BM25_B = 0.75
/** 查询词精确命中工具名（或裸名）时的加分：让"按名搜"稳定压过"描述里提到"。 */
const NAME_BONUS = 12

/**
 * 查询侧的英文**语法功能词**：冠词、介词、代词、be 动词、并列连词，加上泛指词
 * `tool` / `tools` 与礼貌词 `please`。
 *
 * 为什么需要它（真实缺陷，不是理论洁癖）：BM25 的 IDF 是
 * `log(1 + (N − df + 0.5)/(df + 0.5))`，任何出现过至少一次的词都**恒大于 0**。
 * 于是 `"send a telegram message"` 在没有任何 Telegram 工具时，仅凭 `a` 也会给所有
 * 含字母 a 的工具打出正分、塞满 `maxResults` 并全部写进发现集——模型看到
 * "这些 schema 都齐了"而实际一个都不相关，零命中回执（那条最有价值的纠偏）根本不会触发。
 *
 * 边界（三条都必须在）：
 *   ① **只用于关键词排序**（以及 `findNearToolNames` 的名字比对）。`select:` 是名字精确取、
 *      `+server` 是归属约束、`rawLower` 是整条查询即名字的确定性置顶——三者都不经过它；
 *   ② 表里**只有语法词**，没有一个工具动作动词（get / set / list / read / run / find /
 *      search / create / delete / update / send / open / close…一个都不在）；
 *   ③ 名字是标识符不是语法：真叫 `in` / `the` / `do` 的工具仍可被 `select:` 与整名查询命中
 *      （见 searchCatalog 里 exactDoc 先于本表现算的那一步）。
 *
 * 词表与 magpie 的 `hubStop`（internal/gateway/hub_ondemand.go:317）同源，另加 `i` 的小写形式
 * 与 `from` / `into`——同样是纯语法词，不引入任何语义判断。
 */
const STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'to', 'for', 'in', 'on', 'at', 'by', 'with', 'and', 'or',
  'from', 'into', 'is', 'are', 'be', 'it', 'its', 'this', 'that', 'my', 'me', 'i',
  'you', 'your', 'some', 'please', 'tool', 'tools', 'can', 'do', 'how', 'what',
])

/**
 * 关键词的排序词：去掉语法功能词。**不用于** `+server` 的归属约束词（那是硬约束，
 * 一个词去掉就可能把整条查询变成"该服务器的全部工具"）与文档索引（描述里的 the/a 照常
 * 计入文档词频，只是查询侧不再拿它们当检索意图）。
 * @param {string[]} terms
 * @returns {string[]}
 */
export function contentTerms(terms) {
  return (Array.isArray(terms) ? terms : []).filter((token) => !STOP_WORDS.has(token))
}

/** Code-unit 名字比较——与区域无关，同一输入在任何机器上给出同一顺序。 */
function compareNames(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

/** A definition selected by explicit name evidence, independent of ranking score. */
function exactMatch(entry, exact, requested) {
  return {
    name: entry.name,
    description: entry.description,
    parameters: entry.parameters,
    found: true,
    exact,
    ...(requested === undefined ? {} : { requested }),
  }
}

function assertOwnerMap(ownerOf) {
  if (ownerOf !== undefined && !(ownerOf instanceof Map)) {
    throw new TypeError('ownerOf must be a Map of tool names to server IDs')
  }
}

function exactIndexFor(catalog, ownerOf) {
  assertOwnerMap(ownerOf)
  const index = new Map()
  for (const entry of catalog.values()) {
    const owner = ownerOf?.get(entry.name)
    for (const alias of toolNameVariants(entry.name, owner)) {
      const key = alias.toLowerCase()
      const prefix = typeof owner === 'string' ? `mcp__${owner}__` : undefined
      const matchedAs = alias === entry.name
        ? 'public-name'
        : prefix !== undefined && alias === entry.name.slice(prefix.length)
          ? 'bare-name'
          : 'joined-name'
      const bucket = index.get(key)
      const hit = { entry, matchedAs }
      if (bucket === undefined) index.set(key, [hit])
      else if (!bucket.some((item) => item.entry === entry)) bucket.push(hit)
    }
  }
  return index
}

function uniqueExactMatches(hits) {
  const seen = new Set()
  return hits.filter((hit) => {
    if (seen.has(hit.entry.name)) return false
    seen.add(hit.entry.name)
    return true
  })
}

function ownerCountOf(hits, ownerOf) {
  return new Set(hits.map((hit) => ownerOf?.get(hit.entry.name) ?? null)).size
}

/**
 * Resolve which definitions a name string identifies before applying any
 * source constraint. A literal public name wins over every alias; otherwise a
 * case-insensitive public name wins over owner-qualified names, which in turn
 * win over ownerless bare names.
 */
function identityHits(catalog, getIndex, requested) {
  const direct = catalog.get(requested)
  if (direct !== undefined) return { kind: 'public', hits: [{ entry: direct, matchedAs: 'public-name' }] }
  const all = uniqueExactMatches(getIndex().get(requested.toLowerCase()) ?? [])
  const publicHits = all.filter((hit) => hit.matchedAs === 'public-name')
  if (publicHits.length > 0) return { kind: 'public', hits: publicHits }
  const joinedHits = all.filter((hit) => hit.matchedAs === 'joined-name')
  if (joinedHits.length > 0) return { kind: 'joined', hits: joinedHits }
  return { kind: all.length > 0 ? 'bare' : 'none', hits: all }
}

export function resolveExactQuery(catalog, parsed, ownerOf) {
  assertOwnerMap(ownerOf)
  let index
  const getIndex = () => index ??= exactIndexFor(catalog, ownerOf)
  if (parsed?.kind === 'select') {
    const matches = []
    const seenRequests = new Set()
    const seenNames = new Set()
    let ambiguous = false
    for (const requested of parsed.names ?? []) {
      if (seenRequests.has(requested)) continue
      seenRequests.add(requested)
      const { hits } = identityHits(catalog, getIndex, requested)
      if (hits.length === 0) {
        matches.push({ name: requested, found: false })
        continue
      }
      if (ownerCountOf(hits, ownerOf) > 1) ambiguous = true
      for (const hit of hits) {
        if (seenNames.has(hit.entry.name)) continue
        seenNames.add(hit.entry.name)
        matches.push(exactMatch(hit.entry, hit.matchedAs, requested))
      }
    }
    return { matches, ambiguous, ownerConflict: false }
  }
  if (parsed === undefined || parsed?.kind === 'empty'
    || (parsed?.issue !== undefined && parsed.issue !== 'filter-missing-terms')) {
    return { matches: [], ambiguous: false, ownerConflict: false }
  }
  const requested = parsed.kind === 'filter' ? parsed.searchText : parsed.raw
  if (typeof requested !== 'string' || requested === '') {
    return { matches: [], ambiguous: false, ownerConflict: false }
  }
  const identity = identityHits(catalog, getIndex, requested)
  if (parsed.kind !== 'filter') {
    return {
      matches: identity.hits.map((hit) => exactMatch(hit.entry, hit.matchedAs)),
      ambiguous: ownerCountOf(identity.hits, ownerOf) > 1,
      ownerConflict: false,
    }
  }
  const matches = ownerOf === undefined
    ? []
    : identity.hits.filter((hit) => ownerOf.get(hit.entry.name) === parsed.requiredServer)
  const completeIdentity = identity.kind === 'public' || identity.kind === 'joined'
  return {
    matches: matches.map((hit) => exactMatch(hit.entry, hit.matchedAs)),
    ambiguous: false,
    // A complete identity (public or owner-qualified name) whose source
    // conflicts with +server is a miss, never a BM25 fallback. An ownerless
    // bare word may still be searched as keywords inside the required source.
    ownerConflict: completeIdentity && matches.length === 0,
  }
}

/**
 * 裸名解析：公开名是 `mcp__<server>__<raw>`，目录段显示的是 `<raw>`，所以 `<raw>` 的命中判据
 * 只能是「全名以 `__<raw>` 结尾」。**不做前缀猜测、不做模糊/编辑距离匹配**（红线 R1/R2）——
 * 这里只把模型抄来的短名与全名的后缀对齐；同一 `<raw>` 在多台服务器上都有时**全部返回**，
 * 由模型按描述挑（消歧不靠猜）。
 * @param {Map<string, object>} catalog - 目录（键为公开全名）。
 * @param {string} requested - 模型写的名字，可以是全名、裸名，大小写不限。
 * @returns {object[]} 命中的目录条目；空数组表示确实不存在。
 */
/**
 * 在目录上执行一次检索。select 形态按首次命中的请求顺序返回规范名（缺失的也回报，标注 found:false）；
 * 其余形态返回按分数降序的至多 maxResults 条。
 *
 * `stem` 必须与 buildCatalog 时用同一个值：查询侧与文档侧只归一半会比不归更糟
 * （"symbols"归成 "symbol" 而查询还是 "symbols"，照样对不上）。
 * options.ownerOf?: Map<string, string> 是工具公开名 → 真实服务器 ID；有 map 时仅精确归属
 * 命中可返回，空 map/缺失归属也不退回名字约束。省略 map 才保留旧名字 token 约束。
 */
export function searchCatalog(catalog, query, maxResults = 5, stem = false, options = {}) {
  const { ownerOf, parsed: supplied } = options
  assertOwnerMap(ownerOf)
  const limit = Math.max(1, Math.floor(maxResults) || 1)
  const parsed = supplied ?? parseQuery(query)
  if (parsed.kind === 'empty' || (parsed.issue !== undefined && parsed.issue !== 'filter-missing-terms')) return []
  if (parsed.kind === 'select') return resolveExactQuery(catalog, parsed, ownerOf).matches
  if (catalog.size === 0) return []
  const exactResolution = resolveExactQuery(catalog, parsed, ownerOf)
  if (exactResolution.ownerConflict) return []
  const exact = exactResolution.matches
  // 来源限定的精确名先于检索词判断：`+alpha the` 里的 `the` 可能是真实工具名。
  // 只有没有精确命中时才把"后缀没有有效检索词"作为错误返回空。
  if (parsed.issue === 'filter-missing-terms') return exact.slice(0, limit)
  const exactNames = new Set(exact.map((match) => match.name))
  const { documents, averageLength, documentFrequency, prepared } = catalogStatistics(catalog)
  const terms = applyStem(contentTerms(parsed.terms), stem)
  if (parsed.kind === 'keywords' && terms.length === 0 && exact.length === 0) return []
  if (parsed.kind === 'filter' && (parsed.requiredServer === '' || (ownerOf === undefined && parsed.requiredTokens.length === 0))) return []

  // 约束词**不做停用词过滤**：它是"只在这台服务器里找"的硬约束，去掉一个词就把
  // `+github the tool` 悄悄降级成"列 github 的全部工具"，与模型的意图相反。
  const required = parsed.kind === 'filter' ? applyStem(parsed.requiredTokens, stem) : []
  const idf = new Map(terms.map((token) => {
    const df = documentFrequency.get(token) ?? 0
    return [token, Math.log(1 + (documents.length - df + 0.5) / (df + 0.5))]
  }))

  const scored = []
  for (const doc of documents) {
    if (exactNames.has(doc.name)) continue
    const { frequency, length } = prepared.get(doc)
    if (parsed.kind === 'filter') {
      if (ownerOf !== undefined) {
        // An explicit map is authoritative, including empty maps and unattributed tools.
        if (ownerOf.get(doc.name) !== parsed.requiredServer) continue
      } else {
        // Compatibility without ownership metadata: retain the old name-token constraint.
        if (!required.every((token) => doc.nameTokens.has(token))) continue
      }
    }
    if (terms.length === 0) {
      // 只有约束词没有排序词（如 "+slack"）：按目录序给中性分，全部候选平权返回。
      scored.push({ entry: doc, score: 0 })
      continue
    }
    let score = 0
    let nameHit = false
    for (const token of terms) {
      const tf = frequency.get(token) ?? 0
      if (tf === 0) continue
      const norm = tf * (BM25_K1 + 1) / (tf + BM25_K1 * (1 - BM25_B + BM25_B * length / averageLength))
      score += idf.get(token) * norm
      if (doc.nameTokens.has(token)) nameHit = true
    }
    if (nameHit) score += NAME_BONUS
    if (score > 0) scored.push({ entry: doc, score })
  }

  // 平手按 code-unit 序：localeCompare 依赖 ICU/区域，混合大小写会给出不同序，
  // 目录 section 因此不是字节稳定的（宿主 compareToolNames 用同一理由避开它）。
  scored.sort((left, right) => right.score - left.score || compareNames(left.entry.name, right.entry.name))
  return [
    ...exact,
    ...scored.slice(0, Math.max(0, limit - exact.length)).map(({ entry, score }) => ({
    name: entry.name,
    description: entry.description,
    parameters: entry.parameters,
    score,
    found: true,
    })),
  ]
}

/** `findNearToolNames` 的默认条数。与 magpie 的 `hubFindFull` 同量级：给几个抓手，不是给一屏。 */
const NEAR_MATCH_LIMIT = 5

/**
 * 名字解析失败时的**只读**近名候选：只比对工具名自身的 token 重合，绝不看描述、绝不返回
 * 目录不存在的名字、**绝不加载**。它的唯一用途是喂进拒绝回执，让模型少走一轮摸索。
 *
 * 为什么不是模糊匹配（红线 R2）：判据是"名字里有同一个词"这一条**成立的事实**，
 * 不是"字符串看起来像"。`create_isue` 与 `create_issue` 共享 `create`，这是重合，不是猜测；
 * 是否真的是模型想找的那一个，仍由模型自己按名字与用途判断——本函数不替它选。
 *
 * 为什么只认名字（不看描述）：描述里出现同一个词的工具往往有几十个（`file` / `user` /
 * `search`），把描述算进来就把"近名"稀释成"同主题"，模型拿到的是一张噪声清单。
 *
 * @param {Map<string, object>} catalog - 目录（键为公开全名）。
 * @param {string} requested - 模型写错的名字。
 * @param {number} [limit] - 最多返回几条。
 * @param {boolean} [stem] - 必须与 buildCatalog 同一个值。
 * @param {{ownerOf?: Map<string, string>}} [options] - 当前真实归属；提供后从名字里移除
 *   权威 owner 前缀，避免 `mcp__<source>__` 或来源名本身制造近名假阳性。
 * @returns {{name: string, description: string}[]} 空数组 = 没有名字重合的候选。
 */
export function findNearToolNames(catalog, requested, limit = NEAR_MATCH_LIMIT, stem = false, options = {}) {
  if (!(catalog instanceof Map) || catalog.size === 0) return []
  const { ownerOf } = options
  if (ownerOf !== undefined && !(ownerOf instanceof Map)) {
    throw new TypeError('ownerOf must be a Map of tool names to server IDs')
  }
  const requestedText = String(requested ?? '')
  const keySet = (text) => new Set(applyStem(contentTerms(tokenize(text)), stem))
  // 只在权威归属已知时移除 `mcp__<owner>__`；没有归属元数据时不按 `__` 拆身份。
  const stripOwner = (name, owner) => {
    if (typeof owner !== 'string' || owner === '') return name
    const prefix = `mcp__${owner}__`
    return name.startsWith(prefix) ? name.slice(prefix.length) : name
  }
  const requestedOwner = (() => {
    if (ownerOf === undefined) return undefined
    const exact = [...ownerOf.keys()].find((name) => name.toLowerCase() === requestedText.toLowerCase())
    if (exact !== undefined) return ownerOf.get(exact)
    const owners = [...new Set(ownerOf.values())]
      .filter((owner) => typeof owner === 'string' && owner !== ''
        && requestedText.startsWith(`mcp__${owner}__`))
    return owners.length === 1 ? owners[0] : undefined
  })()
  const requestedKeys = keySet(stripOwner(requestedText, requestedOwner))
  if (requestedKeys.size === 0) return []
  const matched = []
  for (const entry of catalog.values()) {
    if (requestedOwner !== undefined && ownerOf?.get(entry.name) !== requestedOwner) continue
    let candidateText = entry.name
    const entryOwner = ownerOf?.get(entry.name)
    if (typeof entryOwner === 'string' && entryOwner !== '') {
      candidateText = stripOwner(candidateText, entryOwner)
    }
    const candidateKeys = keySet(candidateText)
    let hits = 0
    for (const key of requestedKeys) {
      if (candidateKeys.has(key)) hits += 1
    }
    // 一条都没重合就不是"近名"，一个字都不返回。
    if (hits > 0) matched.push({ entry, hits })
  }
  matched.sort((left, right) => right.hits - left.hits || compareNames(left.entry.name, right.entry.name))
  const cap = Number.isSafeInteger(limit) && limit > 0 ? limit : NEAR_MATCH_LIMIT
  return matched.slice(0, cap).map(({ entry }) => ({ name: entry.name, description: entry.description }))
}
