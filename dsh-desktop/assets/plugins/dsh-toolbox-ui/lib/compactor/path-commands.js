// Closed sets of output-preserving options. The Rust filters independently
// check the emitted text; a known command with an unknown shape stays raw.
const SEARCH = 'search-paths-v1'
const LIST = 'file-list-v1'

function pathRule(templateId, filter, valid, variant = undefined) {
  if (!valid) return { templateId, matched: false, reason: 'unsupported-path-format' }
  return {
    templateId,
    filters: [filter],
    args: [],
    navigation: true,
    ...(variant ? { variant } : {}),
  }
}

function supportsGrep(program, args, files) {
  const rg = program === 'rg'
  let numbered = false
  let filenames = false
  let pattern = false
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i]
    if (flag === '--') {
      pattern ||= i + 1 < args.length
      break
    }
    if (!flag.startsWith('-')) {
      pattern = true
      continue
    }
    if (rg) {
      if (flag === '--sort' || flag === '--sortr') {
        if (args[++i] !== 'path') return false
        continue
      }
      if (['-g', '--glob', '--iglob', '-t', '--type', '-T', '--type-not'].includes(flag)) {
        if (!args[++i] || args[i].startsWith('-')) return false
        continue
      }
      if (/^--(?:glob|iglob|type|type-not)=.+$/.test(flag)) continue
      if (/^--sortr?=path$/.test(flag)) continue
      if (['--files', '--hidden', '--no-ignore', '--no-config', '--no-heading'].includes(flag)) continue
    }
    if (flag === '--color') {
      if (args[++i] !== 'never') return false
      continue
    }
    if (flag === '--color=never' || flag === '--no-color') continue
    if (files) return false
    if (flag === '--column' && program !== 'grep') continue
    if (flag === '--line-number') numbered = true
    else if (flag === '--with-filename') filenames = true
    else if (flag === '-e' || flag === '--regexp') {
      if (args[++i] === undefined) return false
      pattern = true
    } else if (['--ignore-case', '--fixed-strings', '--word-regexp', '--extended-regexp'].includes(flag)) {
      continue
    } else if (/^-[nHFiw]+$/.test(flag) || (program === 'git:grep' && /^-[nHFiwIE]+$/.test(flag))
        || (program === 'grep' && /^-[nHFiwIErR]+$/.test(flag))) {
      numbered ||= flag.includes('n')
      filenames ||= flag.includes('H')
    } else return false
  }
  return files || (numbered && pattern && (program !== 'grep' || filenames))
}

export function matchPathCommand(program, args) {
  const options = args.includes('--') ? args.slice(0, args.indexOf('--')) : args
  if (program === 'rg' || program === 'grep' || program === 'git:grep') {
    const files = program === 'rg' && options.includes('--files')
    const id = program === 'git:grep' ? program : files ? 'rg:files' : program + ':search'
    const column = options.includes('--column')
    const variant = !files && column && (program === 'rg' || program === 'git:grep') ? 'column' : undefined
    return pathRule(id, files ? LIST : SEARCH, supportsGrep(program, args, files), variant)
  }
  if (program === 'git:ls-files') {
    return pathRule(program, LIST, options.every(s => !s.startsWith('-') || s === '--cached'))
  }
  if (program === 'git:ls-tree') {
    return pathRule(program, LIST, options.includes('-r') && options.includes('--name-only')
      && options.some(s => !s.startsWith('-'))
      && options.every(s => !s.startsWith('-') || s === '-r' || s === '--name-only'))
  }
  return null
}

function isSelectString(stages) {
  if (stages.length !== 2 && stages.length !== 3) return false
  const last = stages.at(-1)
  if (last[0].toLowerCase() !== 'out-string') return false
  if (last.length !== 1 && !(last.length === 3 && /^-width$/i.test(last[1]) && /^[1-9]\d*$/.test(last[2]))) return false
  if (stages.length === 3) {
    const [command, limit, count, ...extra] = stages[1]
    if (!/^select-object$/i.test(command) || !/^-(?:first|last)$/i.test(limit) || !/^[1-9]\d*$/.test(count) || extra.length) return false
  }
  const [program, ...args] = stages[0]
  if (!/^select-string$/i.test(program)) return false
  const seen = new Set()
  for (let i = 0; i < args.length; i += 1) {
    const option = args[i].toLowerCase()
    if (seen.has(option)) return false
    seen.add(option)
    if (['-simplematch', '-casesensitive', '-noemphasis', '-allmatches'].includes(option)) continue
    const value = args[++i]
    if (!value || value.startsWith('-')) return false
    if (option === '-context') {
      const range = value.endsWith(',') ? value + args[++i] : value
      if (!/^\d+(?:,\d+)?$/.test(range)) return false
    } else if (option === '-erroraction') {
      if (!/^(?:stop|continue|silentlycontinue)$/i.test(value)) return false
    } else if (!['-path', '-literalpath', '-pattern'].includes(option)) return false
  }
  return seen.has('-pattern') && seen.has('-path') !== seen.has('-literalpath')
}

export function matchSelectString(stages) {
  return pathRule('pwsh:select-string', SEARCH, isSelectString(stages))
}
