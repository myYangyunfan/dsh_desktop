import { createHash, randomBytes } from 'node:crypto'
import { lstatSync, readdirSync } from 'node:fs'
import { lstat, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { dshCachePath } from '@deepseek-ai/dsh-home-paths'
import { DEFAULT_COMPACTOR_CONFIG } from './config.js'
import { selectDomainSlice } from './selectors.js'

const RECALL_MAX_BYTES = 16 * 1024
const MAX_LINES_PER_RECALL = 200
const MAX_GREP_LINES = 120
const STDERR_MARKER = '[stderr]\n'
const SIDECAR_FILE = /^[0-9a-f]{16}\.json$/
const LOCK_WAIT_MS = 5_000

function legacySidecarId(sessionId, callId) {
  return createHash('sha256').update(`${sessionId}\0${callId}`).digest('hex').slice(0, 16)
}

function newSidecarId() {
  return randomBytes(8).toString('hex')
}

function hasSession(id) {
  return typeof id === 'string' && id.trim().length > 0 && id.trim() !== 'standalone'
}

function checkCapacity(bytes, policy) {
  const limit = Math.min(policy.maxEntryBytes, policy.maxTotalBytes)
  if (bytes > limit) {
    throw Object.assign(new Error(`sidecar entry (${bytes} bytes) exceeds available capacity (${limit})`), { code: 'sidecar-entry-too-large' })
  }
}

function capacityExceeded(bytes, available) {
  return Object.assign(
    new Error(`sidecar entry (${bytes} bytes) exceeds remaining capacity (${available} bytes)`),
    { code: 'sidecar-capacity-exceeded' },
  )
}

export function sidecarCapacityError(bytes, availableBytes) {
  if (!Number.isFinite(bytes) || bytes < 0 || !Number.isFinite(availableBytes) || availableBytes < 0) {
    throw new Error('Invalid sidecar capacity check')
  }
  return bytes > availableBytes ? capacityExceeded(bytes, availableBytes) : null
}

function projectQuota(files, policy, now = Date.now()) {
  const cutoff = now - policy.ttlHours * 3600 * 1000
  const expired = []
  const live = []
  let totalBytes = 0
  for (const file of files) {
    if (file.mtimeMs < cutoff) {
      expired.push(file)
      continue
    }
    live.push(file)
    totalBytes += file.size
  }
  live.sort((left, right) => left.mtimeMs - right.mtimeMs)
  const evicted = []
  let index = 0
  while (totalBytes > policy.maxTotalBytes && index < live.length) {
    const file = live[index]
    index += 1
    evicted.push(file)
    totalBytes -= file.size
  }
  return { expired, evicted, totalBytes }
}

function locateStreams(originalContent, originalStdout, originalStderr) {
  if (!originalContent.startsWith(originalStdout)) return null
  const stdoutEnd = originalStdout.length
  if (originalStderr.length === 0) {
    return { stdoutEnd, stderrStart: stdoutEnd, stderrEnd: stdoutEnd }
  }
  let markerStart = stdoutEnd
  if (originalStdout.length > 0 && !originalStdout.endsWith('\n')) {
    if (originalContent[markerStart] !== '\n') return null
    markerStart += 1
  }
  if (originalContent.slice(markerStart, markerStart + STDERR_MARKER.length) !== STDERR_MARKER) return null
  const stderrStart = markerStart + STDERR_MARKER.length
  const stderrEnd = stderrStart + originalStderr.length
  if (originalContent.slice(stderrStart, stderrEnd) !== originalStderr) return null
  return { stdoutEnd, stderrStart, stderrEnd }
}

// Cache a single rendering. Offsets use JS string indices (UTF-16 code units).
export function prepareSidecar(record, policy, savedAt = Date.now()) {
  const {
    sessionId, callId, tool, filter, templateId, exitCode, originalContent,
    originalStdout = '', originalStderr = '',
  } = record
  if (!hasSession(sessionId)) {
    throw Object.assign(new Error('A session is required for recall'), { code: 'sidecar-session-required' })
  }
  if (typeof callId !== 'string' || !callId || ![originalContent, originalStdout, originalStderr].every(s => typeof s === 'string')) {
    throw Object.assign(new Error('Invalid recall record'), { code: 'sidecar-invalid-record' })
  }
  const offsets = locateStreams(originalContent, originalStdout, originalStderr)
  if (offsets === null) {
    throw Object.assign(new Error('Cannot recover the original streams'), { code: 'sidecar-invalid-record' })
  }
  const { stdoutEnd, stderrStart, stderrEnd } = offsets
  const id = newSidecarId()
  const payload = JSON.stringify({
    version: 3, id, sessionId, callId, tool, filter, templateId, exitCode,
    originalContent, stdoutEnd, stderrStart, stderrEnd, savedAt,
  })
  const bytes = Buffer.byteLength(payload)
  checkCapacity(bytes, policy)
  return { id, payload, bytes }
}

function restoreStreams(record) {
  const { version, originalContent, stdoutEnd, stderrStart, stderrEnd } = record
  if (typeof originalContent !== 'string') return undefined
  if (version === undefined) { // v2.3 stored both streams explicitly.
    return [record.originalStdout, record.originalStderr].every(s => typeof s === 'string') ? record : undefined
  }
  if (![2, 3].includes(version) || ![stdoutEnd, stderrStart, stderrEnd].every(Number.isSafeInteger)
    || stdoutEnd < 0 || stdoutEnd > stderrStart || stderrStart > stderrEnd || stderrEnd > originalContent.length) {
    return undefined
  }
  const originalStdout = originalContent.slice(0, stdoutEnd)
  const originalStderr = originalContent.slice(stderrStart, stderrEnd)
  const located = locateStreams(originalContent, originalStdout, originalStderr)
  if (located === null
    || located.stdoutEnd !== stdoutEnd
    || located.stderrStart !== stderrStart
    || located.stderrEnd !== stderrEnd) {
    return undefined
  }
  return {
    ...record,
    originalStdout,
    originalStderr,
  }
}

export function selectFromSidecar(record, selector = 'tail:80', options = {}) {
  const raw = typeof selector === 'string' && selector.trim() ? selector.trimStart() : 'tail:80'
  const page = /^page:(\d+):(.+)$/.exec(raw)
  const key = page?.[2] ?? raw
  if (Buffer.byteLength(key) > 1024 || /[\r\n\0]/.test(key) || key.startsWith('page:')) {
    return { ok: false, text: 'Invalid or oversized selector.' }
  }
  const slice = selectSlice(record, key, options)
  if (!slice.ok) return slice
  const content = Buffer.from(slice.text)
  const start = page ? Number(page[1]) : 0
  if (page && (!Number.isSafeInteger(start) || start >= content.length || (content[start] & 0xc0) === 0x80)) {
    return { ok: false, text: 'Invalid recall page offset.' }
  }
  if (content.length - start <= RECALL_MAX_BYTES) {
    return page ? { ok: true, text: content.toString('utf8', start) } : slice
  }
  // Measure the rendered selector, including any headers. Page on UTF-8 boundaries,
  // even when the first line alone exceeds the entire recall budget.
  const next = end => `\n[next: page:${end}:${key}]`
  let end = start + RECALL_MAX_BYTES - Buffer.byteLength(next(content.length))
  while ((content[end] & 0xc0) === 0x80) end--
  return { ok: true, text: content.toString('utf8', start, end) + next(end) }
}

function selectSlice(record, normalizedSelector, options = {}) {
  const content = typeof record.originalContent === 'string' ? record.originalContent : ''

  if (normalizedSelector === 'full') {
    return { ok: true, text: content }
  }

  const domainResult = selectDomainSlice(record, normalizedSelector, options)
  if (domainResult !== null) return domainResult

  if (normalizedSelector.startsWith('lines:')) {
    const parts = normalizedSelector.slice('lines:'.length).split(':')
    const startLine = Number(parts[0])
    const requestedCount = parts[1] !== undefined ? Number(parts[1]) : 100
    if (parts.length > 2 || !Number.isSafeInteger(startLine) || startLine < 1 || !Number.isSafeInteger(requestedCount) || requestedCount < 1) {
      return { ok: false, text: 'Invalid lines selector: expected "lines:<start>=1+:<count>=1+".' }
    }
    const count = Math.min(requestedCount, MAX_LINES_PER_RECALL)
    const lines = content.replace(/\r\n/g, '\n').split('\n')
    if (startLine > lines.length) return { ok: false, text: `Output has only ${lines.length} lines.` }
    const slice = lines.slice(startLine - 1, startLine - 1 + count)
    const header = `[lines ${startLine}..${Math.min(lines.length, startLine - 1 + slice.length)} of ${lines.length}]`
    return { ok: true, text: `${header}\n${slice.join('\n')}` }
  }

  if (normalizedSelector.startsWith('tail:')) {
    const requested = Number(normalizedSelector.slice('tail:'.length))
    if (!Number.isSafeInteger(requested) || requested < 1) {
      return { ok: false, text: 'Invalid tail selector: expected "tail:<positive-integer>".' }
    }
    const count = Math.min(requested, MAX_LINES_PER_RECALL)
    const lines = content.replace(/\r\n/g, '\n').split('\n')
    const slice = lines.slice(-count)
    return { ok: true, text: `[tail ${slice.length} of ${lines.length} lines]\n${slice.join('\n')}` }
  }

  if (normalizedSelector.startsWith('grep:')) {
    const pattern = normalizedSelector.slice('grep:'.length)
    if (!pattern) return { ok: false, text: 'Invalid grep selector: pattern must be non-empty.' }
    const needle = pattern.toLowerCase()
    const lines = content.replace(/\r\n/g, '\n').split('\n')
    const kept = new Set()
    for (let index = 0; index < lines.length; index += 1) {
      if (!lines[index].toLowerCase().includes(needle)) continue
      for (let cursor = Math.max(0, index - 2); cursor <= Math.min(lines.length - 1, index + 2); cursor += 1) {
        kept.add(cursor)
      }
    }
    if (kept.size === 0) return { ok: false, text: `No lines matched "${pattern}".` }
    const sorted = [...kept].sort((left, right) => left - right)
    const limited = sorted.slice(0, MAX_GREP_LINES)
    const body = limited.map((lineIdx) => `${lineIdx + 1}: ${lines[lineIdx]}`).join('\n')
    const suffix = sorted.length > limited.length ? `\n[... +${sorted.length - limited.length} more matching/context lines]` : ''
    return { ok: true, text: `${body}${suffix}` }
  }

  return {
    ok: false,
    text: `Unsupported selector "${normalizedSelector}". Supported: "test:<name>", "file:<path>", "file:#<n>", "hunk:<path>:<n>", "hunk:#<n>:<m>", "commit:<hash>", "lines:<start>:<count>", "grep:<text>", "tail:<n>", or "full".`,
  }
}

export class CompactorSidecarStore {
  constructor(options = {}) {
    this.directory = options.directory ?? dshCachePath('dsh-toolbox-ui', 'compactor')
    this.getPolicy = typeof options.getPolicy === 'function'
      ? options.getPolicy
      : () => DEFAULT_COMPACTOR_CONFIG.recall
  }

  _lockTarget() {
    return join(this.directory, '.sidecar-store')
  }

  async _hasDirectory() {
    try {
      await readdir(this.directory)
      return true
    } catch (err) {
      if (err.code === 'ENOENT') return false
      throw err
    }
  }

  async _withDirectoryLock(operation) {
    return withFileLock(this._lockTarget(), operation, { waitMs: LOCK_WAIT_MS })
  }

  async _inventory() {
    const entries = await readdir(this.directory, { withFileTypes: true })
    const files = []
    for (const entry of entries) {
      if (!SIDECAR_FILE.test(entry.name)) continue
      const path = join(this.directory, entry.name)
      let info
      try {
        info = await lstat(path)
      } catch (err) {
        if (err.code === 'ENOENT') continue
        throw err
      }
      if (!info.isFile()) continue
      files.push({ path, size: info.size, mtimeMs: info.mtimeMs })
    }
    return files
  }

  async _removeFile(path) {
    try {
      await rm(path)
      return true
    } catch (err) {
      if (err.code === 'ENOENT') return false
      throw err
    }
  }

  async _enforceQuotaLocked(policy) {
    const projection = projectQuota(await this._inventory(), policy)
    let removed = 0
    for (const file of [...projection.expired, ...projection.evicted]) {
      if (await this._removeFile(file.path)) removed += 1
    }
    return { removed, totalBytes: projection.totalBytes }
  }

  // Read-only capacity projection used by Shadow and explicit evaluation.
  // It predicts the same quota cleanup Active performs under the directory lock.
  async inspectCapacity(policy = this.getPolicy(), now = Date.now()) {
    let files
    try {
      files = await this._inventory()
    } catch (err) {
      if (err.code === 'ENOENT') {
        return { known: true, availableBytes: policy.maxTotalBytes, totalBytes: 0 }
      }
      return {
        known: false,
        code: typeof err?.code === 'string' && err.code.length > 0
          ? err.code
          : 'sidecar-capacity-unknown',
      }
    }
    const projection = projectQuota(files, policy, now)
    return {
      known: true,
      availableBytes: Math.max(0, policy.maxTotalBytes - projection.totalBytes),
      totalBytes: projection.totalBytes,
    }
  }

  async save(record) {
    return this.savePrepared(prepareSidecar(record, this.getPolicy()))
  }

  async savePrepared({ id, payload, bytes }) {
    const policy = this.getPolicy()
    if (!/^[0-9a-f]{16}$/.test(id) || typeof payload !== 'string') {
      throw Object.assign(new Error('Invalid sidecar record'), { code: 'sidecar-invalid-record' })
    }
    const actualBytes = Buffer.byteLength(payload, 'utf8')
    if (actualBytes !== bytes) {
      throw Object.assign(new Error('Sidecar byte count does not match its payload'), { code: 'sidecar-invalid-record' })
    }
    checkCapacity(actualBytes, policy)
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    return this._withDirectoryLock(async () => {
      const { totalBytes } = await this._enforceQuotaLocked(policy)
      const available = policy.maxTotalBytes - totalBytes
      const capacityError = sidecarCapacityError(actualBytes, available)
      if (capacityError) throw capacityError

      const file = join(this.directory, `${id}.json`)
      try {
        await lstat(file)
        throw Object.assign(new Error(`Sidecar id ${id} already exists`), { code: 'sidecar-id-collision' })
      } catch (err) {
        if (err.code !== 'ENOENT') throw err
      }
      await writeFileAtomic(file, payload, { mode: 0o600 })
      return { id, bytes: actualBytes }
    })
  }

  async discard(id) {
    if (!/^[0-9a-f]{16}$/.test(id)) return false
    if (!await this._hasDirectory()) return false
    return this._withDirectoryLock(async () => {
      const file = join(this.directory, `${id}.json`)
      return this._removeFile(file)
    })
  }

  // Called on registration/settings changes only, never on the execution hot path.
  hasLiveEntries() {
    const cutoff = Date.now() - this.getPolicy().ttlHours * 3600 * 1000
    try {
      return readdirSync(this.directory, { withFileTypes: true }).some(entry => {
        if (!entry.isFile() || !SIDECAR_FILE.test(entry.name)) return false
        const info = lstatSync(join(this.directory, entry.name), { throwIfNoEntry: false })
        return info?.isFile() === true && info.mtimeMs > cutoff
      })
    } catch (err) {
      if (err.code === 'ENOENT') return false
      throw err
    }
  }

  async load(id, sessionId) {
    return (await this.lookup(id, sessionId)).record
  }

  async lookup(id, sessionId) {
    if (!hasSession(sessionId)) return { reason: 'recall-session-required' }
    if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) return { reason: 'recall-unavailable' }
    const file = join(this.directory, `${id}.json`)
    let record
    try {
      record = JSON.parse(await readFile(file, 'utf8'))
    } catch (err) {
      if (err.code === 'ENOENT') return { reason: 'recall-unavailable' }
      if (err instanceof SyntaxError) return { reason: 'recall-invalid-record' }
      throw err
    }
    if (record?.sessionId !== sessionId) return { reason: 'recall-unavailable' }
    const legacyId = record.version !== 3 && legacySidecarId(sessionId, record.callId) !== id
    if (record.id !== id || legacyId || !Number.isFinite(record.savedAt) || typeof record.callId !== 'string') {
      return { reason: 'recall-invalid-record' }
    }
    if (Date.now() - record.savedAt >= this.getPolicy().ttlHours * 3600 * 1000) {
      try {
        const removed = await this._withDirectoryLock(() => this._removeFile(file))
        return { reason: 'recall-expired', removed }
      } catch (err) {
        return {
          reason: 'recall-expired',
          removed: false,
          cleanupError: {
            code: typeof err?.code === 'string' && err.code.length > 0 ? err.code : 'sidecar-cleanup-failed',
            message: String(err?.message ?? err),
          },
        }
      }
    }
    const restored = restoreStreams(record)
    return restored ? { record: restored } : { reason: 'recall-invalid-record' }
  }

  async prune(policy = this.getPolicy()) {
    if (!await this._hasDirectory()) return { removed: 0, totalBytes: 0 }
    return this._withDirectoryLock(() => this._enforceQuotaLocked(policy))
  }

  async usage() {
    if (!await this._hasDirectory()) {
      return { count: 0, totalBytes: 0, directory: this.directory }
    }
    return this._withDirectoryLock(async () => {
      const files = await this._inventory()
      return {
        count: files.length,
        totalBytes: files.reduce((sum, file) => sum + file.size, 0),
        directory: this.directory,
      }
    })
  }

  async clear() {
    if (!await this._hasDirectory()) return { removed: 0 }
    return this._withDirectoryLock(async () => {
      const entries = await readdir(this.directory)
      let removed = 0
      for (const name of entries) {
        if (!SIDECAR_FILE.test(name)) continue
        if (await this._removeFile(join(this.directory, name))) removed += 1
      }
      return { removed }
    })
  }
}
