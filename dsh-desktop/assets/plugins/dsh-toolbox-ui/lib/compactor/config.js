import { YAMLMap } from 'yaml'
import { z } from 'zod'
import { pluginPatchIdentity, readConfigKeyFromPatch, writeConfigKey } from '../plugin-config-patch.js'
import { FILTER_CATEGORIES, FILTER_SPECS, SUPPORTED_FILTERS } from './registry.js'

export const COMPACTOR_CONFIG_KEY = 'compactor'
export const COMPACTOR_MODES = Object.freeze(['off', 'shadow', 'active'])
export { FILTER_CATEGORIES, FILTER_SPECS, SUPPORTED_FILTERS }
export const SUPPORTED_TOOLS = Object.freeze(['pwsh', 'bash', 'job_output', 'mcp__*'])

export const DEFAULT_COMPACTOR_CONFIG = Object.freeze({
  mode: 'off',
  filters: Object.freeze([]),
  recall: Object.freeze({
    enabled: true,
    ttlHours: 72,
    maxTotalBytes: 32 * 1024 * 1024,
    maxEntryBytes: 256 * 1024,
  }),
})

const RecallConfigSchema = z.object({
  enabled: z.boolean().optional(),
  ttlHours: z.number().int().min(1).max(720).optional(),
  maxTotalBytes: z.number().int().min(64 * 1024).max(512 * 1024 * 1024).optional(),
  maxEntryBytes: z.number().int().min(4 * 1024).max(4 * 1024 * 1024).optional(),
}).strict()

const CompleteRecallConfigSchema = z.object({
  enabled: z.boolean(),
  ttlHours: z.number().int().min(1).max(720),
  maxTotalBytes: z.number().int().min(64 * 1024).max(512 * 1024 * 1024),
  maxEntryBytes: z.number().int().min(4 * 1024).max(4 * 1024 * 1024),
}).strict()

export const CompactorConfigSchema = z.object({
  mode: z.enum(['off', 'shadow', 'active']).optional(),
  filters: z.array(z.enum(SUPPORTED_FILTERS)).optional(),
  recall: RecallConfigSchema.optional(),
}).strict()

const RecallPolicyPatchSchema = z.object({
  ttlHours: z.number().int().min(1).max(720).optional(),
  maxTotalBytes: z.number().int().min(64 * 1024).max(512 * 1024 * 1024).optional(),
  maxEntryBytes: z.number().int().min(4 * 1024).max(4 * 1024 * 1024).optional(),
}).strict()

const CompactorSettingsPatchSchema = z.object({
  mode: z.enum(['off', 'shadow', 'active']).optional(),
  recall: RecallPolicyPatchSchema.optional(),
}).strict()

const CompleteCompactorSettingsSchema = z.object({
  mode: z.enum(['off', 'shadow', 'active']),
  filters: z.array(z.enum(SUPPORTED_FILTERS)).optional(),
  recall: CompleteRecallConfigSchema,
}).strict()

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function effectiveCompactorConfig(raw) {
  const base = isPlainObject(raw) ? raw : {}
  const recallRaw = isPlainObject(base.recall) ? base.recall : {}
  const requestedMode = COMPACTOR_MODES.includes(base.mode) ? base.mode : DEFAULT_COMPACTOR_CONFIG.mode
  const recallDisabled = recallRaw.enabled === false
  const mode = requestedMode === 'active' && recallDisabled ? 'shadow' : requestedMode
  const filters = mode === 'off' ? [] : [...SUPPORTED_FILTERS]
  return {
    mode,
    filters,
    recall: {
      enabled: typeof recallRaw.enabled === 'boolean' ? recallRaw.enabled : DEFAULT_COMPACTOR_CONFIG.recall.enabled,
      ttlHours: Number.isInteger(recallRaw.ttlHours) && recallRaw.ttlHours >= 1 && recallRaw.ttlHours <= 720
        ? recallRaw.ttlHours
        : DEFAULT_COMPACTOR_CONFIG.recall.ttlHours,
      maxTotalBytes: Number.isInteger(recallRaw.maxTotalBytes)
        && recallRaw.maxTotalBytes >= 64 * 1024
        && recallRaw.maxTotalBytes <= 512 * 1024 * 1024
        ? recallRaw.maxTotalBytes
        : DEFAULT_COMPACTOR_CONFIG.recall.maxTotalBytes,
      maxEntryBytes: Number.isInteger(recallRaw.maxEntryBytes)
        && recallRaw.maxEntryBytes >= 4 * 1024
        && recallRaw.maxEntryBytes <= 4 * 1024 * 1024
        ? recallRaw.maxEntryBytes
        : DEFAULT_COMPACTOR_CONFIG.recall.maxEntryBytes,
    },
  }
}

export function readCompactorConfig(pluginConfig) {
  return effectiveCompactorConfig(pluginConfig?.[COMPACTOR_CONFIG_KEY])
}

export function readCompactorConfigFromPatch(content, identity = pluginPatchIdentity()) {
  return effectiveCompactorConfig(readConfigKeyFromPatch(content, COMPACTOR_CONFIG_KEY, identity))
}

export function sameCompactorSettings(left, right) {
  const a = effectiveCompactorConfig(left)
  const b = effectiveCompactorConfig(right)
  return a.mode === b.mode
    && a.recall.enabled === b.recall.enabled
    && a.recall.ttlHours === b.recall.ttlHours
    && a.recall.maxTotalBytes === b.recall.maxTotalBytes
    && a.recall.maxEntryBytes === b.recall.maxEntryBytes
}

export function sameFilterSet(left, right) {
  const a = new Set(Array.isArray(left) ? left : [])
  const b = new Set(Array.isArray(right) ? right : [])
  return a.size === b.size && [...a].every(filter => b.has(filter))
}

export function assertCompactorSettingsSnapshot(value, label = 'expectedSettings') {
  const parsed = CompleteCompactorSettingsSchema.safeParse(value)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    const path = first?.path?.length ? first.path.join('.') : label
    throw new Error(`${label} 不完整或非法（${path}）：${first?.message ?? '格式错误'}`)
  }
  return {
    mode: parsed.data.mode,
    recall: { ...parsed.data.recall },
  }
}

export function applyCompactorSettingsPatch(current, patch) {
  const base = effectiveCompactorConfig(current)
  const validated = CompactorSettingsPatchSchema.parse(patch ?? {})
  const recall = validated.recall
    ? { ...base.recall, ...validated.recall }
    : { ...base.recall }
  if (validated.mode === 'active') recall.enabled = true
  return effectiveCompactorConfig({
    mode: validated.mode ?? base.mode,
    recall,
  })
}

export function normalizeCompactorConfig(input, options = {}) {
  const parsed = CompactorConfigSchema.parse(input ?? {})
  const effective = effectiveCompactorConfig(parsed)
  const sparse = {}
  if (effective.mode !== DEFAULT_COMPACTOR_CONFIG.mode) sparse.mode = effective.mode
  const recallSparse = {}
  if (options.authorizeRecall === true) {
    recallSparse.enabled = true
  } else if (effective.recall.enabled === false) {
    recallSparse.enabled = false
  }
  if (options.explicit === true) {
    return {
      mode: effective.mode,
      recall: {
        ...(Object.hasOwn(recallSparse, 'enabled') ? { enabled: recallSparse.enabled } : {}),
        ttlHours: effective.recall.ttlHours,
        maxTotalBytes: effective.recall.maxTotalBytes,
        maxEntryBytes: effective.recall.maxEntryBytes,
      },
    }
  }
  if (effective.recall.ttlHours !== DEFAULT_COMPACTOR_CONFIG.recall.ttlHours) {
    recallSparse.ttlHours = effective.recall.ttlHours
  }
  if (effective.recall.maxTotalBytes !== DEFAULT_COMPACTOR_CONFIG.recall.maxTotalBytes) {
    recallSparse.maxTotalBytes = effective.recall.maxTotalBytes
  }
  if (effective.recall.maxEntryBytes !== DEFAULT_COMPACTOR_CONFIG.recall.maxEntryBytes) {
    recallSparse.maxEntryBytes = effective.recall.maxEntryBytes
  }
  if (Object.keys(recallSparse).length > 0) sparse.recall = recallSparse
  return sparse
}

export function assertCompactorSettingsPayload(payload) {
  if (!isPlainObject(payload)) {
    throw new Error('输出精简参数必须以 { settings } 对象提交')
  }
  const extra = Object.keys(payload).filter((key) =>
    key !== 'settings' && key !== 'expectedSettings' && key !== 'expectedFilters')
  if (extra.length > 0) {
    throw new Error(`未知的输出精简载荷字段：${extra.join('、')}`)
  }
  if (Object.hasOwn(payload, 'expectedFilters')) {
    throw new Error('filters 已由运行模式统一管理，旧客户端不能再用 expectedFilters 校验生产规则子集')
  }
  if (payload.expectedSettings !== undefined) assertCompactorSettingsSnapshot(payload.expectedSettings)
  if (!isPlainObject(payload.settings)) {
    throw new Error('settings 必须是对象')
  }
  if (Object.hasOwn(payload.settings, 'filters')) {
    throw new Error('filters 已由运行模式统一管理，旧客户端不能修改生产规则子集')
  }
  if (isPlainObject(payload.settings.recall) && Object.hasOwn(payload.settings.recall, 'enabled')) {
    throw new Error('原文回读已随运行模式自动管理，不能再单独修改 recall.enabled')
  }
  const parsed = CompactorSettingsPatchSchema.safeParse(payload.settings)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    const path = first?.path?.length ? first.path.join('.') : 'settings'
    throw new Error(`输出精简参数非法（${path}）：${first?.message ?? '格式错误'}`)
  }
  return parsed.data
}

export function setCompactorConfigInPatch(content, settings, identity = pluginPatchIdentity(), options = {}) {
  const sparse = normalizeCompactorConfig(settings, options)
  if (Object.keys(sparse).length === 0) {
    return writeConfigKey(content, COMPACTOR_CONFIG_KEY, null, identity)
  }
  const map = new YAMLMap()
  if (sparse.mode !== undefined) map.set('mode', sparse.mode)
  if (sparse.recall !== undefined) {
    const recallMap = new YAMLMap()
    for (const [key, value] of Object.entries(sparse.recall)) recallMap.set(key, value)
    map.set('recall', recallMap)
  }
  return writeConfigKey(content, COMPACTOR_CONFIG_KEY, map, identity)
}
