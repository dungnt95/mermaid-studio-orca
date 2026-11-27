/**
 * Shape menu catalogue for the Figma "Shapes" panel (file eWxjHpVAkQLNOB50F3dJez, node 7:83),
 * extended to EVERY flowchart shape Mermaid 12.3 draws (registry `shapesDefs`, mirrored by
 * core/flow/shapes.ts). `shape` is the Mermaid short name, written as `id@{ shape: <shape> }`
 * unless a bracket form exists (see core/ops/node.ts). `icon` is the file name (without .svg)
 * in ./shape-icons-v2: the first 19 are the Figma exports, the rest are hand-drawn in the same
 * language (0.85 stroke, 0.8082 opacity, white fill, rounded joins) from Mermaid's own geometry.
 * Each Mermaid shape appears once. Not in the menu: `anchor` (a 1px dot, the same glyph as
 * `f-circ`), `text` (hidden; pinned on the add toolbar).
 * Dropped design items (no Mermaid counterpart): pentagon, octagon, plus, arrows, chevron, star,
 * speech bubble, note, off-page connector, circle-with-plus and the whole icon-pack "Advanced"
 * section.
 */
export type ShapeCategory = 'basic' | 'flowchart' | 'technical'

export interface ShapeCatalogEntry {
  /** Unique within the catalogue (menu key, test id). */
  key: string
  label: string
  category: ShapeCategory
  /** Mermaid 12 shape short name. */
  shape: string
  /** File name (without extension) in ./shape-icons-v2; '' for entries outside the menu. */
  icon: string
  /** Not shown in the shape menu (pinned on the add toolbar only). */
  hidden?: true
}

export const SHAPE_CATEGORIES: readonly { id: ShapeCategory; label: string }[] = [
  { id: 'basic', label: 'Basic' },
  { id: 'flowchart', label: 'Flowchart' },
  { id: 'technical', label: 'Technical' }
]

const e = (
  category: ShapeCategory,
  key: string,
  label: string,
  shape: string = key
): ShapeCatalogEntry => ({ key, label, category, shape, icon: key })

export const SHAPE_CATALOG: readonly ShapeCatalogEntry[] = [
  e('basic', 'rect', 'Square'),
  e('basic', 'rounded', 'Rounded rectangle'),
  e('basic', 'stadium', 'Stadium'),
  e('basic', 'circle', 'Circle'),
  e('basic', 'dbl-circ', 'Double circle'),
  e('basic', 'diam', 'Diamond'),
  e('basic', 'tri', 'Triangle'),
  e('basic', 'flip-tri', 'Downward triangle'),
  e('basic', 'trap-b', 'Trapezoid'),
  e('basic', 'odd', 'Odd'),
  e('basic', 'notch-rect', 'Card'),
  e('basic', 'bang', 'Bang'),
  e('basic', 'cloud', 'Cloud'),

  e('flowchart', 'lean-r', 'Parallelogram'),
  e('flowchart', 'lean-l', 'Parallelogram reversed'),
  e('flowchart', 'trap-t', 'Manual operation'),
  e('flowchart', 'hex', 'Preparation'),
  e('flowchart', 'notch-pent', 'Loop limit'),
  e('flowchart', 'hourglass', 'Collate'),
  e('flowchart', 'sm-circ', 'Start'),
  e('flowchart', 'fr-circ', 'Stop'),
  e('flowchart', 'f-circ', 'Junction'),
  e('flowchart', 'cross-circ', 'Summary'),
  e('flowchart', 'fork', 'Fork / join'),
  e('flowchart', 'delay', 'Delay'),
  e('flowchart', 'sl-rect', 'Manual input'),
  e('flowchart', 'fr-rect', 'Predefined process'),
  e('flowchart', 'tag-rect', 'Tagged process'),
  e('flowchart', 'st-rect', 'Multiple processes'),
  e('flowchart', 'div-rect', 'Divided process'),
  e('flowchart', 'lin-rect', 'Lined process'),
  e('flowchart', 'doc', 'Document'),
  e('flowchart', 'tag-doc', 'Tagged document'),
  e('flowchart', 'lin-doc', 'Lined document'),
  e('flowchart', 'docs', 'Multiple documents'),
  e('flowchart', 'folder', 'Folder'),
  e('flowchart', 'brace', 'Comment (left)'),
  e('flowchart', 'brace-r', 'Comment (right)'),
  e('flowchart', 'braces', 'Comment (both)'),

  e('technical', 'cyl', 'Database'),
  e('technical', 'h-cyl', 'Direct access storage'),
  e('technical', 'lin-cyl', 'Disk storage'),
  e('technical', 'win-pane', 'Internal storage'),
  e('technical', 'curv-trap', 'Display'),
  e('technical', 'bow-rect', 'Stored data'),
  e('technical', 'bolt', 'Communication link'),
  e('technical', 'flag', 'Paper tape'),
  e('technical', 'datastore', 'Data store'),
  e('technical', 'bucket', 'Bucket'),
  e('technical', 'console', 'Console'),
  e('technical', 'browser', 'Browser'),
  e('technical', 'person', 'Person'),

  // Pinned on the add toolbar (Figma 4:22), not part of the Shapes panel.
  { key: 'text', label: 'Text', category: 'basic', shape: 'text', icon: '', hidden: true }
]
