import {
  parseArchitecture as parseLanguage,
  type ArchitectureParseResult
} from '@mermaid-js/diagram-architecture/language'

export type ArchSide = 'L' | 'R' | 'T' | 'B'
export type ArchArrow = '--' | '-->' | '<--' | '<-->'
export interface TextRange {
  from: number
  to: number
}
export interface ArchItem {
  id: string
  kind: 'service' | 'junction' | 'group'
  title?: string
  icon?: string
  parent?: string
  stmtRange: TextRange
  idRange: TextRange
  iconRange?: TextRange
  titleRange?: TextRange
  parentRange?: TextRange
}
export interface ArchEdge {
  from: string
  to: string
  fromSide: ArchSide
  toSide: ArchSide
  arrow: ArchArrow
  fromGroup?: boolean
  toGroup?: boolean
  label?: string
  stmtRange: TextRange
  fromRange: TextRange
  toRange: TextRange
  fromSideRange: TextRange
  toSideRange: TextRange
  arrowRange: TextRange
  fromGroupRange?: TextRange
  toGroupRange?: TextRange
}
export interface ArchAlignment {
  direction: 'row' | 'column'
  members: string[]
  memberRanges: TextRange[]
  stmtRange: TextRange
}
export interface ArchModel {
  text: string
  items: Map<string, ArchItem>
  edges: ArchEdge[]
  alignments: ArchAlignment[]
  otherStatements: string[]
  error?: string | null
}
const range = (r: { start: number; end: number }): TextRange => ({ from: r.start, to: r.end })

/** Uses Mermaid's synchronous language parser for exact source ranges, including multiline tokens. */
export function parseArchitecture(
  text: string,
  result: ArchitectureParseResult = parseLanguage(text)
): ArchModel {
  const model: ArchModel = {
    text,
    items: new Map(),
    edges: [],
    alignments: [],
    otherStatements: []
  }
  const errors = result.diagnostics.filter((d) => d.severity === 'error')
  if (errors.length) model.error = errors.map((d) => d.message).join('; ')
  for (const node of result.ast.children) {
    if (node.type === 'Group' || node.type === 'Service' || node.type === 'Junction') {
      const kind = node.type.toLowerCase() as ArchItem['kind']
      const icon =
        node.type === 'Junction'
          ? undefined
          : (node.icon ?? (node.type === 'Service' ? node.iconText : undefined))
      const title = node.type === 'Junction' ? undefined : node.label
      model.items.set(node.name.value, {
        id: node.name.value,
        kind,
        title: title?.value,
        icon: icon?.value,
        parent: node.parent?.value,
        stmtRange: range(node.range),
        idRange: range(node.name.range),
        iconRange: icon && range(icon.range),
        titleRange: title && range(title.range),
        parentRange: node.parent && range(node.parent.range)
      })
    } else if (node.type === 'Edge') {
      const lhs = node.lhs,
        rhs = node.rhs
      const arrow = `${lhs.into ? '<' : ''}--${rhs.into ? '>' : ''}` as ArchArrow
      model.edges.push({
        from: lhs.name.value,
        to: rhs.name.value,
        fromSide: lhs.side,
        toSide: rhs.side,
        arrow,
        fromGroup: !!lhs.group,
        toGroup: !!rhs.group,
        label: node.label?.value,
        stmtRange: range(node.range),
        fromRange: range(lhs.name.range),
        toRange: range(rhs.name.range),
        fromSideRange: range(lhs.sideRange),
        toSideRange: range(rhs.sideRange),
        arrowRange: { from: lhs.sideRange.end, to: rhs.sideRange.start },
        fromGroupRange: lhs.group && range(lhs.group),
        toGroupRange: rhs.group && range(rhs.group)
      })
    } else if (node.type === 'Alignment') {
      model.alignments.push({
        direction: node.direction,
        members: node.members.map((m) => m.value),
        memberRanges: node.members.map((m) => range(m.range)),
        stmtRange: range(node.range)
      })
    } else {
      // The parser consumes frontmatter and leading directives before the header.
      const start = node.type === 'Header' ? 0 : node.range.start
      model.otherStatements.push(text.slice(start, node.range.end))
    }
  }
  return model
}
