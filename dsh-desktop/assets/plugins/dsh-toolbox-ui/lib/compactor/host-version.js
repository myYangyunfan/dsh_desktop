import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

// Evidence checks need the installed host version. Fail closed with null when it cannot be read.
export function detectHostVersion() {
  try {
    const pkg = require('@deepseek-ai/dsh-tools/package.json')
    return typeof pkg?.version === 'string' && pkg.version.length > 0 ? pkg.version : null
  } catch {
    return null
  }
}
