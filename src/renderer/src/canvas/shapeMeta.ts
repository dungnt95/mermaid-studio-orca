import { shortShapeName, type EdgeConnectorToken } from '../../../core/flow'
import type { FlowDirection } from '../../../core/ops'
import type { EdgeKind } from '../../../core/ops/types'

export const EDGE_KINDS: readonly { id: EdgeKind; label: string; syntax: string }[] = [
  { id: 'arrow', label: 'Arrow', syntax: '-->' },
  { id: 'open', label: 'Line', syntax: '---' },
  { id: 'dotted-arrow', label: 'Dotted Arrow', syntax: '-.->' },
  { id: 'dotted', label: 'Dotted Line', syntax: '-.-' },
  { id: 'thick-arrow', label: 'Thick Arrow', syntax: '==>' },
  { id: 'thick', label: 'Thick Line', syntax: '===' },
  { id: 'circle', label: 'Circle End', syntax: '--o' },
  { id: 'cross', label: 'Cross End', syntax: '--x' },
  { id: 'bidirectional', label: 'Bidirectional', syntax: '<-->' },
  { id: 'invisible', label: 'Invisible', syntax: '~~~' }
]

export const DIRECTIONS: readonly { id: FlowDirection; label: string }[] = [
  { id: 'TD', label: 'Top → Down' },
  { id: 'LR', label: 'Left → Right' },
  { id: 'BT', label: 'Bottom → Top' },
  { id: 'RL', label: 'Right → Left' }
]

/** Mermaid short name of a db shape (`default`, i.e. no explicit shape, is a rectangle). */
export function normalizeNodeShape(rawShape: string): string {
  return rawShape === 'default' ? 'rect' : shortShapeName(rawShape)
}

export function edgeConnectorToKind(connector: EdgeConnectorToken): EdgeKind {
  if (connector.stroke === 'invisible') return 'invisible'
  if (connector.stroke === 'dotted') {
    return connector.arrowType === 'arrow_open' ? 'dotted' : 'dotted-arrow'
  }
  if (connector.stroke === 'thick') {
    return connector.arrowType === 'arrow_open' ? 'thick' : 'thick-arrow'
  }
  switch (connector.arrowType) {
    case 'arrow_open':
      return 'open'
    case 'arrow_circle':
    case 'double_arrow_circle':
      return 'circle'
    case 'arrow_cross':
    case 'double_arrow_cross':
      return 'cross'
    case 'double_arrow_point':
      return 'bidirectional'
    default:
      return 'arrow'
  }
}

const SAFE_COLOR_RE =
  /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{2,24}|rgba?\(\s*[0-9.%\s,/]+\)|hsla?\(\s*[0-9.%\s,/a-zA-Z]+\))$/

export interface ClassDefColors {
  fill?: string
  stroke?: string
  color?: string
}

/** Extracts `fill`, `stroke`, and `color` swatches from a Mermaid `classDef` style string. */
export function parseClassDefColors(styles: string): ClassDefColors {
  const result: ClassDefColors = {}
  const decls = styles.split(/[,;]+/)
  for (const decl of decls) {
    const colon = decl.indexOf(':')
    if (colon <= 0) continue
    const key = decl.slice(0, colon).trim().toLowerCase()
    const rawVal = decl.slice(colon + 1).trim()
    if (!SAFE_COLOR_RE.test(rawVal)) continue
    if (key === 'fill') result.fill = rawVal
    else if (key === 'stroke') result.stroke = rawVal
    else if (key === 'color') result.color = rawVal
  }
  return result
}
