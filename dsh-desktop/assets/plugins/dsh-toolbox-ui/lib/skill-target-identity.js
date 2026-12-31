import { realpath } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'

const MISSING = new Set(['ENOENT', 'ENOTDIR'])

/**
 * Canonicalize the nearest existing ancestor and append the remaining segments.
 * This keeps comparisons stable when a target root does not exist yet, while
 * still resolving junctions/symlinks that already exist above it.
 */
export async function canonicalTargetPath(path) {
  if (typeof path !== 'string' || path === '') return ''
  const absolute = resolve(path)
  const suffix = []
  let current = absolute
  for (;;) {
    try {
      const physical = await realpath(current)
      return suffix.length ? join(physical, ...suffix.reverse()) : physical
    } catch (error) {
      if (!MISSING.has(error?.code)) throw error
      const parent = dirname(current)
      if (parent === current) return absolute
      suffix.push(basename(current))
      current = parent
    }
  }
}

async function comparableTarget(target) {
  const entry = typeof target?.entry === 'string' ? target.entry : undefined
  return {
    source: String(target?.source ?? ''),
    scope: String(target?.scope ?? ''),
    projectPath: await canonicalTargetPath(String(target?.projectPath ?? '')),
    projectRoot: await canonicalTargetPath(String(target?.projectRoot ?? '')),
    root: await canonicalTargetPath(String(target?.root ?? '')),
    writable: target?.writable !== false,
    entry,
    kind: entry === undefined ? undefined : String(target?.kind ?? ''),
    path: entry === undefined ? undefined : await canonicalTargetPath(String(target?.path ?? '')),
    migratedDisabled: entry === undefined ? undefined : target?.migratedDisabled === true,
  }
}

export async function assertSameSkillTarget(expected, current, stage = 'commit') {
  const [left, right] = await Promise.all([
    comparableTarget(expected),
    comparableTarget(current),
  ])
  const changed = Object.keys(left).filter((key) => left[key] !== right[key])
  if (!changed.length) return current
  const describe = (value) => value === undefined ? '<missing>' : JSON.stringify(value)
  const details = changed.map((key) => `${key}: ${describe(left[key])} -> ${describe(right[key])}`).join('; ')
  const error = new Error(`技能目标在${stage}复核时发生变化，已拒绝写入：${details}`)
  error.code = 'SKILL_TARGET_CHANGED'
  error.stage = stage
  error.changed = changed
  throw error
}
