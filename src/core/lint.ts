import type { Diagnostic } from '@codemirror/lint'
import type { Text } from '@codemirror/state'

export interface MermaidParseErrorHash {
  text?: string
  token?: string | number
  line?: number
  loc?: {
    first_line?: number
    last_line?: number
    first_column?: number
    last_column?: number
  }
  expected?: string[]
  [key: string]: unknown
}

export interface MermaidParseErrorLike {
  name?: string
  message?: string
  shortMessage?: string
  code?: string
  line?: number
  column?: number
  offset?: number
  length?: number
  str?: string
  hash?: MermaidParseErrorHash
  mark?: { line?: number; column?: number; position?: number }
  [key: string]: unknown
}

/**
 * Normalizes any error thrown by `mermaid.parse(text)` into CodeMirror `Diagnostic[]`.
 * Handles Jison parser errors (`hash.loc` with clamping & whitespace snapping),
 * `hash.line`, js-yaml `mark` frontmatter errors, semantic validation errors
 * (e.g. `No such shape: X`), and `UnknownDiagramError`.
 */
export function mermaidErrorToDiagnostics(err: unknown, doc: Text): Diagnostic[] {
  if (!err || doc.length === 0) return []

  const e = err as MermaidParseErrorLike
  const rawMessage =
    (typeof e.shortMessage === 'string' && e.shortMessage) ||
    (typeof e.str === 'string' && e.str) ||
    (typeof e.message === 'string' && e.message) ||
    String(err)
  const message = rawMessage.trim() || 'Mermaid syntax error'

  const clampPos = (pos: number): number => Math.max(0, Math.min(doc.length, pos))
  const clampLine = (line1Based: number): number =>
    Math.max(1, Math.min(doc.lines, Math.floor(line1Based)))

  let from: number
  let to: number

  const loc = e.hash?.loc
  if (typeof e.offset === 'number') {
    from = clampPos(e.offset)
    to = clampPos(from + Math.max(1, e.length ?? 1))
    if (to === from && from > 0) from--
  } else if (typeof e.line === 'number') {
    const line = doc.line(clampLine(e.line))
    from = clampPos(line.from + Math.max(0, Math.min(line.length, (e.column ?? 1) - 1)))
    to = clampPos(from + 1)
    if (to === from && from > 0) from--
  } else if (loc && typeof loc.first_line === 'number') {
    const firstLineNum = clampLine(loc.first_line)
    const lastLineNum = clampLine(
      typeof loc.last_line === 'number' ? Math.max(loc.first_line, loc.last_line) : firstLineNum
    )
    const firstLine = doc.line(firstLineNum)
    const lastLine = doc.line(lastLineNum)

    const firstCol = Math.max(
      0,
      Math.min(firstLine.length, typeof loc.first_column === 'number' ? loc.first_column : 0)
    )
    const lastCol = Math.max(
      0,
      Math.min(
        lastLine.length,
        typeof loc.last_column === 'number' ? loc.last_column : lastLine.length
      )
    )

    from = clampPos(firstLine.from + firstCol)
    to = clampPos(lastLine.from + lastCol)

    // Mermaid's Jison lexer often sets loc on whitespace before the offending token.
    // Snap empty/whitespace-only slices to `hash.text.trim()` on `firstLine` when present.
    const tokenText = typeof e.hash?.text === 'string' ? e.hash.text.trim() : ''
    const currentSlice = doc.sliceString(from, to)
    if ((to <= from || currentSlice.trim().length === 0) && tokenText.length > 0) {
      const idx = firstLine.text.indexOf(tokenText, Math.max(0, firstCol - 1))
      if (idx !== -1) {
        from = clampPos(firstLine.from + idx)
        to = clampPos(from + tokenText.length)
      }
    }

    if (to <= from) {
      if (from < firstLine.to) {
        to = Math.min(doc.length, from + 1)
      } else if (firstLine.length > 0) {
        from = Math.max(firstLine.from, firstLine.to - 1)
        to = firstLine.to
      } else if (firstLineNum > 1) {
        const prevLine = doc.line(firstLineNum - 1)
        from = Math.max(0, prevLine.to - 1)
        to = prevLine.to
      }
    }
  } else if (typeof e.hash?.line === 'number') {
    const msgLineMatch = /line\s+(\d+)/i.exec(message)
    const lineNum = clampLine(msgLineMatch ? Number(msgLineMatch[1]) : e.hash.line + 1)
    const line = doc.line(lineNum)
    from = line.from
    to = line.to > line.from ? line.to : Math.min(doc.length, line.from + 1)
  } else if (e.mark && typeof e.mark.line === 'number') {
    // js-yaml YAMLException: mark.line is 0-based relative to the YAML frontmatter body.
    const firstText = doc.line(1).text.trim()
    const yamlStartOffset = firstText === '---' ? 1 : 0
    const lineNum = clampLine(e.mark.line + 1 + yamlStartOffset)
    const line = doc.line(lineNum)
    const col = Math.max(0, Math.min(line.length, e.mark.column ?? 0))
    from = clampPos(line.from + col)
    to = clampPos(Math.max(from + 1, line.to))
    if (from === line.to && line.length > 0) {
      from = line.from
      to = line.to
    }
  } else {
    const shapeMatch = /No such shape:\s*([^\s.]+)/i.exec(message)
    const lineMatch = /on line\s+(\d+)/i.exec(message) ?? /line\s+(\d+)/i.exec(message)
    const fullText = doc.toString()

    if (shapeMatch && fullText.includes(shapeMatch[1])) {
      const idx = fullText.indexOf(shapeMatch[1])
      from = clampPos(idx)
      to = clampPos(idx + shapeMatch[1].length)
    } else if (lineMatch) {
      const lineNum = clampLine(Number(lineMatch[1]))
      const line = doc.line(lineNum)
      from = line.from
      to = line.to > line.from ? line.to : Math.min(doc.length, line.from + 1)
    } else {
      let targetLine = doc.line(1)
      for (let i = 1; i <= doc.lines; i++) {
        const l = doc.line(i)
        if (l.text.trim().length > 0 && l.text.trim() !== '---') {
          targetLine = l
          break
        }
      }
      from = targetLine.from
      to = clampPos(Math.max(from + 1, targetLine.to))
    }
  }

  return [
    {
      from,
      to,
      severity: 'error',
      source: 'mermaid',
      message
    }
  ]
}

export function mermaidWarningsToDiagnostics(
  warnings: readonly { message: string; range?: { start: number; end: number } }[],
  doc: Text,
  charOffset = 0
): Diagnostic[] {
  const clamp = (n: number): number => Math.max(0, Math.min(doc.length, n - charOffset))
  return warnings.map((warning) => {
    const from = clamp(warning.range?.start ?? charOffset)
    const to = Math.max(from, clamp(warning.range?.end ?? charOffset))
    return { from, to, severity: 'warning', source: 'mermaid', message: warning.message }
  })
}

const DIAGRAM_KIND_RE =
  /^(flowchart(?:-v2)?|graph|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|pie|gitGraph|mindmap|timeline|journey|quadrantChart|requirementDiagram|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|(?:sankey|xychart|block|packet|architecture|radar|json|yaml|treeview|treemap|venn|wardley|ishikawa|cynefin|eventmodeling|railroad|usecase|agentflow)(?:-beta)?|kanban|zenuml|info)\b/

export function detectDiagramKind(source: string): string {
  const lines = source.split(/\r?\n/)
  let inFrontmatter = false
  let inDirective = false

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (i === 0 && trimmed === '---') {
      inFrontmatter = true
      continue
    }
    if (inFrontmatter) {
      if (trimmed === '---') inFrontmatter = false
      continue
    }
    if (!trimmed) continue
    if (inDirective) {
      if (trimmed.includes('}%%')) inDirective = false
      continue
    }
    if (trimmed.startsWith('%%{')) {
      if (!trimmed.includes('}%%')) inDirective = true
      continue
    }
    if (trimmed.startsWith('%%')) continue

    const m = DIAGRAM_KIND_RE.exec(trimmed)
    if (m) return m[1]
    break
  }

  return 'unknown'
}
