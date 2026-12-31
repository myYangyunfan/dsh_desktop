// Purpose hints use the current scoped catalog; they never register or discover tools.
// Note: Generic source quotations, never identity/version summaries — .agents/notes/implemented/2026-11-22-toolsearch-generic-purpose-hints.md

const CUE_CHAR_LIMIT = 800
const SHORT_PARAGRAPH_LIMIT = 160
const SERVER_SUMMARY_LIMIT = 80
const HEADER = '## Deferred purpose hints\n\nNon-exhaustive metadata, not schemas or permissions. Unshown tools remain searchable.'
const MARKDOWN_HEADING = /^[ \t]{0,3}#{1,6}(?:[ \t]+.*)?$/
const THEMATIC_BREAK = /^[ \t]{0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const SETEXT_UNDERLINE = /^[ \t]{0,3}(?:=+|-+)[ \t]*$/
const MEANINGFUL_TEXT = /[\p{L}\p{N}]/u

function firstContentLine(lines, server) {
  let start = 0
  while (start < lines.length) {
    const line = lines[start].trim()
    if (start + 1 < lines.length && SETEXT_UNDERLINE.test(lines[start + 1].trim())) start += 2
    else if (line === '' || MARKDOWN_HEADING.test(line) || THEMATIC_BREAK.test(line) || SETEXT_UNDERLINE.test(line)
      || (server !== undefined && line === `### MCP server: ${server}`)) start += 1
    else break
  }
  return start
}

/** Preserve the first nonempty prose paragraph; Markdown-only heading blocks are structure, not purpose. */
export function descriptionParagraph(description) {
  if (typeof description !== 'string') return ''
  const blocks = description.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)
  for (const block of blocks) {
    const lines = block.split('\n')
    const start = firstContentLine(lines)
    if (start >= lines.length) continue
    const content = []
    for (let index = start; index < lines.length; index += 1) {
      const line = lines[index].trim()
      if (MARKDOWN_HEADING.test(line) || THEMATIC_BREAK.test(line) || SETEXT_UNDERLINE.test(line)) break
      content.push(lines[index])
    }
    const paragraph = content.join(' ').replace(/\s+/g, ' ').trim()
    if (MEANINGFUL_TEXT.test(paragraph)) return paragraph
  }
  return ''
}

/** Quote a whole fitting source paragraph, never pick a partial first sentence or infer a purpose from its name. */
export function descriptionPurpose(description) {
  const paragraph = descriptionParagraph(description)
  return paragraph !== '' && paragraph.length <= SHORT_PARAGRAPH_LIMIT ? paragraph : undefined
}

/** Quote the host-owned instruction body within budget after only its leading title structure is removed. */
export function instructionsSummary(instructions, server, maxChars = SERVER_SUMMARY_LIMIT) {
  if (!Number.isSafeInteger(maxChars) || maxChars < 1) return ''
  const text = typeof instructions === 'string' ? instructions : ''
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const start = firstContentLine(lines, server)
  const content = []
  for (const line of lines.slice(start)) {
    const trimmed = line.trim()
    if (trimmed === '' || MARKDOWN_HEADING.test(trimmed) || THEMATIC_BREAK.test(trimmed) || SETEXT_UNDERLINE.test(trimmed)) continue
    content.push(trimmed)
  }
  const paragraph = content.join(' ').replace(/\s+/g, ' ').trim()
  if (!MEANINGFUL_TEXT.test(paragraph) || paragraph.length > maxChars) return ''
  return paragraph
}

function purposeFor(name, description) {
  const purpose = descriptionPurpose(description)
  return purpose === undefined ? undefined : { name, purpose }
}

/**
 * @param {Map<string, object>} catalog Current managed definitions, including already loaded ones.
 * @param {{groups: {server: string, names: {name: string}[]}[], unattributed: object[]}} grouped
 * @param {(server: string) => string} [instructionsOf] Current publisher text or its pre-shadow source cache.
 * @returns {{text: string, count: number, chars: number}}
 */
export function capabilityCues(catalog, grouped, instructionsOf = () => '') {
  let used = HEADER.length
  let count = 0
  const sources = [{ heading: '### Host, plugin and unattributed tools', tools: grouped.unattributed, repeat: true }]
  for (const group of grouped.groups) {
    const sourceCovered = instructionsSummary(instructionsOf(group.server), group.server) !== ''
    if (sourceCovered) continue
    sources.push({ heading: `### MCP ${JSON.stringify(group.server)} — example, not exhaustive`, tools: group.names, repeat: false })
  }
  for (const source of sources) { source.iterator = source.tools[Symbol.iterator](); source.lines = [] }
  // Note: Source breadth before repeated host examples — .agents/notes/implemented/2026-11-23-toolsearch-source-browse.md
  let pending = sources
  while (pending.length > 0) {
    const next = []
    for (const source of pending) {
      for (let candidate = source.iterator.next(); !candidate.done; candidate = source.iterator.next()) {
        const tool = candidate.value
        const hint = purposeFor(tool.name, catalog.get(tool.name)?.description)
        if (!hint) continue
        const line = `- ${JSON.stringify(hint.name)} — ${JSON.stringify(hint.purpose)}`
        const cost = line.length + 1 + (source.lines.length === 0 ? source.heading.length + 2 : 0)
        if (used + cost > CUE_CHAR_LIMIT) continue
        used += cost
        count++
        source.lines.push(line)
        if (source.repeat) next.push(source)
        break // One actual fitting quote per source before another host example.
      }
    }
    pending = next
  }
  if (count === 0) return { text: '', count: 0, chars: 0 }
  // Selection order and display grouping differ: a later host quote must not appear under an MCP heading.
  const text = [HEADER, ...sources.filter((source) => source.lines.length > 0).map((source) => `${source.heading}\n${source.lines.join('\n')}`)].join('\n\n')
  return { text, count, chars: text.length }
}
