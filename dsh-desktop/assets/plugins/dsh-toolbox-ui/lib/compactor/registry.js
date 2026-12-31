export const FILTER_CATEGORIES = Object.freeze(['navigation', 'test', 'git', 'diagnostics', 'build', 'cloud', 'data', 'generic'])

const TEST_SELECTORS = Object.freeze(['test:<name>', 'lines:<start>:<count>', 'grep:<text>', 'tail:<n>'])
const DIFF_SELECTORS = Object.freeze([
  'file:<path>', 'file:#<n>', 'hunk:<path>:<n>', 'hunk:#<n>:<m>',
  'lines:<start>:<count>', 'grep:<text>', 'tail:<n>',
])
const LOG_SELECTORS = Object.freeze(['commit:<hash>', 'lines:<start>:<count>', 'grep:<text>', 'tail:<n>'])
const STATUS_SELECTORS = Object.freeze(['lines:<start>:<count>', 'grep:<text>', 'tail:<n>'])
const DIAG_SELECTORS = Object.freeze(['file:<path>', 'lines:<start>:<count>', 'grep:<text>', 'tail:<n>'])
const GENERIC_SELECTORS = Object.freeze(['lines:<start>:<count>', 'grep:<text>', 'tail:<n>'])

function verifiedCombination(templateId, operation, tool, platform, hostVersion) {
  return Object.freeze({ templateId, operation, tool, platform, hostVersion })
}

const SEARCH_OPERATIONS = Object.freeze([
  Object.freeze(['rg:search', 'rg -n']),
  Object.freeze(['git:grep', 'git grep -n']),
  Object.freeze(['grep:search', 'grep -nH']),
  Object.freeze(['pwsh:select-string', 'Select-String']),
])
const FILE_LIST_OPERATIONS = Object.freeze([
  Object.freeze(['git:ls-files', 'git ls-files']),
  Object.freeze(['git:ls-tree', 'git ls-tree -r --name-only']),
  Object.freeze(['rg:files', 'rg --files']),
])

const SEARCH_VERIFICATIONS = Object.freeze([
  // Preserve the already-shipped Windows rc.4 admission while making the
  // per-invocation source tool explicit.
  ...['pwsh', 'bash'].flatMap(tool => SEARCH_OPERATIONS.map(([templateId, operation]) =>
    verifiedCombination(templateId, operation, tool, 'win32', '0.3.0-rc.4'))),
  ...['rg:search', 'git:grep', 'pwsh:select-string'].map(templateId =>
    verifiedCombination(
      templateId,
      SEARCH_OPERATIONS.find(([id]) => id === templateId)[1],
      'pwsh',
      'win32',
      '0.4.0-rc.1',
    )),
  ...['linux', 'darwin'].flatMap(platform =>
    ['rg:search', 'git:grep', 'grep:search'].map(templateId =>
      verifiedCombination(
        templateId,
        SEARCH_OPERATIONS.find(([id]) => id === templateId)[1],
        'bash',
        platform,
        '0.4.0-rc.1',
      ))),
])

const FILE_LIST_VERIFICATIONS = Object.freeze([
  ...['pwsh', 'bash'].flatMap(tool => FILE_LIST_OPERATIONS.map(([templateId, operation]) =>
    verifiedCombination(templateId, operation, tool, 'win32', '0.3.0-rc.4'))),
  ...['win32', 'linux', 'darwin'].flatMap(platform =>
    FILE_LIST_OPERATIONS.map(([templateId, operation]) =>
      verifiedCombination(
        templateId,
        operation,
        platform === 'win32' ? 'pwsh' : 'bash',
        platform,
        '0.4.0-rc.1',
      ))),
])

export const FILTER_SPECS = Object.freeze([
  Object.freeze({ id: 'pytest-v1', category: 'test', defaultSelector: 'test:<nodeid>', selectors: TEST_SELECTORS }),
  Object.freeze({ id: 'node-test-v1', category: 'test', defaultSelector: 'test:<name>', selectors: TEST_SELECTORS }),
  Object.freeze({ id: 'vitest-v1', category: 'test', defaultSelector: 'test:<name>', selectors: TEST_SELECTORS }),
  Object.freeze({ id: 'cargo-test-v1', category: 'test', defaultSelector: 'test:<name>', selectors: TEST_SELECTORS }),
  Object.freeze({ id: 'go-test-v1', category: 'test', defaultSelector: 'test:<name>', selectors: TEST_SELECTORS }),
  Object.freeze({ id: 'jest-v1', category: 'test', defaultSelector: 'test:<name>', selectors: TEST_SELECTORS }),
  Object.freeze({ id: 'js-e2e-test-v1', category: 'test', defaultSelector: 'test:<name>', selectors: TEST_SELECTORS }),
  Object.freeze({ id: 'dotnet-test-v1', category: 'test', defaultSelector: 'test:<name>', selectors: TEST_SELECTORS }),
  Object.freeze({ id: 'jvm-test-v1', category: 'test', defaultSelector: 'test:<name>', selectors: TEST_SELECTORS }),
  Object.freeze({ id: 'git-diff-v1', category: 'git', defaultSelector: 'file:<path>', selectors: DIFF_SELECTORS }),
  Object.freeze({ id: 'git-log-v1', category: 'git', defaultSelector: 'commit:<hash>', selectors: LOG_SELECTORS }),
  Object.freeze({ id: 'git-status-v1', category: 'git', defaultSelector: 'lines:1:120', selectors: STATUS_SELECTORS }),
  Object.freeze({ id: 'tsc-v1', category: 'diagnostics', defaultSelector: 'file:<path>', selectors: DIAG_SELECTORS }),
  Object.freeze({ id: 'eslint-v1', category: 'diagnostics', defaultSelector: 'file:<path>', selectors: DIAG_SELECTORS }),
  Object.freeze({ id: 'ruff-v1', category: 'diagnostics', defaultSelector: 'file:<path>', selectors: DIAG_SELECTORS }),
  Object.freeze({ id: 'cargo-check-v1', category: 'diagnostics', defaultSelector: 'file:<path>', selectors: DIAG_SELECTORS }),
  Object.freeze({ id: 'python-types-v1', category: 'diagnostics', defaultSelector: 'file:<path>', selectors: DIAG_SELECTORS }),
  Object.freeze({ id: 'js-lint-v1', category: 'diagnostics', defaultSelector: 'file:<path>', selectors: DIAG_SELECTORS }),
  Object.freeze({ id: 'go-diag-v1', category: 'diagnostics', defaultSelector: 'file:<path>', selectors: DIAG_SELECTORS }),
  Object.freeze({ id: 'native-build-v1', category: 'diagnostics', defaultSelector: 'file:<path>', selectors: DIAG_SELECTORS }),
  Object.freeze({ id: 'pkg-manager-v1', category: 'build', defaultSelector: 'tail:80', selectors: GENERIC_SELECTORS, fidelity: 'lossy' }),
  Object.freeze({ id: 'web-build-v1', category: 'build', defaultSelector: 'lines:1:120', selectors: GENERIC_SELECTORS }),
  Object.freeze({ id: 'docker-v1', category: 'cloud', defaultSelector: 'tail:80', selectors: GENERIC_SELECTORS, fidelity: 'lossy' }),
  Object.freeze({ id: 'kubectl-v1', category: 'cloud', defaultSelector: 'lines:1:120', selectors: GENERIC_SELECTORS, fidelity: 'lossy' }),
  Object.freeze({ id: 'gh-cli-v1', category: 'cloud', defaultSelector: 'lines:1:120', selectors: GENERIC_SELECTORS, fidelity: 'lossy' }),
  Object.freeze({ id: 'terraform-v1', category: 'cloud', defaultSelector: 'grep:# ', selectors: GENERIC_SELECTORS }),
  Object.freeze({ id: 'json-toon-v1', category: 'data', defaultSelector: 'lines:1:120', selectors: GENERIC_SELECTORS, lossless: true }),
  Object.freeze({ id: 'terminal-clean-v1', category: 'generic', defaultSelector: 'tail:80', selectors: GENERIC_SELECTORS, fidelity: 'presentation' }),
  Object.freeze({
    id: 'search-paths-v1',
    category: 'navigation',
    defaultSelector: '',
    selectors: Object.freeze([]),
    reversible: true,
    verification: Object.freeze({
      operations: Object.freeze(SEARCH_OPERATIONS.map(([, operation]) => operation)),
      combinations: SEARCH_VERIFICATIONS,
    }),
  }),
  Object.freeze({
    id: 'file-list-v1',
    category: 'navigation',
    defaultSelector: '',
    selectors: Object.freeze([]),
    reversible: true,
    verification: Object.freeze({
      operations: Object.freeze(FILE_LIST_OPERATIONS.map(([, operation]) => operation)),
      combinations: FILE_LIST_VERIFICATIONS,
    }),
  }),
])

export const SUPPORTED_FILTERS = Object.freeze(FILTER_SPECS.map((spec) => spec.id))

export const FILTER_SPEC_BY_ID = Object.freeze(
  Object.fromEntries(FILTER_SPECS.map((spec) => [spec.id, spec])),
)

export function getFilterSpec(filterId) {
  return FILTER_SPEC_BY_ID[filterId] ?? null
}

function defaultSourceTool(platform) {
  return platform === 'win32' ? 'pwsh' : 'bash'
}

function requiredTemplates(filterId, tool) {
  if (filterId === 'search-paths-v1') {
    return tool === 'pwsh'
      ? ['rg:search', 'git:grep', 'pwsh:select-string']
      : ['rg:search', 'git:grep', 'grep:search']
  }
  if (filterId === 'file-list-v1') return ['git:ls-files', 'git:ls-tree', 'rg:files']
  return []
}

function uniqueStrings(values) {
  return [...new Set(values.filter(value => typeof value === 'string' && value.length > 0))]
}

export function getFilterAdmission(filterId, {
  platform = process.platform,
  hostVersion = null,
  tool = null,
  templateId = null,
} = {}) {
  const spec = getFilterSpec(filterId)
  const currentPlatform = typeof platform === 'string' && platform.length > 0 ? platform : process.platform
  const currentHostVersion = typeof hostVersion === 'string' && hostVersion.length > 0 ? hostVersion : null
  const currentTool = typeof tool === 'string' && tool.length > 0 ? tool : defaultSourceTool(currentPlatform)
  if (!spec) {
    return {
      candidate: false,
      activeAllowed: false,
      recommendation: 'unknown',
      operations: [],
      availableOperations: [],
      availableTemplates: [],
      missingOperations: [],
      platforms: [],
      verifiedVersion: null,
      verifiedVersions: [],
      currentPlatform,
      currentHostVersion,
      currentTool,
    }
  }
  const verification = spec.verification
  if (!verification) {
    return {
      candidate: true,
      activeAllowed: true,
      recommendation: 'unknown',
      operations: [],
      availableOperations: [],
      availableTemplates: [],
      missingOperations: [],
      platforms: [],
      verifiedVersion: null,
      verifiedVersions: [],
      currentPlatform,
      currentHostVersion,
      currentTool,
    }
  }
  const combinations = Array.isArray(verification?.combinations)
    ? verification.combinations.filter(entry =>
      entry
      && typeof entry.templateId === 'string'
      && typeof entry.operation === 'string'
      && typeof entry.tool === 'string'
      && typeof entry.platform === 'string'
      && typeof entry.hostVersion === 'string')
    : []
  const operations = uniqueStrings([
    ...(Array.isArray(verification.operations) ? verification.operations : []),
    ...combinations.map(entry => entry.operation),
  ])
  const platforms = uniqueStrings(combinations.map(entry => entry.platform))
  const verifiedVersions = uniqueStrings(combinations.map(entry => entry.hostVersion))
  const contextMatches = currentHostVersion === null
    ? []
    : combinations.filter(entry =>
      entry.platform === currentPlatform
      && entry.hostVersion === currentHostVersion
      && entry.tool === currentTool)
  const matched = typeof templateId === 'string' && templateId.length > 0
    ? contextMatches.filter(entry => entry.templateId === templateId)
    : contextMatches
  const completeEvidence = combinations.length > 0
  const activeAllowed = completeEvidence && matched.length > 0
  const required = requiredTemplates(filterId, currentTool)
  const availableTemplates = uniqueStrings(contextMatches.map(entry => entry.templateId))
  const missingTemplates = uniqueStrings([
    ...required.filter(template => !availableTemplates.includes(template)),
    ...(typeof templateId === 'string' && templateId.length > 0 && !availableTemplates.includes(templateId)
      ? [templateId]
      : []),
  ])
  const recommendation = activeAllowed && missingTemplates.length === 0
    ? 'recommended'
    : 'unknown'
  const verifiedVersion = activeAllowed
    ? currentHostVersion
    : (verifiedVersions.length === 1 ? verifiedVersions[0] : null)
  return {
    candidate: true,
    activeAllowed,
    recommendation,
    operations,
    availableOperations: uniqueStrings(contextMatches.map(entry => entry.operation)),
    availableTemplates,
    missingOperations: missingTemplates.map(template =>
      SEARCH_OPERATIONS.concat(FILE_LIST_OPERATIONS).find(([id]) => id === template)?.[1] ?? template),
    platforms,
    verifiedVersion,
    verifiedVersions,
    currentPlatform,
    currentHostVersion,
    currentTool,
  }
}

export function filterSpecsForStatus(context = {}) {
  return FILTER_SPECS.map(spec => ({
    ...spec,
    selectors: [...spec.selectors],
    admission: getFilterAdmission(spec.id, context),
  }))
}
