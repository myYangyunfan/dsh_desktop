import { createHash } from 'node:crypto'
import { appendFile, mkdir, readFile, rename, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { dshPath } from '@deepseek-ai/dsh-home-paths'

const MAX_AUDIT_FILE_BYTES = 2 * 1024 * 1024
const CHARS_PER_TOKEN = 4
const DEFAULT_DAILY_WINDOW = 14
export const AUDIT_SCHEMA_VERSION = 3

const CURRENT_MODES = new Set(['active', 'shadow', 'off'])
const NON_RECALL_DECISIONS = new Set(['replace', 'shadow-replace', 'bypass'])
const LEGACY_METRICS = [
  'rawBytes',
  'afterBytes',
  'savedBytes',
  'rawTokens',
  'afterTokens',
  'savedTokens',
  'shadowRawBytes',
  'shadowAfterBytes',
  'shadowSavedBytes',
  'shadowSavedTokens',
  'recallBytes',
  'recallRequestBytes',
  'elapsedMs',
]

function shortHash(value) {
  return createHash('sha256').update(String(value ?? '')).digest('hex').slice(0, 12)
}

export function estimateTextTokens(text) {
  if (typeof text !== 'string' || text.length === 0) return 0
  return Math.ceil(text.length / CHARS_PER_TOKEN)
}

export function compactorConfigVersion(config) {
  const canonical = {
    mode: config?.mode ?? null,
    filters: Array.isArray(config?.filters) ? [...config.filters] : [],
    recall: {
      enabled: config?.recall?.enabled ?? null,
      ttlHours: config?.recall?.ttlHours ?? null,
      maxTotalBytes: config?.recall?.maxTotalBytes ?? null,
      maxEntryBytes: config?.recall?.maxEntryBytes ?? null,
    },
  }
  return shortHash(JSON.stringify(canonical))
}

function localDateKey(dateInput) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput)
  if (Number.isNaN(date.getTime())) return null
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function recentDateKeys(days, now = new Date()) {
  const out = []
  const anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const cursor = new Date(anchor)
    cursor.setDate(anchor.getDate() - offset)
    out.push(localDateKey(cursor))
  }
  return out
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nonNegativeNumber(value) {
  const number = finiteNumber(value)
  return number !== null && number >= 0 ? number : null
}

function currentByteMetrics(entry) {
  const raw = nonNegativeNumber(entry.rawBytes)
  const after = nonNegativeNumber(entry.afterBytes)
  const saved = finiteNumber(entry.savedBytes)
  if (raw === null || after === null || saved === null) return null
  return { raw, after, saved }
}

function currentTokenMetrics(entry) {
  const estimator = cleanString(entry.estimator)
  const raw = nonNegativeNumber(entry.rawTokens)
  const after = nonNegativeNumber(entry.afterTokens)
  const saved = finiteNumber(entry.savedTokens)
  if (!estimator || estimator === 'unknown' || raw === null || after === null || saved === null) return null
  return { estimator, raw, after, saved }
}

function cleanString(value, maxLength = 160) {
  if (typeof value !== 'string' || value.length === 0) return null
  return value.slice(0, maxLength)
}

function cleanStringList(value, limit = 40) {
  if (!Array.isArray(value)) return []
  return value
    .map(item => cleanString(item))
    .filter(item => item !== null)
    .slice(0, limit)
}

function cleanRejections(value) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const item of value.slice(0, 40)) {
    if (!item || typeof item !== 'object') continue
    const filter = cleanString(item.filter)
    const stage = cleanString(item.stage)
    const reason = cleanString(item.reason)
    if (!reason && !filter) continue
    out.push({
      filter,
      stage,
      reason,
      diagnostics: cleanStringList(item.diagnostics, 20),
    })
  }
  return out
}

function createDetailBucket() {
  return {
    calls: 0,
    recalls: 0,
    replaced: 0,
    bypassed: 0,
    shadowMatches: 0,
    rawBytes: 0,
    afterBytes: 0,
    savedBytes: 0,
    rawTokens: 0,
    afterTokens: 0,
    savedTokens: 0,
    shadowSavedBytes: 0,
    shadowSavedTokens: 0,
    recallBytes: 0,
    recallRequestBytes: 0,
    _rawBytesKnown: true,
    _savedBytesKnown: true,
    _shadowSavedBytesKnown: true,
    _rawTokensKnown: true,
    _activeTokensKnown: true,
    _shadowTokensKnown: true,
    _recallBytesKnown: true,
    _recallRequestKnown: true,
    _activeEstimators: new Set(),
    _shadowEstimators: new Set(),
  }
}

function snapshotDetailBucket(bucket) {
  const out = {}
  for (const [key, value] of Object.entries(bucket)) {
    if (key.startsWith('_')) continue
    out[key] = value
  }
  if (!bucket._rawBytesKnown) {
    out.rawBytes = null
    out.afterBytes = null
  }
  if (!bucket._savedBytesKnown) out.savedBytes = null
  if (!bucket._shadowSavedBytesKnown) out.shadowSavedBytes = null
  if (!bucket._rawTokensKnown) {
    out.rawTokens = null
    out.afterTokens = null
  }
  if (!bucket._activeTokensKnown || bucket._activeEstimators.size > 1) out.savedTokens = null
  if (!bucket._shadowTokensKnown || bucket._shadowEstimators.size > 1) out.shadowSavedTokens = null
  if (!bucket._recallBytesKnown) out.recallBytes = null
  if (!bucket._recallRequestKnown) out.recallRequestBytes = null
  return out
}

function snapshotDetailMap(map) {
  return Object.fromEntries(Object.entries(map).map(([key, bucket]) => [key, snapshotDetailBucket(bucket)]))
}

function createDayEstimatorBucket() {
  return {
    calls: 0,
    recalls: 0,
    activeCalls: 0,
    shadowCalls: 0,
    savedTokens: 0,
    shadowSavedTokens: 0,
    _activeTokensKnown: true,
    _shadowTokensKnown: true,
    _recallTokensKnown: true,
  }
}

function createLegacyBucket() {
  return {
    records: 0,
    calls: 0,
    recalls: 0,
    replaced: 0,
    bypassed: 0,
    shadowMatches: 0,
    metrics: Object.fromEntries(LEGACY_METRICS.map(name => [name, { known: 0, total: 0 }])),
    unknownFields: Object.create(null),
    byEstimator: Object.create(null),
    byDecision: Object.create(null),
  }
}

function createDayBucket(date) {
  return {
    date,
    observed: true,
    calls: 0,
    activeCalls: 0,
    shadowCalls: 0,
    replaced: 0,
    shadowMatches: 0,
    rawBytes: 0,
    afterBytes: 0,
    savedBytes: 0,
    savedTokens: 0,
    shadowRawBytes: 0,
    shadowAfterBytes: 0,
    shadowSavedBytes: 0,
    shadowSavedTokens: 0,
    recallCalls: 0,
    recallBytes: 0,
    recallRequestBytes: 0,
    incompleteRecords: 0,
    incompleteByField: Object.create(null),
    estimators: Object.create(null),
    _activeBytesKnown: true,
    _shadowBytesKnown: true,
    _activeTokensKnown: true,
    _shadowTokensKnown: true,
    _recallBytesKnown: true,
    _recallRequestKnown: true,
    _recallTokensKnown: true,
    _activeEstimators: new Set(),
    _shadowEstimators: new Set(),
  }
}

function emptyDay(date) {
  return {
    date,
    observed: false,
    calls: null,
    activeCalls: null,
    shadowCalls: null,
    replaced: null,
    shadowMatches: null,
    rawBytes: null,
    afterBytes: null,
    savedBytes: null,
    savedTokens: null,
    shadowRawBytes: null,
    shadowAfterBytes: null,
    shadowSavedBytes: null,
    shadowSavedTokens: null,
    recallCalls: null,
    recallBytes: null,
    recallRequestBytes: null,
    incompleteRecords: null,
    incompleteByField: null,
    byEstimator: {},
    metrics: {
      activeBytes: null,
      activeTokens: null,
      shadowBytes: null,
      shadowTokens: null,
      recallBytes: null,
      recallRequestBytes: null,
      recallTokens: null,
      netSavedBytes: null,
      activeEstimators: [],
      shadowEstimators: [],
    },
  }
}

export class CompactorAuditLog {
  constructor(options = {}) {
    this.filePath = options.filePath ?? dshPath('state', 'dsh-toolbox-ui', 'compactor-audit.jsonl')
    this.persist = options.persist !== false
    this.summary = {
      totalCalls: 0,
      replaced: 0,
      shadowMatches: 0,
      bypassed: 0,
      recalled: 0,
      shadowRawBytes: 0,
      shadowAfterBytes: 0,
      shadowSavedBytes: 0,
      shadowSavedTokens: 0,
      recallBytes: 0,
      recallRequestBytes: 0,
      rawBytes: 0,
      afterBytes: 0,
      savedBytes: 0,
      rawTokens: 0,
      afterTokens: 0,
      savedTokens: 0,
      elapsedMs: 0,
      auditReadErrors: 0,
      auditWriteErrors: 0,
      legacyCalls: 0,
      legacyRecords: 0,
      incompleteRecords: 0,
      incompleteByField: Object.create(null),
      incompleteBySchema: Object.create(null),
      incompleteByMode: Object.create(null),
      byFilter: Object.create(null),
      byReason: Object.create(null),
      bypassBytesByReason: Object.create(null),
      byEstimator: Object.create(null),
      byMode: Object.create(null),
      byCallType: Object.create(null),
      byShape: Object.create(null),
      recallOutcomes: Object.create(null),
      _activeBytesKnown: true,
      _shadowBytesKnown: true,
      _activeTokensKnown: true,
      _shadowTokensKnown: true,
      _recallBytesKnown: true,
      _recallRequestKnown: true,
      _recallTokensKnown: true,
      _recallOutcomesKnown: true,
      _activeEstimators: new Set(),
      _shadowEstimators: new Set(),
      coverage: {
        currentRecords: 0,
        currentCalls: 0,
        recallCalls: 0,
        activeRecords: 0,
        shadowRecords: 0,
        rawBytes: 0,
        afterBytes: 0,
        savedBytes: 0,
        rawTokens: 0,
        afterTokens: 0,
        savedTokens: 0,
        elapsedMs: 0,
        shadowRawBytes: 0,
        shadowAfterBytes: 0,
        shadowSavedBytes: 0,
        shadowSavedTokens: 0,
        recallBytes: 0,
        recallRequestBytes: 0,
      },
      auditWrites: { succeeded: 0, failed: 0 },
    }
    this.byDate = Object.create(null)
    this.bySchemaVersion = Object.create(null)
    this.legacyByVersion = Object.create(null)
    this._hydrated = this.persist ? this._hydrateFromDisk() : Promise.resolve()
    this.queue = this._hydrated
  }

  async _hydrateFromDisk() {
    for (const candidate of [`${this.filePath}.1`, this.filePath]) {
      let raw = ''
      try {
        raw = await readFile(candidate, 'utf8')
      } catch (err) {
        if (err.code !== 'ENOENT') this.summary.auditReadErrors += 1
        continue
      }
      for (const line of raw.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const parsed = JSON.parse(trimmed)
          if (parsed && typeof parsed === 'object') {
            this._applyEntry(parsed)
            this.summary.auditWrites.succeeded += 1
          }
        } catch {
          this.summary.auditReadErrors += 1
        }
      }
    }
  }

  _schemaKey(entry) {
    if (!Object.prototype.hasOwnProperty.call(entry, 'schemaVersion')) return 'v1'
    if (typeof entry.schemaVersion === 'number' && Number.isInteger(entry.schemaVersion) && entry.schemaVersion > 0) {
      return `v${entry.schemaVersion}`
    }
    return 'unknown'
  }

  _countSchema(key, entry) {
    const recall = entry.decision === 'recall' || entry.recalled === true
    const bucket = this.bySchemaVersion[key] ?? { records: 0, calls: 0, recalls: 0 }
    bucket.records += 1
    if (recall) bucket.recalls += 1
    else bucket.calls += 1
    this.bySchemaVersion[key] = bucket
  }

  _dayBucket(dateInput) {
    const date = localDateKey(dateInput)
    if (!date) return null
    const bucket = this.byDate[date] ?? createDayBucket(date)
    this.byDate[date] = bucket
    return bucket
  }

  _missingCurrentFields(entry, recall) {
    const missing = []
    const add = field => missing.push(field)
    if (!cleanString(entry.estimator) || entry.estimator === 'unknown') add('estimator')
    if (!cleanString(entry.mode) || !CURRENT_MODES.has(entry.mode)) add('mode')
    if (!cleanString(entry.decision)) add('decision')
    if (typeof entry.ts !== 'string' || Number.isNaN(Date.parse(entry.ts))) add('ts')
    if (nonNegativeNumber(entry.rawBytes) === null) add('rawBytes')
    if (nonNegativeNumber(entry.afterBytes) === null) add('afterBytes')
    if (finiteNumber(entry.savedBytes) === null) add('savedBytes')
    if (nonNegativeNumber(entry.rawTokens) === null) add('rawTokens')
    if (nonNegativeNumber(entry.afterTokens) === null) add('afterTokens')
    if (finiteNumber(entry.savedTokens) === null) add('savedTokens')
    if (recall) {
      if (entry.decision !== 'recall') add('decision')
      if (nonNegativeNumber(entry.requestBytes) === null) add('requestBytes')
      if (!cleanString(entry.recallOutcome)) add('recallOutcome')
    } else {
      if (!NON_RECALL_DECISIONS.has(entry.decision)) add('decision')
      if (entry.decision === 'bypass' && !cleanString(entry.reason)) add('reason')
    }
    return [...new Set(missing)]
  }

  _applyIncomplete(entry, fields, schemaKey, day) {
    this.summary.incompleteRecords += 1
    this.summary.incompleteBySchema[schemaKey] = (this.summary.incompleteBySchema[schemaKey] ?? 0) + 1
    const mode = cleanString(entry.mode) ?? 'unknown'
    this.summary.incompleteByMode[mode] = (this.summary.incompleteByMode[mode] ?? 0) + 1
    for (const field of fields) {
      this.summary.incompleteByField[field] = (this.summary.incompleteByField[field] ?? 0) + 1
      if (day) day.incompleteByField[field] = (day.incompleteByField[field] ?? 0) + 1
    }
    if (day) day.incompleteRecords += 1
  }

  _touchCounts(bucket, entry, recall, countRecallAsCall) {
    if (countRecallAsCall || !recall) bucket.calls += 1
    if (recall) {
      bucket.recalls += 1
      return
    }
    if (entry.decision === 'replace') bucket.replaced += 1
    else if (entry.decision === 'shadow-replace') bucket.shadowMatches += 1
    else bucket.bypassed += 1
  }

  _addCallMetrics(bucket, entry, bytes, tokens, estimatorKey) {
    if (entry.mode !== 'active' && entry.mode !== 'shadow') return
    const shadow = entry.mode === 'shadow'
    if (bytes) {
      bucket.rawBytes += bytes.raw
      bucket.afterBytes += bytes.after
      if (shadow) bucket.shadowSavedBytes += bytes.saved
      else bucket.savedBytes += bytes.saved
    } else {
      bucket._rawBytesKnown = false
      if (shadow) bucket._shadowSavedBytesKnown = false
      else bucket._savedBytesKnown = false
    }
    if (estimatorKey) {
      if (shadow) bucket._shadowEstimators.add(estimatorKey)
      else bucket._activeEstimators.add(estimatorKey)
    }
    if (tokens) {
      bucket.rawTokens += tokens.raw
      bucket.afterTokens += tokens.after
      if (shadow) bucket.shadowSavedTokens += tokens.saved
      else bucket.savedTokens += tokens.saved
    } else {
      bucket._rawTokensKnown = false
      if (shadow) bucket._shadowTokensKnown = false
      else bucket._activeTokensKnown = false
    }
  }

  _addRecallMetrics(bucket, entry) {
    const rawBytes = nonNegativeNumber(entry.rawBytes)
    const afterBytes = nonNegativeNumber(entry.afterBytes)
    const requestBytes = nonNegativeNumber(entry.requestBytes)
    const rawTokens = nonNegativeNumber(entry.rawTokens)
    const afterTokens = nonNegativeNumber(entry.afterTokens)
    if (rawBytes !== null && afterBytes !== null) {
      bucket.rawBytes += rawBytes
      bucket.afterBytes += afterBytes
    } else {
      bucket._rawBytesKnown = false
    }
    if (afterBytes !== null) bucket.recallBytes += afterBytes
    else bucket._recallBytesKnown = false
    if (requestBytes !== null) bucket.recallRequestBytes += requestBytes
    else bucket._recallRequestKnown = false
    if (rawTokens !== null && afterTokens !== null) {
      bucket.rawTokens += rawTokens
      bucket.afterTokens += afterTokens
    } else {
      bucket._rawTokensKnown = false
    }
  }

  _applyCurrentEntry(entry, schemaKey) {
    const recall = entry.decision === 'recall' || entry.recalled === true
    const missing = this._missingCurrentFields(entry, recall)
    const day = this._dayBucket(entry.ts)
    if (missing.length > 0) this._applyIncomplete(entry, missing, schemaKey, day)
    const summary = this.summary
    const coverage = summary.coverage
    const mode = cleanString(entry.mode)
    const decision = cleanString(entry.decision)
    if (mode === null || !CURRENT_MODES.has(mode) || decision === null) return
    if (recall && decision !== 'recall') return
    if (!recall && !NON_RECALL_DECISIONS.has(decision)) return
    coverage.currentRecords += 1

    if (recall) {
      summary.recalled += 1
      coverage.recallCalls += 1
      const outcome = cleanString(entry.recallOutcome)
      if (outcome) {
        summary.recallOutcomes[outcome] = (summary.recallOutcomes[outcome] ?? 0) + 1
      } else {
        summary._recallOutcomesKnown = false
      }
      if (day) day.recallCalls += 1
      const callBucket = summary.byCallType.recall ?? (summary.byCallType.recall = createDetailBucket())
      this._touchCounts(callBucket, entry, true, true)
      this._addRecallMetrics(callBucket, entry)
      const estimatorKey = cleanString(entry.estimator) ?? 'unknown'
      const estimatorBucket = summary.byEstimator[estimatorKey] ?? (summary.byEstimator[estimatorKey] = createDetailBucket())
      this._touchCounts(estimatorBucket, entry, true, true)
      this._addRecallMetrics(estimatorBucket, entry)
      const afterBytes = nonNegativeNumber(entry.afterBytes)
      if (afterBytes !== null) {
        summary.recallBytes += afterBytes
        coverage.recallBytes += 1
        if (day) day.recallBytes += afterBytes
      } else {
        summary._recallBytesKnown = false
        if (day) day._recallBytesKnown = false
      }
      const requestBytes = nonNegativeNumber(entry.requestBytes)
      if (requestBytes !== null) {
        summary.recallRequestBytes += requestBytes
        coverage.recallRequestBytes += 1
        if (day) day.recallRequestBytes += requestBytes
      } else {
        summary._recallRequestKnown = false
        if (day) day._recallRequestKnown = false
      }
      const tokens = currentTokenMetrics(entry)
      if (!tokens) {
        summary._recallTokensKnown = false
        if (day) day._recallTokensKnown = false
      }
      if (day) {
        const dayEstimator = day.estimators[estimatorKey] ?? createDayEstimatorBucket()
        dayEstimator.recalls += 1
        if (!tokens) dayEstimator._recallTokensKnown = false
        day.estimators[estimatorKey] = dayEstimator
      }
      return
    }

    summary.totalCalls += 1
    coverage.currentCalls += 1
    if (decision === 'replace') summary.replaced += 1
    else if (decision === 'shadow-replace') summary.shadowMatches += 1
    else summary.bypassed += 1

    const modeBucket = summary.byMode[mode] ?? (summary.byMode[mode] = createDetailBucket())
    this._touchCounts(modeBucket, entry, false, true)
    const callBucket = summary.byCallType[decision] ?? (summary.byCallType[decision] = createDetailBucket())
    this._touchCounts(callBucket, entry, false, true)
    const rawEstimator = cleanString(entry.estimator)
    const estimatorKey = rawEstimator ?? 'unknown'
    const estimatorAttributable = rawEstimator !== null && rawEstimator !== 'unknown'
    const estimatorBucket = summary.byEstimator[estimatorKey] ?? (summary.byEstimator[estimatorKey] = createDetailBucket())
    this._touchCounts(estimatorBucket, entry, false, true)
    const shape = cleanString(entry.shape) ?? 'unknown'
    const shapeBucket = summary.byShape[shape] ?? (summary.byShape[shape] = createDetailBucket())
    this._touchCounts(shapeBucket, entry, false, true)
    const filter = cleanString(entry.adoptedFilter) ?? cleanString(entry.filter)
    let filterBucket = null
    if (filter) {
      filterBucket = summary.byFilter[filter] ?? {
        ...createDetailBucket(),
        adoptedCalls: 0,
        lastRuleVersion: null,
        lastConfigVersion: null,
        lastShape: null,
        lastFidelity: null,
      }
      this._touchCounts(filterBucket, entry, false, true)
      if (entry.adoptedFilter) filterBucket.adoptedCalls += 1
      filterBucket.lastRuleVersion = cleanString(entry.ruleVersion) ?? filterBucket.lastRuleVersion
      filterBucket.lastConfigVersion = cleanString(entry.configVersion) ?? filterBucket.lastConfigVersion
      filterBucket.lastShape = shape
      filterBucket.lastFidelity = cleanString(entry.fidelity) ?? filterBucket.lastFidelity
      summary.byFilter[filter] = filterBucket
    }

    if (decision === 'bypass') {
      const reason = cleanString(entry.reason)
      if (reason) {
        summary.byReason[reason] = (summary.byReason[reason] ?? 0) + 1
        const raw = nonNegativeNumber(entry.rawBytes)
        const previous = summary.bypassBytesByReason[reason]
        summary.bypassBytesByReason[reason] = raw === null || previous === null
          ? null
          : (previous ?? 0) + raw
      }
    }

    const bytes = currentByteMetrics(entry)
    const tokens = currentTokenMetrics(entry)
    const buckets = [modeBucket, callBucket, estimatorBucket, shapeBucket, ...(filterBucket ? [filterBucket] : [])]
    if (mode === 'active' || mode === 'shadow') {
      const shadow = mode === 'shadow'
      if (shadow) coverage.shadowRecords += 1
      else coverage.activeRecords += 1
      if (bytes) {
        if (shadow) {
          summary.shadowRawBytes += bytes.raw
          summary.shadowAfterBytes += bytes.after
          summary.shadowSavedBytes += bytes.saved
          coverage.shadowRawBytes += 1
          coverage.shadowAfterBytes += 1
          coverage.shadowSavedBytes += 1
        } else {
          summary.rawBytes += bytes.raw
          summary.afterBytes += bytes.after
          summary.savedBytes += bytes.saved
          coverage.rawBytes += 1
          coverage.afterBytes += 1
          coverage.savedBytes += 1
        }
      } else {
        if (shadow) {
          summary._shadowBytesKnown = false
          if (day) day._shadowBytesKnown = false
        } else {
          summary._activeBytesKnown = false
          if (day) day._activeBytesKnown = false
        }
      }
      if (tokens) {
        if (shadow) {
          summary.shadowSavedTokens += tokens.saved
          summary._shadowEstimators.add(tokens.estimator)
          coverage.shadowSavedTokens += 1
        } else {
          summary.rawTokens += tokens.raw
          summary.afterTokens += tokens.after
          summary.savedTokens += tokens.saved
          summary._activeEstimators.add(tokens.estimator)
          coverage.rawTokens += 1
          coverage.afterTokens += 1
          coverage.savedTokens += 1
        }
      } else {
        if (shadow) {
          summary._shadowTokensKnown = false
          if (day) day._shadowTokensKnown = false
        } else {
          summary._activeTokensKnown = false
          if (day) day._activeTokensKnown = false
        }
      }
      if (estimatorAttributable) {
        if (shadow) summary._shadowEstimators.add(estimatorKey)
        else summary._activeEstimators.add(estimatorKey)
      }
      if (mode === 'active' && finiteNumber(entry.elapsedMs) !== null) {
        summary.elapsedMs += entry.elapsedMs
        coverage.elapsedMs += 1
      }
      for (const bucket of buckets) {
        this._addCallMetrics(bucket, entry, bytes, tokens, estimatorAttributable ? estimatorKey : null)
      }
    }

    if (day) {
      day.calls += 1
      if (mode === 'active') {
        day.activeCalls += 1
        if (bytes) {
          day.rawBytes += bytes.raw
          day.afterBytes += bytes.after
          day.savedBytes += bytes.saved
        } else {
          day._activeBytesKnown = false
        }
        if (tokens) day.savedTokens += tokens.saved
        if (estimatorAttributable) day._activeEstimators.add(estimatorKey)
      } else if (mode === 'shadow') {
        day.shadowCalls += 1
        if (bytes) {
          day.shadowRawBytes += bytes.raw
          day.shadowAfterBytes += bytes.after
          day.shadowSavedBytes += bytes.saved
        } else {
          day._shadowBytesKnown = false
        }
        if (tokens) day.shadowSavedTokens += tokens.saved
        if (estimatorAttributable) day._shadowEstimators.add(estimatorKey)
      }
      if (decision === 'replace') day.replaced += 1
      else if (decision === 'shadow-replace') day.shadowMatches += 1
      if (mode === 'active' || mode === 'shadow') {
        const dayEstimator = day.estimators[estimatorKey] ?? createDayEstimatorBucket()
        dayEstimator.calls += 1
        if (mode === 'shadow') {
          dayEstimator.shadowCalls += 1
          if (tokens) dayEstimator.shadowSavedTokens += tokens.saved
          else dayEstimator._shadowTokensKnown = false
        } else {
          dayEstimator.activeCalls += 1
          if (tokens) dayEstimator.savedTokens += tokens.saved
          else dayEstimator._activeTokensKnown = false
        }
        day.estimators[estimatorKey] = dayEstimator
      }
    }
  }

  _applyLegacyEntry(entry, schemaKey) {
    const recall = entry.decision === 'recall' || entry.recalled === true
    this.summary.legacyRecords += 1
    if (!recall) this.summary.legacyCalls += 1
    const bucket = this.legacyByVersion[schemaKey] ?? createLegacyBucket()
    bucket.records += 1
    if (recall) bucket.recalls += 1
    else bucket.calls += 1
    if (entry.decision === 'replace') bucket.replaced += 1
    else if (entry.decision === 'shadow-replace') bucket.shadowMatches += 1
    else if (entry.decision === 'bypass') bucket.bypassed += 1
    const estimator = cleanString(entry.estimator) ?? 'unknown'
    bucket.byEstimator[estimator] = (bucket.byEstimator[estimator] ?? 0) + 1
    const decision = cleanString(entry.decision) ?? 'unknown'
    bucket.byDecision[decision] = (bucket.byDecision[decision] ?? 0) + 1
    for (const field of LEGACY_METRICS) {
      const value = finiteNumber(entry[field])
      if (value === null) {
        bucket.unknownFields[field] = (bucket.unknownFields[field] ?? 0) + 1
      } else {
        bucket.metrics[field].known += 1
        bucket.metrics[field].total += value
      }
    }
    this.legacyByVersion[schemaKey] = bucket
  }

  _applyEntry(entry) {
    const schemaKey = this._schemaKey(entry)
    this._countSchema(schemaKey, entry)
    if (entry.schemaVersion === AUDIT_SCHEMA_VERSION) this._applyCurrentEntry(entry, schemaKey)
    else this._applyLegacyEntry(entry, schemaKey)
  }

  record(event) {
    const rawBytes = nonNegativeNumber(event.rawBytes)
    const afterBytes = nonNegativeNumber(event.afterBytes)
    const rawTokensInput = nonNegativeNumber(event.rawTokens)
    const afterTokensInput = nonNegativeNumber(event.afterTokens)
    const explicitEstimator = cleanString(event.estimator)
    let rawTokens = rawTokensInput
    let afterTokens = afterTokensInput
    let estimator = explicitEstimator
    if (rawTokens !== null && afterTokens !== null) {
      estimator = explicitEstimator ?? 'utf16-4-v1'
    } else if (rawBytes !== null && afterBytes !== null && (explicitEstimator === null || explicitEstimator === 'bytes-4-v1')) {
      rawTokens = Math.ceil(rawBytes / CHARS_PER_TOKEN)
      afterTokens = Math.ceil(afterBytes / CHARS_PER_TOKEN)
      estimator = 'bytes-4-v1'
    } else {
      rawTokens = null
      afterTokens = null
      estimator = explicitEstimator ?? 'unknown'
    }
    const savedBytes = rawBytes !== null && afterBytes !== null ? rawBytes - afterBytes : null
    const savedTokens = rawTokens !== null && afterTokens !== null ? rawTokens - afterTokens : null
    const recalled = event.recalled === true || event.decision === 'recall'
    const decision = recalled ? 'recall' : (cleanString(event.decision) ?? 'bypass')
    const filter = cleanString(event.filter)
    const adoptedFilter = cleanString(event.adoptedFilter) ?? (decision === 'replace' ? filter : null)
    const elapsed = nonNegativeNumber(event.elapsedMs)
    const entry = {
      schemaVersion: AUDIT_SCHEMA_VERSION,
      estimator,
      attempted: cleanStringList(event.attempted),
      rejections: cleanRejections(event.rejections),
      fidelity: cleanString(event.fidelity),
      ts: new Date().toISOString(),
      sessionHash: shortHash(event.sessionId),
      callHash: shortHash(event.callId),
      tool: cleanString(event.tool),
      toolFamily: cleanString(event.toolFamily),
      templateId: cleanString(event.templateId),
      shape: cleanString(event.shape) ?? cleanString(event.templateId),
      candidateFilter: cleanString(event.candidateFilter),
      filter,
      adoptedFilter,
      ruleVersion: cleanString(event.ruleVersion) ?? adoptedFilter ?? filter,
      configVersion: cleanString(event.configVersion),
      mode: cleanString(event.mode),
      decision,
      reason: cleanString(event.reason),
      rawBytes,
      afterBytes,
      savedBytes,
      rawTokens,
      afterTokens,
      savedTokens,
      elapsedMs: elapsed === null ? null : Math.round(elapsed * 100) / 100,
      recalled,
      recallOutcome: recalled ? cleanString(event.recallOutcome) ?? 'unknown' : null,
      requestBytes: recalled ? nonNegativeNumber(event.requestBytes) : null,
    }

    this._applyEntry(entry)

    if (this.persist) {
      this.queue = this.queue
        .then(() => this.appendLine(entry))
        .then(() => {
          this.summary.auditWrites.succeeded += 1
        }, () => {
          this.summary.auditWrites.failed += 1
          this.summary.auditWriteErrors += 1
        })
    }
    return entry
  }

  async appendLine(entry) {
    await mkdir(dirname(this.filePath), { recursive: true, mode: 0o700 })
    const info = await stat(this.filePath).catch(err => {
      if (err.code !== 'ENOENT') throw err
      return null
    })
    if (info && info.size >= MAX_AUDIT_FILE_BYTES) await rename(this.filePath, `${this.filePath}.1`)
    await appendFile(this.filePath, `${JSON.stringify(entry)}\n`, { encoding: 'utf8', mode: 0o600 })
  }

  async flush() {
    await this._hydrated
    await this.queue
  }

  _legacySnapshot() {
    const byVersion = {}
    for (const [version, bucket] of Object.entries(this.legacyByVersion)) {
      const out = {
        records: bucket.records,
        calls: bucket.calls,
        recalls: bucket.recalls,
        replaced: bucket.replaced,
        bypassed: bucket.bypassed,
        shadowMatches: bucket.shadowMatches,
        unknownFields: { ...bucket.unknownFields },
        byEstimator: { ...bucket.byEstimator },
        byDecision: { ...bucket.byDecision },
      }
      for (const field of LEGACY_METRICS) {
        const metric = bucket.metrics[field]
        out[field] = metric.known > 0 ? metric.total : null
      }
      byVersion[version] = out
    }
    return { records: this.summary.legacyRecords, byVersion }
  }

  _dailySnapshot(days) {
    return recentDateKeys(days).map(date => {
      const bucket = this.byDate[date]
      if (!bucket) return emptyDay(date)
      const active = bucket.activeCalls > 0
      const shadow = bucket.shadowCalls > 0
      const recall = bucket.recallCalls > 0
      const activeEstimators = [...bucket._activeEstimators].sort()
      const shadowEstimators = [...bucket._shadowEstimators].sort()
      const recallBytesKnown = !recall || bucket._recallBytesKnown
      const recallRequestKnown = !recall || bucket._recallRequestKnown
      const netKnown = active && bucket._activeBytesKnown && recallBytesKnown && recallRequestKnown
      const byEstimator = {}
      for (const [name, estimator] of Object.entries(bucket.estimators)) {
        byEstimator[name] = {
          calls: estimator.calls,
          recalls: estimator.recalls,
          activeCalls: estimator.activeCalls,
          shadowCalls: estimator.shadowCalls,
          savedTokens: estimator._activeTokensKnown ? estimator.savedTokens : null,
          shadowSavedTokens: estimator._shadowTokensKnown ? estimator.shadowSavedTokens : null,
          recallTokensKnown: estimator._recallTokensKnown,
        }
      }
      return {
        date,
        observed: true,
        calls: bucket.calls,
        activeCalls: bucket.activeCalls,
        shadowCalls: bucket.shadowCalls,
        replaced: bucket.replaced,
        shadowMatches: bucket.shadowMatches,
        rawBytes: active && bucket._activeBytesKnown ? bucket.rawBytes : null,
        afterBytes: active && bucket._activeBytesKnown ? bucket.afterBytes : null,
        savedBytes: active && bucket._activeBytesKnown ? bucket.savedBytes : null,
        savedTokens: active && bucket._activeTokensKnown && activeEstimators.length === 1
          ? bucket.savedTokens
          : null,
        shadowRawBytes: shadow && bucket._shadowBytesKnown ? bucket.shadowRawBytes : null,
        shadowAfterBytes: shadow && bucket._shadowBytesKnown ? bucket.shadowAfterBytes : null,
        shadowSavedBytes: shadow && bucket._shadowBytesKnown ? bucket.shadowSavedBytes : null,
        shadowSavedTokens: shadow && bucket._shadowTokensKnown && shadowEstimators.length === 1
          ? bucket.shadowSavedTokens
          : null,
        recallCalls: bucket.recallCalls,
        recallBytes: recall && bucket._recallBytesKnown ? bucket.recallBytes : (recall ? null : 0),
        recallRequestBytes: recall && bucket._recallRequestKnown ? bucket.recallRequestBytes : (recall ? null : 0),
        netSavedBytes: netKnown
          ? bucket.savedBytes - (recall ? bucket.recallBytes : 0) - (recall ? bucket.recallRequestBytes : 0)
          : null,
        incompleteRecords: bucket.incompleteRecords,
        incompleteByField: { ...bucket.incompleteByField },
        byEstimator,
        metrics: {
          activeBytes: active ? bucket._activeBytesKnown : null,
          activeTokens: active ? (bucket._activeTokensKnown && activeEstimators.length <= 1) : null,
          shadowBytes: shadow ? bucket._shadowBytesKnown : null,
          shadowTokens: shadow ? (bucket._shadowTokensKnown && shadowEstimators.length <= 1) : null,
          recallBytes: recall ? bucket._recallBytesKnown : null,
          recallRequestBytes: recall ? bucket._recallRequestKnown : null,
          recallTokens: recall ? bucket._recallTokensKnown : null,
          netSavedBytes: active ? netKnown : null,
          activeEstimators,
          shadowEstimators,
        },
      }
    })
  }

  snapshot(days = DEFAULT_DAILY_WINDOW) {
    const summary = this.summary
    const coverage = summary.coverage
    const hasCurrent = coverage.currentRecords > 0
    const hasActive = coverage.activeRecords > 0
    const hasShadow = coverage.shadowRecords > 0
    const activeEstimators = [...summary._activeEstimators].sort()
    const shadowEstimators = [...summary._shadowEstimators].sort()
    const recallBytes = !hasCurrent || !summary._recallBytesKnown ? null : summary.recallBytes
    const recallRequestBytes = !hasCurrent || !summary._recallRequestKnown ? null : summary.recallRequestBytes
    const savedBytes = hasActive && summary._activeBytesKnown ? summary.savedBytes : null
    const recallMisses = hasCurrent && summary._recallOutcomesKnown
      ? Object.entries(summary.recallOutcomes)
        .filter(([outcome]) => outcome !== 'hit')
        .reduce((total, [, count]) => total + count, 0)
      : null
    const netSavedBytes = savedBytes !== null && recallBytes !== null && recallRequestBytes !== null
      ? savedBytes - recallBytes - recallRequestBytes
      : null
    return {
      schemaVersion: AUDIT_SCHEMA_VERSION,
      totalCalls: hasCurrent ? summary.totalCalls : null,
      replaced: hasCurrent ? summary.replaced : null,
      shadowMatches: hasCurrent ? summary.shadowMatches : null,
      bypassed: hasCurrent ? summary.bypassed : null,
      recalled: hasCurrent ? summary.recalled : null,
      shadowRawBytes: hasShadow && summary._shadowBytesKnown ? summary.shadowRawBytes : null,
      shadowAfterBytes: hasShadow && summary._shadowBytesKnown ? summary.shadowAfterBytes : null,
      shadowSavedBytes: hasShadow && summary._shadowBytesKnown ? summary.shadowSavedBytes : null,
      shadowSavedTokens: hasShadow && summary._shadowTokensKnown && shadowEstimators.length <= 1
        ? summary.shadowSavedTokens
        : null,
      recallBytes,
      recallRequestBytes,
      recallMisses,
      auditReadErrors: summary.auditReadErrors,
      auditWriteErrors: summary.auditWriteErrors,
      legacyCalls: summary.legacyCalls,
      legacyRecords: summary.legacyRecords,
      rawBytes: hasActive && summary._activeBytesKnown ? summary.rawBytes : null,
      afterBytes: hasActive && summary._activeBytesKnown ? summary.afterBytes : null,
      savedBytes,
      rawTokens: hasActive && summary._activeTokensKnown && activeEstimators.length <= 1 ? summary.rawTokens : null,
      afterTokens: hasActive && summary._activeTokensKnown && activeEstimators.length <= 1 ? summary.afterTokens : null,
      savedTokens: hasActive && summary._activeTokensKnown && activeEstimators.length <= 1 ? summary.savedTokens : null,
      elapsedMs: coverage.elapsedMs > 0 ? summary.elapsedMs : null,
      netSavedBytes,
      metrics: {
        activeBytes: hasActive ? summary._activeBytesKnown : null,
        activeTokens: hasActive ? (summary._activeTokensKnown && activeEstimators.length <= 1) : null,
        shadowBytes: hasShadow ? summary._shadowBytesKnown : null,
        shadowTokens: hasShadow ? (summary._shadowTokensKnown && shadowEstimators.length <= 1) : null,
        recallBytes: hasCurrent ? summary._recallBytesKnown : null,
        recallRequestBytes: hasCurrent ? summary._recallRequestKnown : null,
        recallTokens: hasCurrent ? summary._recallTokensKnown : null,
        netSavedBytes: netSavedBytes !== null,
        activeEstimators,
        shadowEstimators,
      },
      byFilter: snapshotDetailMap(summary.byFilter),
      byReason: structuredClone(summary.byReason),
      bypassBytesByReason: structuredClone(summary.bypassBytesByReason),
      byEstimator: snapshotDetailMap(summary.byEstimator),
      byMode: snapshotDetailMap(summary.byMode),
      byCallType: snapshotDetailMap(summary.byCallType),
      byShape: snapshotDetailMap(summary.byShape),
      recallOutcomes: structuredClone(summary.recallOutcomes),
      bySchemaVersion: Object.fromEntries(['v1', 'v2', 'v3'].map(version => [
        version,
        structuredClone(this.bySchemaVersion[version] ?? { records: 0, calls: 0, recalls: 0 }),
      ]).concat(Object.entries(this.bySchemaVersion)
        .filter(([version]) => !['v1', 'v2', 'v3'].includes(version))
        .map(([version, bucket]) => [version, structuredClone(bucket)]))),
      legacy: this._legacySnapshot(),
      incompleteRecords: summary.incompleteRecords,
      incompleteByField: { ...summary.incompleteByField },
      incompleteBySchema: { ...summary.incompleteBySchema },
      incompleteByMode: { ...summary.incompleteByMode },
      coverage: { ...coverage },
      auditWrites: { ...summary.auditWrites },
      daily: this._dailySnapshot(days),
    }
  }
}
