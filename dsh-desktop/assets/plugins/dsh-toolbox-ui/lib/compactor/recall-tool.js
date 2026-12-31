import { defineTool } from '@deepseek-ai/dsh-tools'
import { compactorConfigVersion, estimateTextTokens } from './audit.js'
import { getFilterSpec } from './registry.js'
import { selectFromSidecar } from './sidecar.js'
import { RECALL_TOOL_NAME } from '../toolbox-tool-identity.js'

const EXPIRY_SYNC_MS = 60_000

function selectorAuditKind(selector) {
  const raw = typeof selector === 'string' && selector.trim().length > 0 ? selector.trim() : 'tail:80'
  if (raw === 'full') return 'selector:full'
  const colon = raw.indexOf(':')
  if (colon <= 0) return 'selector:other'
  const prefix = raw.slice(0, colon)
  if (['test', 'file', 'hunk', 'commit', 'lines', 'grep', 'tail', 'page'].includes(prefix)) {
    return `selector:${prefix}`
  }
  return 'selector:other'
}

function selectorFailureOutcome(selected) {
  if (selected?.ok) return 'hit'
  if (typeof selected?.reason === 'string' && selected.reason.length > 0) return selected.reason
  const text = typeof selected?.text === 'string' ? selected.text : ''
  if (/^(?:Invalid|Unsupported|Original output is .* byte)/.test(text)) return 'selector-rejected'
  return 'selector-miss'
}

export function createRecallToolManager(ctx, runtime) {
  let disposeTool = null
  let registeredDefinition = null
  let expiryTimer = null
  let lastDiagnostic = null

  function hasActiveLossy(config) {
    return config.mode === 'active'
      && Array.isArray(config.filters)
      && config.filters.some(id => {
        const spec = getFilterSpec(id)
        return !spec || (spec.reversible !== true && spec.lossless !== true)
      })
  }

  function shouldRegister(config) {
    if (config.mode === 'off') return false
    if (config.mode === 'shadow') return runtime.sidecar.hasLiveEntries()
    return hasActiveLossy(config) || runtime.sidecar.hasLiveEntries()
  }

  function reportSyncFailure(error, phase) {
    const code = typeof error?.code === 'string' && error.code.length > 0
      ? error.code
      : 'RECALL_SYNC_FAILED'
    const message = String(error?.message ?? error)
    lastDiagnostic = { code, message, phase, at: new Date().toISOString() }
    ctx.logger?.warn?.(`outputCompactor: recall ${phase} failed (${code}): ${message}`)
  }

  function recallDefinition() {
    return defineTool({
      name: RECALL_TOOL_NAME,
      description:
        'Read a targeted slice of the original uncompressed command output stored for this session. '
        + 'Prefer narrow selectors ("test:<nodeid>", "lines:<start>:<count>", "grep:<text>", "tail:<n>") over "full".',
      parameters: {
        id: {
          type: 'string',
          required: true,
          description: '16-hex recovery id printed in the [compacted ...] hint.',
        },
        selector: {
          type: 'string',
          description: 'Targeted slice selector: "test:<name>", "file:<path>", "file:#<n>", "hunk:<path>:<n>", "hunk:#<n>:<m>", "commit:<hash>", "lines:<start>:<count>", "grep:<text>", "tail:<n>", or "full". Defaults to "tail:80". Continue a long slice with the page selector shown in [next: ...].',
        },
      },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      async execute(args, exec) {
        const sessionId = exec.agent?.session?.id
        const config = runtime.getConfig()
        const unavailable = 'Original output is unavailable because output compaction changed during this request. Retry only if you still need it.'
        if (config.mode === 'off') return unavailable
        const { record, reason, cleanupError } = await runtime.sidecar.lookup(args.id, sessionId)
        if (cleanupError) {
          runtime.reportDiagnostic?.({
            code: cleanupError.code,
            message: '输出精简原文缓存清理失败',
            phase: 'cleanup',
            at: new Date().toISOString(),
          })
        }
        const stillCurrent = typeof runtime.isCurrentConfig === 'function'
          ? runtime.isCurrentConfig(config)
          : runtime.getConfig() === config
        if (!stillCurrent
          || config.mode === 'off'
          || exec.agent?.session?.id !== sessionId) {
          return unavailable
        }
        const selected = record ? selectFromSidecar(record, args.selector) : {
          ok: false,
          text: 'Original output is unavailable in this session cache. Re-run the original command only if its side effects are safe.',
        }
        const recallOutcome = record
          ? selectorFailureOutcome(selected)
          : reason ?? 'recall-unavailable'
        const original = record?.originalContent ?? ''
        runtime.audit.record({
          sessionId,
          callId: exec.callId,
          tool: record?.tool ?? RECALL_TOOL_NAME,
          templateId: record?.templateId,
          shape: 'recall',
          filter: record?.filter,
          ruleVersion: record?.filter ?? null,
          configVersion: compactorConfigVersion(config),
          toolFamily: 'recall',
          mode: config.mode,
          decision: 'recall',
          reason: reason ?? selected.reason ?? (selected.ok ? selectorAuditKind(args.selector) : 'selector-miss'),
          recallOutcome,
          rawBytes: Buffer.byteLength(original, 'utf8'),
          afterBytes: Buffer.byteLength(selected.text, 'utf8'),
          rawTokens: estimateTextTokens(original),
          afterTokens: estimateTextTokens(selected.text),
          requestBytes: Buffer.byteLength(JSON.stringify({ id: args.id, selector: args.selector ?? null })),
          recalled: true,
          rejections: cleanupError
            ? [{
              filter: record?.filter ?? null,
              stage: 'cleanup',
              reason: 'sidecar-cleanup-failed',
              diagnostics: [cleanupError.code],
            }]
            : [],
        })
        return selected.text
      },
    })
  }

  function syncFromTimer() {
    try {
      sync()
    } catch (error) {
      if (lastDiagnostic === null) reportSyncFailure(error, 'expiry-refresh')
    }
  }

  function sync(config = runtime.getConfig()) {
    let needed
    try {
      needed = shouldRegister(config)
    } catch (error) {
      reportSyncFailure(error, 'availability')
      throw error
    }

    const wantsTimer = needed && !hasActiveLossy(config)
    let nextTimer = null
    if (wantsTimer) {
      nextTimer = setTimeout(() => {
        expiryTimer = null
        syncFromTimer()
      }, EXPIRY_SYNC_MS)
      nextTimer.unref?.()
    }

    try {
      if (needed && disposeTool === null) {
        const definition = recallDefinition()
        const dispose = ctx.tools.register(definition)
        disposeTool = dispose
        registeredDefinition = definition
      } else if (!needed && disposeTool !== null) {
        disposeTool()
        disposeTool = null
        registeredDefinition = null
      }
    } catch (error) {
      if (nextTimer !== null) clearTimeout(nextTimer)
      reportSyncFailure(error, 'registration')
      throw error
    }

    if (expiryTimer !== null) clearTimeout(expiryTimer)
    expiryTimer = nextTimer
    lastDiagnostic = null
  }

  function dispose() {
    if (expiryTimer !== null) {
      clearTimeout(expiryTimer)
      expiryTimer = null
    }
    lastDiagnostic = null
    if (disposeTool === null) return
    const current = disposeTool
    disposeTool = null
    registeredDefinition = null
    current()
  }

  function isAvailable(agent) {
    return registeredDefinition !== null && ctx.tools.get(RECALL_TOOL_NAME, agent) === registeredDefinition
  }

  function ownsTool(name) {
    return registeredDefinition !== null && name === RECALL_TOOL_NAME
  }

  function diagnostics() {
    return lastDiagnostic === null ? [] : [{ ...lastDiagnostic }]
  }

  return { sync, dispose, isRegistered: () => disposeTool !== null, isAvailable, ownsTool, diagnostics }
}
