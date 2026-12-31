/**
 * 上游契约守卫:把「插件依赖的客户端契约」钉在 sync-types 基线上。
 *
 * 背景:本插件跨 0.1.x / 0.2.x / 0.3.x 多代宿主,只依赖少数稳定面(两个 composer 槽位、
 * 插件详情页槽位、输入框标准 props、模型目录等)。这些面一旦在下一轮上游
 * 版本里被删除或改签名,typecheck 未必报错(很多面是本地结构类型),但运行期
 * 会崩或静默失效。本测试在 CI 里对**已安装的钉版类型包**做字符串级断言:
 *
 *  - 已安装版本必须与 `scripts/sync-types.mjs` 的钉版一致(防止旧 node_modules
 *    让 typecheck/test 悄悄跑在旧基线上——v0.6.1 修过一次同类问题);
 *  - 插件注册的三个槽位、草稿控制和会话事件窗口必须仍有声明;
 *  - 模型目录调用遵循宿主提供的接口。
 *
 * 跑在 `sync:types` 之后(CI 顺序:npm ci → sync:types → typecheck → test)。
 * 缺包时:CI 直接失败,本地跳过——与本仓库 slot-guard 的取舍保持一致。
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { transform } from 'esbuild'

const root = new URL('../', import.meta.url)
const readJson = (rel) => JSON.parse(readFileSync(new URL(rel, root), 'utf8'))
const readText = (rel) => readFileSync(new URL(rel, root), 'utf8')
const pkg = readJson('package.json')

/** 解析 `scripts/sync-types.mjs` 里的 PACKAGES 钉版表。 */
function syncPins() {
  const text = readText('scripts/sync-types.mjs')
  const block = /const PACKAGES = \{([\s\S]*?)\n\}/.exec(text)
  assert.ok(block, 'sync-types.mjs 里找不到 PACKAGES 钉版表')
  const pins = {}
  for (const match of block[1].matchAll(/'([a-z0-9-]+)':\s*'([0-9][^']*)'/g)) pins[match[1]] = match[2]
  assert.ok(Object.keys(pins).length >= 19, `sync-types PACKAGES 解析异常(${Object.keys(pins).length} 项)`)
  return pins
}

const pins = syncPins()
const pinned = pins['dsh-client-ui-slots']
assert.ok(pinned, 'sync-types PACKAGES 缺少 dsh-client-ui-slots 钉版')
assert.equal(pkg.devDependencies['@deepseek-ai/dsh-client-ui-slots'], pinned, 'devDeps 与 sync-types 钉版必须一致')
assert.equal(pkg.devDependencies['@deepseek-ai/dsh-llm'], pinned, 'dsh-llm devDep 必须与类型基线同版本')

/** 本测试依赖的钉版包;缺席说明没跑 sync:types 或依赖装错。 */
const REQUIRED = ['dsh-client-ui-slots', 'dsh-client-ui-conversation', 'dsh-client-ui-settings', 'dsh-client-ui-plugin-manager']
const missing = REQUIRED.filter((name) => !existsSync(new URL(`node_modules/@deepseek-ai/${name}/package.json`, root)))
if (missing.length > 0) {
  const message = `上游契约守卫需要先跑 sync:types(缺少 ${missing.join(', ')})`
  if (process.env.CI === 'true' || process.env.CI === '1') {
    console.error(`upstream-contract: FAIL — ${message}`)
    process.exit(1)
  }
  console.log(`upstream-contract: SKIP(${message})`)
  process.exit(0)
}

// u1. 已安装钉版包版本必须与基线一致(防止旧 node_modules 残留)
{
  const checked = []
  const missingPins = []
  for (const [shortName, version] of Object.entries(pins)) {
    assert.equal(version, pinned, `${shortName} 必须与 ui-slots 钉同一版本`)
    const rel = `node_modules/@deepseek-ai/${shortName}/package.json`
    if (!existsSync(new URL(rel, root))) {
      missingPins.push(shortName)
      continue
    }
    const installed = readJson(rel)
    assert.equal(installed.version, version, `${shortName} 已安装版本 ${installed.version} ≠ 钉版 ${version}`)
    checked.push(shortName)
  }
  assert.deepEqual(missingPins, [], `sync:types 的钉版包必须全部安装到位(缺少 ${missingPins.join(', ')})`)
  const llmVersion = pkg.devDependencies['@deepseek-ai/dsh-llm']
  assert.equal(readJson('node_modules/@deepseek-ai/dsh-llm/package.json').version, llmVersion, 'dsh-llm 已安装版本必须等于 devDep 钉版')
  assert.equal(llmVersion, pinned, 'dsh-llm devDep 必须与类型基线同版本')
  console.log(`✓ u1 钉版包已安装且版本一致(${checked.length} 个 + dsh-llm ${pinned})`)
}

/** 取出 `'slot.name': { ... }` 的整段声明(按花括号配平,不依赖上游排版)。 */
function slotDeclaration(text, slot) {
  const key = new RegExp(`['"]${slot.replaceAll('.', '\\.')}['"]`).exec(text)
  if (!key) return undefined
  const open = text.indexOf('{', key.index)
  if (open < 0) return undefined
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1
    else if (text[i] === '}') {
      depth -= 1
      if (depth === 0) return text.slice(open, i + 1)
    }
  }
  return undefined
}

// u2. 插件注册的两个 composer 槽位仍被声明为 list/session
const conversationSlots = readText('node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/types/client/contract/slots.d.ts')
for (const slot of ['conversation.input.right', 'conversation.input.dock']) {
  const block = slotDeclaration(conversationSlots, slot)
  assert.ok(block, `${slot} 必须仍被声明`)
  assert.match(block, /kind:\s*['"]list['"]/, `${slot} 必须仍为 kind:'list'`)
  assert.match(block, /scope:\s*['"]session['"]/, `${slot} 必须仍为 scope:'session'`)
}
console.log('✓ u2 conversation.input.right / conversation.input.dock 契约不变')

// u3. composer 槽位标准 props(useInput / inputActions)仍有声明
for (const prop of ['useInput', 'inputActions']) {
  assert.match(conversationSlots, new RegExp(`\\b${prop}\\b`), `composer 标准 props 缺少 ${prop}`)
}
assert.match(conversationSlots, /sessionId/, 'composer 标准 props 缺少 sessionId')
console.log('✓ u3 composer 标准 props(useInput/inputActions/sessionId)仍在')

// u3b. 插件读写草稿与发送阶段的依赖面仍在
const inputContract = readText('node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/types/client/contract/input.d.ts')
assert.match(inputContract, /setDraft\(text: string\): void/, 'InputActions.setDraft 签名变化')
assert.match(inputContract, /readonly draft: string/, 'InputState.draft 字段缺失')
assert.match(inputContract, /readonly phase:[^;]*'sending'/, "InputState.phase 缺少 0.2.2 的 'sending'(发送即关闭依赖它)")
assert.match(inputContract, /readonly queue:\s*InboxState\['next-turn'\]/)
console.log("✓ u3b 草稿读写、发送阶段和输入队列均在")

// u4. 第三方插件的配置由插件管理页按 npm 包名渲染。
const manager = 'node_modules/@deepseek-ai/dsh-client-ui-plugin-manager/lib/'
const managerSlots = readText(manager + 'types/client/slot-contract.d.ts')
const bundle = slotDeclaration(managerSlots, 'plugins.bundle.config')
assert.ok(bundle)
assert.match(bundle, /kind:\s*['"]keyed['"]/)
assert.match(bundle, /scope:\s*['"]root['"]/)
assert.match(bundle, /owner:\s*PluginConfigViewProps/)
// 仅检查槽位名会误把声明或列表索引当成详情页渲染。RC2 的内置控件使用 item.id，
// 插件包配置仍由详情页使用包名 .name 寻址。不依赖构建后局部变量的名称。
const managerClient = readText(manager + 'client.js')
assert.match(managerClient, /['"`]plugins\.bundle\.config['"`]\s*,\s*\{\s*view:\s*['"`]page['"`]\s*\}\s*,\s*\{\s*entryKey:\s*[\w$]+\.name\b/,
  '插件详情页应按包名渲染 plugins.bundle.config')
assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'))
assert.ok(!pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-settings-plugins'))
console.log('✓ u4 plugins.bundle.config 类型、运行时和插件清单一致')

// u5. 设置页目录与会话选择是两个独立接口。
const models = readText('node_modules/@deepseek-ai/dsh-api-settings-controller/lib/typert.remote-client.d.ts')
assert.match(models, /'models\/catalog':\s*\(\) => Promise<RemoteResult<ModelCatalog>>/)
const directory = 'node_modules/@deepseek-ai/dsh-client-ui-model-selection/lib/types/client/'
assert.match(readText(directory + 'service.d.ts'), /directoryFor\(sessionId: SessionId\): ModelDirectory/)
assert.match(readText(directory + 'directory.d.ts'), /load\(\): Promise<ModelDirectoryState>/)
console.log('✓ u5 models/catalog 与会话模型选择均在')

const sessions = readText('node_modules/@deepseek-ai/dsh-api-session-controller/lib/types/client/sessions/service.d.ts')
assert.match(sessions, /binding\(id: SessionId\): SessionBinding \| undefined/)
assert.match(sessions, /readonly eventSource: SessionEventSource/)
console.log('✓ u6 会话仍提供事件窗口')

// 纯类型导入会被 esbuild 擦除，可直接测试目录适配器，无需渲染设置卡。
{
  const { code } = await transform(readText('src/client/host-faces.ts'), { loader: 'ts', format: 'esm' })
  const { sessionCatalog } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
  const value = { groups: [{ id: 'local', name: 'Local', models: [] }], failures: [] }
  let modern = { catalog: async () => ({ ok: true, value }) }
  let dotted
  const asked = []
  const legacyCalls = []
  const ctx = {
    get(name) {
      asked.push(name)
      if (name === 'remote:models') return modern
      if (name === 'remote.models') return dotted
      return undefined
    },
    connection: { rpc: { async call(...args) {
      legacyCalls.push(args)
      return { ok: true, value }
    } } },
  }
  assert.deepEqual(await sessionCatalog(ctx), { ok: true, value })
  assert.deepEqual(asked, ['remote:models'], '0.4 起优先冒号分隔的服务名，命中后不再探测旧名')
  dotted = { catalog: async () => ({ ok: true, value }) }
  modern = { catalog: async () => ({ ok: false, error: { message: 'denied' } }) }
  assert.equal((await sessionCatalog(ctx)).error.message, 'denied')
  modern = { catalog: async () => { throw new Error('offline') } }
  await assert.rejects(sessionCatalog(ctx), /offline/)
  assert.deepEqual(legacyCalls, [], '目录拒绝或断线时不能换旧接口重试')
  modern = undefined
  dotted = { catalog: async () => ({ ok: true, value }) }
  assert.deepEqual(await sessionCatalog(ctx), { ok: true, value })
  assert.deepEqual(asked.slice(-2), ['remote:models', 'remote.models'], '新名缺席时才回落点号旧名')
  dotted = undefined
  assert.deepEqual(await sessionCatalog(ctx), { ok: true, value })
  assert.deepEqual(asked.slice(-2), ['remote:models', 'remote.models'])
  assert.deepEqual(legacyCalls, [['/api', 'session/modelCatalog', { args: {} }]])
  console.log('✓ u7 优先 remote:models、回落 remote.models，仅二者都缺席才回退旧目录')
}

console.log('upstream-contract: all passed')
