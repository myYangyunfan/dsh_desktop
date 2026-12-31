const MAX_SLICE_LINES = 200
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true })

function normalizeLines(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').split('\n')
}

function boundSlice(lines, header = null) {
  const limited = lines.slice(0, MAX_SLICE_LINES)
  const body = limited.join('\n')
  const prefix = header ? `${header}\n` : ''
  const suffix = lines.length > limited.length ? `\n[... truncated to ${MAX_SLICE_LINES} lines, use lines:<start>:<count> to page]` : ''
  return `${prefix}${body.replace(/\n+$/, '')}${suffix}`
}

const ANSI_SEQUENCE_RE = /\u001b\[[0-?]*[ -/]*[@-~]/g

function normalizedPathForMatch(value) {
  return String(value ?? '')
    .replace(ANSI_SEQUENCE_RE, '')
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
}

function normalizedGitSelectorPath(value) {
  return String(value ?? '').replace(/^\.\//, '')
}

function parseGitQuotedToken(input, start) {
  const bytes = Buffer.from(input, 'utf8')
  if (bytes[start] !== 0x22) return null
  const out = []
  let index = start + 1
  while (index < bytes.length) {
    const byte = bytes[index]
    if (byte === 0x22) {
      try {
        return { value: UTF8_DECODER.decode(Uint8Array.from(out)), end: index + 1 }
      } catch {
        return null
      }
    }
    if (byte !== 0x5c) {
      out.push(byte)
      index += 1
      continue
    }
    index += 1
    const escaped = bytes[index]
    if (escaped === undefined) return null
    if (escaped === 0x5c || escaped === 0x22) {
      out.push(escaped)
      index += 1
      continue
    }
    const escapes = { 0x74: 9, 0x6e: 10, 0x72: 13, 0x62: 8, 0x66: 12, 0x76: 11 }
    if (Object.hasOwn(escapes, escaped)) {
      out.push(escapes[escaped])
      index += 1
      continue
    }
    if (escaped >= 0x30 && escaped <= 0x37) {
      let value = 0
      let digits = 0
      while (digits < 3 && index < bytes.length && bytes[index] >= 0x30 && bytes[index] <= 0x37) {
        value = value * 8 + bytes[index] - 0x30
        index += 1
        digits += 1
      }
      if (value > 255) return null
      out.push(value)
      continue
    }
    return null
  }
  return null
}

function parseDiffGitPath(line) {
  if (!line.startsWith('diff --git ')) return null
  const rest = line.slice('diff --git '.length)
  if (rest.startsWith('"')) {
    const oldPath = parseGitQuotedToken(rest, 0)
    if (!oldPath || rest[oldPath.end] !== ' ') return null
    const newPath = parseGitQuotedToken(rest, oldPath.end + 1)
    if (!newPath || newPath.end !== rest.length
      || !oldPath.value.startsWith('a/') || !newPath.value.startsWith('b/')) return null
    return newPath.value.slice(2)
  }
  if (!rest.startsWith('a/')) return null
  const body = rest.slice(2)
  const candidates = []
  let from = 0
  for (;;) {
    const index = body.indexOf(' b/', from)
    if (index < 0) break
    const left = body.slice(0, index)
    const right = body.slice(index + 3)
    if (left && right) candidates.push([left, right])
    from = index + 1
  }
  const equal = candidates.filter(([left, right]) => left === right)
  if (equal.length === 1) return equal[0][0]
  if (candidates.length === 1) return candidates[0][1]
  return null
}

function lineReferencesPath(line, target) {
  const needle = normalizedPathForMatch(target)
  if (!needle) return false
  const lineText = normalizedPathForMatch(line).trimStart()
  const samePath = value => normalizedPathForMatch(value.trim()) === needle
  if (lineText.trimEnd() === needle) return true
  const arrow = /^-->\s+(.+?):\d+(?::\d+)?(?:\s|$)/.exec(lineText)
  if (arrow && samePath(arrow[1])) return true
  const colon = /^(.+?):\d+(?::\d+)?(?=[:\s]|$)/.exec(lineText)
  if (colon && samePath(colon[1])) return true
  const parenthesized = /^(.+?)\(\d+(?:,\d+)?\):/.exec(lineText)
  return Boolean(parenthesized && samePath(parenthesized[1]))
}

function extractPytestBlock(text, target) {
  const lines = normalizeLines(text)
  const shortName = target.includes('::') ? target.split('::').at(-1) : target
  if (!shortName) return null
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (!trimmed.startsWith('___') || !trimmed.endsWith('___')) continue
    const inner = trimmed.replace(/^_+|_+$/g, '').trim()
    if (inner === target || inner === shortName || inner.endsWith(`.${shortName}`)) {
      start = i
      break
    }
  }
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (
      (trimmed.startsWith('___') && trimmed.endsWith('___') && trimmed.length >= 7)
      || (trimmed.startsWith('===') && trimmed.endsWith('===') && trimmed.length >= 8)
    ) {
      end = i
      break
    }
  }
  return boundSlice(lines.slice(start, end))
}

function extractNodeTestBlock(text, target) {
  const lines = normalizeLines(text)
  const sectionIdx = lines.findIndex((line) => line.trim() === '✖ failing tests:')
  const searchStart = sectionIdx >= 0 ? sectionIdx + 1 : 0
  const failures = []
  for (let i = searchStart; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (!trimmed.startsWith('✖ ')) continue
    const name = trimmed
      .slice('✖ '.length)
      .replace(/\s+\(\d+(?:\.\d+)?(?:ns|µs|us|ms|s)\)$/, '')
      .trim()
    const start = i > searchStart && lines[i - 1].trim().startsWith('test at ') ? i - 1 : i
    let end = lines.length
    for (let cursor = i + 1; cursor < lines.length; cursor += 1) {
      const next = lines[cursor].trim()
      if (next.startsWith('test at ') || next.startsWith('✖ ') || next.startsWith('ℹ ')) {
        end = cursor
        break
      }
    }
    failures.push({ name, start, end })
  }
  const matches = failures.filter(failure => failure.name === target)
  if (matches.length === 1) {
    return boundSlice(lines.slice(matches[0].start, matches[0].end))
  }
  if (matches.length > 1) {
    return {
      error: `Ambiguous test selector "${target}". Matches: ${matches.map(match => match.name).join(', ')}. Use lines: or grep: to narrow the output.`,
      reason: 'recall-ambiguous-test',
    }
  }
  const available = [...new Set(failures.map(failure => failure.name))].filter(Boolean)
  return {
    error: `No failure block matched "${target}".${available.length > 0 ? ` Available failures: ${available.join(', ')}.` : ''} Try lines: or grep:.`,
    reason: 'recall-test-not-found',
  }
}

function extractVitestBlock(record, target) {
  const combined = record.originalStderr?.includes('FAIL ')
    ? record.originalStderr
    : (record.originalStdout ?? record.originalContent ?? '')
  const lines = normalizeLines(combined)
  const needle = target.toLowerCase()
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (trimmed.startsWith('FAIL ') && trimmed.toLowerCase().includes(needle)) {
      start = i
      break
    }
  }
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (trimmed.startsWith('FAIL ') || trimmed.startsWith('Test Files ')) {
      end = i
      break
    }
  }
  return boundSlice(lines.slice(start, end))
}

function extractCargoTestBlock(text, target) {
  const lines = normalizeLines(text)
  const needle = target.toLowerCase()
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (
      ((trimmed.startsWith('---- ') && trimmed.endsWith(' stdout ----'))
        || trimmed.startsWith('FAIL ['))
      && trimmed.toLowerCase().includes(needle)
    ) {
      start = i
      break
    }
  }
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (
      trimmed.startsWith('---- ')
      || trimmed.startsWith('FAIL [')
      || trimmed.startsWith('PASS [')
      || trimmed.startsWith('Summary [')
      || trimmed === 'failures:'
      || trimmed.startsWith('test result:')
    ) {
      end = i
      break
    }
  }
  return boundSlice(lines.slice(start, end))
}

function extractGoTestBlock(text, target) {
  const lines = normalizeLines(text)
  const needle = target.toLowerCase()
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (
      (trimmed.startsWith('=== RUN') || trimmed.startsWith('--- FAIL:'))
      && trimmed.toLowerCase().includes(needle)
    ) {
      start = i
      break
    }
  }
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (trimmed.startsWith('=== RUN') || trimmed.startsWith('FAIL\t') || trimmed === 'FAIL' || trimmed === 'PASS') {
      end = i
      break
    }
    if (trimmed.startsWith('--- FAIL:') && !trimmed.toLowerCase().includes(needle)) {
      end = i
      break
    }
  }
  return boundSlice(lines.slice(start, end))
}

function skipAnsiSequence(input, start) {
  const next = input[start + 1]
  if (next === undefined) return 1
  if (next === '[') {
    let index = start + 2
    while (index < input.length) {
      const code = input.charCodeAt(index)
      index += 1
      if (code >= 0x40 && code <= 0x7e) break
    }
    return index - start
  }
  if (next === ']') {
    let index = start + 2
    while (index < input.length) {
      const char = input[index]
      index += 1
      if (char === '\u0007') break
      if (char === '\u001b' && input[index] === '\\') {
        index += 1
        break
      }
    }
    return index - start
  }
  const codePoint = input.codePointAt(start + 1)
  return 1 + (codePoint > 0xffff ? 2 : 1)
}

// Mirror clean_terminal_text + lines() from the Rust core so Git selectors
// address the same logical lines in the original presentation. Each entry
// keeps raw offsets and line text, including ANSI sequences.
function terminalLineEntries(text) {
  const input = String(text ?? '')
  const entries = []
  let rawStart = 0
  let clean = ''
  let index = 0
  while (index < input.length) {
    const char = input[index]
    if (char === '\u001b') {
      index += skipAnsiSequence(input, index)
      continue
    }
    if (char === '\r' || char === '\n') {
      const rawEnd = index
      index += char === '\r' && input[index + 1] === '\n' ? 2 : 1
      entries.push({ raw: input.slice(rawStart, rawEnd), clean, start: rawStart, end: index })
      rawStart = index
      clean = ''
      continue
    }
    clean += char
    index += 1
  }
  if (clean.length > 0 || rawStart < input.length) {
    entries.push({ raw: input.slice(rawStart), clean, start: rawStart, end: input.length })
  }
  return entries
}

export function createTerminalSelectionIndex(text) {
  const input = String(text ?? '')
  const entries = terminalLineEntries(input)
  const commits = []
  for (let index = 0; index < entries.length && index >= 0; index += 1) {
    const line = entries[index].clean
    if (!line.startsWith('commit ')) continue
    const hash = line.slice('commit '.length).trim().split(/\s+/, 1)[0]?.toLowerCase() ?? ''
    if (/^[0-9a-f]+$/.test(hash)) commits.push({ entryIndex: index, hash })
  }
  return { input, entries, commits }
}

function originalRangeText(input, entries, start, end) {
  const from = entries[start].start
  const to = end < entries.length ? entries[end].start : input.length
  return input.slice(from, to).replace(/(?:\r\n|\r|\n)+$/, '')
}

function findGitDiffFileRange(entries, pathTarget, numbered) {
  const starts = []
  for (let i = 0; i < entries.length; i += 1) {
    if (entries[i].clean.startsWith('diff --git ')) starts.push(i)
  }
  const indexed = numbered ? /^#([1-9]\d*)$/.exec(pathTarget) : null
  if (indexed) {
    const position = Number(indexed[1]) - 1
    if (position >= starts.length) return null
    return { start: starts[position], end: starts[position + 1] ?? entries.length }
  }
  const needle = normalizedGitSelectorPath(pathTarget)
  if (!needle) return null
  let match = null
  for (let position = 0; position < starts.length; position += 1) {
    const start = starts[position]
    const parsed = parseDiffGitPath(entries[start].clean)
    if (parsed === null) {
      return { error: 'Ambiguous Git path. Use a numbered file selector or lines:.', reason: 'recall-ambiguous-path' }
    }
    if (normalizedGitSelectorPath(parsed) !== needle) continue
    if (match !== null) {
      return { error: 'Ambiguous Git path. Use a numbered file selector or lines:.', reason: 'recall-ambiguous-path' }
    }
    match = { start, end: starts[position + 1] ?? entries.length }
  }
  return match
}

function extractGitDiffFile(text, pathTarget, numbered) {
  const entries = terminalLineEntries(text)
  const range = findGitDiffFileRange(entries, pathTarget, numbered)
  if (!range || range.error) return range
  return originalRangeText(text, entries, range.start, range.end)
}

function extractGitDiffHunk(text, spec, numbered) {
  const indexed = numbered ? /^#([1-9]\d*):([1-9]\d*)$/.exec(spec) : null
  const lastColon = spec.lastIndexOf(':')
  if (lastColon <= 0) return { error: 'Invalid hunk selector: expected "hunk:<path>:<1-based-index>".' }
  const pathTarget = indexed ? `#${indexed[1]}` : spec.slice(0, lastColon)
  const hunkNum = Number(indexed ? indexed[2] : spec.slice(lastColon + 1).trim())
  if (!pathTarget || !Number.isSafeInteger(hunkNum) || hunkNum < 1) {
    return { error: 'Invalid hunk selector: expected "hunk:<path>:<1-based-index>".' }
  }
  const entries = terminalLineEntries(text)
  const range = findGitDiffFileRange(entries, pathTarget, numbered)
  if (!range || range.error) return range
  const hunkStarts = []
  for (let i = range.start; i < range.end; i += 1) {
    if (entries[i].clean.startsWith('@@ ') && entries[i].clean.includes(' @@')) hunkStarts.push(i)
  }
  if (hunkNum > hunkStarts.length) return null
  const hStart = hunkStarts[hunkNum - 1]
  const hEnd = hunkStarts[hunkNum] ?? range.end
  return {
    text: `[${pathTarget} hunk ${hunkNum}/${hunkStarts.length}]\n${originalRangeText(text, entries, hStart, hEnd)}`,
  }
}

function resolveGitCommitMatch(index, hashTarget) {
  const needle = hashTarget.trim().toLowerCase()
  if (!needle) return { status: 'missing' }
  const matches = index.commits.filter(entry => entry.hash.startsWith(needle))
  if (matches.length === 0) return { status: 'missing' }
  if (matches.length > 1) {
    return {
      status: 'ambiguous',
      error: `Ambiguous Git commit selector "${hashTarget}". Use a longer hash prefix or lines:.`,
      reason: 'recall-ambiguous-commit',
    }
  }
  const startIndex = matches[0].entryIndex
  const nextCommit = index.commits.find(entry => entry.entryIndex > startIndex)
  const endIndex = nextCommit?.entryIndex ?? index.entries.length
  const from = index.entries[startIndex].start
  const to = endIndex < index.entries.length ? index.entries[endIndex].start : index.input.length
  return { status: 'found', from, to }
}

function extractGitCommitFromIndex(index, hashTarget) {
  const match = resolveGitCommitMatch(index, hashTarget)
  if (match.status === 'missing') return null
  if (match.status === 'ambiguous') return match
  return index.input.slice(match.from, match.to)
}

export function validateGitCommitSelector(selectionIndex, selector) {
  if (typeof selector !== 'string' || !selector.startsWith('commit:')) return null
  return resolveGitCommitMatch(selectionIndex, selector.slice('commit:'.length)).status === 'found'
}

function extractGitCommit(text, hashTarget, selectionIndex = null) {
  const input = String(text ?? '')
  const index = selectionIndex ?? createTerminalSelectionIndex(input)
  return extractGitCommitFromIndex(index, hashTarget)
}

function extractDiagnosticsFile(record, pathTarget) {
  if (!normalizedPathForMatch(pathTarget)) return null
  const parts = [record.originalStdout, record.originalStderr].filter((part) => typeof part === 'string' && part.length > 0)
  const source = parts.length > 0 ? parts.join('\n') : (record.originalContent || '')
  const lines = normalizeLines(source)
  const kept = new Set()
  for (let i = 0; i < lines.length; i += 1) {
    if (!lineReferencesPath(lines[i], pathTarget)) continue
    const from = Math.max(0, i - 1)
    let to = Math.min(lines.length - 1, i + 6)
    for (let cursor = i + 1; cursor < lines.length && cursor <= i + 14; cursor += 1) {
      if (lines[cursor].trim() === '') {
        to = cursor
        break
      }
      to = cursor
    }
    for (let cursor = from; cursor <= to; cursor += 1) kept.add(cursor)
  }
  if (kept.size === 0) return null
  const sorted = [...kept].sort((a, b) => a - b)
  return boundSlice(sorted.map((idx) => lines[idx]))
}

function extractJestBlock(record, target) {
  const source = record.originalStderr?.includes('● ')
    ? record.originalStderr
    : (record.originalStdout ?? record.originalContent ?? '')
  const lines = normalizeLines(source)
  const needle = target.toLowerCase()
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim()
    if (t.startsWith('● ') && t.toLowerCase().includes(needle)) {
      start = i
      break
    }
  }
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    const t = lines[i].trim()
    if (t.startsWith('● ') || t.startsWith('FAIL ') || t.startsWith('PASS ') || t.startsWith('Test Suites:')) {
      end = i
      break
    }
  }
  return boundSlice(lines.slice(start, end))
}

function extractDotnetTestBlock(text, target) {
  const lines = normalizeLines(text)
  const needle = target.toLowerCase()
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim()
    if (t.startsWith('Failed ') && t.toLowerCase().includes(needle)) {
      start = i
      break
    }
  }
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    const t = lines[i].trim()
    if (t.startsWith('Failed ') || t.startsWith('Passed ') || t.startsWith('Failed!') || t.startsWith('Passed!')) {
      end = i
      break
    }
  }
  return boundSlice(lines.slice(start, end))
}

function extractGenericTestBlock(record, target) {
  const source = [record.originalStdout, record.originalStderr, record.originalContent].filter(Boolean).join('\n')
  const lines = normalizeLines(source)
  const needle = target.toLowerCase()
  const idx = lines.findIndex((line) => line.toLowerCase().includes(needle))
  if (idx < 0) return null
  const from = Math.max(0, idx - 1)
  const to = Math.min(lines.length, idx + 25)
  return boundSlice(lines.slice(from, to))
}

const TEST_EXTRACTORS = Object.freeze({
  'pytest-v1': (record, target) => extractPytestBlock(record.originalStdout || record.originalContent, target),
  'node-test-v1': (record, target) => extractNodeTestBlock(record.originalStdout || record.originalContent, target),
  'vitest-v1': (record, target) => extractVitestBlock(record, target),
  'cargo-test-v1': (record, target) => extractCargoTestBlock(
    (record.originalStdout?.includes('---- ') ? record.originalStdout : record.originalStderr) || record.originalContent,
    target,
  ),
  'go-test-v1': (record, target) => extractGoTestBlock(record.originalStdout || record.originalContent, target),
  'jest-v1': (record, target) => extractJestBlock(record, target),
  'js-e2e-test-v1': (record, target) => extractGenericTestBlock(record, target),
  'dotnet-test-v1': (record, target) => extractDotnetTestBlock(record.originalStdout || record.originalContent, target),
  'jvm-test-v1': (record, target) => extractGenericTestBlock(record, target),
})

export function selectDomainSlice(record, normalizedSelector, options = {}) {
  if (normalizedSelector.startsWith('test:')) {
    const target = normalizedSelector.slice('test:'.length).trim()
    if (!target) return { ok: false, text: 'Invalid test selector: expected "test:<name>".' }
    const extractor = TEST_EXTRACTORS[record.filter] ?? extractGenericTestBlock
    const block = extractor(record, target)
    if (block?.error) return { ok: false, text: block.error, reason: block.reason }
    if (block === null) {
      return { ok: false, text: `No failure block matched "${target}". Try "grep:${target}" or "lines:1:120".` }
    }
    return { ok: true, text: block }
  }

  if (normalizedSelector.startsWith('file:')) {
    const target = normalizedSelector.slice('file:'.length)
    if (!target) return { ok: false, text: 'Invalid file selector: expected "file:<path>".' }
    const numbered = record.version === 3
    const block = record.filter === 'git-diff-v1'
      ? extractGitDiffFile(record.originalStdout ?? record.originalContent, target, numbered)
      : extractDiagnosticsFile(record, target)
    if (block === null) {
      return { ok: false, text: `No file section matched "${target}". Try "grep:${target}" or "lines:1:120".` }
    }
    if (block.error) return { ok: false, text: block.error, reason: block.reason }
    return { ok: true, text: block }
  }

  if (normalizedSelector.startsWith('hunk:')) {
    const spec = normalizedSelector.slice('hunk:'.length)
    const result = extractGitDiffHunk(record.originalStdout ?? record.originalContent, spec, record.version === 3)
    if (result === null) {
      return { ok: false, text: `No hunk matched "${spec}". Try "file:<path>" or "lines:1:120".` }
    }
    if (result.error) return { ok: false, text: result.error, reason: result.reason }
    return { ok: true, text: result.text }
  }

  if (normalizedSelector.startsWith('commit:')) {
    const target = normalizedSelector.slice('commit:'.length).trim()
    if (!target) return { ok: false, text: 'Invalid commit selector: expected "commit:<hash>".' }
    const block = extractGitCommit(
      record.originalStdout ?? record.originalContent,
      target,
      options.selectionIndex ?? null,
    )
    if (block === null) {
      return { ok: false, text: `No commit matched "${target}". Try "grep:${target}" or "lines:1:120".` }
    }
    if (typeof block === 'object' && block.error) return { ok: false, text: block.error, reason: block.reason }
    return { ok: true, text: block }
  }

  return null
}
