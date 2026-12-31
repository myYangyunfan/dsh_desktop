import { matchCommandTemplate } from './matcher.js'
import { filtersMayRequireSidecar, planCompaction } from './plan-compaction.js'
import { compactorConfigVersion, estimateTextTokens } from './audit.js'

function contentText(content) {
  if (!Array.isArray(content) || content.length !== 1 || content[0]?.type !== 'text') return undefined
  return content[0].text
}

function isTransformableForegroundValue(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  if (value.kind !== 'foreground') return false
  if (value.timedOut === true || value.aborted === true) return false
  if (value.signal !== null && value.signal !== undefined) return false
  if (value.stopped !== undefined) return false
  if (value.sandbox?.denied === true || value.sandbox?.runnerFailed === true) return false
  if (value.sandbox?.remote === true) return false
  if (typeof value.stdout?.text !== 'string' || typeof value.stderr?.text !== 'string') return false
  if (value.stdout.truncated === true || value.stderr.truncated === true) return false
  return true
}

function outputProtectionReason(value, blocks) {
  if (value?.truncated === true
    || value?.textTruncated === true
    || value?.stdout?.truncated === true
    || value?.stderr?.truncated === true
    || value?.job?.truncated === true
    || blocks.some(block => block?.truncated === true)) {
    return 'truncated-output'
  }
  if (value?.spillPath
    || value?.stdout?.spillPath
    || value?.stderr?.spillPath
    || value?.job?.spillPath) {
    return 'spill-reference'
  }
  const texts = [
    value?.stdout?.text,
    value?.stderr?.text,
    ...blocks.filter(block => block?.type === 'text').map(block => block.text),
  ]
  if (texts.some(text => typeof text === 'string' && text.includes('\0'))) {
    return 'binary-output'
  }
  return null
}

const RUNNING_JOB_STATUSES = new Set(['queued', 'pending', 'running', 'starting', 'stopping'])

export function renderForegroundText(value, stdoutText, stderrText, recoveryHint = null) {
  let body = stdoutText
  if (stderrText.length > 0) {
    if (body.length > 0 && !body.endsWith('\n')) body += '\n'
    body += `[stderr]\n${stderrText}`
  }
  if (body.length === 0) body = '(no output)'

  if (recoveryHint) {
    if (!body.endsWith('\n')) body += '\n'
    body += recoveryHint
  }

  const markers = []
  if (value.timedOut) markers.push(`[timed out after ${value.timeoutMs}ms]`)
  if (value.stopped !== undefined) markers.push(`[stopped: ${value.stopped}]`)
  if (value.signal !== null && value.signal !== undefined) {
    markers.push(`[killed by signal: ${value.signal}]`)
  } else if (value.exitCode !== 0 && value.exitCode !== undefined) {
    markers.push(`[exit code: ${value.exitCode}]`)
  }
  if (markers.length === 0) return body
  if (!body.endsWith('\n')) body += '\n'
  return body + markers.join('\n')
}

function measureBlocks(blocks) {
  let bytes = 0
  let tokens = 0
  for (const block of blocks) {
    if (block?.type !== 'text' || typeof block.text !== 'string') continue
    bytes += Buffer.byteLength(block.text)
    tokens += estimateTextTokens(block.text)
  }
  return { bytes, tokens }
}

function planMcp(blocks, tool, match, config, wasm, admissionContext, sidecarCapacity) {
  let reason = 'not-json'
  let elapsedMs = 0
  let changed = false
  const attempted = new Set()
  const rejections = []
  const content = blocks.map(block => {
    if (block?.type !== 'text' || typeof block.text !== 'string' || !/^\s*[\[{]/.test(block.text)) return block
    const plan = planCompaction({
      wasm, config, match, original: block.text, render: stdout => stdout,
      source: { tool, stdout: block.text, stderr: '', exitCode: 0 },
      admissionContext,
      sidecarCapacity,
    })
    for (const id of plan.attempted) attempted.add(id)
    elapsedMs += plan.elapsedMs
    if (plan.reason) {
      reason = plan.reason
      rejections.push(...(plan.rejections ?? []))
      return block
    }
    changed = true
    return { ...block, text: plan.text }
  })
  const meta = { filter: match.filter, attempted: [...attempted], elapsedMs }
  if (!changed) {
    if (rejections.length === 0) {
      rejections.push({
        filter: match.filter ?? null,
        stage: 'shape',
        reason,
        diagnostics: [],
      })
    }
    return { ...meta, rejections, reason, shape: 'mcp:blocks' }
  }
  const after = measureBlocks(content)
  return {
    ...meta,
    rejections,
    content,
    fidelity: 'semantic',
    afterBytes: after.bytes,
    afterTokens: after.tokens,
    shape: 'mcp:blocks',
  }
}

export function installCompactorHook(ctx, runtime) {
  return ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    const config = runtime.getConfig()
    if (decision.kind === 'block' || decision.value !== undefined) return decision
    const tool = exec.name
    const mcp = typeof tool === 'string' && tool.startsWith('mcp__')
    const job = tool === 'job_output'
    if (!mcp && !job && tool !== 'pwsh' && tool !== 'bash') return decision

    const sessionId = exec.agent?.session?.id
    if (config.mode === 'off') return decision
    const evaluationActive = runtime.evaluation?.shouldRun(sessionId) === true
    const configIsCurrent = () => (typeof runtime.isCurrentConfig === 'function'
      ? runtime.isCurrentConfig(config)
      : runtime.getConfig() === config)
    const canCommit = () => config.mode !== 'off'
      && configIsCurrent()
      && exec.agent?.session?.id === sessionId
    const discardPrepared = async (prepared) => {
      if (!prepared) return null
      try {
        await runtime.sidecar.discard(prepared.id)
        return null
      } catch (err) {
        const code = typeof err?.code === 'string' && err.code.length > 0
          ? err.code
          : 'sidecar-discard-failed'
        runtime.reportDiagnostic?.({
          code,
          message: '输出精简原文缓存清理失败',
          phase: 'cleanup',
          at: new Date().toISOString(),
        })
        return { code }
      }
    }
    const blocks = decision.content ?? result.content
    const { bytes: rawBytes, tokens: rawTokens } = measureBlocks(Array.isArray(blocks) ? blocks : [])
    const context = { sessionId, callId: exec.callId, tool }
    const audit = {
      ...context,
      rawBytes,
      rawTokens,
      estimator: 'utf16-4-v1',
      configVersion: compactorConfigVersion(config),
      toolFamily: mcp ? 'mcp' : job ? 'job-output' : 'shell',
      mode: config.mode,
    }
    let evaluationHandled = false
    const bypass = (reason, details = {}) => {
      if (evaluationActive && !evaluationHandled) {
        runtime.evaluation.observeUnevaluated(context.sessionId, config, reason, rawBytes)
        evaluationHandled = true
      }
      const { rejectionStage = 'runtime', ...entryDetails } = details
      const rejections = Array.isArray(entryDetails.rejections)
        ? entryDetails.rejections
        : Array.isArray(audit.rejections) && audit.rejections.length > 0
          ? audit.rejections
          : [{
            filter: audit.adoptedFilter ?? audit.filter ?? audit.candidateFilter ?? null,
            stage: rejectionStage,
            reason,
            diagnostics: [],
          }]
      runtime.audit.record({
        ...audit,
        ...entryDetails,
        decision: 'bypass',
        reason,
        rejections,
        adoptedFilter: null,
        afterBytes: rawBytes,
        afterTokens: rawTokens,
      })
      return decision
    }
    if (result.isError) return bypass('tool-error', { rejectionStage: 'result' })
    if (!Array.isArray(blocks) || !blocks.length) return bypass('non-transformable-outcome', { rejectionStage: 'result' })
    const protectedOutput = outputProtectionReason(result.value, blocks)
    if (protectedOutput) return bypass(protectedOutput, { rejectionStage: 'protection' })
    if (job && RUNNING_JOB_STATUSES.has(String(result.value?.job?.status ?? '').toLowerCase())) {
      return bypass('job-incomplete', { rejectionStage: 'protection' })
    }
    if (!mcp && (exec.host !== undefined || result.value?.sandbox?.remote === true)) {
      return bypass('remote-exec-host', { rejectionStage: 'protection' })
    }

    let foreground = null
    if (!mcp && !job) {
      const value = result.value
      const original = contentText(blocks)
      if (original === undefined || !isTransformableForegroundValue(value)) {
        return bypass('non-transformable-outcome', { rejectionStage: 'result' })
      }
      const source = {
        tool,
        stdout: value.stdout.text,
        stderr: value.stderr.text,
        exitCode: value.exitCode ?? null,
      }
      const render = (stdout, stderr, recoveryHint) => renderForegroundText(value, stdout, stderr, recoveryHint)
      if (render(source.stdout, source.stderr) !== original) {
        return bypass('renderer-roundtrip-mismatch', { rejectionStage: 'validation' })
      }
      foreground = { source, original, render }
    }

    if (evaluationActive && !evaluationHandled) {
      if (mcp || job) {
        if (canCommit() && runtime.evaluation?.shouldRun(sessionId)) {
          runtime.evaluation.observeUnevaluated(context.sessionId, config, 'unsupported-shape', rawBytes)
        }
        evaluationHandled = true
      } else {
        const evaluationRecall = runtime.evaluation.recall
        let evaluationCapacity
        if (filtersMayRequireSidecar([
            ...(runtime.evaluation.candidateFilters ?? []),
            ...(runtime.evaluation.baselineFilters ?? []),
          ])) {
          evaluationCapacity = await runtime.sidecar.inspectCapacity(evaluationRecall)
        }
        if (canCommit() && runtime.evaluation?.shouldRun(sessionId)) {
          runtime.evaluation.evaluate({
            config,
            tool,
            command: exec.arguments?.command,
            source: foreground.source,
            original: foreground.original,
            render: foreground.render,
            context,
            sidecarCapacity: evaluationCapacity,
          })
        }
        evaluationHandled = true
      }
    }

    if (!canCommit()) return decision

    const match = matchCommandTemplate(tool, exec.arguments?.command, config.filters)
    audit.templateId = match.templateId
    audit.shape = match.shape ?? match.templateId ?? (mcp ? 'mcp:blocks' : null)
    audit.candidateFilter = match.candidateFilter ?? match.filter ?? null
    audit.filter = audit.candidateFilter
    if (job) {
      return bypass(match.reason ?? 'job-output-protected', {
        rejections: [{
          filter: audit.candidateFilter,
          stage: 'protection',
          reason: match.reason ?? 'job-output-protected',
          diagnostics: [],
        }],
      })
    }
    if (!match.matched) {
      return bypass(match.reason, {
        rejections: [{
          filter: audit.candidateFilter,
          stage: 'match',
          reason: match.reason,
          diagnostics: [],
        }],
      })
    }

    const recallAvailable = runtime.recallAvailable?.(exec.agent) === true
    let sidecarCapacity
    if (filtersMayRequireSidecar(match.filters ?? [match.filter])
      && (config.mode === 'shadow' || (config.recall.enabled && recallAvailable))) {
      sidecarCapacity = await runtime.sidecar.inspectCapacity(config.recall)
      if (!canCommit()) return decision
    }

    let plan
    if (mcp) {
      plan = planMcp(blocks, tool, match, config, runtime.wasm, runtime.admissionContext, sidecarCapacity)
    } else {
      const { source, original, render } = foreground
      plan = planCompaction({
        wasm: runtime.wasm, config, match, context, original, source, render,
        recallAvailable,
        admissionContext: runtime.admissionContext,
        sidecarCapacity,
      })
    }

    audit.filter = plan.filter
    audit.attempted = plan.attempted
    audit.rejections = plan.rejections ?? []
    audit.elapsedMs = plan.elapsedMs
    audit.shape = plan.shape ?? audit.shape
    audit.ruleVersion = plan.filter ?? audit.candidateFilter ?? null
    if (plan.reason) return bypass(plan.reason)

    const shadow = config.mode === 'shadow'
    audit.adoptedFilter = shadow ? null : plan.filter
    if (!shadow && plan.prepared) {
      if (!canCommit()) {
        await discardPrepared(plan.prepared)
        return decision
      }
      try {
        await runtime.sidecar.savePrepared(plan.prepared)
      } catch (err) {
        if (!canCommit()) {
          await discardPrepared(plan.prepared)
          return decision
        }
        const reason = err.code?.startsWith('sidecar-') ? err.code : 'sidecar-save-failed'
        return bypass(reason, {
          rejections: [
            ...audit.rejections,
            { filter: plan.filter, stage: 'commit', reason, diagnostics: [] },
          ],
        })
      }
      if (!canCommit()) {
        await discardPrepared(plan.prepared)
        return decision
      }
      if (!runtime.recallAvailable?.(exec.agent)) {
        const cleanupFailure = await discardPrepared(plan.prepared)
        const rejections = [
          ...audit.rejections,
          { filter: plan.filter, stage: 'commit', reason: 'recovery-settings-changed', diagnostics: [] },
        ]
        if (cleanupFailure) {
          rejections.push({
            filter: plan.filter,
            stage: 'cleanup',
            reason: 'sidecar-discard-failed',
            diagnostics: [cleanupFailure.code],
          })
        }
        return bypass('recovery-settings-changed', {
          rejections,
        })
      }
    }
    if (!canCommit()) return decision
    runtime.audit.record({
      ...audit,
      decision: shadow ? 'shadow-replace' : 'replace',
      reason: shadow ? 'shadow-mode' : null,
      fidelity: plan.fidelity,
      afterBytes: plan.afterBytes,
      afterTokens: plan.afterTokens,
    })
    if (shadow) return decision
    return { ...decision, kind: 'accept', content: plan.content ?? [{ ...blocks[0], text: plan.text }] }
  })
}
