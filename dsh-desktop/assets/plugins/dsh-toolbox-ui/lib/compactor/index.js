import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { loaderOf } from '../host-runtime.js'
import { applyRemoteMethods } from '../remote-wiring.js'
import { COMPACTOR_METHODS, COMPACTOR_SERVICE } from '../rpc-contract.js'
import { commitPatch, readPatch, withPatchWrite } from '../patch-store.js'
import { composedPluginConfig, composedRow } from '../profile-composition.js'
import { pluginPatchIdentity } from '../plugin-config-patch.js'
import {
  COMPACTOR_MODES,
  DEFAULT_COMPACTOR_CONFIG,
  FILTER_CATEGORIES,
  SUPPORTED_FILTERS,
  SUPPORTED_TOOLS,
  applyCompactorSettingsPatch,
  assertCompactorSettingsPayload,
  readCompactorConfig,
  readCompactorConfigFromPatch,
  sameCompactorSettings,
  setCompactorConfigInPatch,
} from './config.js'
import { filterSpecsForStatus } from './registry.js'
import { detectHostVersion } from './host-version.js'
import { createWasmCompactor } from './wasm-host.js'
import { CompactorSidecarStore } from './sidecar.js'
import { CompactorAuditLog } from './audit.js'
import { installCompactorHook } from './post-execute.js'
import { createRecallToolManager } from './recall-tool.js'
import { normalizeEvaluationStart, SessionCompactionEvaluator } from './evaluation.js'

function liveSessionIds(ctx) {
  let registry
  try {
    registry = typeof ctx?.get === 'function' ? ctx.get('agents') : ctx?.agents
  } catch {
    registry = ctx?.agents
  }
  if (typeof registry?.list !== 'function') {
    throw new Error('宿主没有提供 agents 会话注册表：无法确认评估目标会话')
  }
  const ids = new Set()
  for (const agent of registry.list() ?? []) {
    const id = agent?.session?.id
    if (typeof id === 'string' && id.length > 0 && id !== 'standalone') ids.add(id)
  }
  return ids
}

function resolveEvaluationTarget(ctx) {
  let live
  try {
    live = liveSessionIds(ctx)
  } catch (cause) {
    return {
      ok: false,
      sessionId: null,
      reason: 'registry-unavailable',
      message: `无法确认评估目标会话：${String(cause?.message ?? cause)}`,
    }
  }
  if (live.size === 1) {
    return { ok: true, sessionId: [...live][0], reason: null, message: null }
  }
  if (live.size === 0) {
    return {
      ok: false,
      sessionId: null,
      reason: 'no-live-session',
      message: '无法确认评估目标会话：当前没有运行中的会话，会话评估不可用',
    }
  }
  return {
    ok: false,
    sessionId: null,
    reason: 'ambiguous-session',
    message: `无法确认评估目标会话：当前有 ${live.size} 个运行中的会话，无法唯一确认归属；请关闭其他会话后重试`,
  }
}

function requireEvaluationTarget(ctx) {
  const target = resolveEvaluationTarget(ctx)
  if (!target.ok) throw new Error(target.message)
  return target.sessionId
}

function settingsConflict(message = '输出精简设置已在其他窗口更新，请刷新后同步或切换') {
  return Object.assign(new Error(message), { code: 'COMPACTOR_SETTINGS_CONFLICT' })
}

function assertSettingsExpectation(payload, current) {
  if (payload.expectedSettings !== undefined
    && !sameCompactorSettings(payload.expectedSettings, current)) {
    throw settingsConflict()
  }
}

function evaluationView(evaluator, target) {
  if (!target.ok) {
    return {
      evaluation: null,
      evaluationAvailability: { available: false, reason: target.reason },
    }
  }
  const owner = evaluator.boundSessionId()
  if (owner !== null && owner !== target.sessionId) {
    return {
      evaluation: null,
      evaluationAvailability: { available: false, reason: 'other-session' },
    }
  }
  return {
    evaluation: evaluator.status(target.sessionId),
    evaluationAvailability: { available: true, reason: null },
  }
}

function resolveAdmissionContext(runtime) {
  const provided = runtime?.hostContext
  if (provided === undefined) {
    return Object.freeze({ platform: process.platform, hostVersion: detectHostVersion() })
  }
  if (provided === null || typeof provided !== 'object' || Array.isArray(provided)) {
    throw new Error('__compactorRuntime.hostContext 必须是包含 platform 与 hostVersion 的对象')
  }
  if (typeof provided.platform !== 'string' || provided.platform.length === 0) {
    throw new Error('__compactorRuntime.hostContext.platform 必须是非空字符串')
  }
  return Object.freeze({
    platform: provided.platform,
    hostVersion: typeof provided.hostVersion === 'string' && provided.hostVersion.length > 0
      ? provided.hostVersion
      : null,
  })
}

export class OutputCompactorGateway extends TypertRemoteService {
  static inject = ['tools']

  constructor(ctx, config = {}) {
    super(ctx, COMPACTOR_SERVICE)
    this._config = readCompactorConfig(config)
    this._admissionContext = resolveAdmissionContext(config?.__compactorRuntime)
    const runtimeOptions = config?.__compactorRuntime ?? {}
    const createWasm = typeof runtimeOptions.createWasm === 'function'
      ? runtimeOptions.createWasm
      : () => createWasmCompactor(runtimeOptions.wasm)
    this._wasm = createWasm()
    if (!this._wasm || typeof this._wasm.transform !== 'function') {
      throw new Error('输出精简需要真实 WASM 核心')
    }
    this._sidecar = new CompactorSidecarStore({
      ...(config?.__compactorRuntime?.sidecar ?? {}),
      getPolicy: () => this._config.recall,
    })
    this._audit = new CompactorAuditLog(config?.__compactorRuntime?.audit)
    this._evaluation = new SessionCompactionEvaluator({ createWasm: () => createWasm() })
    this._runtimeDiagnostics = []
    this._runtime = {
      getConfig: () => this._config,
      isCurrentConfig: config => this._config === config,
      wasm: this._wasm,
      sidecar: this._sidecar,
      audit: this._audit,
      evaluation: this._evaluation,
      admissionContext: this._admissionContext,
      recallAvailable: agent => this._recall.isAvailable(agent),
      reportDiagnostic: (diagnostic) => {
        if (!diagnostic || typeof diagnostic !== 'object') return
        this._runtimeDiagnostics.push({
          code: typeof diagnostic.code === 'string' && diagnostic.code.length > 0 ? diagnostic.code : 'COMPACTOR_CLEANUP_FAILED',
          message: typeof diagnostic.message === 'string' ? diagnostic.message.slice(0, 240) : '',
          phase: typeof diagnostic.phase === 'string' && diagnostic.phase.length > 0 ? diagnostic.phase : 'cleanup',
          at: typeof diagnostic.at === 'string' ? diagnostic.at : new Date().toISOString(),
        })
        if (this._runtimeDiagnostics.length > 20) this._runtimeDiagnostics.shift()
      },
    }
    this._recall = createRecallToolManager(ctx, this._runtime)
    this._disposeHook = installCompactorHook(ctx, this._runtime)
    this._disposeAgentDisposed = ctx.on('agent/disposed', ({ agent }) => {
      this._evaluation.releaseSession(agent?.session?.id)
    })
    this._recall.sync()
    ctx.effect(() => () => {
      this._disposeAgentDisposed?.()
      this._disposeHook?.()
      this._recall.dispose()
      this._evaluation.dispose()
      this._wasm.dispose()
    }, 'dsh-toolbox.outputCompactor')
    initCompactorRemotes(this)
  }

  ownsTool(name) {
    return this._recall.ownsTool(name)
  }

  async status() {
    const snapshot = await this._configSnapshot()
    const [wasm, sidecar] = [this._wasm.status(), await this._sidecar.usage()]
    const evaluation = evaluationView(this._evaluation, resolveEvaluationTarget(this.ctx))
    return {
      service: COMPACTOR_SERVICE,
      mode: snapshot.live.mode,
      filters: [...snapshot.live.filters],
      recall: structuredClone(snapshot.live.recall),
      effectiveSettings: structuredClone(snapshot.effective),
      persistedSettings: structuredClone(snapshot.persisted),
      liveSettings: structuredClone(snapshot.live),
      runtimeMismatch: !sameCompactorSettings(snapshot.effective, snapshot.live),
      configSource: snapshot.source,
      recallToolRegistered: this._recall.isRegistered(),
      diagnostics: [...this._runtimeDiagnostics.map(entry => ({ ...entry })), ...this._recall.diagnostics()],
      ...evaluation,
      wasm,
      sidecar,
      supportedModes: [...COMPACTOR_MODES],
      supportedFilters: [...SUPPORTED_FILTERS],
      supportedFilterSpecs: filterSpecsForStatus(this._admissionContext),
      supportedCategories: [...FILTER_CATEGORIES],
      supportedTools: [...SUPPORTED_TOOLS],
    }
  }

  async settings() {
    const snapshot = await this._configSnapshot()
    return {
      settings: structuredClone(snapshot.effective),
      effectiveSettings: structuredClone(snapshot.effective),
      persistedSettings: structuredClone(snapshot.persisted),
      liveSettings: structuredClone(snapshot.live),
      runtimeMismatch: !sameCompactorSettings(snapshot.effective, snapshot.live),
      configSource: snapshot.source,
      defaults: structuredClone(DEFAULT_COMPACTOR_CONFIG),
      supportedModes: [...COMPACTOR_MODES],
      supportedFilters: [...SUPPORTED_FILTERS],
      supportedFilterSpecs: filterSpecsForStatus(this._admissionContext),
      supportedCategories: [...FILTER_CATEGORIES],
      supportedTools: [...SUPPORTED_TOOLS],
    }
  }

  async updateSettings(payload) {
    const validated = assertCompactorSettingsPayload(payload)
    const identity = pluginPatchIdentity()
    let persisted = false
    const diagnostics = []
    if (loaderOf(this.ctx)) {
      await withPatchWrite(this.ctx, async () => {
        const state = await readPatch(this.ctx)
        const composed = await composedPluginConfig(this.ctx, identity.id)
        const current = composed === undefined
          ? readCompactorConfigFromPatch(state.content, identity)
          : readCompactorConfig(composed)
        assertSettingsExpectation(payload, current)
        const nextConfig = applyCompactorSettingsPatch(current, validated)
        // Apply only fields the caller explicitly submitted to this instance.
        // Unsubmitted drift (mode, recall, or other rules) remains the other
        // window's setting until the user explicitly switches or calls syncLive.
        const nextLive = applyCompactorSettingsPatch(this._config, validated)
        const nextContent = setCompactorConfigInPatch(state.content, nextConfig, identity, {
          explicit: true,
          authorizeRecall: validated.mode === 'active' && current.recall.enabled === false,
        })
        const committed = await commitPatch(this.ctx, state, nextContent, {
          entryId: identity.id,
          expect: { present: true },
          verifyComposition: (api, patches) => {
            const row = composedRow(api, patches, identity.id)
            if (row === undefined) {
              return { ok: false, reason: `输出精简条目 ${identity.id} 不在最终组合中（被更高层覆盖或未插入）` }
            }
            const effective = readCompactorConfig(row.config)
            if (!sameCompactorSettings(effective, nextConfig)) {
              return {
                ok: false,
                reason: `输出精简配置在最终组合中与本次写入不一致（被更高层配置覆盖：当前 ${effective.mode}/召回${effective.recall.enabled ? '开启' : '关闭'}）`,
              }
            }
            return { ok: true }
          },
          applyLive: () => this._applyLiveConfig(nextLive),
        })
        persisted = committed.persisted
        diagnostics.push(...committed.diagnostics)
      })
    } else {
      assertSettingsExpectation(payload, this._config)
      this._applyLiveConfig(applyCompactorSettingsPatch(this._config, validated))
      diagnostics.push('loader 不可用：仅更新运行期配置，未写入 profile patch')
    }
    const snapshot = await this._configSnapshot()
    return {
      persisted,
      live: 'applied',
      diagnostics,
      settings: structuredClone(snapshot.effective),
      effectiveSettings: structuredClone(snapshot.effective),
      persistedSettings: structuredClone(snapshot.persisted),
      liveSettings: structuredClone(snapshot.live),
      runtimeMismatch: !sameCompactorSettings(snapshot.effective, snapshot.live),
      configSource: snapshot.source,
      recallToolRegistered: this._recall.isRegistered(),
    }
  }

  async stats() {
    await this._audit.flush()
    const sidecar = await this._sidecar.usage()
    const target = resolveEvaluationTarget(this.ctx)
    return {
      ...this._audit.snapshot(),
      ...evaluationView(this._evaluation, target),
      sidecar,
    }
  }

  async startEvaluation(payload) {
    const config = this._config
    if (config.mode === 'off') {
      throw new Error('输出精简处于关闭模式，不能启动会话评估')
    }
    const options = normalizeEvaluationStart(payload, SUPPORTED_FILTERS)
    const sessionId = requireEvaluationTarget(this.ctx)
    const owner = this._evaluation.boundSessionId()
    if (owner !== null && owner !== sessionId) {
      throw new Error('会话评估属于另一个会话，当前会话无权覆盖')
    }
    return {
      persisted: false,
      live: 'armed',
      diagnostics: ['会话评估只保存在内存中，重启或停止后清除'],
      evaluation: this._evaluation.start({
        ...options,
        sessionId,
        baselineFilters: [...config.filters],
        recall: structuredClone(config.recall),
        admissionContext: this._admissionContext,
      }),
      evaluationAvailability: { available: true, reason: null },
    }
  }

  async stopEvaluation() {
    const sessionId = requireEvaluationTarget(this.ctx)
    return {
      persisted: false,
      live: 'stopped',
      diagnostics: [],
      evaluation: this._evaluation.stop(sessionId),
      evaluationAvailability: { available: true, reason: null },
    }
  }

  async syncLive() {
    const diagnostics = []
    let snapshot
    if (loaderOf(this.ctx)) {
      try {
        await withPatchWrite(this.ctx, async () => {
          const current = await this._configSnapshot()
          this._applyLiveConfig(current.effective)
          snapshot = await this._configSnapshot()
        })
      } catch (error) {
        error.diagnostics = [...diagnostics, ...this._recall.diagnostics()]
        throw error
      }
    } else {
      diagnostics.push('loader 不可用：没有可同步的保存设置')
      snapshot = await this._configSnapshot()
    }
    return {
      persisted: false,
      live: 'applied',
      diagnostics,
      settings: structuredClone(snapshot.effective),
      effectiveSettings: structuredClone(snapshot.effective),
      persistedSettings: structuredClone(snapshot.persisted),
      liveSettings: structuredClone(snapshot.live),
      runtimeMismatch: !sameCompactorSettings(snapshot.effective, snapshot.live),
      configSource: snapshot.source,
      recallToolRegistered: this._recall.isRegistered(),
    }
  }

  _applyLiveConfig(nextConfig) {
    const previous = this._config
    this._config = nextConfig
    try {
      this._recall.sync(nextConfig)
    } catch (error) {
      this._config = previous
      throw error
    }
    if (nextConfig.mode === 'off') this._evaluation.stop()
  }

  async _configSnapshot() {
    const live = structuredClone(this._config)
    if (!loaderOf(this.ctx)) {
      return { source: 'runtime', effective: live, persisted: live, live }
    }
    const identity = pluginPatchIdentity()
    const state = await readPatch(this.ctx)
    const persisted = readCompactorConfigFromPatch(state.content, identity)
    const composed = await composedPluginConfig(this.ctx, identity.id)
    const effective = composed === undefined ? persisted : readCompactorConfig(composed)
    return {
      source: composed === undefined ? 'patch' : 'composition',
      effective,
      persisted,
      live,
    }
  }

  async clearSidecar() {
    const result = await this._sidecar.clear()
    this._recall.sync()
    return {
      persisted: true,
      live: 'applied',
      diagnostics: [],
      removed: result.removed,
      recallToolRegistered: this._recall.isRegistered(),
      sidecar: await this._sidecar.usage(),
    }
  }
}

const initCompactorRemotes = applyRemoteMethods(OutputCompactorGateway, COMPACTOR_METHODS)
