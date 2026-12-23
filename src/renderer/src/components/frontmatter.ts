const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

/** Theme-related keys of the diagram's YAML frontmatter `config:` block. */
export interface DiagramStyle {
  theme: string | null
  look: string | null
  themeVariables: Record<string, string>
}

/** `undefined` keeps the current value, `null` (or an empty map) removes it. */
export interface DiagramStylePatch {
  theme?: string | null
  look?: string | null
  themeVariables?: Record<string, string> | null
}

function detectEol(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n'
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length
}

function unquote(raw: string): string {
  const v = raw.trim()
  if (v.startsWith('"')) {
    try {
      return JSON.parse(v.replace(/\s+#.*$/, '')) as string
    } catch {
      return v.slice(1, v.lastIndexOf('"') > 0 ? v.lastIndexOf('"') : undefined)
    }
  }
  if (v.startsWith("'")) {
    const end = v.indexOf("'", 1)
    return v.slice(1, end > 0 ? end : undefined).replace(/''/g, "'")
  }
  return v.replace(/\s+#.*$/, '')
}

interface ConfigBlock {
  lines: string[]
  /** Index of the `config:` line, or -1. */
  start: number
  /** Exclusive end of the config block's children. */
  end: number
  indent: string
  inline: boolean
}

function findConfigBlock(lines: string[]): ConfigBlock {
  const start = lines.findIndex((l) => /^config:/.test(l))
  if (start === -1) return { lines, start, end: lines.length, indent: '  ', inline: false }
  if (/^config:\s*[^\s#]/.test(lines[start])) {
    return { lines, start, end: start + 1, indent: '  ', inline: true }
  }
  let end = start + 1
  while (end < lines.length && (lines[end].trim() === '' || indentOf(lines[end]) > 0)) end++
  const widths = lines
    .slice(start + 1, end)
    .filter((l) => l.trim() !== '')
    .map(indentOf)
  const width = widths.length ? Math.min(...widths) : 2
  return { lines, start, end, indent: ' '.repeat(width), inline: false }
}

/** Index range [from, to) of `key:` and its nested children inside `block`'s children. */
function findKey(block: ConfigBlock, key: string): [number, number] | null {
  const keyRe = new RegExp(`^${block.indent}${key}:`)
  for (let i = block.start + 1; i < block.end; i++) {
    if (!keyRe.test(block.lines[i])) continue
    let to = i + 1
    while (
      to < block.end &&
      block.lines[to].trim() !== '' &&
      indentOf(block.lines[to]) > block.indent.length
    ) {
      to++
    }
    return [i, to]
  }
  return null
}

/** Reads `theme`, `look` and `themeVariables` from the frontmatter `config:` block. */
export function readDiagramStyle(rawText: string): DiagramStyle {
  const style: DiagramStyle = { theme: null, look: null, themeVariables: {} }
  const match = FRONTMATTER_RE.exec(rawText)
  if (!match) return style
  const block = findConfigBlock(match[1].split(/\r?\n/))
  if (block.start === -1 || block.inline) return style
  const scalar = (key: string): string | null => {
    const range = findKey(block, key)
    if (!range) return null
    const value = unquote(block.lines[range[0]].slice(block.indent.length + key.length + 1))
    return value === '' ? null : value
  }
  style.theme = scalar('theme')
  const handDrawn = scalar('handDrawn')
  style.look = handDrawn === 'true' ? 'handDrawn' : handDrawn === 'false' ? null : scalar('look')
  const vars = findKey(block, 'themeVariables')
  if (vars) {
    for (let i = vars[0] + 1; i < vars[1]; i++) {
      const m = /^\s+([A-Za-z0-9_]+):\s*(.*)$/.exec(block.lines[i])
      if (m) style.themeVariables[m[1]] = unquote(m[2])
    }
  }
  return style
}

/**
 * Applies `patch` to the `config:` block of the YAML frontmatter, creating the
 * frontmatter / block when needed and dropping them when they end up empty.
 * Unrelated keys (title, config.flowchart, layout, ...) are preserved. Returns
 * null when an existing `config:` uses inline YAML we cannot merge safely.
 */
export function writeDiagramStyle(text: string, patch: DiagramStylePatch): string | null {
  const eol = detectEol(text)
  const match = FRONTMATTER_RE.exec(text)
  const lines = match ? match[1].split(/\r?\n/) : []
  const block = findConfigBlock(lines)
  if (block.inline) return null
  if (block.start === -1) {
    lines.push('config:')
    block.start = lines.length - 1
    block.end = lines.length
  }

  const edit = (key: string, replacement: string[] | null): void => {
    const range = findKey(block, key)
    if (range) {
      lines.splice(range[0], range[1] - range[0], ...(replacement ?? []))
      block.end += (replacement?.length ?? 0) - (range[1] - range[0])
    } else if (replacement) {
      let at = block.end
      while (at > block.start + 1 && lines[at - 1].trim() === '') at--
      lines.splice(at, 0, ...replacement)
      block.end += replacement.length
    }
  }
  const scalarLines = (key: string, value: string | null | undefined): string[] | null =>
    value == null || value === '' ? null : [`${block.indent}${key}: ${value}`]

  if (patch.theme !== undefined) edit('theme', scalarLines('theme', patch.theme))
  if (patch.look !== undefined) {
    edit('look', patch.look && patch.look !== 'handDrawn' ? scalarLines('look', patch.look) : null)
    edit('handDrawn', patch.look === 'handDrawn' ? [`${block.indent}handDrawn: true`] : null)
  }
  if (patch.themeVariables !== undefined) {
    const entries = Object.entries(patch.themeVariables ?? {}).filter(([, v]) => v !== '')
    edit(
      'themeVariables',
      entries.length
        ? [
            `${block.indent}themeVariables:`,
            ...entries.map(([k, v]) => `${block.indent}${block.indent}${k}: ${JSON.stringify(v)}`)
          ]
        : null
    )
  }

  if (block.end === block.start + 1) {
    lines.splice(block.start, 1)
  }
  const body = match ? text.slice(match[0].length) : text
  if (lines.every((l) => l.trim() === '')) return body
  const trailingEol = match ? (/(?:\r?\n)$/.test(match[0]) ? eol : '') : eol
  return `---${eol}${lines.join(eol)}${eol}---${trailingEol}${body}`
}

function configLayout(text: string): { from: number; value: string } | null {
  const match = FRONTMATTER_RE.exec(text)
  if (!match) return null
  // Retain any CR in the line lengths so the offset matches the original source.
  const block = findConfigBlock(match[1].split('\n'))
  if (block.start === -1 || block.inline) return null
  const range = findKey(block, 'layout')
  if (!range) return null
  const line = range[0]
  const scalar = /^(\s+layout:\s*(['"]?))(dagre|elk|layered|compass)\2\s*(?:#.*)?$/.exec(
    block.lines[line].trimEnd()
  )
  if (!scalar) return null
  let from = text.indexOf('\n') + 1 + scalar[1].length
  for (let i = 0; i < line; i++) from += block.lines[i].length + 1
  return { from, value: scalar[3] }
}

export function readConfigLayoutFrontmatter(rawText: string): 'dagre' | 'elk' | null {
  const layout = configLayout(rawText)
  return layout ? (layout.value === 'elk' ? 'elk' : 'dagre') : null
}

/** Only replace an existing config.layout scalar, preserving quotes, comments and line endings. */
export function withFrontmatterLayout(text: string, engine: 'dagre' | 'elk' | 'compass'): string {
  const layout = configLayout(text)
  if (!layout || layout.value === engine) return text
  return text.slice(0, layout.from) + engine + text.slice(layout.from + layout.value.length)
}
