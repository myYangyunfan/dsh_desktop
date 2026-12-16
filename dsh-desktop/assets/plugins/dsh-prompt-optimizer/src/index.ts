import type { Context } from '@deepseek-ai/cordis'
// schemastery 必须留在 dependencies,**不要**改成 peerDependencies(issue #5 的建议)。
// 本插件装在 profile 里,而内核只把 schemastery 放在 dsh/node_modules/ 下——不在
// 插件的 Node 向上解析路径上;profile 又设了 autoInstallPeers: false。实测改成
// peer 后插件加载即 ERR_MODULE_NOT_FOUND。它与 dsh-settings 不同:dsh-settings 是
// 按包名在 profile 内解析的内核行,hoisted 副本会遮蔽内核那份(故 0.4.0 已彻底移除);
// schemastery 只是被按值 import 的库,不存在遮蔽,且这里 Schema.object() 在加载时
// 求值,属运行期值导入而非类型标注。
import Schema from '@deepseek-ai/schemastery'
// 0.2.0 起设置改为宿主按插件 Config schema 自动生成表单(SettingsForms),
// 插件不再注册命名空间;0.1.x 线的两套 API 由下方运行时探测分派,类型只在本地声明。
import type { GenerateOptions, Message } from '@deepseek-ai/dsh-llm'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { buildSystemPrompt, buildUserPayload, capConversationContext, createThinkFilter, estimateTokens, parseOptimizerOutput, type ConversationTurn, type OptimizerMode, type OutputLanguage } from './prompt.js'

export const name = 'dsh-prompt-optimizer'
// 硬依赖只有 llm。HTTP 载体服务名在发布版间漂移过(npm 0.0.1-rc.x 类型包叫
// httpServer,0.1.0-rc.x 运行时叫 webServer),用 ctx.inject 双名等待,避免
// 静态 inject 声明错位时把整个 Harness 组合启动拖垮。
export const inject = ['llm']

export interface Config {
  /** 优化输出的语言('zh'/'en';其他值按 'zh' 处理)。 */
  language: string
  /** 固定模型,'provider/model' 形式;留空 = 跟随发起请求的会话当前选择。 */
  model?: string
  /** 回退模型('provider/model',留空 = 无);主路由在未产出任何内容就失败时自动换用。 */
  fallbackModel?: string
  /** 单次优化调用的最大输出 token 数。 */
  maxTokens: number
  /** 单次优化调用的超时时间(秒);超时后中止模型调用并通知客户端。 */
  timeoutSeconds: number
  /** 优化模式('full'/'fast';0.5.0 起默认 fast——仅优化稿,等待时间约减半;其他值按 'full' 处理)。 */
  mode: string
  /** 推理强度('lowest'/'session';其他值按 'lowest' 处理)。默认钳最低档:优化是格式化元任务,高档推理只拉长首 token 前的空等。 */
  reasoningEffort: string
  /** 采样温度(0-2,默认 0.2);优化是格式化任务,低温输出更稳定。 */
  temperature: number
  /** 输出上限跟随输入长度(默认开):长草稿时按输入 token 估算提高 maxTokens,避免截断。 */
  autoMaxTokens: boolean
  /** 优化时携带会话近期对话作为上下文(默认开):方向更贴合;关闭后仅看草稿本身。 */
  includeContext: boolean
}

// 枚举字段刻意用宽松 string 而非 union:设置文档持久化在 profile 补丁/旧版
// settings.yaml,旧版本写过的枚举值(如 mode: custom)若撞上严格 union 会让
// schema 校验抛错,整个配置解析失败。宽松接收 + 使用处归一化更稳。
// 全字段 .volatile():0.2.0 起宿主只把 volatile 字段投影成 Web 设置表单
// (SettingsForms.volatileForm),且这类字段经 Volatile 引用原位更新——
// 设置修改不重挂载插件;0.1.x 宿主忽略该标记,行为不变。
export const Config = Schema.object({
  language: Schema.string().default('zh').volatile(),
  model: Schema.string().volatile(),
  fallbackModel: Schema.string().volatile(),
  maxTokens: Schema.number().min(1024).max(32768).default(8192).volatile(),
  timeoutSeconds: Schema.number().min(10).max(600).default(120).volatile(),
  mode: Schema.string().default('fast').volatile(),
  reasoningEffort: Schema.string().default('lowest').volatile(),
  temperature: Schema.number().min(0).max(2).default(0.2).volatile(),
  autoMaxTokens: Schema.boolean().default(true).volatile(),
  includeContext: Schema.boolean().default(true).volatile(),
})

/** 0.2.0 volatile 字段的运行时形态:宿主原位更新的引用 cell(cosmokit Volatile)。 */
interface VolatileCell<T> {
  get(): T
}

/** volatile cell 按结构识别取值;普通值(0.1.x / 直调 apply)原样返回。 */
function unwrapCell<T>(value: T | VolatileCell<T>): T {
  return typeof (value as VolatileCell<T>)?.get === 'function' ? (value as VolatileCell<T>).get() : (value as T)
}

/** 把 apply 收到的 config 归一为普通值快照(0.2.0 的 volatile 字段是引用 cell)。 */
function readConfig(raw: Config): Config {
  return {
    language: unwrapCell(raw.language),
    model: unwrapCell(raw.model),
    fallbackModel: unwrapCell(raw.fallbackModel),
    maxTokens: unwrapCell(raw.maxTokens),
    timeoutSeconds: unwrapCell(raw.timeoutSeconds),
    mode: unwrapCell(raw.mode),
    reasoningEffort: unwrapCell(raw.reasoningEffort),
    temperature: unwrapCell(raw.temperature),
    autoMaxTokens: unwrapCell(raw.autoMaxTokens),
    includeContext: unwrapCell(raw.includeContext),
  }
}

// 0.1.2-rc.1 起 ns 直接传字符串,由 SettingsNamespaceInput 做小写-连字符校验。
const NS = 'prompt-optimizer' as const
const ROUTE_PATH = '/dsh-prompt-optimizer/optimize'
const TEST_ROUTE_PATH = '/dsh-prompt-optimizer/test-model'
const MAX_BODY_BYTES = 256 * 1024

// 并发防线:优化端点每次调用都是一次真实计费的 LLM 调用。客户端用
// status==='loading' 挡了重复点击,但端点本身不限并发——同源多标签页或本机
// 任意进程都能刷。超限直接 429,不排队(排队只会让额度消耗更晚爆发)。
const MAX_CONCURRENT_OPTIMIZES = 3

// SSE 心跳:推理模型首 token 前可能几十秒无字节,经反代/隧道(LAN 暴露是
// README 声明支持的用法)空闲超时会掐连接。注释帧 `: ping` 不被现有客户端
// 解析器消费(它只认 `data:` 行),但足以让中间层看到连接活跃。
const SSE_HEARTBEAT_MS = 15_000

// 客户端未携带会话 id 时,优化调用标注的合成会话 id(opencode 等提供方要求
// 会话头才能路由,见 options 组装处);探活调用的固定标注见 testHandler。
const ONESHOT_SESSION_ID = 'prompt-optimizer-one-shot'

// R27:宽 string schema 的配套告警(枚举值在用处处静默归一化,这里至少让用户
// 在日志里看到自己手填的值不被支持)。每个 非法字段=值 组合只提醒一次。
// 集合挂在 apply 闭包内(实例级):与 effortCache 一致,插件热重载/多实例
// 时各自独立,重载后该告警能重新出现一次。
function warnUnknownEnum(warned: Set<string>, value: string, allowed: readonly string[], label: string): void {
  const key = `${label}=${value}`
  if (!allowed.includes(value) && !warned.has(key)) {
    warned.add(key)
    console.warn(`[${name}] 配置 ${label}="${value}" 不是有效值(支持:${allowed.join('/')}),已按默认处理`)
  }
}

/** 对三个宽松枚举字段做非法值告警;归一化仍由各使用处完成。 */
function warnUnknownEnumConfig(warned: Set<string>, cfg: Config): void {
  if (cfg.language !== 'zh' && cfg.language !== 'en') warnUnknownEnum(warned, cfg.language, ['zh', 'en'], 'language')
  if (cfg.mode !== 'full' && cfg.mode !== 'fast') warnUnknownEnum(warned, cfg.mode, ['full', 'fast'], 'mode')
  if (cfg.reasoningEffort !== 'lowest' && cfg.reasoningEffort !== 'session') {
    warnUnknownEnum(warned, cfg.reasoningEffort, ['lowest', 'session'], 'reasoningEffort')
  }
}

interface OptimizeRequestBody {
  text?: unknown
  /** 发起优化的会话 id:标注到 llm 调用上(opencode 等提供方要求会话头才能路由)。 */
  sessionId?: unknown
  provider?: unknown
  model?: unknown
  reasoningEffort?: unknown
  context?: unknown
  previous?: unknown
}

/** 0.1.2+ settings.installSection 的回调包(仅类型面使用)。 */
interface SettingsHooks {
  setSource(source: () => Config): void
  onChange(): void
}

/** 跨版本传递给 settings API 的 schema 最小结构面(带 toJSON 的 schemastery 实例)。 */
interface SettingsSchemaLike {
  toJSON(): unknown
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/**
 * 校验客户端携带的会话上下文:只接受 {role:'user'|'assistant', text} 数组,
 * 坏条目静默丢弃,最终再过一遍预算收敛(防御性——客户端已按同一口径收敛过)。
 */
function parseContextInput(value: unknown): ConversationTurn[] | undefined {
  if (!Array.isArray(value)) return undefined
  const turns: ConversationTurn[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const { role, text } = item as Record<string, unknown>
    if ((role === 'user' || role === 'assistant') && typeof text === 'string' && text.trim()) {
      turns.push({ role, text: text.trim() })
    }
  }
  return turns.length ? capConversationContext(turns) : undefined
}

/**
 * 写 JSON 应答。响应头已发出(SSE 阶段)或已结束时静默跳过:此时再 writeHead
 * 会抛 ERR_HTTP_HEADERS_SENT,而它本就是从 catch 里调用的——异常会逃出路由,
 * 变成未处理的 promise rejection。
 */
function writeJson(res: import('node:http').ServerResponse, status: number, body: unknown): void {
  if (res.headersSent || res.writableEnded) return
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

/** 承载服务的监听协议;core 用它归一 Host 的默认端口。 */
type CarrierProtocol = 'http:' | 'https:'

/** 按 special scheme 解析 `host[:port]`(core 同款入口)。 */
function parseAuthority(authority: string, scheme: CarrierProtocol = 'http:'): URL | undefined {
  try {
    return new URL(`${scheme}//${authority}`)
  } catch {
    return undefined
  }
}

/**
 * 条目的规范形式:写没写端口由两个 special scheme 的解析结果判定
 * (`:80` / `:443` 也算显式;与 core 的 canonicalAuthority 同口径)。
 */
function canonicalAuthority(entry: string, entryUrl: URL): string | undefined {
  try {
    const port = entryUrl.port !== ''
      ? entryUrl.port
      : new URL(`${entryUrl.protocol === 'http:' ? 'https:' : 'http:'}//${entry}`).port
    return port === '' ? entryUrl.hostname : `${entryUrl.hostname}:${port}`
  } catch {
    return undefined
  }
}

/** core 只接受 bare `host[:port]` 条目;带 userinfo / 路径 / 空白等的值在加载期即被拒。 */
function isCanonicalAuthority(entry: string): boolean {
  const parsed = parseAuthority(entry)
  return parsed !== undefined && canonicalAuthority(entry, parsed) === entry.toLowerCase()
}

/**
 * core `trustedHosts` 的匹配口径(见 dsh-client-connection 的 isTrustedApiRequest):
 * 带端口的条目精确匹配 `host:port`;无端口条目只比 hostname,匹配任意端口。
 * Host 与条目都按**监听协议**归一,默认端口与大小写不影响结论。
 */
function isTrustedAuthority(host: string, trustedHosts: readonly string[], protocol: CarrierProtocol): boolean {
  const hostUrl = parseAuthority(host, protocol)
  if (!hostUrl) return false
  return trustedHosts.some((entry) => {
    const entryUrl = parseAuthority(entry, protocol)
    if (!entryUrl) return false
    const canonical = canonicalAuthority(entry, entryUrl)
    if (canonical === undefined) return false
    return canonical === entryUrl.hostname
      ? entryUrl.hostname === hostUrl.hostname
      : entryUrl.host === hostUrl.host
  })
}

/** core 的 Origin 同域判定:Host 按 Origin 的 scheme 归一,冗余默认端口不影响结论。 */
function isSameAuthorityOrigin(origin: string, host: string): boolean {
  let originUrl: URL
  try {
    originUrl = new URL(origin)
  } catch {
    return false
  }
  const scheme: CarrierProtocol | undefined = originUrl.protocol === 'https:'
    ? 'https:'
    : originUrl.protocol === 'http:' ? 'http:' : undefined
  if (scheme === undefined) return false
  const hostUrl = parseAuthority(host, scheme)
  return hostUrl !== undefined && originUrl.host === hostUrl.host
}

/** core 的回环判定:localhost / ::1,以及 127/8 全部地址(大小写不敏感)。 */
function isLoopbackHostname(hostname: string): boolean {
  const name = hostname.toLowerCase()
  if (name === 'localhost' || name === '[::1]' || name === '::1') return true
  const quad = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(name)
  return quad !== null && quad.slice(1).every((part) => Number(part) <= 255)
}

/**
 * 浏览器来源围栏(本机服务的 CSRF / DNS rebinding 防线):
 * - 浏览器发出的 POST 必带 Origin 头:其 authority 必须与 Host 头一致,
 *   否则拒绝——恶意网页的跨站 text/plain POST(免预检)在此被挡下;
 * - Host 头必须是回环地址、与本次连接的实际本地地址:端口一致,或命中
 *   core 声明的 `trustedHosts`(dsh 的 `--trusted-host`)——DNS rebinding
 *   会伪造 Host=攻击域名,而反代+自定义域名部署需要放行用户明确声明过的
 *   authority(issue #22);
 * - `Sec-Fetch-Site: cross-site` 一律拒绝(core 同规则;Origin 被中间层
 *   剥离时它仍是跨站标记);
 * - 无 Origin 的请求(CLI / 服务端调用)放行:本插件的主要调用方是
 *   同源页面与命令行,前者 Origin 恒匹配,后者本就不带该头。
 * LAN 暴露(README 已声明)不受影响:直连 IP 访问时 Host=本机地址。
 * 放行 trustedHosts 不削弱 rebinding 防线:Origin 同域检查仍然在前,
 * 攻击者页面无法伪造目标域名的 Origin。
 */
function assertTrustedOrigin(
  req: IncomingMessage,
  res: ServerResponse,
  trustedHosts: readonly string[],
  protocol: CarrierProtocol,
): boolean {
  if (req.headers['sec-fetch-site'] === 'cross-site') {
    writeJson(res, 403, { ok: false, error: '已拒绝跨站请求(Sec-Fetch-Site: cross-site)' })
    return false
  }
  const origin = req.headers.origin
  if (!origin) return true
  const host = req.headers.host
  if (!host || !isSameAuthorityOrigin(origin, host)) {
    writeJson(res, 403, { ok: false, error: '已拒绝跨站请求(Origin 与 Host 不符)' })
    return false
  }
  const hostName = host.replace(/:\d+$/, '')
  const hostPort = /:(\d+)$/.exec(host)?.[1] ?? (protocol === 'https:' ? '443' : '80')
  if (!isLoopbackHostname(hostName)) {
    // Host 不是回环时,必须恰好等于本次连接的本地地址:端口(直连 IP 的 LAN
    // 访问),或命中 core 声明的 trustedHosts(反代+自定义域名);都拿不到/对不
    // 上就拒绝(fail-closed,防 rebinding 伪造 Host)。
    const sock = (req as { socket?: { localAddress?: string; localPort?: number } }).socket
    const bindMatch = Boolean(
      sock?.localAddress && sock?.localPort && hostName === sock.localAddress && hostPort === String(sock.localPort),
    )
    if (!bindMatch && !isTrustedAuthority(host, trustedHosts, protocol)) {
      writeJson(res, 403, { ok: false, error: '请求的 Host 与本机服务地址不符(可能的 DNS rebinding),已拒绝' })
      return false
    }
  }
  return true
}

/** 请求体超过大小上限时抛出,用于映射 413(与 JSON 解析失败的 400 区分)。 */
class PayloadTooLargeError extends Error {}

/** 读取并解析 JSON 请求体,带大小上限。非对象载荷(如 `null`)按非法请求体拒绝。 */
async function readJsonBody(req: import('node:http').IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer)
    size += buf.length
    if (size > MAX_BODY_BYTES) throw new PayloadTooLargeError('请求体超过 256KB 上限')
    chunks.push(buf)
  }
  if (chunks.length === 0) return {}
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf-8'))
  // JSON `null` / 标量 / 数组都不是合法请求体。必须在此拒绝:否则下游
  // `if (!body) return` 会把它当成「已应答」直接返回,请求永远挂着不结束。
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('请求体必须是 JSON 对象')
  }
  return parsed
}

/** 读取请求体并直接应答解析错误(400/413);成功返回 body,失败返回 undefined(响应已写)。 */
async function readBodyOrReply(req: IncomingMessage, res: ServerResponse): Promise<OptimizeRequestBody | undefined> {
  try {
    return (await readJsonBody(req)) as OptimizeRequestBody
  } catch (error) {
    // 请求体问题是客户端错误(400/413),不是上游模型失败(502)。
    if (error instanceof PayloadTooLargeError) {
      writeJson(res, 413, { ok: false, error: error.message })
    } else {
      writeJson(res, 400, { ok: false, error: '请求体不是合法的 JSON 对象' })
    }
    return undefined
  }
}

/** 折叠流式输出为纯文本;finish 为 error/aborted 时抛出,max-tokens 标记截断。onDelta 逐段回调增量(用于 SSE 透传)。 */
async function collectText(
  stream: AsyncIterable<import('@deepseek-ai/dsh-llm').StreamChunk>,
  onDelta?: (text: string) => void,
): Promise<{ text: string; truncated: boolean }> {
  let deltas = ''
  const blocks = new Map<number, string>()
  let truncated = false
  for await (const chunk of stream) {
    switch (chunk.type) {
      case 'text-delta':
        deltas += chunk.text
        onDelta?.(chunk.text)
        break
      case 'block-end':
        if (chunk.block.type === 'text') blocks.set(chunk.index, chunk.block.text)
        break
      case 'finish': {
        const reason = chunk.reason
        if (reason.kind === 'error' || reason.kind === 'aborted') {
          throw new Error(`模型调用失败(${reason.failure.code}): ${reason.failure.message}`)
        }
        // 优化调用不带工具,模型请求工具说明路由/适配异常,明确报错而非当成功展示。
        if (reason.kind === 'tool-calls') {
          throw new Error('模型意外请求工具调用(优化调用不提供工具),请检查模型路由配置')
        }
        if (reason.kind === 'max-tokens') truncated = true
        break
      }
      default:
        break
    }
  }
  // 优先使用增量(delta 是协议主通道);某些适配器只发 block-end 时降级。
  const text = deltas || [...blocks.entries()].sort(([a], [b]) => a - b).map(([, t]) => t).join('')
  return { text, truncated }
}

/**
 * 推理档位的序数标尺:名字里能读出强度的按序数比较,读不出返回 undefined。
 * 覆盖各适配器常见命名(含 none/off 这类「关掉推理」的档与中英写法)。
 * 从高档往低档匹配,避免 "xhigh" 先被 /high/ 截获成普通高档。
 * 英文一律带词边界:否则 "low" 会命中 "follow"/"allow"/"below" 这类无关 id。
 */
const EFFORT_RANK: readonly { rank: number; re: RegExp }[] = [
  { rank: 4, re: /(?:^|[^a-z])(?:x[\s_-]?high|very[\s_-]?high|maximum|max|highest)(?:$|[^a-z])|最高/i },
  { rank: 3, re: /(?:^|[^a-z])high(?:$|[^a-z])|高/i },
  { rank: 2, re: /(?:^|[^a-z])(?:medium|mid(?:dle)?|standard|default)(?:$|[^a-z])|中/i },
  { rank: 1, re: /(?:^|[^a-z])(?:minimal|minimum|lowest|low)(?:$|[^a-z])|最少|最低|低/i },
  { rank: 0, re: /(?:^|[^a-z])(?:none|off|disabled|no[\s_-]?reasoning)(?:$|[^a-z])|^(?:0)$/i },
]

function effortRank(id: string, name: string): number | undefined {
  for (const { rank, re } of EFFORT_RANK) {
    if (re.test(id) || re.test(name)) return rank
  }
  return undefined
}

/**
 * 解析指定路由支持的最低推理强度(「最低档」配置用)。
 *
 * 按可读出的强度序数取最小档;读不出序数(适配器用不透明 id)时返回 undefined,
 * 由调用方回退到会话选择——**不再**假设「展示顺序首位即最低档」:个别适配器
 * 高档在前时,那个假设会把优化钳到最慢最贵的一档,与配置意图正好相反。
 * 目录查询失败或模型不支持推理时同样返回 undefined。
 */
async function resolveLowestEffort(
  llm: Context['llm'],
  provider: string,
  model: string,
): Promise<string | undefined> {
  try {
    // reasoning 只在精确路由元数据上,listModels 的目录项没有。
    const efforts = (await llm.resolveModelInfo(provider, model)).reasoning?.efforts
    if (!efforts?.length) return undefined
    let best: { id: string; rank: number } | undefined
    for (const effort of efforts) {
      const rank = effortRank(String(effort.id), String(effort.name ?? ''))
      if (rank === undefined) continue
      if (!best || rank < best.rank) best = { id: String(effort.id), rank }
    }
    return best?.id
  } catch {
    return undefined
  }
}

// 路由 → 最低档 effort 缓存的生存期(实例级,挂在 apply 闭包内,见下)。
const EFFORT_CACHE_TTL = 10 * 60 * 1000

/**
 * 模型路由解析:插件固定模型 → 会话当前选择 → 宿主默认模型 → 旧版首个提供方。
 * 空字符串视为未设置;provider 路由键不含 '/',模型 id 可以含。无可用路由时返回 undefined。
 */
async function resolveRoute(
  ctx: Context,
  pinnedModel: string | undefined,
  bodyProvider: string | undefined,
  bodyModel: string | undefined,
): Promise<{ provider: string; model: string } | undefined> {
  let provider: string | undefined
  let model: string | undefined
  const pinned = asOptionalString(pinnedModel)
  if (pinned) {
    const slash = pinned.indexOf('/')
    if (slash > 0 && slash < pinned.length - 1) {
      provider = pinned.slice(0, slash)
      model = pinned.slice(slash + 1)
    }
  }
  provider ??= bodyProvider
  model ??= bodyModel
  // 设置页探活没有会话。与 models/catalog 一样，实时读取宿主默认选择。
  // 首个已注册的提供方可能尚未登录，listModels 为空。
  if (!provider && !model) {
    const defaults = ctx.get('agentDefaultModel') as {
      currentSelection?(): { provider: string; model: string }
    } | undefined
    const selected = defaults?.currentSelection?.()
    if (selected?.provider && selected.model) return { provider: selected.provider, model: selected.model }
  }
  if (!provider || !model) {
    const llm = ctx.llm
    const first = llm.listProviders()[0]
    if (!provider && first) provider = first.id
    if (provider && !model) {
      try {
        model = (await llm.listModels(provider))[0]?.id
      } catch {
        // 目录查询失败不代表路由不可用,留空往下走到明确报错。
      }
    }
  }
  return provider && model ? { provider, model } : undefined
}

/** 0.3 的 WebServer 在通过来源与登录校验后传入 PeerScope。旧宿主只传 req/res。 */
interface WebPeer {
  readonly principal: { readonly kind: string }
}

/** HTTP 载体服务的最小依赖面(webServer / httpServer 两个名字共用同一形状)。 */
interface WebRouteService {
  /** webServer 提供的监听协议;旧宿主 / httpServer 没有该字段时按 http 处理(与 core 一致)。 */
  protocol?: CarrierProtocol
  register(route: {
    kind: 'exact' | 'prefix'
    path: string
    auth: 'required'
    handler: (req: IncomingMessage, res: ServerResponse, peer?: WebPeer) => void | Promise<void>
  }): () => void
}

export function apply(ctx: Context, config: Config) {
  // R27 告警去重集合(实例级,见 warnUnknownEnum 注释)。
  const warnedConfigValues = new Set<string>()
  // 在途优化计数(并发防线,见 MAX_CONCURRENT_OPTIMIZES)。
  let inFlightOptimizes = 0
  // 路由 → 最低档 effort 的实例级缓存:每次优化点击都会解析一遍,而模型的推理
  // 档位表极少变化。仅缓存成功结果,失败不缓存——下次点击重试,避免一次目录
  // 抖动永久挡住钳档。挂在 apply 闭包内:随插件实例生灭,测试间天然隔离。
  const effortCache = new Map<string, { effort: string; at: number }>()
  const resolveLowestEffortCached = async (llm: Context['llm'], provider: string, model: string): Promise<string | undefined> => {
    const key = `${provider}/${model}`
    const hit = effortCache.get(key)
    if (hit && Date.now() - hit.at < EFFORT_CACHE_TTL) return hit.effort
    const effort = await resolveLowestEffort(llm, provider, model)
    if (effort !== undefined) effortCache.set(key, { effort, at: Date.now() })
    return effort
  }

  // 设置页命名空间:组合层配置作为 base,用户在 设置→插件配置 中的修改实时生效。
  // 按能力探测分派,保证同一份构建跨版本:
  //  - 0.2.0 起 ctx.settings 是 SettingsForms:按插件导出的 Config schema 自动
  //    生成配置表单(namespace = 组合行 id)。volatile 字段经引用 cell 原位更新,
  //    插件不重挂载——current() 在读取时展开 cell 即可,无需注册命名空间。
  //    这里同时关闭宿主的原生自动表单(auto:false),避免与设置卡重复;
  //  - settings.installSection 是函数(0.1.2-alpha.5+ / 0.1.2-rc.1)→ 新 API;
  //  - 否则(0.1.0-rc.x / 0.1.1-rc.x)→ 旧独立函数的等价内联
  //    (register{base} + setSource + watch + 卸载回落 entry,对照 0.1.0-rc.7 实现);
  //  - settings 服务整体缺席 → current 保持组合层配置,行为与更早版本一致。
  let current = (): Config => readConfig(config)
  ctx.inject(['settings'], (sctx) => {
    const settings = (sctx as unknown as {
      settings?: {
        configure?: (presentation: { auto?: boolean }, owner?: unknown) => () => void
        installSection?: (c: Context, ns: string, schema: SettingsSchemaLike, base: Config, hooks: SettingsHooks) => void
        register?: (ns: string, schema: SettingsSchemaLike, opts: { base: Config }) => { get(): Config; watch(fn: () => void): () => void }
      }
    }).settings
    if (!settings) return
    if (typeof settings.configure === 'function') {
      // 0.2.x:声明本插件自带设置卡。`auto:false` 在 0.2.0 的语义是「关闭宿主按
      // Config schema 自动生成的原生表单页」;0.2.1 起该页已无客户端消费方
      // (全库只剩 schema 字段定义,没有任何 UI 读取 autoGenerate),所以这条调用
      // 现在只作**显式意图声明**:告诉宿主这个插件自己渲染设置面。保留它让两代
      // 宿主行为一致,未来若恢复消费方语义也仍然正确。
      ctx.effect(() => settings.configure!({ auto: false }, (ctx as unknown as { fiber?: unknown }).fiber))
    }
    if (typeof settings.installSection === 'function') {
      settings.installSection(ctx, NS, Config, config, {
        setSource: (source) => {
          current = () => readConfig(source())
        },
        onChange: () => {},
      })
      return
    }
    if (typeof settings.register !== 'function') return // 0.2.0:配置由 volatile cell 承载
    const scope = settings.register(NS, Config, { base: config })
    current = () => readConfig(scope.get())
    const disposeWatch = scope.watch(() => {
      current = () => readConfig(scope.get())
    })
    ctx.effect(() => () => {
      disposeWatch()
      current = () => readConfig(config)
    })
  })
  // 启动即对初始配置做一次非法枚举告警;请求期配置可能被实时改写,handler 内还会复查。
  warnUnknownEnumConfig(warnedConfigValues, current())

  // 反代/自定义域名部署:dsh 的 `--trusted-host` 进入 core 的
  // `webStartup.trustedHosts`,core 的 /api 围栏据此放行。插件路由自带一套
  // Host 围栏,必须读同一份声明,否则用户已正确配置仍被 403(issue #22)。
  // 服务缺席(旧宿主 / 桌面端)保持空列表,行为与之前一致;webStartup 是不可变
  // 值,读取后缓存即可。非法条目与 core 的加载期校验同口径:丢弃并告警
  // (bare host[:port]、无 userinfo/路径/空白),不把可疑值当授权。
  let trustedHosts: readonly string[] = []
  ctx.inject(['webStartup'], (sctx) => {
    const startup = (sctx as unknown as { webStartup?: { trustedHosts?: unknown } }).webStartup
    const declared = Array.isArray(startup?.trustedHosts) ? startup.trustedHosts : []
    const accepted: string[] = []
    const rejected: string[] = []
    for (const entry of declared) {
      if (typeof entry !== 'string' || entry.trim() === '') continue
      if (isCanonicalAuthority(entry)) accepted.push(entry)
      else rejected.push(entry)
    }
    if (rejected.length > 0) {
      console.warn(`[${name}] 忽略 core trustedHosts 中的非法条目(需为 bare host[:port]):${rejected.join(', ')}`)
    }
    trustedHosts = accepted
    // 服务被撤销时同步复位,避免继续放行旧声明。
    sctx.effect(() => () => {
      trustedHosts = []
    })
  })

  // 路由挂载状态。mounted 必须**同步**置位:webServer 与 httpServer 若同时存在
  // (哪怕是两个不同对象),两个 inject 回调都会触发,只有同步标志能挡住第二次
  // 注册——按对象身份比较会漏挡,导致路由被注册两遍。
  // 同时它随 effect 生命周期复位:服务 dispose→re-register 时 inject 回调再次
  // 触发,能重新挂载,而不是从此缺席到插件整体重载。
  let mounted = false
  // 监听协议:core 用它归一 Host 的默认端口(:80/:443);webServer 缺席或旧宿主按 http。
  let listenerProtocol: CarrierProtocol = 'http:'
  const mount = (server: WebRouteService | undefined) => {
    if (!server || mounted) return
    mounted = true
    // 协议以 webServer 的声明为准;旧 httpServer 没有该字段,保持既有值。
    if (server.protocol !== undefined) listenerProtocol = server.protocol === 'https:' ? 'https:' : 'http:'
    ctx.effect(() => {
      // 两条路由都会使用宿主的模型额度。0.3 由 WebServer 验证登录，
      // 已认证的非 owner 也不能代用额度。旧宿主仍执行原有来源校验。
      const register = (path: string, run: typeof handler) => server.register({
        kind: 'exact', path, auth: 'required',
        handler(req, res, peer) {
          if (peer !== undefined && peer.principal.kind !== 'owner') {
            writeJson(res, 403, { ok: false, error: '只有宿主所有者可以调用提示词优化' })
            return
          }
          return run(req, res)
        },
      })
      const disposeOptimize = register(ROUTE_PATH, handler)
      const disposeTest = register(TEST_ROUTE_PATH, testHandler)
      console.log(`[${name}] loaded, POST ${ROUTE_PATH}`)
      return () => {
        mounted = false
        disposeOptimize()
        disposeTest()
      }
    })
  }
  ctx.inject(['webServer'], (sctx) => {
    const server = (sctx as unknown as { webServer?: WebRouteService }).webServer
    // 即使路由已由 httpServer 先挂载,webServer 的协议声明仍以它为准(core 同源)。
    if (server?.protocol !== undefined) listenerProtocol = server.protocol === 'https:' ? 'https:' : 'http:'
    mount(server)
  })
  ctx.inject(['httpServer'], (sctx) => mount((sctx as unknown as { httpServer?: WebRouteService }).httpServer))
  ctx.effect(() => {
    const timer = setTimeout(() => {
      if (!mounted) {
        console.error(`[${name}] 未找到 webServer/httpServer 服务,路由未注册——当前 dsh 版本可能不兼容`)
      }
    }, 10_000)
    return () => clearTimeout(timer)
  })

  async function handler(req: IncomingMessage, res: ServerResponse) {
      if (req.method !== 'POST') {
        writeJson(res, 405, { ok: false, error: 'Method Not Allowed' })
        return
      }
      if (!assertTrustedOrigin(req, res, trustedHosts, listenerProtocol)) return
      // 并发防线:在途优化已达上限时直接 429(每次调用都是真实计费调用)。
      // 计数在下方 try/finally 里配对释放,任何路径(含提前 return)都不会泄漏。
      if (inFlightOptimizes >= MAX_CONCURRENT_OPTIMIZES) {
        writeJson(res, 429, {
          ok: false,
          error: `同时进行的优化已达上限(${MAX_CONCURRENT_OPTIMIZES} 个),请稍后再试。`,
        })
        return
      }
      inFlightOptimizes += 1
      try {
        await handleOptimize(req, res)
      } finally {
        inFlightOptimizes -= 1
      }
  }

  async function handleOptimize(req: IncomingMessage, res: ServerResponse) {
      // 客户端在响应结束前断开连接时,中止模型调用。
      // 注意:必须用 res 的 close;req 的 close 在请求体读完就会触发,不代表断连。
      const abort = new AbortController()
      res.on('close', () => {
        if (!res.writableEnded) abort.abort()
      })

      try {
        const body = await readBodyOrReply(req, res)
        if (!body) return
        const text = asOptionalString(body.text)
        // 会话标注:客户端带来的会话 id(发起优化的会话)优先;缺席(旧版宿主
        // 槽位不投递 sessionId、CLI 直调等)回落合成 id——标注恒存在,保证
        // opencode 等要求会话头的提供方在任何路径上都能路由成功。
        const sessionId = asOptionalString(body.sessionId) ?? ONESHOT_SESSION_ID
        if (!text) {
          writeJson(res, 400, { ok: false, error: '提示词内容为空' })
          return
        }

        const cfg = current()
        // 宽松 schema 的配套归一化:未知枚举值一律回落默认,保证旧版设置文档可用
        //(非法值会先告警一次,见 warnUnknownEnumConfig)。
        warnUnknownEnumConfig(warnedConfigValues, cfg)
        const language: OutputLanguage = cfg.language === 'en' ? 'en' : 'zh'
        const mode: OptimizerMode = cfg.mode === 'fast' ? 'fast' : 'full'
        const route = await resolveRoute(ctx, cfg.model, asOptionalString(body.provider), asOptionalString(body.model))
        if (!route) {
          writeJson(res, 409, {
            ok: false,
            error: '未找到可用模型，请先在「设置 → 模型」中配置提供方，或在提示词优化插件中固定模型',
          })
          return
        }
        // 回退模型链:设置里配了 fallbackModel('provider/model')时追加一条备用路由。
        // 仅当某次尝试还没向客户端推送过任何 delta 就失败时才换路由重试——
        // 客户端已经看到部分内容后再换路由,输出会变成两个模型的拼接。
        const routes = [route]
        const fallbackRaw = asOptionalString(cfg.fallbackModel)
        if (fallbackRaw) {
          const slash = fallbackRaw.indexOf('/')
          if (slash > 0 && slash < fallbackRaw.length - 1) {
            const fb = { provider: fallbackRaw.slice(0, slash), model: fallbackRaw.slice(slash + 1) }
            if (fb.provider !== route.provider || fb.model !== route.model) routes.push(fb)
          }
        }

        // 设置里关掉「携带上下文」时,即使客户端带了 context 也忽略(Host 侧硬开关)。
        const context = cfg.includeContext === false ? undefined : parseContextInput(body.context)
        // 轻量记忆链:上一轮优化结果,截断到 1500 字符(它只是延续参考,不是优化对象)。
        // 与 context 一样跟随「携带上下文」开关——关闭后不带任何会话衍生材料。
        const previousRaw = cfg.includeContext === false ? undefined : asOptionalString(body.previous)
        const previous = previousRaw ? (previousRaw.length > 1500 ? `${previousRaw.slice(0, 1500)}…` : previousRaw) : undefined
        // 0.2.0 把消息源联合收窄为 user/model/tool/system-prompt,但运行时按
        // merge-extensible 容忍未知源(插件署名仍是最直接的审计信息);保留
        // kind:'plugin' 形状,以结构断言跨过两代类型定义。
        const message = {
          id: `prompt-optimizer-${crypto.randomUUID()}`,
          role: 'user',
          content: [{ type: 'text', text: buildUserPayload(text, language, context, previous) }],
          source: { kind: 'plugin', plugin: name },
        } as unknown as Message
        // 策略分叉:有上下文走「提炼目的 + 润色」(不套模板),无上下文走「结构模板」改写。
        const system = buildSystemPrompt(language, mode, context?.length ? 'intent' : 'template')
        // 输出上限跟随输入长度:优化结果体量与草稿正相关(完整模式还多一段分析),
        // 长草稿撞固定上限会被截断。取配置值与「输入估算 × 模式系数」的较大者,32768 封顶。
        const maxTokens =
          cfg.autoMaxTokens === false
            ? cfg.maxTokens
            : Math.min(32768, Math.max(cfg.maxTokens, Math.ceil(estimateTokens(text) * (mode === 'fast' ? 1.5 : 2))))
        // 推理强度:默认钳到该模型支持的最低档(优化是格式化元任务,高推理只会拉长
        // 首 token 前的空等),按路由逐次解析;仅显式配置 'session' 时透传会话选择。
        // 无法确定最低档(目录失败/模型不暴露推理)时回退到会话值,不冒险乱发。
        const sessionEffort = asOptionalString(body.reasoningEffort)
        // 宽松 schema 的配套归一化:仅 'session' 视为跟随会话,其余(含缺省)都钳最低档。
        const preferSessionEffort = cfg.reasoningEffort === 'session'

        // 阶段二:流式响应。delta 逐段推送(SSE),done 携带最终解析结果;
        // 此阶段响应头已发出,模型错误也走事件通道,无法再改状态码。
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          'x-accel-buffering': 'no',
        })
        const send = (event: Record<string, unknown>) => {
          if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`)
        }
        // SSE 心跳:首 token 前可能长时间无字节,反代/隧道会按空闲超时掐连接。
        // 注释帧(`:` 开头)被现有客户端解析器忽略(它只认 `data:` 行)。
        const heartbeat = setInterval(() => {
          if (!res.destroyed && !res.writableEnded) res.write(': ping\n\n')
        }, SSE_HEARTBEAT_MS)
        // 超时兜底:模型挂死时中止调用并通知客户端(timedOut 与客户端断连共用 abort,靠标志位区分)。
        const timeoutSec = cfg.timeoutSeconds ?? 120
        let timedOut = false
        const timer = setTimeout(() => {
          timedOut = true
          abort.abort()
        }, timeoutSec * 1000)
        try {
          let sentAny = false
          let used = routes[0]
          let raw: { text: string; truncated: boolean } | null = null
          let lastError: unknown = null
          // O12:主路由零产出失败而启用回退时,把失败原因带给客户端(徽章 tooltip 展示)。
          let fallbackReason: string | undefined
          for (const attempt of routes) {
            used = attempt
            try {
              const options: GenerateOptions = {
                provider: attempt.provider,
                model: attempt.model,
                system,
                messages: [message],
                maxTokens,
                temperature: cfg.temperature ?? 0.2,
                signal: abort.signal,
                // 会话标注恒存在:客户端会话 id 优先(会话级计量正确归属),
                // 缺席回落合成 id。opencode 等提供方要求会话头(x-opencode-session,
                // 由 pi-ai 适配器按 GenerateOptions.sessionId 注入),缺失会被
                // API 以「缺少请求头」拒绝;其余适配器仅作模型不可见的传输
                // 元数据处理,不外发。
                sessionId: sessionId as GenerateOptions['sessionId'],
              }
              let effort = sessionEffort
              if (!preferSessionEffort) {
                effort = (await resolveLowestEffortCached(ctx.llm, attempt.provider, attempt.model)) ?? sessionEffort
              }
              if (effort) {
                options.reasoningEffort = effort as GenerateOptions['reasoningEffort']
              }
              // 思考块过滤:推理模型把 <think>…</think> 当正文输出(内含复述的
              // 标记字样),剥掉后客户端的实时预览与最终解析都只见到真实内容。
              const thinkFilter = createThinkFilter()
              raw = await collectText(ctx.llm.stream(options), (delta) => {
                sentAny = true
                const clean = thinkFilter.push(delta)
                if (clean) send({ type: 'delta', text: clean })
              })
              const thinkTail = thinkFilter.flush()
              if (thinkTail) send({ type: 'delta', text: thinkTail })
              lastError = null
              break
            } catch (error) {
              lastError = error
              if (timedOut || abort.signal.aborted || sentAny) break
              if (attempt !== routes[routes.length - 1]) {
                fallbackReason = error instanceof Error ? error.message : String(error)
                console.error(`[${name}] 主路由 ${attempt.provider}/${attempt.model} 失败,尝试回退路由:`, error)
              }
            }
          }
          if (raw) {
            const parsed = parseOptimizerOutput(raw.text, mode)
            send({
              type: 'done',
              ...parsed,
              truncated: raw.truncated,
              provider: used.provider,
              model: used.model,
              fallbackUsed: used !== routes[0],
              ...(fallbackReason ? { fallbackReason } : {}),
            })
          } else if (timedOut) {
            send({
              type: 'error',
              error: `优化超时:${timeoutSec} 秒内未生成完毕。可在 设置的插件页「提示词优化」 中调高「超时时间」。`,
            })
          } else if (!abort.signal.aborted && lastError) {
            const message = lastError instanceof Error ? lastError.message : String(lastError)
            console.error(`[${name}] optimize failed:`, lastError)
            send({ type: 'error', error: message })
          }
        } finally {
          clearTimeout(timer)
          clearInterval(heartbeat)
        }
        res.end()
      } catch (error) {
        if (abort.signal.aborted) return // 客户端已断开,无需应答
        const message = error instanceof Error ? error.message : String(error)
        console.error(`[${name}] optimize failed:`, error)
        // SSE 阶段(res.writeHead(200) 之后)出错时不能再改状态码:writeJson 内部
        // 已按 headersSent 跳过,这里只是避免调用方误以为已应答。
        writeJson(res, 502, { ok: false, error: message })
        if (!res.writableEnded) res.end()
      }
  }

  /** 模型连通性测试:按同一套路由解析发一个 32 token 封顶的探活调用,20s 超时。结果(含失败)一律 200 返回,ok 标志区分。 */
  async function testHandler(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== 'POST') {
      writeJson(res, 405, { ok: false, error: 'Method Not Allowed' })
      return
    }
    if (!assertTrustedOrigin(req, res, trustedHosts, listenerProtocol)) return
    const body = await readBodyOrReply(req, res)
    if (!body) return
    const cfg = current()
    const route = await resolveRoute(ctx, cfg.model, asOptionalString(body.provider), asOptionalString(body.model))
    if (!route) {
      writeJson(res, 409, {
        ok: false,
        error: '未找到可用模型，请先在「设置 → 模型」中配置提供方，或在提示词优化插件中固定模型',
      })
      return
    }
    const abort = new AbortController()
    res.on('close', () => {
      if (!res.writableEnded) abort.abort()
    })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      abort.abort()
    }, 20_000)
    const started = Date.now()
    try {
      // 同上:插件署名的消息源以结构断言跨版本。
      const message = {
        id: `prompt-optimizer-test-${crypto.randomUUID()}`,
        role: 'user',
        content: [{ type: 'text', text: 'ping' }],
        source: { kind: 'plugin', plugin: name },
      } as unknown as Message
      const result = await collectText(
        ctx.llm.stream({
          provider: route.provider,
          model: route.model,
          messages: [message],
          maxTokens: 32,
          signal: abort.signal,
          // 探活没有真实会话,标注一个固定合成 id:opencode 等提供方要求
          // 会话头(x-opencode-session,适配器按 sessionId 注入),缺失会被
          // API 以「缺少请求头」拒绝;固定值让探活稳定路由到同一桶。
          sessionId: 'prompt-optimizer-connectivity-test' as GenerateOptions['sessionId'],
        }),
      )
      writeJson(res, 200, {
        ok: true,
        provider: route.provider,
        model: route.model,
        latencyMs: Date.now() - started,
        reply: result.text.slice(0, 80),
      })
    } catch (error) {
      if (timedOut) {
        writeJson(res, 200, { ok: false, error: '连接测试超时(20s 无响应)' })
      } else if (!abort.signal.aborted) {
        writeJson(res, 200, { ok: false, error: error instanceof Error ? error.message : String(error) })
      }
    } finally {
      clearTimeout(timer)
    }
  }
}
