/**
 * 槽位注册守卫回归测试。
 *
 * 背景:0.2.1-rc.2 起 `settings.plugin.item` 已从上游彻底移除(运行时 bundle 与
 * npm 包双向确认),而 `SlotCore.register` 对**未声明**槽位是同步抛错:
 *   slot "settings.plugin.item" is not declared (a parent entry's children table must declare it)
 *
 * 旧实现把 `settings.plugins.tab` 与 `settings.plugin.item` 两个注册放进同一个
 * `slots.inject` 回调:回调只在**其中一个**槽位被声明时触发,于是 0.2.1 上
 * 「先注册 tab 成功、再注册 item 抛错」,而 `slots.inject` 的异常会被
 * `queueMicrotask(() => { throw failure })` 抛成页面级未捕获异常。
 *
 * 本测试用真实的 `@deepseek-ai/dsh-client-ui-slots` 的 `SlotCore` 固化这条边界:
 *  - 未声明槽位注册必须抛错(证明这不是假想问题);
 *  - 各自守卫后两边都安全。
 *
 * 运行:`npm run build` 后执行 `npm test`。
 */
import assert from 'node:assert/strict'

import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

// 0.3 起 ui-slots 的 Node 入口只提供空 Host。像浏览器一样执行已发布的
// /client 注册工厂，确保测试覆盖真实 SlotCore 和插件打包后的入口。
async function loadClient(specifier, id) {
  let factory
  globalThis.window = {
    __ModuleLoader__: {
      load(registration) {
        if (registration.id === id) factory = registration.factory
      },
    },
  }
  try {
    await import(specifier)
    assert.equal(typeof factory, 'function', `client bundle 必须以包名注册 loader id:${id}`)
    return factory((name) => {
      if (name === 'react' || name === 'react/jsx-runtime') return {}
      throw new Error(`unexpected require(${name})`)
    })
  } finally {
    delete globalThis.window
  }
}

const { SlotCore } = await loadClient('@deepseek-ai/dsh-client-ui-slots/client', '@deepseek-ai/dsh-client-ui-slots')
const { apply } = await loadClient('../lib/client.js', pkg.name)

/** 造一个只声明了 `settings.plugins.tab` 的父条目(模拟 0.2.1 宿主)。 */
function host021() {
  const core = new SlotCore()
  core.register(
    { name: 'root', children: { 'settings.plugins.tab': { kind: 'list', scope: 'root' } } },
    () => null,
  )
  return core
}

// s1. 未声明槽位上的注册确实抛错(上游行为基线,防止本测试前提失效)
{
  const core = host021()
  assert.throws(
    () => core.register({ name: 'settings.plugin.item', key: 'prompt-optimizer' }, () => null),
    /is not declared/,
    '未声明槽位必须抛错——若上游改成静默忽略,本测试需重新评估',
  )
  console.log('✓ s1 未声明槽位注册抛错(前提成立)')
}

// s2. 旧实现(共用回调)在 0.2.1 上会抛错
{
  const core = host021()
  let threw = null
  try {
    core.register({ name: 'settings.plugins.tab', id: 'prompt-optimizer', order: 30, label: () => 'x' }, () => null)
    core.register({ name: 'settings.plugin.item', key: 'prompt-optimizer' }, () => null)
  } catch (error) {
    threw = error
  }
  assert.ok(threw, '共用回调的旧写法必须在 0.2.1 上抛错')
  assert.match(threw.message, /settings\.plugin\.item.*is not declared/)
  console.log('✓ s2 旧共用回调写法在 0.2.1 上抛错')
}

// s3. 修复后(各自守卫)两个槽位都安全,且已声明的那个正常入账
{
  const core = host021()
  const result = {}
  if (core.specDynamic('settings.plugins.tab') !== undefined) {
    core.register({ name: 'settings.plugins.tab', id: 'prompt-optimizer', order: 30, label: () => 'x' }, () => null)
    result.tab = 'registered'
  } else result.tab = 'skipped'
  if (core.specDynamic('settings.plugin.item') !== undefined) {
    core.register({ name: 'settings.plugin.item', key: 'prompt-optimizer' }, () => null)
    result.item = 'registered'
  } else result.item = 'skipped'
  assert.deepEqual(result, { tab: 'registered', item: 'skipped' })
  assert.equal(core.entries('settings.plugins.tab').length, 1, 'tab 注册应入账')
  console.log('✓ s3 各自守卫后两槽位都安全')
}

// s4. 反向:0.1.x 宿主只声明 settings.plugin.item 时,tab 分支必须安全跳过
{
  const core = new SlotCore()
  core.register(
    { name: 'root', children: { 'settings.plugin.item': { kind: 'keyed', scope: 'root' } } },
    () => null,
  )
  const result = {}
  if (core.specDynamic('settings.plugins.tab') !== undefined) result.tab = 'registered'
  else result.tab = 'skipped'
  if (core.specDynamic('settings.plugin.item') !== undefined) {
    core.register({ name: 'settings.plugin.item', key: 'prompt-optimizer' }, () => null)
    result.item = 'registered'
  } else result.item = 'skipped'
  assert.deepEqual(result, { tab: 'skipped', item: 'registered' })
  console.log('✓ s4 0.1.x 宿主上 tab 分支安全跳过')
}

// 驱动真实插件，记录它实际注册的槽位和寻址键。
const bundle = 'plugins.bundle.config'
const tab = 'settings.plugins.tab'
const item = 'settings.plugin.item'
function registerSettings(core) {
  const injectedKeys = []
  const registrations = []
  const ctx = {
    inject() {},
    connection: {},
    slots: {
      inject(key, callback) {
        injectedKeys.push(key)
        if (core.specDynamic(key)) return callback()
        return () => {}
      },
      register(options, component) {
        registrations.push(options)
        return core.register(options, component)
      },
    },
  }
  assert.doesNotThrow(() => apply(ctx))
  assert.deepEqual(injectedKeys.sort(), [item, tab, bundle].sort(), '设置槽位必须各自独立 inject')
  return registrations
}

// s5. 覆盖旧设置入口、新插件详情及两个入口并存的版本。
for (const declared of [[item], [tab], [bundle, tab], [bundle]]) {
  const core = new SlotCore()
  const children = Object.fromEntries(declared.map(name => [
    name, { kind: name === tab ? 'list' : 'keyed', scope: 'root' },
  ]))
  core.register({ name: 'root', children }, () => null)
  const registrations = registerSettings(core)
  assert.deepEqual(registrations.map(r => r.name).sort(), [...declared].sort())
  for (const { name, key, id } of registrations) {
    assert.equal(core.entries(name).length, 1)
    assert.equal(key ?? id, name === bundle ? pkg.name : 'prompt-optimizer')
  }
}
console.log('✓ s5 真实 apply() 在 0.1 / 0.2 / 0.3 各设置入口独立注册，详情页按包名寻址')

// s6. RC2 的内置插件按 item.id 提供独立控件。第三方包仍只在自己的详情页挂载设置。
{
  const core = new SlotCore()
  const control = 'plugins.item.control'
  core.register({ name: 'root', children: {
    'plugins.item': { kind: 'list', scope: 'root' },
    [control]: { kind: 'keyed', scope: 'root' },
    [bundle]: { kind: 'keyed', scope: 'root' },
  } }, () => null)
  core.register({ name: control, key: 'built-in' }, () => null)
  const existing = core.entries(control).slice()
  assert.deepEqual(registerSettings(core).map(({ name, key }) => [name, key]), [[bundle, pkg.name]])
  assert.deepEqual(core.entries(control), existing)
  assert.equal(core.entries('plugins.item').length, 0)
  assert.equal(core.entries(bundle).length, 1)
  console.log('✓ s6 RC2 内置控件与第三方设置并存，设置卡仅挂载一次')
}

console.log('slot-guard: all passed')
