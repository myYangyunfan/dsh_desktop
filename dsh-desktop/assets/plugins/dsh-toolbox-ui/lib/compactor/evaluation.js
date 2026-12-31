import { estimateTextTokens } from './audit.js'
import { DEFAULT_COMPACTOR_CONFIG, sameFilterSet } from './config.js'
import { matchCommandTemplate } from './matcher.js'
import { planCompaction } from './plan-compaction.js'

const DEFAULT_TTL_MINUTES = 30
const MAX_TTL_MINUTES = 60
const MAX_CALLS = 50
const MAX_BYTES = 8 * 1024 * 1024

function emptyReasonMap() {
  return Object.create(null)
}

export function normalizeEvaluationStart(payload, supportedFilters) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('评估参数必须是对象')
  }
  for (const key of Object.keys(payload)) {
    if (key !== 'candidateFilters' && key !== 'ttlMinutes') {
      throw new Error(`评估参数包含未知字段：${key}`)
    }
  }
  const candidateFilters = payload.candidateFilters
  if (!Array.isArray(candidateFilters) || candidateFilters.length === 0) {
    throw new Error('评估必须显式选择至少一个候选过滤器')
  }
  const normalized = []
  for (const filter of candidateFilters) {
    if (typeof filter !== 'string' || !supportedFilters.includes(filter)) {
      throw new Error(`未知的评估过滤器：${String(filter)}`)
    }
    if (!normalized.includes(filter)) normalized.push(filter)
  }
  const ttlMinutes = payload.ttlMinutes === undefined ? DEFAULT_TTL_MINUTES : payload.ttlMinutes
  if (!Number.isInteger(ttlMinutes) || ttlMinutes < 1 || ttlMinutes > MAX_TTL_MINUTES) {
    throw new Error(`评估时限必须是 1–${MAX_TTL_MINUTES} 分钟的整数`)
  }
  return { candidateFilters: normalized, ttlMinutes }
}

export class SessionCompactionEvaluator {
  constructor({ wasm, createWasm, now = () => Date.now() } = {}) {
    if (wasm !== undefined && (wasm === null || typeof wasm.transform !== 'function')) {
      throw new Error('会话评估需要真实 WASM 核心')
    }
    if (wasm === undefined && typeof createWasm !== 'function') {
      throw new Error('会话评估需要真实 WASM 核心')
    }
    this._staticWasm = wasm ?? null
    this._wasmFactory = wasm === undefined ? createWasm : null
    this.wasm = wasm ?? null
    this._ownsWasm = false
    this.now = now
    this.state = 'off'
    this.ttlMinutes = DEFAULT_TTL_MINUTES
    this.expiresAtMs = null
    this.candidateFilters = []
    this.baselineFilters = []
    this.sessionId = null
    this.recall = null
    this.admissionContext = null
    this.lastError = null
    this._resetSummary()
  }

  _resetSummary() {
    this.summary = {
      observedCalls: 0,
      observedBytes: 0,
      evaluatedCalls: 0,
      unevaluatedCalls: 0,
      baselineFinalBytes: 0,
      candidateFinalBytes: 0,
      deltaBytes: 0,
      baselineFinalTokens: 0,
      candidateFinalTokens: 0,
      deltaTokens: 0,
      byReason: emptyReasonMap(),
      unevaluatedByReason: emptyReasonMap(),
      byBaseline: emptyReasonMap(),
      byCandidate: emptyReasonMap(),
      baselineElapsedMs: 0,
      candidateElapsedMs: 0,
      baselineFactsChecked: 0,
      baselineFactsFailed: 0,
      candidateFactsChecked: 0,
      candidateFactsFailed: 0,
    }
  }

  _acquireWasm() {
    if (this._wasmFactory !== null) {
      const created = this._wasmFactory()
      if (!created || typeof created.transform !== 'function') {
        throw new Error('会话评估需要真实 WASM 核心')
      }
      return { wasm: created, owned: true }
    }
    if (!this._staticWasm) throw new Error('会话评估需要真实 WASM 核心')
    return { wasm: this._staticWasm, owned: false }
  }

  _releaseOwnedWasm() {
    if (this._ownsWasm && this.wasm && typeof this.wasm.dispose === 'function') {
      this.wasm.dispose()
    }
    this._ownsWasm = false
    this.wasm = this._staticWasm
  }

  _clearRun() {
    this.sessionId = null
    this.expiresAtMs = null
    this.candidateFilters = []
    this.baselineFilters = []
    this.recall = null
    this.admissionContext = null
    this.lastError = null
    this.ttlMinutes = DEFAULT_TTL_MINUTES
    this._resetSummary()
  }

  _releaseRun(state) {
    this.state = state
    this._clearRun()
    this._releaseOwnedWasm()
  }

  start(options) {
    if (typeof options?.sessionId !== 'string' || options.sessionId.length === 0 || options.sessionId === 'standalone') {
      throw new Error('会话评估需要宿主确认的目标会话')
    }
    this._expireIfNeeded()
    if ((this.state === 'armed' || this.state === 'active')
      && this.sessionId !== null
      && this.sessionId !== options.sessionId) {
      throw new Error('会话评估属于另一个会话，当前会话无权覆盖')
    }
    const baselineFilters = Array.isArray(options.baselineFilters) ? [...options.baselineFilters] : []
    if (sameFilterSet(options.candidateFilters, baselineFilters)) {
      throw new Error('候选过滤器组合不能与当前配置相同，请至少增加或移除一项')
    }
    const acquired = this._acquireWasm()
    this._releaseOwnedWasm()
    this.wasm = acquired.wasm
    this._ownsWasm = acquired.owned
    const now = this.now()
    this.state = 'armed'
    this.ttlMinutes = options.ttlMinutes
    this.expiresAtMs = now + options.ttlMinutes * 60_000
    this.candidateFilters = [...options.candidateFilters]
    this.baselineFilters = baselineFilters
    this.sessionId = options.sessionId
    this.recall = options.recall && typeof options.recall === 'object'
      ? structuredClone(options.recall)
      : structuredClone(DEFAULT_COMPACTOR_CONFIG.recall)
    this.admissionContext = options.admissionContext && typeof options.admissionContext === 'object'
      ? { platform: options.admissionContext.platform, hostVersion: options.admissionContext.hostVersion ?? null }
      : undefined
    this.lastError = null
    this._resetSummary()
    return this.status()
  }

  _assertTarget(sessionId) {
    if (sessionId !== undefined && this.sessionId !== null && sessionId !== this.sessionId) {
      throw new Error('会话评估属于另一个会话，当前会话无权查询或停止')
    }
  }

  stop(sessionId) {
    this._expireIfNeeded()
    this._assertTarget(sessionId)
    this._releaseRun('stopped')
    return this.status()
  }

  _expireIfNeeded() {
    if ((this.state === 'armed' || this.state === 'active') && this.now() >= this.expiresAtMs) {
      this._releaseRun('expired')
      return true
    }
    return false
  }

  releaseSession(sessionId) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) return false
    this._expireIfNeeded()
    if ((this.state === 'armed' || this.state === 'active') && this.sessionId === sessionId) {
      this._releaseRun('stopped')
      return true
    }
    return false
  }

  boundSessionId() {
    this._expireIfNeeded()
    return this.state === 'armed' || this.state === 'active' ? this.sessionId : null
  }

  shouldRun(sessionId) {
    this._expireIfNeeded()
    if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId === 'standalone') return false
    return (this.state === 'armed' || this.state === 'active') && this.sessionId === sessionId
  }

  _bind(sessionId) {
    if (this.state === 'armed' && this.sessionId === sessionId) {
      this.state = 'active'
    }
    return this.state === 'active' && this.sessionId === sessionId
  }

  _budgetReason(bytes) {
    if (this.summary.observedCalls >= MAX_CALLS) return 'budget-calls'
    if (this.summary.observedBytes + bytes > MAX_BYTES) return 'budget-bytes'
    return null
  }

  _recordUnevaluated(reason, bytes) {
    this.summary.observedCalls += 1
    this.summary.observedBytes += bytes
    this.summary.unevaluatedCalls += 1
    this.summary.unevaluatedByReason[reason] = (this.summary.unevaluatedByReason[reason] ?? 0) + 1
  }

  observeUnevaluated(sessionId, config, reason, bytes = 0) {
    this._expireIfNeeded()
    if (!this._bind(sessionId)) return false
    const safeBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : 0
    const budget = this._budgetReason(safeBytes)
    this._recordUnevaluated(budget ?? reason, safeBytes)
    return true
  }

  _planConfig(filters) {
    return {
      mode: 'shadow',
      filters: [...filters],
      recall: structuredClone(this.recall),
    }
  }

  _recordWork(baseline, candidate) {
    this.summary.baselineElapsedMs += baseline.elapsedMs ?? 0
    this.summary.candidateElapsedMs += candidate.elapsedMs ?? 0
    this.summary.baselineFactsChecked += baseline.factsChecked ?? 0
    this.summary.baselineFactsFailed += baseline.factsFailed ?? 0
    this.summary.candidateFactsChecked += candidate.factsChecked ?? 0
    this.summary.candidateFactsFailed += candidate.factsFailed ?? 0
  }

  _evaluateConfig(input, filters, match) {
    const config = this._planConfig(filters)
    const rawBytes = Buffer.byteLength(input.original, 'utf8')
    const rawTokens = estimateTextTokens(input.original)
    if (!match.matched) {
      return {
        bytes: rawBytes,
        tokens: rawTokens,
        reason: match.reason,
        filter: null,
        elapsedMs: 0,
        factsChecked: 0,
        factsFailed: 0,
      }
    }
    const plan = planCompaction({
      wasm: this.wasm,
      config,
      match,
      source: input.source,
      original: input.original,
      render: input.render,
      context: input.context,
      recallAvailable: false,
      admissionContext: this.admissionContext,
      sidecarCapacity: input.sidecarCapacity,
    })
    if (plan.reason) {
      return {
        bytes: rawBytes,
        tokens: rawTokens,
        reason: plan.reason,
        filter: plan.filter ?? null,
        elapsedMs: plan.elapsedMs ?? 0,
        factsChecked: plan.factsChecked ?? 0,
        factsFailed: plan.factsFailed ?? 0,
      }
    }
    return {
      bytes: plan.afterBytes,
      tokens: plan.afterTokens,
      reason: null,
      filter: plan.filter,
      elapsedMs: plan.elapsedMs ?? 0,
      factsChecked: plan.factsChecked ?? 0,
      factsFailed: plan.factsFailed ?? 0,
    }
  }

  evaluate(input) {
    this._expireIfNeeded()
    if (!this._bind(input.context.sessionId)) return { evaluated: false, reason: 'other-session' }
    const rawBytes = Buffer.byteLength(input.original, 'utf8')
    const budget = this._budgetReason(rawBytes)
    if (budget) {
      this._recordUnevaluated(budget, rawBytes)
      return { evaluated: false, reason: budget }
    }
    const candidateMatch = matchCommandTemplate(input.tool, input.command, this.candidateFilters)
    const baselineMatch = matchCommandTemplate(input.tool, input.command, this.baselineFilters)
    if (!candidateMatch.matched && !baselineMatch.matched) {
      const reason = candidateMatch.reason ?? baselineMatch.reason ?? 'no-matching-template'
      this._recordUnevaluated(reason, rawBytes)
      return { evaluated: false, reason }
    }
    try {
      const baseline = this._evaluateConfig(input, this.baselineFilters, baselineMatch)
      const candidate = this._evaluateConfig(input, this.candidateFilters, candidateMatch)
      this._recordWork(baseline, candidate)
      const failureReason = [baseline.reason, candidate.reason]
        .find(reason => typeof reason === 'string' && (reason.startsWith('wasm-') || reason === 'evaluation-error'))
      if (failureReason !== undefined) {
        this.lastError = failureReason
        this._recordUnevaluated('evaluation-error', rawBytes)
        return { evaluated: false, reason: 'evaluation-error' }
      }
      const overLimit = [baseline.reason, candidate.reason]
        .some(reason => typeof reason === 'string' && reason.startsWith('input-exceeds'))
      if (overLimit) {
        this._recordUnevaluated('input-exceeds-host-limit', rawBytes)
        return { evaluated: false, reason: 'input-exceeds-host-limit' }
      }
      this.summary.observedCalls += 1
      this.summary.observedBytes += rawBytes
      this.summary.evaluatedCalls += 1
      this.summary.baselineFinalBytes += baseline.bytes
      this.summary.candidateFinalBytes += candidate.bytes
      this.summary.deltaBytes += baseline.bytes - candidate.bytes
      this.summary.baselineFinalTokens += baseline.tokens
      this.summary.candidateFinalTokens += candidate.tokens
      this.summary.deltaTokens += baseline.tokens - candidate.tokens
      const baselineKey = baseline.reason ?? baseline.filter ?? 'unchanged'
      const candidateKey = candidate.reason ?? candidate.filter ?? 'unchanged'
      this.summary.byBaseline[baselineKey] = (this.summary.byBaseline[baselineKey] ?? 0) + 1
      this.summary.byCandidate[candidateKey] = (this.summary.byCandidate[candidateKey] ?? 0) + 1
      const reason = candidate.reason ?? 'candidate-accepted'
      this.summary.byReason[reason] = (this.summary.byReason[reason] ?? 0) + 1
      return {
        evaluated: true,
        baselineBytes: baseline.bytes,
        candidateBytes: candidate.bytes,
        deltaBytes: baseline.bytes - candidate.bytes,
        baselineTokens: baseline.tokens,
        candidateTokens: candidate.tokens,
        deltaTokens: baseline.tokens - candidate.tokens,
        baselineReason: baseline.reason,
        candidateReason: candidate.reason,
        candidateFilter: candidate.filter,
      }
    } catch (error) {
      this.lastError = String(error?.message ?? error)
      this._recordUnevaluated('evaluation-error', rawBytes)
      return { evaluated: false, reason: 'evaluation-error' }
    }
  }

  status(sessionId) {
    this._expireIfNeeded()
    this._assertTarget(sessionId)
    return {
      state: this.state,
      ttlMinutes: this.ttlMinutes,
      expiresAt: this.expiresAtMs === null ? null : new Date(this.expiresAtMs).toISOString(),
      candidateFilters: [...this.candidateFilters],
      baselineFilters: [...this.baselineFilters],
      sessionBound: this.sessionId !== null,
      evaluatedCalls: this.summary.evaluatedCalls,
      unevaluatedCalls: this.summary.unevaluatedCalls,
      observedCalls: this.summary.observedCalls,
      observedBytes: this.summary.observedBytes,
      baselineFinalBytes: this.summary.baselineFinalBytes,
      candidateFinalBytes: this.summary.candidateFinalBytes,
      deltaBytes: this.summary.deltaBytes,
      baselineFinalTokens: this.summary.baselineFinalTokens,
      candidateFinalTokens: this.summary.candidateFinalTokens,
      deltaTokens: this.summary.deltaTokens,
      byReason: { ...this.summary.byReason },
      unevaluatedByReason: { ...this.summary.unevaluatedByReason },
      byBaseline: { ...this.summary.byBaseline },
      byCandidate: { ...this.summary.byCandidate },
      baselineElapsedMs: this.summary.baselineElapsedMs,
      candidateElapsedMs: this.summary.candidateElapsedMs,
      baselineFactsChecked: this.summary.baselineFactsChecked,
      baselineFactsFailed: this.summary.baselineFactsFailed,
      candidateFactsChecked: this.summary.candidateFactsChecked,
      candidateFactsFailed: this.summary.candidateFactsFailed,
      lastError: this.lastError,
    }
  }

  dispose() {
    this._releaseRun('stopped')
  }
}
