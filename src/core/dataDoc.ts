export type DataKind = 'json' | 'yaml'

/** Only the parser and renderer see the synthetic header, never CodeMirror or the host. */
export function wrapDataDocument(
  rawText: string,
  kind: DataKind
): { mermaidSource: string; lineOffset: number; charOffset: number } {
  return { mermaidSource: `${kind}\n${rawText}`, lineOffset: 1, charOffset: kind.length + 1 }
}

export interface DataRange {
  from: number
  to: number
}

interface DataAstNode {
  id: string
  type: string
  range: { start: number; end: number }
  keyRange?: { start: number; end: number }
  children?: DataAstNode[]
}

export interface DataAstEntry {
  id: string
  parentId?: string
  range: DataRange
  keyRange?: DataRange
  valueRange?: DataRange
}

/** Convert Mermaid's UTF-16 offsets to offsets into the unchanged editor document. */
export function mapDataAst(
  ast: DataAstNode,
  charOffset: number,
  textLength: number
): DataAstEntry[] {
  const entries: DataAstEntry[] = []
  const range = (r: { start: number; end: number }): DataRange => ({
    from: Math.max(0, Math.min(textLength, r.start - charOffset)),
    to: Math.max(0, Math.min(textLength, r.end - charOffset))
  })
  const visit = (node: DataAstNode, parentId?: string): void => {
    if (node.type === 'Document') {
      node.children?.forEach((child) => visit(child))
    } else if (node.type === 'Header') {
      return
    } else if (node.type === 'Member') {
      const value = node.children?.[0]
      if (!value) return
      entries.push({
        id: value.id,
        parentId,
        range: range(node.range),
        keyRange: node.keyRange && range(node.keyRange),
        valueRange: range(value.range)
      })
      value.children?.forEach((child) => visit(child, value.id))
    } else {
      entries.push({
        id: node.id,
        parentId,
        range: range(node.range),
        valueRange: range(node.range)
      })
      node.children?.forEach((child) => visit(child, node.id))
    }
  }
  visit(ast)
  return entries
}

/** Prefer the narrowest source span, including a caret immediately after a key or value. */
export function dataEntryAtOffset(
  entries: DataAstEntry[],
  offset: number
): DataAstEntry | undefined {
  let best: DataAstEntry | undefined
  let width = Infinity
  for (const entry of entries) {
    for (const span of [entry.keyRange, entry.valueRange, entry.range]) {
      if (span && offset >= span.from && offset <= span.to && span.to - span.from < width) {
        best = entry
        width = span.to - span.from
      }
    }
  }
  return best
}
