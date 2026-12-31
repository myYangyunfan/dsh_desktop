import { existsSync, readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

const DEFAULT_WASM_PATH = fileURLToPath(new URL('./core.wasm', import.meta.url))
const DEFAULT_META_PATH = fileURLToPath(new URL('./core.wasm.json', import.meta.url))
const PROTOCOL_VERSION = 1
const DEFAULT_MAX_INPUT_BYTES = 256 * 1024
const DEFAULT_MAX_CONSECUTIVE_TRAPS = 3

function readMeta(metaPath) {
  try {
    if (!existsSync(metaPath)) return null
    return JSON.parse(readFileSync(metaPath, 'utf8'))
  } catch {
    return null
  }
}

export function createWasmCompactor(options = {}) {
  const wasmPath = options.wasmPath ?? DEFAULT_WASM_PATH
  const metaPath = options.metaPath ?? DEFAULT_META_PATH
  const maxInputBytes = options.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES
  const maxConsecutiveTraps = options.maxConsecutiveTraps ?? DEFAULT_MAX_CONSECUTIVE_TRAPS

  const meta = readMeta(metaPath)
  let compiledModule = null
  let instance = null
  let degraded = false
  let consecutiveTraps = 0
  let lastError = null

  function ensureInstance() {
    if (degraded) throw new Error(lastError ?? 'wasm core is degraded')
    if (instance !== null) return instance
    if (compiledModule === null) {
      const bytes = readFileSync(wasmPath)
      compiledModule = new WebAssembly.Module(bytes)
    }
    const created = new WebAssembly.Instance(compiledModule, {})
    const { alloc, transform, manifest, dealloc, memory } = created.exports
    if (
      typeof alloc !== 'function'
      || typeof transform !== 'function'
      || typeof manifest !== 'function'
      || typeof dealloc !== 'function'
      || !(memory instanceof WebAssembly.Memory)
    ) {
      throw new Error('core.wasm 缺少必需的线性内存导出（alloc / transform / manifest / dealloc / memory）')
    }
    instance = created
    return instance
  }

  function recordFailure(error) {
    consecutiveTraps += 1
    lastError = error instanceof Error ? error.message : String(error)
    instance = null
    if (consecutiveTraps >= maxConsecutiveTraps) degraded = true
  }

  function transform(request) {
    const started = performance.now()
    const filter = typeof request?.filter === 'string' ? request.filter : ''
    if (degraded) {
      return {
        protocol: PROTOCOL_VERSION,
        filter,
        decision: 'keep',
        diagnostics: [`wasm-degraded:${lastError ?? 'circuit-open'}`],
        elapsedMs: performance.now() - started,
      }
    }
    const payload = Buffer.from(JSON.stringify({
      protocol: PROTOCOL_VERSION,
      filter,
      tool: request?.tool ?? '',
      stdout: request?.stdout ?? '',
      stderr: request?.stderr ?? '',
      exitCode: request?.exitCode ?? null,
      ...(request?.variant === undefined ? {} : { variant: request.variant }),
    }), 'utf8')
    if (payload.length > maxInputBytes) {
      return {
        protocol: PROTOCOL_VERSION,
        filter,
        decision: 'keep',
        diagnostics: [`input-exceeds-host-limit:${maxInputBytes}`],
        elapsedMs: performance.now() - started,
      }
    }
    try {
      const active = ensureInstance()
      const { alloc, transform: runTransform, dealloc, memory } = active.exports
      const inputPtr = alloc(payload.length)
      new Uint8Array(memory.buffer, inputPtr, payload.length).set(payload)
      const packed = runTransform(inputPtr, payload.length)
      const outLen = Number(packed & 0xffffffffn)
      const outPtr = Number((packed >> 32n) & 0xffffffffn)
      const outputBytes = Buffer.from(new Uint8Array(memory.buffer, outPtr, outLen))
      dealloc(outPtr, outLen)
      const response = JSON.parse(outputBytes.toString('utf8'))
      if (response.protocol !== PROTOCOL_VERSION || response.filter !== filter) {
        return {
          protocol: PROTOCOL_VERSION,
          filter,
          decision: 'keep',
          diagnostics: ['protocol-or-filter-mismatch'],
          elapsedMs: performance.now() - started,
        }
      }
      consecutiveTraps = 0
      lastError = null
      return {
        ...response,
        elapsedMs: performance.now() - started,
      }
    } catch (error) {
      recordFailure(error)
      return {
        protocol: PROTOCOL_VERSION,
        filter,
        decision: 'keep',
        diagnostics: [`wasm-trap:${lastError}`],
        elapsedMs: performance.now() - started,
      }
    }
  }

  function manifest() {
    const active = ensureInstance()
    const { manifest: readManifest, dealloc, memory } = active.exports
    const packed = readManifest()
    const outLen = Number(packed & 0xffffffffn)
    const outPtr = Number((packed >> 32n) & 0xffffffffn)
    const outputBytes = Buffer.from(new Uint8Array(memory.buffer, outPtr, outLen))
    dealloc(outPtr, outLen)
    return JSON.parse(outputBytes.toString('utf8'))
  }

  function status() {
    let available = existsSync(wasmPath)
    if (available && instance === null && !degraded) {
      try {
        ensureInstance()
      } catch (error) {
        recordFailure(error)
        available = false
      }
    }
    return {
      ready: available && !degraded && instance !== null,
      degraded,
      protocol: PROTOCOL_VERSION,
      version: meta?.version ?? null,
      sha256: meta?.sha256 ?? null,
      bytes: meta?.bytes ?? null,
      consecutiveTraps,
      lastError,
    }
  }

  function dispose() {
    instance = null
    compiledModule = null
  }

  return { transform, manifest, status, dispose }
}
