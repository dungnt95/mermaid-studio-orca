/**
 * Mermaid 12 flowchart node shapes: canonical short names and every accepted alias
 * (mirrors `shapesDefs` in mermaid's shape registry, plus the db types the bracket syntaxes
 * produce: square, round, subroutine, cylinder, lean_right, ...). `anchor` is an undocumented
 * but valid shape.
 */
const SHAPE_ALIASES: Record<string, readonly string[]> = {
  rect: ['proc', 'process', 'rectangle', 'squareRect', 'square'],
  rounded: ['event', 'roundedRect', 'round'],
  stadium: ['terminal', 'pill'],
  'fr-rect': ['subprocess', 'subproc', 'framed-rectangle', 'subroutine'],
  cyl: ['db', 'database', 'cylinder'],
  datastore: ['data-store'],
  folder: ['directory'],
  bucket: [],
  console: [],
  browser: [],
  person: [],
  circle: ['circ'],
  bang: [],
  cloud: [],
  diam: ['decision', 'diamond', 'question'],
  hex: ['hexagon', 'prepare'],
  'lean-r': ['lean-right', 'in-out', 'lean_right'],
  'lean-l': ['lean-left', 'out-in', 'lean_left'],
  'trap-b': ['priority', 'trapezoid-bottom', 'trapezoid'],
  'trap-t': ['manual', 'trapezoid-top', 'inv-trapezoid', 'inv_trapezoid'],
  'dbl-circ': ['double-circle', 'doublecircle'],
  text: [],
  'notch-rect': ['card', 'notched-rectangle'],
  'lin-rect': ['lined-rectangle', 'lined-process', 'lin-proc', 'shaded-process'],
  'sm-circ': ['start', 'small-circle', 'stateStart'],
  'fr-circ': ['stop', 'framed-circle', 'stateEnd'],
  fork: ['join', 'forkJoin'],
  hourglass: ['collate'],
  brace: ['comment', 'brace-l'],
  'brace-r': [],
  braces: [],
  bolt: ['com-link', 'lightning-bolt'],
  doc: ['document'],
  delay: ['half-rounded-rectangle'],
  'h-cyl': ['das', 'horizontal-cylinder'],
  'lin-cyl': ['disk', 'lined-cylinder'],
  'curv-trap': ['curved-trapezoid', 'display'],
  'div-rect': ['div-proc', 'divided-rectangle', 'divided-process'],
  tri: ['extract', 'triangle'],
  'win-pane': ['internal-storage', 'window-pane'],
  'f-circ': ['junction', 'filled-circle'],
  'notch-pent': ['loop-limit', 'notched-pentagon'],
  'flip-tri': ['manual-file', 'flipped-triangle'],
  'sl-rect': ['manual-input', 'sloped-rectangle'],
  docs: ['documents', 'st-doc', 'stacked-document'],
  'st-rect': ['procs', 'processes', 'stacked-rectangle'],
  'bow-rect': ['stored-data', 'bow-tie-rectangle'],
  'cross-circ': ['summary', 'crossed-circle'],
  'tag-doc': ['tagged-document'],
  'tag-rect': ['tagged-rectangle', 'tag-proc', 'tagged-process'],
  flag: ['paper-tape'],
  odd: ['rect_left_inv_arrow'],
  'lin-doc': ['lined-document'],
  anchor: []
}

const ALIAS_TO_SHORT: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>()
  for (const [short, aliases] of Object.entries(SHAPE_ALIASES)) {
    map.set(short, short)
    for (const alias of aliases) map.set(alias, short)
  }
  return map
})()

/** True when `name` (short name or alias) is a shape Mermaid knows. */
export function isKnownShape(name: string): boolean {
  return ALIAS_TO_SHORT.has(name)
}

/**
 * Canonical short name for a shape name or alias (`document` -> `doc`, `lean_right` -> `lean-r`).
 * Unknown names (including `default`, i.e. no explicit shape) are returned unchanged.
 */
export function shortShapeName(name: string): string {
  return ALIAS_TO_SHORT.get(name) ?? name
}

/** Every alias Mermaid accepts for a canonical short name (empty for unknown names). */
export function shapeAliases(short: string): readonly string[] {
  return SHAPE_ALIASES[short] ?? []
}
