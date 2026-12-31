import { estimateTextTokens } from './audit.js'
import { getFilterAdmission, getFilterSpec } from './registry.js'
import { createTerminalSelectionIndex, validateGitCommitSelector } from './selectors.js'
import { prepareSidecar, selectFromSidecar, sidecarCapacityError } from './sidecar.js'

function hint(filter, rawBytes, compactBytes, id, selector) {
  return `[compacted ${filter}: ${rawBytes}B -> ${compactBytes}B; recall: output_recall id=${id} selector="${selector}"]`
}

function summaryRecallSelectors(stdout) {
  const selectors = []
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    if (!line.startsWith('... (') && !line.startsWith('--- ')) continue
    const marker = 'recall: '
    const markerIndex = line.lastIndexOf(marker)
    if (markerIndex < 0 || !line.endsWith(')')) continue
    selectors.push(line.slice(markerIndex + marker.length, -1).trim())
  }
  return selectors
}

function commitFactSelectors(filter, facts) {
  if (filter !== 'git-log-v1') return []
  if (!Array.isArray(facts?.hashes) || facts.hashes.length === 0) return null
  if (Number.isInteger(facts.commitCount) && facts.commitCount !== facts.hashes.length) return null
  const selectors = []
  for (const hash of facts.hashes) {
    if (typeof hash !== 'string' || !/^[0-9a-f]{7,40}$/i.test(hash)) return null
    selectors.push(`commit:${hash.toLowerCase()}`)
  }
  return selectors
}

export function filtersMayRequireSidecar(filters) {
  return filters.some(filter => {
    const spec = getFilterSpec(filter)
    if (!spec) return true
    if (spec.reversible === true) return false
    if (spec.lossless === true && spec.fidelity === undefined) return false
    return spec.fidelity === 'presentation' || spec.fidelity === 'lossy' || spec.lossless !== true
  })
}

// Same candidate, rendering and cache budget in shadow and active. Persist only after selection.
export function planCompaction({
  wasm, config, match, source, original, render, context, recallAvailable, admissionContext, sidecarCapacity,
}) {
  const rawBytes = Buffer.byteLength(original)
  const rawTokens = estimateTextTokens(original)
  const variant = match.variant ?? (match.templateId === 'pwsh:select-string' ? 'select-string' : undefined)
  const attempted = []
  const rejections = []
  let elapsedMs = 0
  let factsChecked = 0
  let factsFailed = 0
  let reason = 'core-kept-raw'
  let filter
  for (filter of match.filters ?? [match.filter]) {
    const admission = getFilterAdmission(filter, {
      ...admissionContext,
      tool: source.tool,
      templateId: match.templateId ?? null,
    })
    if (config.mode === 'active' && !admission.activeAllowed) {
      reason = 'filter-not-admitted'
      rejections.push({ filter, stage: 'admission', reason, diagnostics: [] })
      continue
    }
    attempted.push(filter)
    const result = wasm.transform({ ...source, filter, ...(variant ? { variant } : {}) })
    elapsedMs += result.elapsedMs ?? 0
    if (result.decision !== 'replace' || !result.streams) {
      reason = result.diagnostics?.[0] ?? 'core-kept-raw'
      rejections.push({
        filter,
        stage: 'transform',
        reason,
        diagnostics: Array.isArray(result.diagnostics) ? [...result.diagnostics] : [],
      })
      if (reason === 'duplicate-json-key' || reason.startsWith('wasm-') || reason.startsWith('input-exceeds')) break
      continue
    }
    const spec = getFilterSpec(filter)
    const lossless = result.facts?.lossless === true && !result.losses?.length
    factsChecked += 1
    const reversible = spec?.reversible === true
    const mustBeLossless = reversible || spec?.lossless === true
    if (!lossless && (mustBeLossless || !context)) {
      factsFailed += 1
      reason = 'unexpected-lossy-output'
      rejections.push({ filter, stage: 'fidelity', reason, diagnostics: [] })
      break
    }
    const requiresRecall = spec?.fidelity === 'presentation' || spec?.fidelity === 'lossy'
      ? true
      : !lossless
    const { stdout, stderr } = result.streams
    const body = render(stdout, stderr)
    let text = body
    let prepared
    if (requiresRecall) {
      if (config.mode === 'active' && (!config.recall.enabled || !recallAvailable)) {
        reason = config.recall.enabled ? 'recall-unavailable' : 'recall-disabled'
        rejections.push({ filter, stage: 'recovery', reason, diagnostics: [] })
        break
      }
      if (!context.sessionId || context.sessionId === 'standalone' || !context.callId) {
        reason = 'sidecar-session-required'
        rejections.push({ filter, stage: 'recovery', reason, diagnostics: [] })
        break
      }
      try {
        prepared = prepareSidecar({
          ...context, filter, templateId: match.templateId, exitCode: source.exitCode,
          originalStdout: source.stdout, originalStderr: source.stderr, originalContent: original,
        }, config.recall)
      } catch (err) {
        if (!err.code?.startsWith('sidecar-')) throw err
        reason = err.code
        rejections.push({ filter, stage: 'recovery', reason, diagnostics: [] })
        break
      }
      const selector = spec?.fidelity === 'presentation'
        ? 'full'
        : result.losses?.[0]?.selectorHint ?? 'lines:1:120'
      const preparedRecord = JSON.parse(prepared.payload)
      const selectionIndex = filter === 'git-log-v1'
        ? createTerminalSelectionIndex(preparedRecord.originalStdout ?? preparedRecord.originalContent ?? '')
        : null
      const factSelectors = commitFactSelectors(filter, result.facts)
      if (factSelectors === null) {
        reason = 'recall-selector-unresolved'
        rejections.push({ filter, stage: 'recovery', reason, diagnostics: [] })
        break
      }
      const selectors = new Set([selector, ...summaryRecallSelectors(stdout), ...factSelectors])
      const concreteSelectors = [...selectors].filter(candidate => !/<[^>]+>/.test(candidate))
      if ((filter === 'git-log-v1' && concreteSelectors.length === 0)
        || concreteSelectors.some(candidate => {
          if (selectionIndex !== null) {
            const matched = validateGitCommitSelector(selectionIndex, candidate)
            if (matched !== null) return !matched
          }
          return !selectFromSidecar(
            preparedRecord,
            candidate,
            selectionIndex === null ? undefined : { selectionIndex },
          ).ok
        })) {
        reason = 'recall-selector-unresolved'
        rejections.push({ filter, stage: 'recovery', reason, diagnostics: [] })
        break
      }
      if (!sidecarCapacity || sidecarCapacity.known !== true) {
        reason = 'sidecar-capacity-unknown'
        rejections.push({
          filter,
          stage: 'recovery',
          reason,
          diagnostics: [typeof sidecarCapacity?.code === 'string' && sidecarCapacity.code.length > 0
            ? sidecarCapacity.code
            : 'capacity-not-preflighted'],
        })
        break
      }
      const capacityError = sidecarCapacityError(prepared.bytes, sidecarCapacity.availableBytes)
      if (capacityError) {
        reason = capacityError.code
        rejections.push({ filter, stage: 'recovery', reason, diagnostics: [] })
        break
      }
      text = render(stdout, stderr, hint(filter, rawBytes, Buffer.byteLength(body), prepared.id, selector))
    }
    const afterBytes = Buffer.byteLength(text)
    const afterTokens = estimateTextTokens(text)
    if (afterBytes >= rawBytes || afterTokens >= rawTokens) {
      reason = afterBytes >= rawBytes ? 'not-smaller-with-hint' : 'no-token-gain'
      rejections.push({ filter, stage: 'size', reason, diagnostics: [] })
      break
    }
    const fidelity = reversible ? 'byte-exact'
      : spec?.fidelity ?? (!lossless ? 'lossy' : 'semantic')
    return {
      filter,
      attempted,
      rejections,
      elapsedMs,
      text,
      prepared,
      fidelity,
      afterBytes,
      afterTokens,
      facts: result.facts ?? null,
      factsChecked,
      factsFailed,
      shape: match.shape ?? match.templateId ?? null,
    }
  }
  return {
    filter,
    attempted,
    rejections,
    elapsedMs,
    factsChecked,
    factsFailed,
    reason,
    shape: match.shape ?? match.templateId ?? null,
  }
}
