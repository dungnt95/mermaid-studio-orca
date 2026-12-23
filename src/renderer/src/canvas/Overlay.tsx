import { isolateHistory } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'
import type { Annotation, StateEffect } from '@codemirror/state'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  buildModel,
  effectiveNodeDirection,
  isSubgraphDirectionIgnored,
  splitStatements,
  type FlowModel
} from '../../../core/flow'
import type { LayoutMode } from '../../../core/layout'
import {
  EDGE_CURVES,
  getEdgeAppearance,
  getNodeLink,
  nodeLinkBlockReason,
  type FlowDirection,
  type StyleProps
} from '../../../core/ops'
import type { Patch } from '../../../core/patch'
import type { PositionMap } from '../layout'
import {
  bbox,
  computeAnchorPanDelta,
  edgeMidpoint,
  projectBoxWithPanzoom,
  sampleEdgePathPoints,
  unprojectBoxFromPanzoom,
  type Box,
  type LocateResult,
  type PanzoomTransform
} from './adapter'
import './canvas.css'
import { positionsField, setPositionsEffect } from '../components/positionsField'
import { clonePositions, intersectBoxBoundary, MANUAL_GRID_SIZE, snapToGrid } from './manualLayout'
import {
  hitTestMarquee,
  normalizeRect,
  nudgeStep,
  resolveMoveSet,
  snapGroupDelta,
  subgraphDescendants,
  type RectLike
} from './groupMove'
import { relayoutMembers } from './subgraphLayout'
import { resizeBox, type ResizeBox, type ResizeHandle } from './resizeMath'
import {
  buildOpContext,
  dispatchPatches,
  runOp,
  type CanvasOps,
  type CanvasSelectionTarget,
  type EdgeCurve,
  type OpFn,
  type RunOpOptions
} from './opRunner'
import {
  QUICK_ADD_DRAG_THRESHOLD,
  QUICK_ADD_NEW_NODE_HALF,
  QUICK_ADD_SIDES,
  buildQuickAddGhostGeometry,
  computeQuickAddSvgTarget,
  detectNearbyQuickAddSide,
  fallbackGhostBox,
  quickAddEdgeMidpoint,
  quickAddHandleCoords,
  type QuickAddBox,
  type QuickAddGhostGeometry,
  type QuickAddSide,
  type QuickAddSvgRect
} from './quickAdd'
import { QuickAddArrow } from './shapes'
import {
  editableHtmlToLabel,
  hasUnsupportedHtmlTags,
  isMarkdownStringLabel,
  labelToEditableHtml
} from './richLabel'
import {
  EMPTY_SELECTION,
  normalizeSelection,
  selectionToRanges,
  selectionsEqual,
  type CanvasSelection
} from './selection'
import { SHAPE_CATALOG, type ShapeCatalogEntry } from './shapeCatalog'
import { DIRECTIONS, normalizeNodeShape } from './shapeMeta'
import { SHAPE_DRAG_MIME, ShapeSidebar } from './ShapeSidebar'
import { ClusterToolbar } from './toolbar/ClusterToolbar'
import { EdgeToolbar, type EdgeAppearanceInfo, type EdgeMenuKind } from './toolbar/EdgeToolbar'
import { withDerivedStroke } from './toolbar/menuStyle'
import { readEffectiveNodeStyle, readNodeThemeDefaults } from './toolbar/themeDefaults'
import { NodeToolbar, type NodeMenuKind } from './toolbar/NodeToolbar'

export interface OverlayProps {
  /** Current Mermaid diagram source text. */
  text: string
  /** Pre-parsed FlowModel for `text` (computed internally if omitted). */
  model?: FlowModel
  /** Rendered Mermaid SVG root element. */
  svgRoot: SVGSVGElement | null
  /** Fixed preview container element (`.preview-viewport`). */
  containerEl: HTMLElement | null
  /** Located SVG element map for the current render. */
  located: LocateResult | null
  /** Current panzoom transform `{ x, y, scale }`. */
  panzoomTransform: PanzoomTransform
  /** Callback to shift panzoom pan `(dx, dy)` for viewport anchoring after op re-render. */
  onPanBy?: (dx: number, dy: number) => void
  /** Pure ops implementation (`src/core/ops`). */
  ops: CanvasOps
  /** CodeMirror EditorView for atomic `canvas.op` transaction dispatch. */
  editorView?: EditorView | null
  /** Fallback patch handler when `editorView` is absent (e.g. headless/tests). */
  onApplyPatches?: (patches: readonly Patch[], nextText: string) => void
  /** Optional cached db snapshot of `text` to avoid parsing `before` twice in `runOp`. */
  beforeDb?: RunOpOptions['beforeDb']
  /** Optional verifier override forwarded to `runOp` (useful in tests). */
  verify?: RunOpOptions['verify']
  /** Controlled selection state. */
  selection?: CanvasSelection
  /** Selection change handler. */
  onSelectionChange?: (next: CanvasSelection) => void
  /** Controlled edit-mode state. */
  editMode?: boolean
  /** Edit-mode toggle handler. */
  onEditModeChange?: (next: boolean) => void
  /** If set, locks canvas to read-only (e.g. non-flowchart or gate mismatch). */
  readOnlyReason?: string | null
  /** True while Space+drag panning is active; disables overlay pointer capture. */
  spacePanning?: boolean
  /** Whether to show the built-in Edit Mode & Direction bar in top-left. */
  showModeToggle?: boolean
  /** Optional callback when an op fails validation or verification. */
  onOpError?: (message: string) => void
  /** Layout mode ('auto' | 'manual'). When 'manual', dragging a node moves it live without re-rendering per frame. */
  layoutMode?: LayoutMode
  /** Current root-SVG-space node centers for Manual mode. */
  manualPositions?: PositionMap
  /** Called when a node drag finishes in Manual mode with its final SVG-space center. */
  onCommitNodeDrag?: (nodeId: string, position: { x: number; y: number }) => void
  /**
   * Called when a resize handle drag ends: the node's new centre and size in root-SVG space, or
   * `null` to reset it to its natural size. ONE undoable step; in Auto layout the host first
   * switches to Manual seeded from the rendered positions.
   */
  onCommitNodeResize?: (
    nodeId: string,
    box: { x: number; y: number; w: number; h: number } | null
  ) => void
  /**
   * Called when several nodes move together (multi-selection, subgraph, arrow nudge): ids plus the
   * shared SVG-space delta, committed as ONE undoable step. In Auto layout the host first switches
   * to Manual seeded with the rendered positions.
   */
  onCommitNodesMove?: (nodeIds: readonly string[], delta: { dx: number; dy: number }) => void
  /**
   * Manual mode: lays out every node of a candidate diagram text with the current auto engine.
   * A direction change uses it so the new direction re-arranges the nodes (one undo step).
   */
  layoutForText?: (text: string) => Promise<PositionMap>
  /** Called after `deleteNode` succeeds so sidecar removes deleted node IDs. */
  onNodesDeleted?: (nodeIds: readonly string[]) => void
  /** Called when user triggers "Show in code" from toolbar or Mod+Enter. */
  onRevealInCode?: (ranges: { from: number; to: number }[]) => void
  /** Leading controls rendered first inside the top-left mode bar (e.g. LayoutPicker). */
  leadingControls?: React.ReactNode
  /** Captures rendered node centers so Auto→Manual quick-add can seed Manual positions. */
  seedManualPositions?: () => PositionMap | null
  /** Notifies host when a non-flow quick-add switches Auto layout into Manual layout. */
  onAutoSwitchToManual?: (before: PositionMap, after: PositionMap) => void
  /** Optional CodeMirror effects bundled into the same transaction as each op's patches. */
  opEffects?: (info: {
    opName: string
    deletedNodeIds: string[]
    renamedNodeIds: Record<string, string>
  }) => readonly StateEffect<unknown>[]
}

interface ResizeDragState {
  nodeId: string
  handle: ResizeHandle
  startClientX: number
  startClientY: number
  invMatrix: { a: number; b: number; c: number; d: number }
  start: ResizeBox
  minW: number
  minH: number
  /** Circles resize uniformly. */
  lockAspect: boolean
  nodeEl: Element
  origTransform: string
  /** Wraps the non-label children so the live preview can scale them. */
  wrap: SVGGElement
  moved: boolean
  fromCenter: boolean
  /** Screen box of the node before the drag (anchor reference). */
  startBox: Box
  current: ResizeBox
  edges: Array<{
    fromId: string
    toId: string
    otherId: string
    pathEl: Element
    origPathD: string
    origPathTransform: string
    markers: EdgeMarker[]
    labelEl: Element | null
    origLabelTransform: string
    other: { x: number; y: number; hw: number; hh: number }
  }>
}

interface DragMoveState {
  /** Anchor node: its position drives snapping for the whole group. */
  nodeId: string
  startClientX: number
  startClientY: number
  startSvgPos: { x: number; y: number }
  targetSvgPos: { x: number; y: number }
  /** Snapped group translation in root-SVG space. */
  delta: { dx: number; dy: number }
  moved: boolean
  /** Lone node drag: commits through `onCommitNodeDrag`. */
  single: boolean
  moveIds: string[]
  movedIds: Set<string>
  moveEls: Array<{ el: Element; orig: string }>
  /** Subgraph boxes translated live together with their members. */
  clusterEls: Array<{ el: Element; orig: string }>
  /** Selection applied on commit when the dragged item was not selected yet. */
  selectAfter: CanvasSelection | null
  invMatrix: { a: number; b: number; c: number; d: number }
  svgNodeSizes: Map<string, { hw: number; hh: number }>
  svgNodeCenters: Map<string, { x: number; y: number }>
  incidentEdges: Array<{
    fromId: string
    toId: string
    pathEl: Element
    origPathD: string
    origPathTransform: string
    markers: EdgeMarker[]
    labelEl: Element | null
    origLabelTransform: string
  }>
}

interface EdgeMarker {
  el: Element
  originalTransform: string
  endpoint: 'start' | 'end'
  x: number
  y: number
  angle: number
}

function edgeMarkers(path: Element): EdgeMarker[] {
  const geometry = path as Partial<SVGGeometryElement>
  if (
    typeof geometry.getTotalLength !== 'function' ||
    typeof geometry.getPointAtLength !== 'function'
  ) {
    return []
  }
  try {
    const length = geometry.getTotalLength()
    const start = geometry.getPointAtLength(0)
    const end = geometry.getPointAtLength(length)
    const startNext = geometry.getPointAtLength(Math.min(1, length))
    const endPrev = geometry.getPointAtLength(Math.max(0, length - 1))
    const ends = {
      start: {
        x: start.x,
        y: start.y,
        angle: Math.atan2(startNext.y - start.y, startNext.x - start.x)
      },
      end: { x: end.x, y: end.y, angle: Math.atan2(end.y - endPrev.y, end.x - endPrev.x) }
    }
    return Array.from(path.parentElement?.querySelectorAll(':scope > path.marker') ?? []).map(
      (el) => {
        const box = (el as SVGGraphicsElement).getBBox()
        const cx = box.x + box.width / 2
        const cy = box.y + box.height / 2
        const endpoint =
          Math.hypot(cx - start.x, cy - start.y) < Math.hypot(cx - end.x, cy - end.y)
            ? 'start'
            : 'end'
        const point = ends[endpoint]
        return {
          el,
          originalTransform: el.getAttribute('transform') ?? '',
          endpoint,
          x: point.x,
          y: point.y,
          angle: point.angle
        }
      }
    )
  } catch {
    return []
  }
}

function moveEdgeMarkers(
  markers: EdgeMarker[],
  from: { x: number; y: number },
  to: { x: number; y: number }
): void {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  for (const marker of markers) {
    const point = marker.endpoint === 'start' ? from : to
    const degrees = ((angle - marker.angle) * 180) / Math.PI
    marker.el.setAttribute(
      'transform',
      `translate(${point.x} ${point.y}) rotate(${degrees}) translate(${-marker.x} ${-marker.y}) ${marker.originalTransform}`.trim()
    )
  }
}

function restoreEdgeMarkers(markers: EdgeMarker[]): void {
  for (const marker of markers) {
    if (marker.originalTransform) marker.el.setAttribute('transform', marker.originalTransform)
    else marker.el.removeAttribute('transform')
  }
}

type HandleSide = QuickAddSide
type SubmenuKind = NodeMenuKind | EdgeMenuKind
interface EdgeGeom {
  points: Array<{ x: number; y: number }>
  fallbackBox: Box
  labelBox: Box | null
  midpoint: { x: number; y: number }
}

type BaseLineHeight = { kind: 'px'; valueSvg: number } | { kind: 'raw'; value: string }

interface InlineGeometry {
  left: number
  top: number
  width: number
  height: number
  maxWidth: number
  fontSizePx: number
  lineHeight: string
  padding: string
  borderRadius: number
}

interface InlineEditState {
  kind: 'node' | 'edge' | 'cluster'
  nodeId?: string
  edgeIndex?: number
  fillBg: string
  fontFamily: string
  baseFontSizeSvg: number
  fontWeight: string
  baseLineHeight: BaseLineHeight
  color: string
  initialHtml: string
  initialSerialized: string
  isMarkdown: boolean
  overflowing: boolean
  initialAnchorFallbackLocalBox: Box
  initialAnchorLabelLocalBox: Box | null
}

function safePanzoomScale(scale: number): number {
  return scale > 0 && Number.isFinite(scale) ? scale : 1
}

function getContainerDimensions(containerEl: HTMLElement | null): {
  width: number
  height: number
} {
  if (!containerEl) return { width: 800, height: 600 }
  const cRect = containerEl.getBoundingClientRect()
  return {
    width: cRect.width > 0 ? cRect.width : containerEl.clientWidth || 800,
    height: cRect.height > 0 ? cRect.height : containerEl.clientHeight || 600
  }
}

function computeInlineGeometry(opts: {
  kind: InlineEditState['kind']
  fallbackBox: Box
  labelBox: Box | null
  scale: number
  baseFontSizeSvg: number
  baseLineHeight: BaseLineHeight
  overflowing: boolean
}): InlineGeometry {
  const { kind, fallbackBox, labelBox, scale, baseFontSizeSvg, baseLineHeight, overflowing } = opts
  const isNode = kind === 'node'
  const hasPill = kind === 'edge' || overflowing
  const hasLabelBox = labelBox !== null && labelBox.width > 2 && labelBox.height > 2

  const width = isNode
    ? Math.max(
        hasLabelBox ? labelBox.width : 0,
        Math.max(48 * scale, fallbackBox.width - 14 * scale)
      )
    : Math.max(hasLabelBox ? labelBox.width : 64 * scale, 64 * scale)
  const height = isNode
    ? Math.max(hasLabelBox ? labelBox.height : 0, Math.max(22 * scale, fallbackBox.height * 0.65))
    : Math.max(hasLabelBox ? labelBox.height : 22 * scale, 22 * scale)

  const cx = isNode ? fallbackBox.cx : hasLabelBox ? labelBox.cx : fallbackBox.cx
  const cy = isNode ? fallbackBox.cy : hasLabelBox ? labelBox.cy : fallbackBox.cy

  return {
    left: cx - width / 2,
    top: cy - height / 2,
    width,
    height,
    maxWidth: Math.max(width * 2, fallbackBox.width * 2),
    fontSizePx: baseFontSizeSvg * scale,
    lineHeight:
      baseLineHeight.kind === 'px' ? `${baseLineHeight.valueSvg * scale}px` : baseLineHeight.value,
    padding: hasPill ? `${2 * scale}px ${6 * scale}px` : '0px',
    borderRadius: hasPill ? 6 * scale : 0
  }
}

function resolveLiveInlineBoxes(
  kind: InlineEditState['kind'],
  nodeId: string | undefined,
  edgeIndex: number | undefined,
  located: LocateResult | null,
  containerEl: HTMLElement | null,
  scale: number
):
  | { found: true; fallbackBox: Box; labelBox: Box | null; rootOrLabelEl: Element | null }
  | { found: false } {
  if (!located || !containerEl) return { found: false }

  if (kind === 'node' && nodeId) {
    const nodeEl = located.nodes.get(nodeId) ?? null
    if (!nodeEl) return { found: false }
    const fallbackBox = bbox(nodeEl, containerEl)
    const labelEl = nodeEl.querySelector('.label, foreignObject, text') ?? null
    const rawLabelBox = labelEl ? bbox(labelEl, containerEl) : null
    const labelBox =
      rawLabelBox && rawLabelBox.width > 2 && rawLabelBox.height > 2 ? rawLabelBox : null
    return { found: true, fallbackBox, labelBox, rootOrLabelEl: nodeEl }
  }

  if (kind === 'edge' && edgeIndex !== undefined) {
    const edgeLabelEl = located.edgeLabelsByIndex.get(edgeIndex) ?? null
    const edgePathEl = located.edgesByIndex.get(edgeIndex) ?? null
    if (!edgeLabelEl && !edgePathEl) return { found: false }
    const rawLabelBox = edgeLabelEl ? bbox(edgeLabelEl, containerEl) : null
    const labelBox =
      rawLabelBox && rawLabelBox.width > 2 && rawLabelBox.height > 2 ? rawLabelBox : null
    const fallbackBox: Box =
      labelBox ??
      (() => {
        const mid = edgePathEl ? edgeMidpoint(edgePathEl, containerEl) : { x: 0, y: 0 }
        return {
          x: mid.x - 40 * scale,
          y: mid.y - 12 * scale,
          width: 80 * scale,
          height: 24 * scale,
          cx: mid.x,
          cy: mid.y
        }
      })()
    return { found: true, fallbackBox, labelBox, rootOrLabelEl: edgeLabelEl }
  }

  if (kind === 'cluster' && nodeId) {
    const clusterEl = located.clusters.get(nodeId) ?? null
    if (!clusterEl) return { found: false }
    const cBox = bbox(clusterEl, containerEl)
    const fallbackBox: Box = {
      x: cBox.x,
      y: cBox.y + 4 * scale,
      width: cBox.width,
      height: 28 * scale,
      cx: cBox.cx,
      cy: cBox.y + 18 * scale
    }
    const clusterLabelEl = clusterEl.querySelector('.cluster-label, .label') ?? null
    const rawLabelBox = clusterLabelEl ? bbox(clusterLabelEl, containerEl) : null
    const labelBox =
      rawLabelBox && rawLabelBox.width > 2 && rawLabelBox.height > 2 ? rawLabelBox : null
    return { found: true, fallbackBox, labelBox, rootOrLabelEl: clusterLabelEl }
  }

  return { found: false }
}

interface DragConnectState {
  fromId: string
  startX: number
  startY: number
  currentX: number
  currentY: number
  targetId: string | null
}

interface AnchorSnapshot {
  nodeId: string
  beforeCenter: { cx: number; cy: number }
  /** Which point of the node's box `beforeCenter` is (0..1 each); default = the centre. */
  frac?: { fx: number; fy: number }
  prevLocated: LocateResult | null
}

function clamp(val: number, min: number, max: number): number {
  if (max < min) return min
  return Math.max(min, Math.min(max, val))
}

function unionBoxes(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const b of boxes) {
    minX = Math.min(minX, b.x)
    minY = Math.min(minY, b.y)
    maxX = Math.max(maxX, b.x + b.width)
    maxY = Math.max(maxY, b.y + b.height)
  }
  const width = Math.max(0, maxX - minX)
  const height = Math.max(0, maxY - minY)
  return {
    x: minX,
    y: minY,
    width,
    height,
    cx: minX + width / 2,
    cy: minY + height / 2
  }
}

function pointsToSvgPath(points: readonly { x: number; y: number }[], fallback: Box): string {
  if (points.length >= 2) {
    let d = `M ${points[0].x} ${points[0].y}`
    for (let i = 1; i < points.length; i++) {
      d += ` L ${points[i].x} ${points[i].y}`
    }
    return d
  }
  const x1 = fallback.x
  const x2 = fallback.x + Math.max(fallback.width, 16)
  return `M ${x1} ${fallback.cy} L ${x2} ${fallback.cy}`
}

const CIRCLE_SHAPES = new Set([
  'circle',
  'circ',
  'dbl-circ',
  'sm-circ',
  'fr-circ',
  'f-circ',
  'cross-circ'
])
const MIN_NODE_W = 48
const MIN_NODE_H = 28

function svgOffset(svg: SVGSVGElement | null): { x: number; y: number } {
  return {
    x: Number(svg?.getAttribute('data-studio-offset-x') ?? 0),
    y: Number(svg?.getAttribute('data-studio-offset-y') ?? 0)
  }
}

function moveEdgeLabel(label: Element, x: number, y: number, originalTransform: string): void {
  const graphics = label as Partial<SVGGraphicsElement>
  if (typeof graphics.getBBox === 'function') {
    try {
      const box = graphics.getBBox()
      label.setAttribute(
        'transform',
        `translate(${x - box.x - box.width / 2}, ${y - box.y - box.height / 2}) ${originalTransform}`.trim()
      )
      return
    } catch {
      // Headless SVG implementations may not provide geometry.
    }
  }
  label.setAttribute('transform', `translate(${x}, ${y})`)
}

/**
 * Smallest size (root-SVG units) the label still fits: its current text box plus padding (diamonds
 * need room for the corners), never below a floor. The renderer clamps again, so this only bounds
 * the live preview.
 */
function minNodeSize(nodeEl: Element, shape: string): { w: number; h: number } {
  let labelW = 0
  let labelH = 0
  const label = nodeEl.querySelector('.label, text') as Partial<SVGGraphicsElement> | null
  if (label && typeof label.getBBox === 'function') {
    try {
      const bb = label.getBBox()
      labelW = bb.width
      labelH = bb.height
    } catch {
      // getBBox is unavailable in headless environments; use the floors.
    }
  }
  const text = label?.textContent?.trim() ?? ''
  const longest = text.split(/\s+/).reduce((m, w) => Math.max(m, w.length), 0)
  // One line: the widest word's share of the text box; wrapped: the floor.
  const wordW = labelH > 0 && labelH < 28 && text.length > 0 ? (labelW * longest) / text.length : 0
  const factor = shape === 'diam' ? 1.6 : CIRCLE_SHAPES.has(shape) ? 1.3 : 1
  const w = Math.max(MIN_NODE_W, (wordW + 16) * factor)
  const h = Math.max(MIN_NODE_H, labelH > 0 && labelH < 28 ? (labelH + 12) * factor : 0)
  return CIRCLE_SHAPES.has(shape) ? { w: Math.max(w, h), h: Math.max(w, h) } : { w, h }
}

const RESIZE_EDGE_ZONE = 8
const RESIZE_CORNERS: readonly ResizeHandle[] = ['tl', 'tr', 'bl', 'br']
const RESIZE_EDGES: readonly ResizeHandle[] = ['t', 'r', 'b', 'l']

/** Minimum clear space between a new node and existing ones (SVG units). */
const COLLISION_MARGIN = 16

/** Side that follows the diagram flow; its quick-add keeps the "Add node after" label. */
function flowSide(direction: string | undefined): HandleSide {
  switch (direction) {
    case 'LR':
      return 'right'
    case 'RL':
      return 'left'
    case 'BT':
      return 'top'
    default:
      return 'bottom'
  }
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  const htmlEl = target as HTMLElement
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    Boolean(htmlEl.isContentEditable) ||
    Boolean(target.closest('.cm-editor'))
  )
}

function parseStyleProps(styles: string | undefined): StyleProps {
  const result: StyleProps = {}
  for (const declaration of (styles ?? '').split(/[,;]+/)) {
    const colon = declaration.indexOf(':')
    if (colon < 1) continue
    const key = declaration.slice(0, colon).trim() as keyof StyleProps
    const value = declaration.slice(colon + 1).trim()
    if (
      value &&
      (key === 'fill' ||
        key === 'stroke' ||
        key === 'color' ||
        key === 'stroke-width' ||
        key === 'stroke-dasharray')
    ) {
      result[key] = value
    }
  }
  return result
}

export function Overlay({
  text,
  model: modelProp,
  svgRoot,
  containerEl,
  located,
  panzoomTransform,
  onPanBy,
  ops,
  editorView,
  onApplyPatches,
  beforeDb,
  verify,
  selection: selectionProp,
  onSelectionChange,
  editMode: editModeProp,
  onEditModeChange,
  readOnlyReason = null,
  spacePanning = false,
  showModeToggle = true,
  onOpError,
  layoutMode = 'auto',
  manualPositions,
  onCommitNodeDrag,
  onCommitNodeResize,
  onCommitNodesMove,
  onNodesDeleted,
  layoutForText,
  onRevealInCode,
  leadingControls,
  seedManualPositions,
  onAutoSwitchToManual,
  opEffects
}: OverlayProps): React.JSX.Element {
  const [internalEditMode, setInternalEditMode] = useState(false)
  const [internalSelection, setInternalSelection] = useState<CanvasSelection>(EMPTY_SELECTION)
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null)
  const [hoveredEdgeIdx, setHoveredEdgeIdx] = useState<number | null>(null)
  const [quickAddNearSide, setQuickAddNearSide] = useState<HandleSide | null>(null)
  const [quickAddPointerSide, setQuickAddPointerSide] = useState<HandleSide | null>(null)
  const [quickAddFocusSide, setQuickAddFocusSide] = useState<HandleSide | null>(null)
  const [openMenu, setOpenMenu] = useState<SubmenuKind>(null)
  const [inlineEdit, setInlineEdit] = useState<InlineEditState | null>(null)
  const [dragConnect, setDragConnect] = useState<DragConnectState | null>(null)
  const [connectFromId, setConnectFromId] = useState<string | null>(null)
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null)
  const [resizingId, setResizingId] = useState<string | null>(null)
  const [opError, setOpError] = useState<string | null>(null)
  const [resizeTick, setResizeTick] = useState(0)
  const [prevBeforeDb, setPrevBeforeDb] = useState(beforeDb)
  const [dbText, setDbText] = useState(text)
  if (beforeDb !== prevBeforeDb) {
    setPrevBeforeDb(beforeDb)
    setDbText(text)
  }
  const freshBeforeDb = beforeDb && dbText === text ? beforeDb : undefined

  const inlineEditorRef = useRef<HTMLDivElement>(null)
  const inlineContentRef = useRef<HTMLDivElement>(null)
  const inlineAnchorRef = useRef<{
    key: string
    fallbackLocalBox: Box
    labelLocalBox: Box | null
  } | null>(null)
  const inlineGeomRef = useRef<InlineGeometry | null>(null)
  const inlineCancelledRef = useRef(false)
  const pendingAutoEditRef = useRef(false)
  const anchorRef = useRef<AnchorSnapshot | null>(null)
  const busyOpRef = useRef(false)
  const overlayRef = useRef<HTMLDivElement>(null)
  const suppressNextClickRef = useRef(false)
  const suppressQuickAddClickRef = useRef(false)
  const quickAddDragCleanupRef = useRef<(() => void) | null>(null)
  const dragMoveRef = useRef<DragMoveState | null>(null)
  const resizeDragRef = useRef<ResizeDragState | null>(null)
  const [marquee, setMarquee] = useState<RectLike | null>(null)
  const [marqueeActive, setMarqueeActive] = useState(false)
  const marqueeRef = useRef<{
    startX: number
    startY: number
    additive: boolean
    base: CanvasSelection
    active: boolean
    key: string
  } | null>(null)
  const editMode = readOnlyReason ? false : (editModeProp ?? internalEditMode)
  const rawSelection = selectionProp ?? internalSelection
  const selection = useMemo(() => normalizeSelection(rawSelection), [rawSelection])

  const model = useMemo(() => {
    if (modelProp) return modelProp
    return buildModel(splitStatements(text))
  }, [modelProp, text])

  const clearQuickAddState = useCallback(() => {
    setQuickAddNearSide(null)
    setQuickAddPointerSide(null)
    setQuickAddFocusSide(null)
  }, [])

  useEffect(() => {
    return () => {
      quickAddDragCleanupRef.current?.()
    }
  }, [])

  const setEditMode = useCallback(
    (next: boolean) => {
      if (readOnlyReason && next) return
      if (editModeProp === undefined) {
        setInternalEditMode(next)
      }
      onEditModeChange?.(next)
      if (!next) {
        quickAddDragCleanupRef.current?.()
        setOpenMenu(null)
        setInlineEdit(null)
        setDragConnect(null)
        setConnectFromId(null)
        clearQuickAddState()
      }
    },
    [clearQuickAddState, editModeProp, onEditModeChange, readOnlyReason]
  )

  const updateSelection = useCallback(
    (next: CanvasSelection) => {
      const normalized = normalizeSelection(next)
      if (selectionProp === undefined) {
        setInternalSelection(normalized)
      }
      if (!selectionsEqual(selection, normalized)) {
        onSelectionChange?.(normalized)
      }
      setOpenMenu(null)
      setConnectFromId(null)
    },
    [onSelectionChange, selection, selectionProp]
  )

  // Observe container resize and stage CSS transform transitions so overlay boxes stay aligned
  useEffect(() => {
    if (!containerEl) return
    const onTransitionEnd = (e: TransitionEvent): void => {
      if (e.propertyName === 'transform') {
        setResizeTick((t) => t + 1)
      }
    }
    containerEl.addEventListener('transitionend', onTransitionEnd)
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        setResizeTick((t) => t + 1)
      })
      ro.observe(containerEl)
    }
    return () => {
      containerEl.removeEventListener('transitionend', onTransitionEnd)
      ro?.disconnect()
    }
  }, [containerEl])

  // Compute node and edge geometries in container coordinates
  const { nodeBoxes, edgeGeoms, clusterBoxes, containerSize } = useMemo(() => {
    // Include resizeTick and panzoomTransform as reactive measurement triggers
    void resizeTick
    void panzoomTransform
    void svgRoot

    const nextNodes = new Map<string, Box>()
    const nextEdges = new Map<number, EdgeGeom>()
    const nextClusters = new Map<string, Box>()

    if (!editMode || !located || !containerEl) {
      return {
        nodeBoxes: nextNodes,
        edgeGeoms: nextEdges,
        clusterBoxes: nextClusters,
        containerSize: { width: 800, height: 600 }
      }
    }

    const cRect = containerEl.getBoundingClientRect()
    const cWidth = cRect.width > 0 ? cRect.width : containerEl.clientWidth || 800
    const cHeight = cRect.height > 0 ? cRect.height : containerEl.clientHeight || 600

    for (const [nodeId, el] of located.nodes.entries()) {
      nextNodes.set(nodeId, bbox(el, containerEl))
    }

    for (const [edgeIndex, pathEl] of located.edgesByIndex.entries()) {
      const fallbackBox = bbox(pathEl, containerEl)
      const points = sampleEdgePathPoints(pathEl, containerEl, 16)
      const labelEl = located.edgeLabelsByIndex.get(edgeIndex)
      const rawLabelBox = labelEl ? bbox(labelEl, containerEl) : null
      const labelBox =
        rawLabelBox && (rawLabelBox.width > 0 || rawLabelBox.height > 0) ? rawLabelBox : null
      const midpoint = labelBox
        ? { x: labelBox.cx, y: labelBox.cy }
        : edgeMidpoint(pathEl, containerEl)

      nextEdges.set(edgeIndex, { points, fallbackBox, labelBox, midpoint })
    }

    for (const [clusterId, el] of located.clusters.entries()) {
      nextClusters.set(clusterId, bbox(el, containerEl))
    }

    return {
      nodeBoxes: nextNodes,
      edgeGeoms: nextEdges,
      clusterBoxes: nextClusters,
      containerSize: { width: cWidth, height: cHeight }
    }
  }, [containerEl, editMode, located, panzoomTransform, resizeTick, svgRoot])

  // Viewport anchoring after op re-render lands
  useLayoutEffect(() => {
    const anchor = anchorRef.current
    if (!anchor || !located || !containerEl) return
    if (located === anchor.prevLocated) return

    anchorRef.current = null
    const scale =
      panzoomTransform.scale > 0 && Number.isFinite(panzoomTransform.scale)
        ? panzoomTransform.scale
        : 1
    let dx = 0
    let dy = 0

    const el = located.nodes.get(anchor.nodeId)
    if (el) {
      const afterBox = bbox(el, containerEl)
      const f = anchor.frac ?? { fx: 0.5, fy: 0.5 }
      const delta = computeAnchorPanDelta(
        anchor.beforeCenter,
        { cx: afterBox.x + f.fx * afterBox.width, cy: afterBox.y + f.fy * afterBox.height },
        scale
      )
      dx = delta.dx
      dy = delta.dy
    }

    // Keep the resulting selected node(s) inside the viewport after anchoring
    const selBoxes = selection.nodes
      .map((id) => located.nodes.get(id))
      .filter((n): n is Element => Boolean(n))
      .map((n) => bbox(n, containerEl))
    const selUnion = unionBoxes(selBoxes)
    if (selUnion) {
      const cRect = containerEl.getBoundingClientRect()
      const vw = cRect.width > 0 ? cRect.width : containerEl.clientWidth || 800
      const vh = cRect.height > 0 ? cRect.height : containerEl.clientHeight || 600
      const margin = 24
      const topMargin = 56

      const projLeft = selUnion.x + dx * scale
      const projRight = selUnion.x + selUnion.width + dx * scale
      const projTop = selUnion.y + dy * scale
      const projBottom = selUnion.y + selUnion.height + dy * scale

      if (projRight > vw - margin) {
        const shiftX = vw - margin - projRight
        const clampedShift =
          selUnion.width <= vw - margin * 2 ? shiftX : Math.max(margin - projLeft, shiftX)
        dx += clampedShift / scale
      } else if (projLeft < margin) {
        dx += (margin - projLeft) / scale
      }

      if (projBottom > vh - margin) {
        const shiftY = vh - margin - projBottom
        const clampedShift =
          selUnion.height <= vh - topMargin - margin
            ? shiftY
            : Math.max(topMargin - projTop, shiftY)
        dy += clampedShift / scale
      } else if (projTop < topMargin) {
        dy += (topMargin - projTop) / scale
      }
    }

    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      onPanBy?.(dx, dy)
    }
  }, [containerEl, located, onPanBy, panzoomTransform.scale, selection.nodes])

  // Execute an op through the db gate and dispatch as one CodeMirror transaction
  const executeOp = useCallback(
    async <TArgs,>(
      opFn: OpFn<TArgs>,
      args: TArgs,
      options?: {
        anchorNodeId?: string
        nextSelectionFallback?: CanvasSelection
        opName?: string
        deletedNodeIds?: string[]
        renamedNodeIds?: Record<string, string>
        /** Extra CodeMirror effects bundled into the op's transaction (one undo step). */
        extraEffects?: (
          selection: CanvasSelectionTarget | undefined
        ) => readonly StateEffect<unknown>[]
        /** Additional CodeMirror annotations merged into the dispatched transaction. */
        annotations?: readonly Annotation<unknown>[]
        /** Called right before dispatching patches, once `runOp` has succeeded. */
        beforeDispatch?: (selection: CanvasSelectionTarget | undefined) => void
      }
    ): Promise<boolean> => {
      if (readOnlyReason || busyOpRef.current) {
        if (busyOpRef.current) {
          const msg = 'Canvas operation in progress, try again'
          setOpError(msg)
          onOpError?.(msg)
        }
        return false
      }
      busyOpRef.current = true
      setOpError(null)

      if (options?.anchorNodeId && located && containerEl) {
        const anchorEl = located.nodes.get(options.anchorNodeId)
        if (anchorEl) {
          const box = bbox(anchorEl, containerEl)
          anchorRef.current = {
            nodeId: options.anchorNodeId,
            beforeCenter: { cx: box.cx, cy: box.cy },
            prevLocated: located
          }
        }
      }

      try {
        const snapshotText = editorView ? editorView.state.doc.toString() : text
        const outcome = await runOp(snapshotText, opFn, args, {
          beforeDb: snapshotText === text ? freshBeforeDb : undefined,
          verify
        })
        if (!outcome.ok) {
          anchorRef.current = null
          setOpError(outcome.error)
          onOpError?.(outcome.error)
          return false
        }

        const baseEffects = opEffects?.({
          opName: options?.opName ?? 'op',
          deletedNodeIds: options?.deletedNodeIds ?? [],
          renamedNodeIds: options?.renamedNodeIds ?? {}
        })
        const extra = options?.extraEffects?.(outcome.selection)
        const effects = extra?.length ? [...(baseEffects ?? []), ...extra] : baseEffects

        if (editorView) {
          if (editorView.state.doc.toString() !== snapshotText) {
            anchorRef.current = null
            const msg = 'Document changed, try again'
            setOpError(msg)
            onOpError?.(msg)
            return false
          }
          options?.beforeDispatch?.(outcome.selection)
          const dispatched = dispatchPatches(editorView, outcome.patches, {
            expectedDoc: snapshotText,
            effects,
            annotations: options?.annotations
          })
          if (!dispatched && (outcome.patches.length > 0 || (effects && effects.length > 0))) {
            anchorRef.current = null
            const msg = 'Document changed, try again'
            setOpError(msg)
            onOpError?.(msg)
            return false
          }
        } else if (onApplyPatches) {
          options?.beforeDispatch?.(outcome.selection)
          onApplyPatches(outcome.patches, outcome.nextText)
        }

        if (outcome.selection) {
          updateSelection({
            nodes: outcome.selection.nodes ?? [],
            edges: outcome.selection.edges ?? []
          })
        } else if (options?.nextSelectionFallback) {
          updateSelection(options.nextSelectionFallback)
        }

        return true
      } finally {
        busyOpRef.current = false
      }
    },
    [
      containerEl,
      editorView,
      freshBeforeDb,
      located,
      onApplyPatches,
      onOpError,
      opEffects,
      readOnlyReason,
      text,
      updateSelection,
      verify
    ]
  )

  const executeOpForNodes = useCallback(
    async <TArgs,>(
      opFn: OpFn<TArgs>,
      nodeIds: readonly string[],
      makeArgs: (id: string) => TArgs,
      opName = 'nodeOp'
    ): Promise<boolean> => {
      if (readOnlyReason || busyOpRef.current || nodeIds.length === 0) return false
      busyOpRef.current = true
      setOpError(null)
      try {
        let currentText = editorView ? editorView.state.doc.toString() : text
        for (const id of nodeIds) {
          const outcome = await runOp(currentText, opFn, makeArgs(id), { verify })
          if (!outcome.ok) {
            setOpError(outcome.error)
            onOpError?.(outcome.error)
            return false
          }
          const effects = opEffects?.({ opName, deletedNodeIds: [], renamedNodeIds: {} })
          if (editorView) {
            const dispatched = dispatchPatches(editorView, outcome.patches, {
              expectedDoc: currentText,
              effects
            })
            if (!dispatched && (outcome.patches.length > 0 || (effects && effects.length > 0))) {
              const msg = 'Document changed, try again'
              setOpError(msg)
              onOpError?.(msg)
              return false
            }
            currentText = editorView.state.doc.toString()
          } else if (onApplyPatches) {
            onApplyPatches(outcome.patches, outcome.nextText)
            currentText = outcome.nextText
          }
        }
        return true
      } finally {
        busyOpRef.current = false
      }
    },
    [editorView, onApplyPatches, onOpError, opEffects, readOnlyReason, text, verify]
  )

  const executeOpForEdges = useCallback(
    async <TArgs,>(
      opFn: OpFn<TArgs>,
      edgeIndices: readonly number[],
      makeArgs: (index: number) => TArgs,
      opName = 'edgeOp'
    ): Promise<boolean> => {
      if (readOnlyReason || busyOpRef.current || edgeIndices.length === 0) return false
      busyOpRef.current = true
      setOpError(null)
      try {
        let currentText = editorView ? editorView.state.doc.toString() : text
        for (const index of edgeIndices) {
          const outcome = await runOp(currentText, opFn, makeArgs(index), { verify })
          if (!outcome.ok) {
            setOpError(outcome.error)
            onOpError?.(outcome.error)
            return false
          }
          const effects = opEffects?.({ opName, deletedNodeIds: [], renamedNodeIds: {} })
          if (editorView) {
            const dispatched = dispatchPatches(editorView, outcome.patches, {
              expectedDoc: currentText,
              effects
            })
            if (!dispatched && (outcome.patches.length > 0 || (effects && effects.length > 0))) {
              const msg = 'Document changed, try again'
              setOpError(msg)
              onOpError?.(msg)
              return false
            }
            currentText = editorView.state.doc.toString()
          } else if (onApplyPatches) {
            onApplyPatches(outcome.patches, outcome.nextText)
            currentText = outcome.nextText
          }
        }
        return true
      } finally {
        busyOpRef.current = false
      }
    },
    [editorView, onApplyPatches, onOpError, opEffects, readOnlyReason, text, verify]
  )

  const revealSelectionInCode = useCallback(() => {
    if (!onRevealInCode) return
    const sourceText = editorView ? editorView.state.doc.toString() : text
    const statements = splitStatements(sourceText)
    const ranges = selectionToRanges(model, selection, { statements })
    onRevealInCode(ranges.map((r) => ({ from: r.from, to: r.to })))
  }, [editorView, model, onRevealInCode, selection, text])

  const deleteSelected = useCallback(async () => {
    if (selection.nodes.length > 0) {
      const deletedIds = [...selection.nodes]
      const ok = await executeOp(
        ops.deleteNode,
        { ids: deletedIds },
        {
          nextSelectionFallback: EMPTY_SELECTION,
          opName: 'deleteNode',
          deletedNodeIds: deletedIds
        }
      )
      if (ok && !opEffects) {
        onNodesDeleted?.(deletedIds)
      }
      return
    }
    if (selection.edges.length > 0) {
      // Delete highest index first when multiple edges are selected so indices don't shift
      const descending = [...selection.edges].sort((a, b) => b - a)
      if (descending.length === 1) {
        await executeOp(
          ops.deleteEdge,
          { index: descending[0] },
          { nextSelectionFallback: EMPTY_SELECTION, opName: 'deleteEdge' }
        )
        return
      }
      // Multiple edges: compose sequential patches in descending order via runOp
      const initialText = editorView ? editorView.state.doc.toString() : text
      let currentText = initialText
      const combinedOutcomes: Patch[] = []
      for (const idx of descending) {
        const res = await runOp(currentText, ops.deleteEdge, { index: idx }, { verify })
        if (!res.ok) {
          setOpError(res.error)
          onOpError?.(res.error)
          return
        }
        currentText = res.nextText
        combinedOutcomes.push(...res.patches)
      }
      const effects = opEffects?.({
        opName: 'deleteEdge',
        deletedNodeIds: [],
        renamedNodeIds: {}
      })
      if (editorView) {
        const dispatched = viewReplaceDoc(editorView, initialText, currentText, effects)
        if (!dispatched) {
          const msg = 'Document changed, try again'
          setOpError(msg)
          onOpError?.(msg)
          return
        }
      } else if (onApplyPatches) {
        onApplyPatches(combinedOutcomes, currentText)
      }
      updateSelection(EMPTY_SELECTION)
    }
  }, [
    editorView,
    executeOp,
    onApplyPatches,
    onNodesDeleted,
    onOpError,
    opEffects,
    ops.deleteEdge,
    ops.deleteNode,
    selection.edges,
    selection.nodes,
    text,
    updateSelection,
    verify
  ])

  const readLabelMetrics = useCallback(
    (
      kind: InlineEditState['kind'],
      rootOrLabelEl: Element | null,
      fallbackBox: Box
    ): Omit<
      InlineEditState,
      | 'kind'
      | 'nodeId'
      | 'edgeIndex'
      | 'initialHtml'
      | 'initialSerialized'
      | 'isMarkdown'
      | 'overflowing'
    > => {
      const isNode = kind === 'node'
      const scale = safePanzoomScale(panzoomTransform.scale)
      const labelEl = isNode
        ? (rootOrLabelEl?.querySelector('.label, foreignObject, text') ?? null)
        : rootOrLabelEl
      const textEl =
        labelEl?.querySelector('.nodeLabel, .edgeLabel') ??
        labelEl?.querySelector('span, p, div, tspan, text') ??
        labelEl ??
        rootOrLabelEl
      const shapeEl = isNode
        ? (rootOrLabelEl?.querySelector('rect, polygon, path, circle, ellipse') ?? null)
        : null

      const rawLabelBox = labelEl && containerEl ? bbox(labelEl, containerEl) : null
      const labelBox =
        rawLabelBox && rawLabelBox.width > 2 && rawLabelBox.height > 2 ? rawLabelBox : null

      let fontFamily = 'var(--font-ui)'
      let fontSizePxAtOpen = 14 * scale
      let fontWeight = '400'
      let baseLineHeight: BaseLineHeight = { kind: 'raw', value: '1.35' }
      let color = 'var(--text-primary)'

      if (textEl && typeof window !== 'undefined') {
        const cs = window.getComputedStyle(textEl)
        if (cs.fontFamily) fontFamily = cs.fontFamily
        const rawFs = parseFloat(cs.fontSize)
        if (Number.isFinite(rawFs) && rawFs > 0) fontSizePxAtOpen = rawFs * scale
        if (cs.fontWeight) fontWeight = cs.fontWeight
        const rawLh = parseFloat(cs.lineHeight)
        if (Number.isFinite(rawLh) && rawLh > 0 && cs.lineHeight.endsWith('px')) {
          const lineHeightPxAtOpen = rawLh * scale
          baseLineHeight = { kind: 'px', valueSvg: lineHeightPxAtOpen / scale }
        } else if (cs.lineHeight && cs.lineHeight !== 'normal') {
          baseLineHeight = { kind: 'raw', value: cs.lineHeight }
        }
        const textColor = textEl instanceof SVGElement ? cs.fill : cs.color
        if (textColor && textColor !== 'none' && textColor !== 'rgba(0, 0, 0, 0)') {
          color = textColor
        }
      }

      const baseFontSizeSvg = fontSizePxAtOpen / scale

      let fillBg = kind === 'edge' ? 'var(--bg-canvas, var(--bg-surface))' : 'var(--bg-surface)'
      if (shapeEl && typeof window !== 'undefined') {
        const fill = window.getComputedStyle(shapeEl).fill
        if (fill && fill !== 'none' && fill !== 'rgba(0, 0, 0, 0)' && !fill.startsWith('url(')) {
          fillBg = fill
        }
      }

      const cSize = getContainerDimensions(containerEl)
      const initialAnchorFallbackLocalBox = unprojectBoxFromPanzoom(
        fallbackBox,
        cSize,
        panzoomTransform
      )
      const initialAnchorLabelLocalBox = labelBox
        ? unprojectBoxFromPanzoom(labelBox, cSize, panzoomTransform)
        : null

      return {
        fillBg,
        fontFamily,
        fontWeight,
        baseFontSizeSvg,
        baseLineHeight,
        color,
        initialAnchorFallbackLocalBox,
        initialAnchorLabelLocalBox
      }
    },
    [containerEl, panzoomTransform]
  )

  const normalizeInitialSerialized = (initialHtml: string, isMarkdown: boolean): string => {
    const tmp = document.createElement('div')
    tmp.innerHTML = initialHtml
    return editableHtmlToLabel(tmp, isMarkdown)
  }

  const openNodeInlineEdit = useCallback(
    (nodeId: string) => {
      const box = nodeBoxes.get(nodeId)
      const node = model.nodes.get(nodeId)
      if (!box || !node) return
      inlineCancelledRef.current = false
      setOpenMenu(null)
      const isMarkdown = isMarkdownStringLabel(node.label) || hasUnsupportedHtmlTags(node.label)
      const initialHtml = labelToEditableHtml(node.label, isMarkdown)
      const initialSerialized = normalizeInitialSerialized(initialHtml, isMarkdown)
      const metrics = readLabelMetrics('node', located?.nodes.get(nodeId) ?? null, box)
      setInlineEdit({
        kind: 'node',
        nodeId,
        ...metrics,
        initialHtml,
        initialSerialized,
        isMarkdown,
        overflowing: false
      })
    },
    [located, model.nodes, nodeBoxes, readLabelMetrics]
  )

  const openEdgeInlineEdit = useCallback(
    (edgeIndex: number) => {
      const geom = edgeGeoms.get(edgeIndex)
      const edge = model.edges[edgeIndex]
      if (!geom || !edge) return
      inlineCancelledRef.current = false
      setOpenMenu(null)
      const scale = safePanzoomScale(panzoomTransform.scale)
      const initial = edge.label ?? ''
      const isMarkdown = isMarkdownStringLabel(initial) || hasUnsupportedHtmlTags(initial)
      const initialHtml = labelToEditableHtml(initial, isMarkdown)
      const initialSerialized = normalizeInitialSerialized(initialHtml, isMarkdown)
      const fallback: Box = geom.labelBox ?? {
        x: geom.midpoint.x - 40 * scale,
        y: geom.midpoint.y - 12 * scale,
        width: 80 * scale,
        height: 24 * scale,
        cx: geom.midpoint.x,
        cy: geom.midpoint.y
      }
      const metrics = readLabelMetrics(
        'edge',
        located?.edgeLabelsByIndex.get(edgeIndex) ?? null,
        fallback
      )
      setInlineEdit({
        kind: 'edge',
        edgeIndex,
        ...metrics,
        initialHtml,
        initialSerialized,
        isMarkdown,
        overflowing: false
      })
    },
    [edgeGeoms, located, model.edges, panzoomTransform.scale, readLabelMetrics]
  )

  const openClusterInlineEdit = useCallback(
    (clusterId: string) => {
      const box = clusterBoxes.get(clusterId)
      const subgraph = model.subgraphs.find((s) => s.id === clusterId)
      if (!box || !subgraph) return
      inlineCancelledRef.current = false
      setOpenMenu(null)
      const scale = safePanzoomScale(panzoomTransform.scale)
      const isMarkdown =
        isMarkdownStringLabel(subgraph.title) || hasUnsupportedHtmlTags(subgraph.title)
      const initialHtml = labelToEditableHtml(subgraph.title, isMarkdown)
      const initialSerialized = normalizeInitialSerialized(initialHtml, isMarkdown)
      const clusterEl = located?.clusters.get(clusterId)
      const clusterLabelEl = clusterEl?.querySelector('.cluster-label, .label') ?? null
      const fallback: Box = {
        x: box.x,
        y: box.y + 4 * scale,
        width: box.width,
        height: 28 * scale,
        cx: box.cx,
        cy: box.y + 18 * scale
      }
      const metrics = readLabelMetrics('cluster', clusterLabelEl, fallback)
      setInlineEdit({
        kind: 'cluster',
        nodeId: clusterId,
        ...metrics,
        initialHtml,
        initialSerialized,
        isMarkdown,
        overflowing: false
      })
    },
    [clusterBoxes, located, model.subgraphs, panzoomTransform.scale, readLabelMetrics]
  )

  // Populate contenteditable, focus, and select all when inline edit opens
  const inlineEditKey = inlineEdit
    ? `${inlineEdit.kind}:${inlineEdit.nodeId ?? ''}:${inlineEdit.edgeIndex ?? ''}`
    : null
  useEffect(() => {
    if (!inlineEditKey || !inlineEdit) return
    const el = inlineContentRef.current
    if (!el) return
    el.innerHTML = inlineEdit.initialHtml
    el.focus()
    const sel = window.getSelection()
    if (sel) {
      const range = document.createRange()
      range.selectNodeContents(el)
      sel.removeAllRanges()
      sel.addRange(range)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlineEditKey])

  // Re-derive inline editor geometry and typography on every panzoom transform change or re-render
  const inlineKind = inlineEdit?.kind
  const inlineNodeId = inlineEdit?.nodeId
  const inlineEdgeIndex = inlineEdit?.edgeIndex
  const inlineBaseFontSizeSvg = inlineEdit?.baseFontSizeSvg
  const inlineBaseLineHeight = inlineEdit?.baseLineHeight
  const inlineOverflowing = inlineEdit?.overflowing ?? false
  const inlineInitFallbackBox = inlineEdit?.initialAnchorFallbackLocalBox
  const inlineInitLabelBox = inlineEdit?.initialAnchorLabelLocalBox ?? null

  useLayoutEffect(() => {
    if (
      !inlineEditKey ||
      !inlineKind ||
      inlineBaseFontSizeSvg === undefined ||
      !inlineBaseLineHeight ||
      !inlineInitFallbackBox
    ) {
      inlineAnchorRef.current = null
      inlineGeomRef.current = null
      return
    }

    if (inlineAnchorRef.current?.key !== inlineEditKey) {
      inlineAnchorRef.current = {
        key: inlineEditKey,
        fallbackLocalBox: inlineInitFallbackBox,
        labelLocalBox: inlineInitLabelBox
      }
    }

    const transform: PanzoomTransform = {
      x: panzoomTransform.x,
      y: panzoomTransform.y,
      scale: panzoomTransform.scale
    }
    const scale = safePanzoomScale(transform.scale)
    const cSize = getContainerDimensions(containerEl)
    const resolved = resolveLiveInlineBoxes(
      inlineKind,
      inlineNodeId,
      inlineEdgeIndex,
      located,
      containerEl,
      scale
    )

    const fallbackBox = resolved.found
      ? resolved.fallbackBox
      : projectBoxWithPanzoom(inlineAnchorRef.current.fallbackLocalBox, cSize, transform)
    const labelBox = resolved.found
      ? resolved.labelBox
      : inlineAnchorRef.current.labelLocalBox
        ? projectBoxWithPanzoom(inlineAnchorRef.current.labelLocalBox, cSize, transform)
        : null

    if (resolved.found) {
      inlineAnchorRef.current = {
        key: inlineEditKey,
        fallbackLocalBox: unprojectBoxFromPanzoom(fallbackBox, cSize, transform),
        labelLocalBox: labelBox ? unprojectBoxFromPanzoom(labelBox, cSize, transform) : null
      }
    }

    const geom = computeInlineGeometry({
      kind: inlineKind,
      fallbackBox,
      labelBox,
      scale,
      baseFontSizeSvg: inlineBaseFontSizeSvg,
      baseLineHeight: inlineBaseLineHeight,
      overflowing: inlineOverflowing
    })
    inlineGeomRef.current = geom

    const editorEl = inlineEditorRef.current
    if (editorEl) {
      const hasPill = inlineKind === 'edge' || inlineOverflowing
      editorEl.style.left = `${geom.left}px`
      editorEl.style.top = `${geom.top}px`
      editorEl.style.width = inlineOverflowing ? 'auto' : `${geom.width}px`
      editorEl.style.minWidth = `${geom.width}px`
      editorEl.style.maxWidth = `${geom.maxWidth}px`
      editorEl.style.minHeight = `${geom.height}px`
      editorEl.style.padding = geom.padding
      editorEl.style.borderRadius = hasPill ? `${geom.borderRadius}px` : ''
    }

    const contentEl = inlineContentRef.current
    if (contentEl) {
      contentEl.style.fontSize = `${geom.fontSizePx}px`
      contentEl.style.lineHeight = geom.lineHeight
    }
  }, [
    containerEl,
    inlineBaseFontSizeSvg,
    inlineBaseLineHeight,
    inlineEditKey,
    inlineEdgeIndex,
    inlineInitFallbackBox,
    inlineInitLabelBox,
    inlineKind,
    inlineNodeId,
    inlineOverflowing,
    located,
    panzoomTransform.scale,
    panzoomTransform.x,
    panzoomTransform.y,
    resizeTick
  ])

  // Hide original rendered Mermaid label while WYSIWYG editor is open
  useEffect(() => {
    if (!inlineKind || !located) return
    let el: Element | null = null
    if (inlineKind === 'node' && inlineNodeId) {
      const rootEl = located.nodes.get(inlineNodeId)
      el = rootEl?.querySelector('.label, foreignObject, text') ?? null
    } else if (inlineKind === 'edge' && inlineEdgeIndex !== undefined) {
      el = located.edgeLabelsByIndex.get(inlineEdgeIndex) ?? null
    } else if (inlineKind === 'cluster' && inlineNodeId) {
      const rootEl = located.clusters.get(inlineNodeId)
      el = rootEl?.querySelector('.cluster-label, .label') ?? null
    }
    if (!(el instanceof SVGElement || el instanceof HTMLElement)) return
    const prevVis = el.style.visibility
    el.style.visibility = 'hidden'
    return () => {
      el.style.visibility = prevVis
    }
  }, [inlineEdgeIndex, inlineKind, inlineNodeId, located])

  // Auto-open in-box editor on newly created node after '+' or Tab
  useEffect(() => {
    if (!pendingAutoEditRef.current || !editMode) return
    if (selection.nodes.length !== 1 || selection.edges.length !== 0) return
    const newId = selection.nodes[0]
    if (!nodeBoxes.has(newId) || !model.nodes.has(newId)) return
    const timer = window.setTimeout(() => {
      if (!pendingAutoEditRef.current) return
      pendingAutoEditRef.current = false
      openNodeInlineEdit(newId)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [
    editMode,
    model.nodes,
    nodeBoxes,
    openNodeInlineEdit,
    selection.edges.length,
    selection.nodes
  ])

  const runInlineCommit = useCallback(async () => {
    if (!inlineEdit || inlineCancelledRef.current) {
      setInlineEdit(null)
      return
    }
    const el = inlineContentRef.current
    const draft = el ? editableHtmlToLabel(el, inlineEdit.isMarkdown) : inlineEdit.initialSerialized
    const { kind, nodeId, edgeIndex, initialSerialized } = inlineEdit

    if (draft === initialSerialized) {
      setInlineEdit(null)
      return
    }

    if (kind === 'node' && nodeId) {
      if (draft.trim().length === 0) {
        setInlineEdit(null)
        return
      }
      const ok = await executeOp(
        ops.renameLabel,
        { id: nodeId, label: draft },
        { anchorNodeId: nodeId, opName: 'renameLabel' }
      )
      if (ok) setInlineEdit(null)
      else inlineContentRef.current?.focus()
    } else if (kind === 'edge' && edgeIndex !== undefined) {
      const nextLabel = draft.trim() === '' ? null : draft
      const ok = await executeOp(
        ops.setEdgeLabel,
        { index: edgeIndex, label: nextLabel },
        { opName: 'setEdgeLabel' }
      )
      if (ok) setInlineEdit(null)
      else inlineContentRef.current?.focus()
    } else if (kind === 'cluster' && nodeId) {
      if (draft.trim().length === 0) {
        setInlineEdit(null)
        return
      }
      const ok = await executeOp(
        ops.renameSubgraph,
        { id: nodeId, title: draft },
        {
          nextSelectionFallback: { nodes: [], edges: [], clusters: [nodeId] },
          opName: 'renameSubgraph'
        }
      )
      if (ok) setInlineEdit(null)
      else inlineContentRef.current?.focus()
    }
  }, [executeOp, inlineEdit, ops.renameLabel, ops.renameSubgraph, ops.setEdgeLabel])

  const inlineCommitInFlightRef = useRef(false)
  const commitInlineEdit = useCallback(async () => {
    if (inlineCommitInFlightRef.current) return
    inlineCommitInFlightRef.current = true
    try {
      await runInlineCommit()
    } finally {
      inlineCommitInFlightRef.current = false
    }
  }, [runInlineCommit])

  const cancelInlineEdit = useCallback(() => {
    inlineCancelledRef.current = true
    setInlineEdit(null)
  }, [])

  // Outside pointerdown (capture, so panzoom/canvas handlers can't swallow it) or window blur
  // commits the inline editor and drops focus.
  const commitInlineEditRef = useRef(commitInlineEdit)
  useEffect(() => {
    commitInlineEditRef.current = commitInlineEdit
  }, [commitInlineEdit])
  const isInlineEditing = inlineEdit !== null
  useEffect(() => {
    if (!isInlineEditing) return
    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target as Element | null
      if (target && inlineEditorRef.current?.contains(target)) return
      if (
        target?.closest?.(
          '.canvas-floating-toolbar, [role="toolbar"], [role="menu"], [role="dialog"], [role="listbox"]'
        )
      ) {
        return
      }
      const active = document.activeElement
      if (active instanceof HTMLElement && inlineEditorRef.current?.contains(active)) {
        active.blur() // onBlur commits
      }
      void commitInlineEditRef.current()
    }
    const onWindowBlur = (): void => {
      void commitInlineEditRef.current()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onWindowBlur)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [isInlineEditing])

  // Empty background click to deselect (ignores drags > 4px)
  useEffect(() => {
    if (!editMode || !containerEl) return
    let downPos: { x: number; y: number } | null = null

    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target as HTMLElement | null
      if (target?.closest('.panzoom-exclude') || target?.closest('.canvas-mode-bar')) {
        downPos = null
        return
      }
      downPos = { x: e.clientX, y: e.clientY }
    }

    const onClick = (e: MouseEvent): void => {
      const target = e.target as HTMLElement | null
      if (target?.closest('.panzoom-exclude') || target?.closest('.canvas-mode-bar')) {
        downPos = null
        return
      }
      if (suppressNextClickRef.current || e.shiftKey || e.metaKey || e.ctrlKey) {
        downPos = null
        return
      }
      if (downPos) {
        const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y)
        downPos = null
        if (dist > 4) return
      }
      setOpenMenu(null)
      setConnectFromId(null)
      if (selection.nodes.length > 0 || selection.edges.length > 0 || selection.clusters?.length) {
        updateSelection(EMPTY_SELECTION)
      }
    }

    containerEl.addEventListener('pointerdown', onPointerDown)
    containerEl.addEventListener('click', onClick)
    return () => {
      containerEl.removeEventListener('pointerdown', onPointerDown)
      containerEl.removeEventListener('click', onClick)
    }
  }, [
    containerEl,
    editMode,
    selection.clusters?.length,
    selection.edges.length,
    selection.nodes.length,
    updateSelection
  ])

  // Live drag of one node, a multi-selection or a whole subgraph (no re-render per frame)
  useEffect(() => {
    if (!draggingNodeId) return

    const restore = (st: DragMoveState): void => {
      for (const m of [...st.moveEls, ...st.clusterEls]) {
        if (m.orig) m.el.setAttribute('transform', m.orig)
        else m.el.removeAttribute('transform')
      }
      for (const edge of st.incidentEdges) {
        if (edge.origPathD) edge.pathEl.setAttribute('d', edge.origPathD)
        if (edge.origPathTransform) edge.pathEl.setAttribute('transform', edge.origPathTransform)
        else edge.pathEl.removeAttribute('transform')
        restoreEdgeMarkers(edge.markers)
        if (edge.labelEl) {
          if (edge.origLabelTransform)
            edge.labelEl.setAttribute('transform', edge.origLabelTransform)
          else edge.labelEl.removeAttribute('transform')
        }
      }
    }

    const onPointerMove = (e: PointerEvent): void => {
      const st = dragMoveRef.current
      if (!st) return
      const screenDx = e.clientX - st.startClientX
      const screenDy = e.clientY - st.startClientY
      if (!st.moved && Math.hypot(screenDx, screenDy) < 3) return
      st.moved = true

      const svgDx = st.invMatrix.a * screenDx + st.invMatrix.c * screenDy
      const svgDy = st.invMatrix.b * screenDx + st.invMatrix.d * screenDy
      // Snap by the anchor's offset so the group keeps its relative layout.
      const offset = svgOffset(svgRoot)
      const { dx, dy } = snapGroupDelta(
        { x: st.startSvgPos.x - offset.x, y: st.startSvgPos.y - offset.y },
        { dx: svgDx, dy: svgDy },
        !e.altKey
      )
      st.delta = { dx, dy }
      st.targetSvgPos = { x: st.startSvgPos.x + dx, y: st.startSvgPos.y + dy }

      const shift = `translate(${dx}, ${dy})`
      for (const m of [...st.moveEls, ...st.clusterEls]) {
        m.el.setAttribute('transform', `${shift} ${m.orig}`.trim())
      }

      const centerOf = (id: string): { x: number; y: number } => {
        const c = st.svgNodeCenters.get(id) ?? { x: 0, y: 0 }
        return st.movedIds.has(id) ? { x: c.x + dx, y: c.y + dy } : c
      }
      for (const edge of st.incidentEdges) {
        if (st.movedIds.has(edge.fromId) && st.movedIds.has(edge.toId)) {
          edge.pathEl.setAttribute('transform', `${shift} ${edge.origPathTransform}`.trim())
          for (const marker of edge.markers) {
            marker.el.setAttribute('transform', `${shift} ${marker.originalTransform}`.trim())
          }
          edge.labelEl?.setAttribute('transform', `${shift} ${edge.origLabelTransform}`.trim())
          continue
        }
        const pFrom = centerOf(edge.fromId)
        const pTo = centerOf(edge.toId)
        const szFrom = st.svgNodeSizes.get(edge.fromId) ?? { hw: 40, hh: 22 }
        const szTo = st.svgNodeSizes.get(edge.toId) ?? { hw: 40, hh: 22 }
        const c0 = intersectBoxBoundary(pFrom.x, pFrom.y, szFrom.hw, szFrom.hh, pTo.x, pTo.y)
        const c1 = intersectBoxBoundary(pTo.x, pTo.y, szTo.hw, szTo.hh, pFrom.x, pFrom.y)
        edge.pathEl.setAttribute('d', `M ${c0.x} ${c0.y} L ${c1.x} ${c1.y}`)
        moveEdgeMarkers(edge.markers, c0, c1)
        if (edge.labelEl) {
          moveEdgeLabel(edge.labelEl, (c0.x + c1.x) / 2, (c0.y + c1.y) / 2, edge.origLabelTransform)
        }
      }

      setResizeTick((t) => t + 1)
    }

    const onPointerUp = (): void => {
      const st = dragMoveRef.current
      dragMoveRef.current = null
      setDraggingNodeId(null)
      if (!st || !st.moved) return

      suppressNextClickRef.current = true
      window.setTimeout(() => {
        suppressNextClickRef.current = false
      }, 0)

      if (st.delta.dx === 0 && st.delta.dy === 0) {
        restore(st)
        setResizeTick((t) => t + 1)
        return
      }

      if (st.single) {
        updateSelection({ nodes: [st.nodeId], edges: [] })
        const offset = svgOffset(svgRoot)
        onCommitNodeDrag?.(st.nodeId, {
          x: st.targetSvgPos.x - offset.x,
          y: st.targetSvgPos.y - offset.y
        })
        return
      }
      // Auto: the host seeds Manual from the RENDERED positions, so drop the live preview first
      // (otherwise the seed would already contain the delta and it would be applied twice).
      if (layoutMode !== 'manual') restore(st)
      if (st.selectAfter) updateSelection(st.selectAfter)
      if (onCommitNodesMove) {
        onCommitNodesMove(st.moveIds, st.delta)
      } else if (onCommitNodeDrag) {
        for (const id of st.moveIds) {
          const c = st.svgNodeCenters.get(id)
          const offset = svgOffset(svgRoot)
          if (c)
            onCommitNodeDrag(id, {
              x: c.x + st.delta.dx - offset.x,
              y: c.y + st.delta.dy - offset.y
            })
        }
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [draggingNodeId, layoutMode, onCommitNodeDrag, onCommitNodesMove, svgRoot, updateSelection])

  // Live resize of the selected node (no re-render per frame; the commit re-renders once)
  useEffect(() => {
    if (!resizingId) return

    const unwrap = (st: ResizeDragState): void => {
      while (st.wrap.firstChild) st.nodeEl.insertBefore(st.wrap.firstChild, st.wrap)
      st.wrap.remove()
      if (st.origTransform) st.nodeEl.setAttribute('transform', st.origTransform)
      else st.nodeEl.removeAttribute('transform')
      for (const edge of st.edges) {
        if (edge.origPathD) edge.pathEl.setAttribute('d', edge.origPathD)
        if (edge.origPathTransform) edge.pathEl.setAttribute('transform', edge.origPathTransform)
        else edge.pathEl.removeAttribute('transform')
        restoreEdgeMarkers(edge.markers)
        if (edge.labelEl) {
          if (edge.origLabelTransform)
            edge.labelEl.setAttribute('transform', edge.origLabelTransform)
          else edge.labelEl.removeAttribute('transform')
        }
      }
    }

    const onPointerMove = (e: PointerEvent): void => {
      const st = resizeDragRef.current
      if (!st) return
      const screenDx = e.clientX - st.startClientX
      const screenDy = e.clientY - st.startClientY
      if (!st.moved && Math.hypot(screenDx, screenDy) < 3) return
      st.moved = true
      const dx = st.invMatrix.a * screenDx + st.invMatrix.c * screenDy
      const dy = st.invMatrix.b * screenDx + st.invMatrix.d * screenDy
      const offset = svgOffset(svgRoot)
      const resized = resizeBox(
        { ...st.start, x: st.start.x - offset.x, y: st.start.y - offset.y },
        st.handle,
        { dx, dy },
        {
          minW: st.minW,
          minH: st.minH,
          grid: MANUAL_GRID_SIZE,
          keepAspect: e.shiftKey || st.lockAspect,
          fromCenter: e.altKey
        }
      )
      const box = { ...resized, x: resized.x + offset.x, y: resized.y + offset.y }
      st.current = box
      st.fromCenter = e.altKey
      st.wrap.setAttribute('transform', `scale(${box.w / st.start.w} ${box.h / st.start.h})`)
      st.nodeEl.setAttribute(
        'transform',
        `translate(${box.x - st.start.x}, ${box.y - st.start.y}) ${st.origTransform}`.trim()
      )
      for (const edge of st.edges) {
        const mine = { x: box.x, y: box.y, hw: box.w / 2, hh: box.h / 2 }
        const from = edge.fromId === st.nodeId ? mine : edge.other
        const to = edge.fromId === st.nodeId ? edge.other : mine
        const c0 = intersectBoxBoundary(from.x, from.y, from.hw, from.hh, to.x, to.y)
        const c1 = intersectBoxBoundary(to.x, to.y, to.hw, to.hh, from.x, from.y)
        edge.pathEl.setAttribute('d', `M ${c0.x} ${c0.y} L ${c1.x} ${c1.y}`)
        moveEdgeMarkers(edge.markers, c0, c1)
        edge.pathEl.removeAttribute('transform')
        if (edge.labelEl) {
          moveEdgeLabel(edge.labelEl, (c0.x + c1.x) / 2, (c0.y + c1.y) / 2, edge.origLabelTransform)
        }
      }
      setResizeTick((t) => t + 1)
    }

    const onPointerUp = (): void => {
      const st = resizeDragRef.current
      resizeDragRef.current = null
      setResizingId(null)
      if (!st || !st.moved) {
        if (st) unwrap(st)
        return
      }
      suppressNextClickRef.current = true
      window.setTimeout(() => {
        suppressNextClickRef.current = false
      }, 0)
      const round = (v: number): number => Math.round(v * 100) / 100
      const offset = svgOffset(svgRoot)
      const next = {
        x: round(st.current.x - offset.x),
        y: round(st.current.y - offset.y),
        w: round(st.current.w),
        h: round(st.current.h)
      }
      const unchanged =
        next.x === round(st.start.x - offset.x) &&
        next.y === round(st.start.y - offset.y) &&
        next.w === round(st.start.w) &&
        next.h === round(st.start.h)
      // Auto: the host seeds Manual from the RENDERED positions, so drop the live preview first.
      if (unchanged || layoutMode !== 'manual') {
        unwrap(st)
        setResizeTick((t) => t + 1)
      }
      if (!unchanged) {
        // Keep the anchored corner (centre for Alt) at the same SCREEN position after the re-fit.
        const h = st.handle
        const fx = st.fromCenter ? 0.5 : h.includes('l') ? 1 : h.includes('r') ? 0 : 0.5
        const fy = st.fromCenter ? 0.5 : h.includes('t') ? 1 : h.includes('b') ? 0 : 0.5
        anchorRef.current = {
          nodeId: st.nodeId,
          beforeCenter: {
            cx: st.startBox.x + fx * st.startBox.width,
            cy: st.startBox.y + fy * st.startBox.height
          },
          frac: { fx, fy },
          prevLocated: located
        }
        onCommitNodeResize?.(st.nodeId, next)
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [layoutMode, located, onCommitNodeResize, resizingId, svgRoot])

  // Marquee selection: keep the freshest geometry/selection reachable from window listeners.
  const marqueeLatestRef = useRef({ nodeBoxes, clusterBoxes, updateSelection, selection })
  useLayoutEffect(() => {
    marqueeLatestRef.current = { nodeBoxes, clusterBoxes, updateSelection, selection }
  })

  const startMarquee = useCallback(
    (clientX: number, clientY: number, additive: boolean): void => {
      if (!containerEl) return
      const rect = containerEl.getBoundingClientRect()
      marqueeRef.current = {
        startX: clientX - rect.left + containerEl.scrollLeft,
        startY: clientY - rect.top + containerEl.scrollTop,
        additive,
        base: additive ? marqueeLatestRef.current.selection : EMPTY_SELECTION,
        active: false,
        key: ''
      }
      setMarqueeActive(true)
    },
    [containerEl]
  )

  // Pointer-down on EMPTY canvas starts a marquee instead of a pan (Space / wheel still pan).
  useEffect(() => {
    if (!editMode || !containerEl || spacePanning) return
    const onDown = (e: PointerEvent): void => {
      if (e.button !== 0 || e.pointerType === 'touch') return
      const t = e.target as Element | null
      if (
        !t ||
        t.closest(
          '.panzoom-exclude, .canvas-mode-bar, button, input, select, textarea, [contenteditable]'
        )
      ) {
        return
      }
      e.stopPropagation()
      e.preventDefault()
      containerEl.focus({ preventScroll: true })
      startMarquee(e.clientX, e.clientY, e.shiftKey || e.metaKey || e.ctrlKey)
    }
    containerEl.addEventListener('pointerdown', onDown, true)
    return () => containerEl.removeEventListener('pointerdown', onDown, true)
  }, [containerEl, editMode, spacePanning, startMarquee])

  useEffect(() => {
    if (!marqueeActive || !containerEl) return
    const toLocal = (clientX: number, clientY: number): { x: number; y: number } => {
      const rect = containerEl.getBoundingClientRect()
      return {
        x: clientX - rect.left + containerEl.scrollLeft,
        y: clientY - rect.top + containerEl.scrollTop
      }
    }
    const onMove = (e: PointerEvent): void => {
      const m = marqueeRef.current
      if (!m) return
      const pt = toLocal(e.clientX, e.clientY)
      if (!m.active && Math.hypot(pt.x - m.startX, pt.y - m.startY) < 4) return
      m.active = true
      const rect = normalizeRect(m.startX, m.startY, pt.x, pt.y)
      setMarquee(rect)
      const latest = marqueeLatestRef.current
      const hits = hitTestMarquee(rect, latest.nodeBoxes, latest.clusterBoxes)
      const nodes = m.additive ? [...new Set([...m.base.nodes, ...hits.nodes])] : hits.nodes
      const clusters = m.additive
        ? [...new Set([...(m.base.clusters ?? []), ...hits.clusters])]
        : hits.clusters
      const key = `${nodes.join(',')}|${clusters.join(',')}`
      if (key === m.key) return
      m.key = key
      latest.updateSelection({ nodes, edges: m.additive ? m.base.edges : [], clusters })
    }
    const onEnd = (): void => {
      const m = marqueeRef.current
      marqueeRef.current = null
      setMarquee(null)
      setMarqueeActive(false)
      if (m?.active) {
        suppressNextClickRef.current = true
        window.setTimeout(() => {
          suppressNextClickRef.current = false
        }, 0)
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
    }
  }, [containerEl, marqueeActive])
  // Keyboard shortcuts when edit mode is active
  // Keyboard shortcuts when edit mode is active (scope: 'canvas' from shortcuts.ts)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return
      if (isEditableEventTarget(e.target)) return

      const activeEl = document.activeElement
      const inCanvas =
        !activeEl ||
        activeEl === document.body ||
        activeEl === document.documentElement ||
        Boolean(containerEl?.contains(activeEl)) ||
        Boolean(overlayRef.current?.contains(activeEl))
      if (!inCanvas) return

      if (
        document.querySelector(
          '[role="dialog"], .layout-picker-panel, [data-testid="layout-picker-panel"]'
        )
      ) {
        return
      }

      const mod = e.metaKey || e.ctrlKey
      const keyLower = e.key.toLowerCase()

      // E: Toggle visual edit mode (id: toggleEditCanvas)
      if (keyLower === 'e' && !mod && !e.shiftKey && !e.altKey) {
        if (!readOnlyReason) {
          e.preventDefault()
          setEditMode(!editMode)
        }
        return
      }

      if (!editMode) return
      if (e.key === 'Escape') {
        if (inlineEdit) {
          e.preventDefault()
          cancelInlineEdit()
        } else if (connectFromId) {
          e.preventDefault()
          setConnectFromId(null)
        } else if (dragConnect) {
          e.preventDefault()
          quickAddDragCleanupRef.current?.()
          setDragConnect(null)
        } else if (openMenu) {
          e.preventDefault()
          setOpenMenu(null)
        } else if (
          selection.nodes.length > 0 ||
          selection.edges.length > 0 ||
          (selection.clusters?.length ?? 0) > 0
        ) {
          e.preventDefault()
          updateSelection(EMPTY_SELECTION)
        }
        return
      }

      // Mod+A: Select all nodes
      if (mod && !e.shiftKey && !e.altKey && keyLower === 'a') {
        e.preventDefault()
        updateSelection({ nodes: Array.from(model.nodes.keys()), edges: [] })
        return
      }

      // Mod+Enter: Show selection in code
      if (mod && e.key === 'Enter') {
        if (
          selection.nodes.length > 0 ||
          selection.edges.length > 0 ||
          (selection.clusters?.length ?? 0) > 0
        ) {
          e.preventDefault()
          revealSelectionInCode()
        }
        return
      }

      // Mod+D: Duplicate single selected node
      if (mod && !e.shiftKey && !e.altKey && keyLower === 'd') {
        if (selection.nodes.length === 1 && selection.edges.length === 0) {
          e.preventDefault()
          const nodeId = selection.nodes[0]
          void executeOp(ops.duplicateNode, { id: nodeId }, { anchorNodeId: nodeId })
        }
        return
      }

      // Mod+G: Group selection into subgraph
      if (mod && !e.shiftKey && !e.altKey && keyLower === 'g') {
        if (selection.nodes.length > 0) {
          e.preventDefault()
          void executeOp(
            ops.createSubgraph,
            { ids: selection.nodes, title: 'Group' },
            { nextSelectionFallback: { nodes: selection.nodes, edges: [] } }
          )
        }
        return
      }

      // Mod+Shift+G: Ungroup selected subgraph
      if (mod && e.shiftKey && !e.altKey && keyLower === 'g') {
        if (
          selection.clusters?.length === 1 &&
          selection.nodes.length === 0 &&
          selection.edges.length === 0
        ) {
          e.preventDefault()
          void executeOp(
            ops.ungroupSubgraph,
            { id: selection.clusters[0] },
            { nextSelectionFallback: EMPTY_SELECTION }
          )
        }
        return
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (selection.nodes.length > 0 || selection.edges.length > 0) {
          e.preventDefault()
          void deleteSelected()
        }
        return
      }

      if (e.key === 'F2' || (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey)) {
        if (e.key === 'Enter') {
          const activeTag = (document.activeElement as HTMLElement | null)?.tagName
          if (activeTag === 'BUTTON' || activeTag === 'SELECT') return
        }
        if (selection.nodes.length === 1 && selection.edges.length === 0) {
          e.preventDefault()
          openNodeInlineEdit(selection.nodes[0])
        } else if (selection.edges.length === 1 && selection.nodes.length === 0) {
          e.preventDefault()
          openEdgeInlineEdit(selection.edges[0])
        } else if (
          selection.clusters?.length === 1 &&
          selection.nodes.length === 0 &&
          selection.edges.length === 0
        ) {
          e.preventDefault()
          openClusterInlineEdit(selection.clusters[0])
        }
        return
      }

      // Tab: Add connected node after selection
      if (e.key === 'Tab' && !mod && !e.shiftKey && !e.altKey) {
        if (selection.nodes.length === 1 && selection.edges.length === 0) {
          e.preventDefault()
          const nodeId = selection.nodes[0]
          pendingAutoEditRef.current = true
          void executeOp(ops.addNode, { after: nodeId }, { anchorNodeId: nodeId })
        }
        return
      }

      // C: Connect mode (then click target node)
      if (keyLower === 'c' && !mod && !e.shiftKey && !e.altKey) {
        if (selection.nodes.length === 1 && selection.edges.length === 0) {
          e.preventDefault()
          setOpenMenu(null)
          setConnectFromId((prev) => (prev ? null : selection.nodes[0]))
        }
        return
      }

      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (selection.nodes.length === 1 && ops.moveStatement) {
          e.preventDefault()
          const nodeId = selection.nodes[0]
          void executeOp(
            ops.moveStatement,
            { id: nodeId, direction: e.key === 'ArrowUp' ? 'up' : 'down' },
            { anchorNodeId: nodeId }
          )
        }
        return
      }

      // Arrow keys: Nudge selected node(s) in Manual layout (1px; Shift 10px)
      if (
        !mod &&
        !e.altKey &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        if (
          layoutMode === 'manual' &&
          (selection.nodes.length > 0 || (selection.clusters?.length ?? 0) > 0) &&
          (onCommitNodesMove || onCommitNodeDrag)
        ) {
          e.preventDefault()
          const step = nudgeStep(e.shiftKey)
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
          const ids = resolveMoveSet(selection, model.subgraphs).nodes
          if (onCommitNodesMove) {
            // ONE undo step for the whole selection
            onCommitNodesMove(ids, { dx, dy })
          } else if (onCommitNodeDrag) {
            for (const nodeId of ids) {
              const basePos = manualPositions?.[nodeId]
              if (basePos) onCommitNodeDrag(nodeId, { x: basePos.x + dx, y: basePos.y + dy })
            }
          }
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    cancelInlineEdit,
    connectFromId,
    deleteSelected,
    dragConnect,
    editMode,
    executeOp,
    inlineEdit,
    layoutMode,
    located,
    manualPositions,
    model.nodes,
    model.subgraphs,
    onCommitNodeDrag,
    onCommitNodesMove,
    openClusterInlineEdit,
    openEdgeInlineEdit,
    openMenu,
    openNodeInlineEdit,
    ops.addNode,
    ops.createSubgraph,
    ops.duplicateNode,
    ops.moveStatement,
    ops.ungroupSubgraph,
    revealSelectionInCode,
    selection,
    selection.clusters,
    containerEl,
    readOnlyReason,
    setEditMode,
    selection.edges,
    selection.nodes,
    updateSelection
  ])

  /**
   * Starts a live drag of one node, the whole multi-selection, or a subgraph with all its
   * (recursively nested) members. Returns false when no drag was started.
   */
  const startMoveDrag = (
    target: { nodeId: string } | { clusterId: string },
    e: React.PointerEvent
  ): boolean => {
    if (!editMode || spacePanning) return false
    if (e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey) return false
    if (!located || !svgRoot || !containerEl) return false

    const itemCount = selection.nodes.length + (selection.clusters?.length ?? 0)
    let moveSet: { nodes: string[]; clusters: string[] }
    let selectAfter: CanvasSelection | null = null
    let single = false
    let inMultiSelection: boolean
    if ('nodeId' in target) {
      inMultiSelection = selection.nodes.includes(target.nodeId) && itemCount > 1
      if (inMultiSelection) {
        moveSet = resolveMoveSet(selection, model.subgraphs)
      } else {
        moveSet = { nodes: [target.nodeId], clusters: [] }
        single = true
      }
    } else {
      const selected = selection.clusters?.includes(target.clusterId) ?? false
      inMultiSelection = selected && itemCount > 1
      const base: CanvasSelection = selected
        ? selection
        : { nodes: [], edges: [], clusters: [target.clusterId] }
      moveSet = resolveMoveSet(base, model.subgraphs)
      if (!selected) selectAfter = base
    }
    // Auto layout: only a multi-selection drag (it switches to Manual on drop).
    if (layoutMode !== 'manual' && !inMultiSelection) return false

    const movable = moveSet.nodes.filter((id) => located.nodes.has(id))
    if (movable.length === 0) return false
    const anchorId = 'nodeId' in target ? target.nodeId : movable[0]
    const anchorEl = located.nodes.get(anchorId)
    if (!anchorEl) return false

    e.stopPropagation()
    setOpenMenu(null)

    const rootG = svgRoot
    const ctm = typeof rootG.getScreenCTM === 'function' ? rootG.getScreenCTM() : null
    const fallbackScale = panzoomTransform.scale > 0 ? panzoomTransform.scale : 1
    let invMatrix = { a: 1 / fallbackScale, b: 0, c: 0, d: 1 / fallbackScale }
    if (ctm) {
      const det = ctm.a * ctm.d - ctm.b * ctm.c
      if (Math.abs(det) > 1e-6) {
        invMatrix = {
          a: ctm.d / det,
          b: -ctm.b / det,
          c: -ctm.c / det,
          d: ctm.a / det
        }
      }
    }

    const svgNodeSizes = new Map<string, { hw: number; hh: number }>()
    const svgNodeCenters = new Map<string, { x: number; y: number }>()
    const effScale = ctm && Math.abs(ctm.a) > 1e-6 ? Math.hypot(ctm.a, ctm.b) : fallbackScale
    for (const [id, el] of located.nodes.entries()) {
      const box = bbox(el, containerEl)
      let hw = Math.max(20, box.width / (2 * effScale))
      let hh = Math.max(12, box.height / (2 * effScale))
      const gfx = el as Partial<SVGGraphicsElement>
      if (typeof gfx.getBBox === 'function') {
        try {
          const gb = gfx.getBBox()
          if (gb.width > 0 && gb.height > 0) {
            hw = gb.width / 2
            hh = gb.height / 2
          }
        } catch {
          // Ignore getBBox errors in headless environments
        }
      }
      svgNodeSizes.set(id, { hw, hh })
      const known = manualPositions?.[id]
      if (known) {
        const offset = svgOffset(svgRoot)
        svgNodeCenters.set(id, { x: known.x + offset.x, y: known.y + offset.y })
      } else {
        const tAttr = el.getAttribute('transform') ?? ''
        const m = /translate\(\s*([+-]?[\d.]+)\s*[,\s]\s*([+-]?[\d.]+)\s*\)/.exec(tAttr)
        svgNodeCenters.set(id, m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 })
      }
    }

    const movedIds = new Set(movable)
    const startSvgPos = svgNodeCenters.get(anchorId) ?? { x: 0, y: 0 }
    const incidentEdges: DragMoveState['incidentEdges'] = []
    for (const edge of model.edges) {
      if (!movedIds.has(edge.from) && !movedIds.has(edge.to)) continue
      const pathEl = located.edgesByIndex.get(edge.index)
      if (!pathEl) continue
      const labelEl = located.edgeLabelsByIndex.get(edge.index) ?? null
      incidentEdges.push({
        fromId: edge.from,
        toId: edge.to,
        pathEl,
        origPathD: pathEl.getAttribute('d') ?? '',
        origPathTransform: pathEl.getAttribute('transform') ?? '',
        markers: edgeMarkers(pathEl),
        labelEl,
        origLabelTransform: labelEl?.getAttribute('transform') ?? ''
      })
    }

    const moveEls = movable.map((id) => {
      const el = located.nodes.get(id) as Element
      return { el, orig: el.getAttribute('transform') ?? '' }
    })
    const clusterEls: DragMoveState['clusterEls'] = []
    for (const id of moveSet.clusters) {
      const el = located.clusters.get(id)
      if (el) clusterEls.push({ el, orig: el.getAttribute('transform') ?? '' })
    }

    dragMoveRef.current = {
      nodeId: anchorId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startSvgPos,
      targetSvgPos: startSvgPos,
      delta: { dx: 0, dy: 0 },
      moved: false,
      single,
      moveIds: movable,
      movedIds,
      moveEls,
      clusterEls,
      selectAfter,
      invMatrix,
      svgNodeSizes,
      svgNodeCenters,
      incidentEdges
    }
    setDraggingNodeId(anchorId)
    return true
  }

  const singleNodeId =
    selection.nodes.length === 1 && selection.edges.length === 0 ? selection.nodes[0] : null
  const primaryAddSide = flowSide(
    singleNodeId ? effectiveNodeDirection(model, singleNodeId) : model.direction
  )
  const singleNodeBox = singleNodeId ? (nodeBoxes.get(singleNodeId) ?? null) : null

  /** Root-SVG-space center and half size of a rendered node (Manual-layout coordinates). */
  const nodeSvgGeometry = useCallback(
    (id: string): QuickAddSvgRect | null => {
      const el = located?.nodes.get(id)
      if (!el) return null
      let hw = 40
      let hh = 22
      const gfx = el as Partial<SVGGraphicsElement>
      if (typeof gfx.getBBox === 'function') {
        try {
          const gb = gfx.getBBox()
          if (gb.width > 0 && gb.height > 0) {
            hw = gb.width / 2
            hh = gb.height / 2
          }
        } catch {
          // getBBox is unavailable in headless environments; keep the defaults.
        }
      }
      const known = manualPositions?.[id]
      if (known) {
        const offset = svgOffset(svgRoot)
        return { x: known.x + offset.x, y: known.y + offset.y, hw, hh }
      }
      // Auto: root-SVG centre via the CTM (nodes in subgraphs sit inside translated groups, so their
      // own `transform` is not root-relative) — the same computation as `seedPositionsFromSvg`.
      const rootG = svgRoot
      const rootCtm = rootG && typeof rootG.getCTM === 'function' ? rootG.getCTM() : null
      const nodeCtm = typeof gfx.getCTM === 'function' ? gfx.getCTM() : null
      if (rootCtm && nodeCtm) {
        const rel = rootCtm.inverse().multiply(nodeCtm)
        if (Number.isFinite(rel.e) && Number.isFinite(rel.f)) return { x: rel.e, y: rel.f, hw, hh }
      }
      const m = /translate\(\s*([+-]?[\d.]+)\s*[,\s]\s*([+-]?[\d.]+)\s*\)/.exec(
        el.getAttribute('transform') ?? ''
      )
      return m ? { x: Number(m[1]), y: Number(m[2]), hw, hh } : null
    },
    [located, manualPositions, svgRoot]
  )

  /** Starts a live resize of the single selected node from `handle`. */
  const startResize = (handle: ResizeHandle, e: React.PointerEvent): void => {
    if (!editMode || spacePanning || e.button !== 0) return
    if (!singleNodeId || !located || !svgRoot || !containerEl) return
    const nodeEl = located.nodes.get(singleNodeId)
    const geo = nodeSvgGeometry(singleNodeId)
    if (!nodeEl || !geo) return
    e.stopPropagation()
    e.preventDefault()
    setOpenMenu(null)

    const rootG = svgRoot
    const ctm = typeof rootG.getScreenCTM === 'function' ? rootG.getScreenCTM() : null
    const fallbackScale = panzoomTransform.scale > 0 ? panzoomTransform.scale : 1
    let invMatrix = { a: 1 / fallbackScale, b: 0, c: 0, d: 1 / fallbackScale }
    if (ctm) {
      const det = ctm.a * ctm.d - ctm.b * ctm.c
      if (Math.abs(det) > 1e-6) {
        invMatrix = { a: ctm.d / det, b: -ctm.b / det, c: -ctm.c / det, d: ctm.a / det }
      }
    }

    const shape = normalizeNodeShape(model.nodes.get(singleNodeId)?.shape ?? 'rect')
    const min = minNodeSize(nodeEl, shape)
    const start: ResizeBox = { x: geo.x, y: geo.y, w: geo.hw * 2, h: geo.hh * 2 }

    const wrap = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    for (const child of Array.from(nodeEl.children)) {
      if (!child.matches('.label, text, foreignObject')) wrap.appendChild(child)
    }
    wrap
      .querySelectorAll('path,rect,polygon,ellipse,circle,line,polyline')
      .forEach((n) => n.setAttribute('vector-effect', 'non-scaling-stroke'))
    nodeEl.insertBefore(wrap, nodeEl.firstChild)

    const edges: ResizeDragState['edges'] = []
    for (const edge of model.edges) {
      if (edge.from === edge.to || (edge.from !== singleNodeId && edge.to !== singleNodeId))
        continue
      const pathEl = located.edgesByIndex.get(edge.index)
      const otherId = edge.from === singleNodeId ? edge.to : edge.from
      const other = nodeSvgGeometry(otherId)
      if (!pathEl || !other) continue
      const labelEl = located.edgeLabelsByIndex.get(edge.index) ?? null
      edges.push({
        fromId: edge.from,
        toId: edge.to,
        otherId,
        pathEl,
        origPathD: pathEl.getAttribute('d') ?? '',
        origPathTransform: pathEl.getAttribute('transform') ?? '',
        markers: edgeMarkers(pathEl),
        labelEl,
        origLabelTransform: labelEl?.getAttribute('transform') ?? '',
        other
      })
    }

    resizeDragRef.current = {
      nodeId: singleNodeId,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      invMatrix,
      start,
      minW: Math.min(min.w, start.w),
      minH: Math.min(min.h, start.h),
      lockAspect: CIRCLE_SHAPES.has(shape),
      nodeEl,
      origTransform: nodeEl.getAttribute('transform') ?? '',
      wrap,
      moved: false,
      fromCenter: false,
      startBox: bbox(nodeEl, containerEl),
      current: start,
      edges
    }
    setResizingId(singleNodeId)
  }

  /** Converts viewport client coordinates to root-SVG-space (the space of manual positions). */
  const clientToSvgPoint = (clientX: number, clientY: number): { x: number; y: number } | null => {
    if (!svgRoot) return null
    const rootG = svgRoot
    const ctm = typeof rootG.getScreenCTM === 'function' ? rootG.getScreenCTM() : null
    if (!ctm) return null
    const det = ctm.a * ctm.d - ctm.b * ctm.c
    if (Math.abs(det) < 1e-9) return null
    const dx = clientX - ctm.e
    const dy = clientY - ctm.f
    return { x: (ctm.d * dx - ctm.c * dy) / det, y: (-ctm.b * dx + ctm.a * dy) / det }
  }

  /**
   * First grid-aligned spot at or after `start` where a new node does not come within
   * COLLISION_MARGIN of an existing one: steps along `dir` first, then shifts perpendicular
   * (alternating sides) and retries the sweep.
   */
  const findFreeSpot = (
    start: { x: number; y: number },
    dir: { x: number; y: number }
  ): { x: number; y: number } => {
    const obstacles: { x: number; y: number; hw: number; hh: number }[] = []
    for (const id of located?.nodes.keys() ?? []) {
      const g = nodeSvgGeometry(id)
      if (g) obstacles.push(g)
    }
    const free = (x: number, y: number): boolean =>
      !obstacles.some(
        (o) =>
          Math.abs(o.x - x) < o.hw + QUICK_ADD_NEW_NODE_HALF.hw + COLLISION_MARGIN &&
          Math.abs(o.y - y) < o.hh + QUICK_ADD_NEW_NODE_HALF.hh + COLLISION_MARGIN
      )
    const step = 2 * MANUAL_GRID_SIZE
    const offset = svgOffset(svgRoot)
    const perp = { x: -dir.y, y: dir.x }
    const shifts = [0, 1, -1, 2, -2, 3, -3, 4, -4]
    for (const j of shifts) {
      for (let k = 0; k < 40; k++) {
        const x =
          snapToGrid(start.x - offset.x + dir.x * step * k + perp.x * step * 4 * j) + offset.x
        const y =
          snapToGrid(start.y - offset.y + dir.y * step * k + perp.y * step * 4 * j) + offset.y
        if (free(x, y)) return { x, y }
      }
    }
    return {
      x: snapToGrid(start.x - offset.x) + offset.x,
      y: snapToGrid(start.y - offset.y) + offset.y
    }
  }

  /** Effect that stores `pos` for `newId` in the same transaction as the node insertion. */
  const positionEffect = (newId: string, pos: { x: number; y: number }): StateEffect<unknown>[] => [
    setPositionsEffect.of({
      ...clonePositions(manualPositions ?? {}),
      [newId]: { x: pos.x - svgOffset(svgRoot).x, y: pos.y - svgOffset(svgRoot).y }
    })
  ]

  const quickAddInteractive = Boolean(
    editMode &&
    singleNodeId &&
    singleNodeBox &&
    !inlineEdit &&
    !draggingNodeId &&
    !resizingId &&
    !dragConnect &&
    !spacePanning &&
    !openMenu
  )
  const quickAddResetKey = quickAddInteractive && singleNodeId ? singleNodeId : ''
  const [prevQuickAddResetKey, setPrevQuickAddResetKey] = useState(quickAddResetKey)
  if (quickAddResetKey !== prevQuickAddResetKey) {
    setPrevQuickAddResetKey(quickAddResetKey)
    setQuickAddNearSide(null)
    setQuickAddPointerSide(null)
    setQuickAddFocusSide(null)
  }
  const quickAddHoverSide: HandleSide | null = quickAddPointerSide ?? quickAddFocusSide

  // Proximity detection for the 4 directional quick-add handles around the selected node
  useEffect(() => {
    if (!quickAddInteractive || !containerEl || !singleNodeBox) return

    const onPointerMove = (e: PointerEvent): void => {
      const rect = containerEl.getBoundingClientRect()
      const px = e.clientX - rect.left + containerEl.scrollLeft
      const py = e.clientY - rect.top + containerEl.scrollTop
      const next = detectNearbyQuickAddSide({ x: px, y: py }, singleNodeBox)
      setQuickAddNearSide((prev) => (prev === next ? prev : next))
    }

    const onPointerLeave = (): void => {
      setQuickAddNearSide((prev) => (prev === null ? prev : null))
    }

    containerEl.addEventListener('pointermove', onPointerMove)
    containerEl.addEventListener('pointerleave', onPointerLeave)
    return () => {
      containerEl.removeEventListener('pointermove', onPointerMove)
      containerEl.removeEventListener('pointerleave', onPointerLeave)
    }
  }, [containerEl, quickAddInteractive, singleNodeBox])

  const collectSvgObstacles = useCallback((): QuickAddSvgRect[] => {
    const obstacles: QuickAddSvgRect[] = []
    for (const id of located?.nodes.keys() ?? []) {
      const g = nodeSvgGeometry(id)
      if (g) obstacles.push(g)
    }
    return obstacles
  }, [located, nodeSvgGeometry])

  const quickAddTarget = useCallback(
    (node: QuickAddSvgRect, side: HandleSide, obstacles: QuickAddSvgRect[]) => {
      const offset = svgOffset(svgRoot)
      const toStored = (rect: QuickAddSvgRect): QuickAddSvgRect => ({
        ...rect,
        x: rect.x - offset.x,
        y: rect.y - offset.y
      })
      const target = computeQuickAddSvgTarget(
        toStored(node),
        side,
        obstacles.map(toStored),
        QUICK_ADD_NEW_NODE_HALF
      )
      return { x: target.x + offset.x, y: target.y + offset.y }
    },
    [svgRoot]
  )

  // Ghost node + connector arrow preview when a quick-add handle is hovered or focused
  const quickAddGhost = useMemo<QuickAddGhostGeometry | null>(() => {
    if (!quickAddInteractive || !singleNodeId || !singleNodeBox || !quickAddHoverSide) return null

    let ghostBox: QuickAddBox | null = null
    if (svgRoot && containerEl) {
      const geo = nodeSvgGeometry(singleNodeId)
      const rootG = svgRoot
      const ctm = rootG && typeof rootG.getScreenCTM === 'function' ? rootG.getScreenCTM() : null
      if (geo && ctm) {
        const det = ctm.a * ctm.d - ctm.b * ctm.c
        if (Math.abs(det) > 1e-6) {
          const obstacles = collectSvgObstacles()
          const targetSvg = quickAddTarget(geo, quickAddHoverSide, obstacles)
          const rect = containerEl.getBoundingClientRect()
          const project = (sx: number, sy: number): { x: number; y: number } => ({
            x: ctm.a * sx + ctm.c * sy + ctm.e - rect.left + containerEl.scrollLeft,
            y: ctm.b * sx + ctm.d * sy + ctm.f - rect.top + containerEl.scrollTop
          })
          const p1 = project(
            targetSvg.x - QUICK_ADD_NEW_NODE_HALF.hw,
            targetSvg.y - QUICK_ADD_NEW_NODE_HALF.hh
          )
          const p2 = project(
            targetSvg.x + QUICK_ADD_NEW_NODE_HALF.hw,
            targetSvg.y + QUICK_ADD_NEW_NODE_HALF.hh
          )
          const minX = Math.min(p1.x, p2.x)
          const minY = Math.min(p1.y, p2.y)
          const w = Math.abs(p2.x - p1.x)
          const h = Math.abs(p2.y - p1.y)
          if (Number.isFinite(minX) && Number.isFinite(minY) && w > 1 && h > 1) {
            ghostBox = {
              x: minX,
              y: minY,
              width: w,
              height: h,
              cx: minX + w / 2,
              cy: minY + h / 2
            }
          }
        }
      }
    }

    if (!ghostBox) {
      ghostBox = fallbackGhostBox(
        singleNodeBox,
        quickAddHoverSide,
        safePanzoomScale(panzoomTransform.scale)
      )
    }

    return buildQuickAddGhostGeometry(singleNodeBox, quickAddHoverSide, ghostBox)
  }, [
    collectSvgObstacles,
    containerEl,
    nodeSvgGeometry,
    panzoomTransform.scale,
    quickAddHoverSide,
    quickAddInteractive,
    quickAddTarget,
    singleNodeBox,
    singleNodeId,
    svgRoot
  ])

  /**
   * Adds a node connected to `nodeId` in the requested direction:
   * - Manual mode: places the new node along `side` in one atomic undoable transaction.
   * - Auto mode + non-flow side: atomically switches to Manual seeded from current rendered positions.
   * - Auto mode + primary flow side (or headless): stays in Auto layout.
   */
  const addConnectedNode = (nodeId: string, side: HandleSide): void => {
    pendingAutoEditRef.current = true
    const needsAutoSwitch =
      layoutMode === 'auto' &&
      side !== primaryAddSide &&
      Boolean(editorView && seedManualPositions && onAutoSwitchToManual)

    if (layoutMode === 'manual' && editorView) {
      const geo = nodeSvgGeometry(nodeId)
      const target = geo ? quickAddTarget(geo, side, collectSvgObstacles()) : null
      void executeOp(
        ops.addNode,
        { after: nodeId },
        {
          anchorNodeId: nodeId,
          extraEffects: (sel) => {
            const newId = sel?.nodes?.[0]
            return target && newId ? positionEffect(newId, target) : []
          }
        }
      )
      return
    }

    if (needsAutoSwitch && editorView) {
      const seeded = seedManualPositions?.() ?? null
      const geo = nodeSvgGeometry(nodeId)
      const target = seeded && geo ? quickAddTarget(geo, side, collectSvgObstacles()) : null
      const beforePos = clonePositions(
        editorView.state.field(positionsField, false) ?? manualPositions ?? {}
      )
      void executeOp(
        ops.addNode,
        { after: nodeId },
        {
          anchorNodeId: nodeId,
          annotations: seeded && target ? [isolateHistory.of('full')] : undefined,
          beforeDispatch: (sel) => {
            const newId = sel?.nodes?.[0]
            if (seeded && target && newId) {
              onAutoSwitchToManual!(beforePos, { ...clonePositions(seeded), [newId]: target })
            }
          },
          extraEffects: (sel) => {
            const newId = sel?.nodes?.[0]
            return seeded && target && newId
              ? [setPositionsEffect.of({ ...clonePositions(seeded), [newId]: target })]
              : []
          }
        }
      )
      return
    }

    void executeOp(ops.addNode, { after: nodeId }, { anchorNodeId: nodeId })
  }

  /**
   * Adds a free-standing node of `entry`'s shape. In Manual layout it lands at `client` (a drop
   * point) or the viewport center, moved off any existing node; in Auto layout the engine decides.
   */
  const addShape = (entry: ShapeCatalogEntry, client?: { x: number; y: number }): void => {
    pendingAutoEditRef.current = true
    let target: { x: number; y: number } | null = null
    if (layoutMode === 'manual' && editorView && containerEl) {
      const rect = containerEl.getBoundingClientRect()
      const at = client ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      const p = clientToSvgPoint(at.x, at.y)
      if (p)
        target = client
          ? { x: snapToGrid(p.x), y: snapToGrid(p.y) }
          : findFreeSpot(p, { x: 1, y: 0 })
    }
    void executeOp(
      ops.addNode,
      { shape: entry.shape },
      {
        extraEffects: (sel) => {
          const newId = sel?.nodes?.[0]
          return target && newId ? positionEffect(newId, target) : []
        }
      }
    )
  }

  // Drag a shape from the sidebar and drop it on the canvas
  const addShapeRef = useRef(addShape)
  const nodeBoxesRef = useRef(nodeBoxes)
  const executeOpRef = useRef(executeOp)
  useEffect(() => {
    addShapeRef.current = addShape
    nodeBoxesRef.current = nodeBoxes
    executeOpRef.current = executeOp
  })
  useEffect(() => {
    if (!editMode || !containerEl) return
    const hasShape = (e: DragEvent): boolean =>
      Boolean(e.dataTransfer?.types.includes(SHAPE_DRAG_MIME))
    const onDragOver = (e: DragEvent): void => {
      if (!hasShape(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const onDrop = (e: DragEvent): void => {
      if (!hasShape(e)) return
      e.preventDefault()
      const key = e.dataTransfer?.getData(SHAPE_DRAG_MIME)
      const entry = SHAPE_CATALOG.find((s) => s.key === key)
      if (entry) addShapeRef.current(entry, { x: e.clientX, y: e.clientY })
    }
    containerEl.addEventListener('dragover', onDragOver)
    containerEl.addEventListener('drop', onDrop)
    return () => {
      containerEl.removeEventListener('dragover', onDragOver)
      containerEl.removeEventListener('drop', onDrop)
    }
  }, [containerEl, editMode])

  /**
   * Unified pointer handler on each directional quick-add button:
   * - Pointer release with movement < QUICK_ADD_DRAG_THRESHOLD falls through to `onClick` (quick-add).
   * - Dragging >= QUICK_ADD_DRAG_THRESHOLD starts a live drag-to-connect edge from the edge midpoint.
   */
  const startQuickAddPointer = (
    fromId: string,
    side: HandleSide,
    box: Box,
    e: React.PointerEvent
  ): void => {
    if (e.button !== 0 || spacePanning || !containerEl) return
    e.stopPropagation()
    e.preventDefault()
    quickAddDragCleanupRef.current?.()

    const startClientX = e.clientX
    const startClientY = e.clientY
    const startPt = quickAddEdgeMidpoint(box, side)
    let moved = false

    const toLocal = (clientX: number, clientY: number): { x: number; y: number } => {
      const rect = containerEl.getBoundingClientRect()
      return {
        x: clientX - rect.left + containerEl.scrollLeft,
        y: clientY - rect.top + containerEl.scrollTop
      }
    }

    const hitTestNode = (x: number, y: number, excludeId: string): string | null => {
      const pad = 6
      for (const [id, nodeBox] of nodeBoxesRef.current.entries()) {
        if (id === excludeId) continue
        if (
          x >= nodeBox.x - pad &&
          x <= nodeBox.x + nodeBox.width + pad &&
          y >= nodeBox.y - pad &&
          y <= nodeBox.y + nodeBox.height + pad
        ) {
          return id
        }
      }
      return null
    }

    const cleanup = (): void => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      if (quickAddDragCleanupRef.current === cleanup) {
        quickAddDragCleanupRef.current = null
      }
    }

    const onPointerMove = (ev: PointerEvent): void => {
      if (!moved) {
        if (
          Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) <
          QUICK_ADD_DRAG_THRESHOLD
        ) {
          return
        }
        moved = true
        suppressQuickAddClickRef.current = true
        suppressNextClickRef.current = true
        clearQuickAddState()
        setOpenMenu(null)
      }
      const pt = toLocal(ev.clientX, ev.clientY)
      setDragConnect({
        fromId,
        startX: startPt.x,
        startY: startPt.y,
        currentX: pt.x,
        currentY: pt.y,
        targetId: hitTestNode(pt.x, pt.y, fromId)
      })
    }

    const releaseSuppressFlags = (): void => {
      setTimeout(() => {
        suppressQuickAddClickRef.current = false
        suppressNextClickRef.current = false
      }, 0)
    }

    const onPointerUp = (ev: PointerEvent): void => {
      cleanup()
      if (!moved) return
      releaseSuppressFlags()
      const pt = toLocal(ev.clientX, ev.clientY)
      const targetId = hitTestNode(pt.x, pt.y, fromId)
      setDragConnect(null)
      if (targetId && targetId !== fromId) {
        void executeOpRef.current(
          ops.connect,
          { from: fromId, to: targetId },
          { anchorNodeId: fromId }
        )
      }
    }

    const onPointerCancel = (): void => {
      cleanup()
      if (!moved) return
      releaseSuppressFlags()
      setDragConnect(null)
    }

    quickAddDragCleanupRef.current = cleanup
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
  }

  const selectionAnchorBox = useMemo(() => {
    if (!editMode) return null
    if (selection.nodes.length > 0) {
      const boxes = [
        ...selection.nodes.map((id) => nodeBoxes.get(id)),
        ...(selection.clusters ?? []).map((id) => clusterBoxes.get(id))
      ].filter((b): b is Box => Boolean(b))
      return unionBoxes(boxes)
    }
    if (selection.edges.length > 0) {
      const boxes = selection.edges
        .map((idx) => {
          const g = edgeGeoms.get(idx)
          if (!g) return null
          return (
            g.labelBox ?? {
              x: g.midpoint.x - 24,
              y: g.midpoint.y - 12,
              width: 48,
              height: 24,
              cx: g.midpoint.x,
              cy: g.midpoint.y
            }
          )
        })
        .filter((b): b is Box => Boolean(b))
      return unionBoxes(boxes)
    }
    if (selection.clusters?.length) {
      const boxes = selection.clusters
        .map((id) => clusterBoxes.get(id))
        .filter((b): b is Box => Boolean(b))
      return unionBoxes(boxes)
    }
    return null
  }, [
    clusterBoxes,
    editMode,
    edgeGeoms,
    nodeBoxes,
    selection.clusters,
    selection.edges,
    selection.nodes
  ])

  // ONE bounding box around a multi-selection (nodes and subgraphs).
  const groupBox = useMemo(() => {
    const count = selection.nodes.length + (selection.clusters?.length ?? 0)
    if (!editMode || count < 2) return null
    const boxes = [
      ...selection.nodes.map((id) => nodeBoxes.get(id)),
      ...(selection.clusters ?? []).map((id) => clusterBoxes.get(id))
    ].filter((b): b is Box => Boolean(b))
    return unionBoxes(boxes)
  }, [clusterBoxes, editMode, nodeBoxes, selection.clusters, selection.nodes])

  const toolbarPos = useMemo(() => {
    if (!selectionAnchorBox) return null
    // A single selected node always carries 4 directional quick-add handles; keep toolbar clear of top/bottom handles.
    const single = selection.nodes.length === 1 && !selection.edges.length
    const multi = selection.nodes.length + (selection.clusters?.length ?? 0) > 1
    const clearTop = single ? 20 : multi ? 6 : 0
    const clearBottom = single ? 28 : 0
    const placeBelow = selectionAnchorBox.y < 72 + clearTop
    const top = placeBelow
      ? Math.min(
          containerSize.height - 56,
          selectionAnchorBox.y + selectionAnchorBox.height + 10 + clearBottom
        )
      : Math.max(8, selectionAnchorBox.y - 56 - clearTop)
    const halfWidthPad = selection.nodes.length > 0 ? 225 : selection.clusters?.length ? 110 : 190
    const left = clamp(
      selectionAnchorBox.cx,
      halfWidthPad,
      Math.max(halfWidthPad, containerSize.width - halfWidthPad)
    )
    return { left, top }
  }, [
    containerSize.height,
    containerSize.width,
    selection.clusters?.length,
    selection.edges.length,
    selection.nodes.length,
    selectionAnchorBox
  ])

  const primaryNode = selection.nodes.length > 0 ? model.nodes.get(selection.nodes[0]) : undefined
  const currentNodeShape = primaryNode ? normalizeNodeShape(primaryNode.shape) : 'rect'

  const primaryEdgeIndex = selection.edges.length > 0 ? selection.edges[0] : -1
  const primaryEdgeAppearance: EdgeAppearanceInfo = useMemo(() => {
    if (primaryEdgeIndex < 0) {
      return { head: 'arrow', both: false, line: 'normal' }
    }
    return getEdgeAppearance(model, primaryEdgeIndex) as EdgeAppearanceInfo
  }, [model, primaryEdgeIndex])

  // The toolbar icons show the theme default colours too, so resolve them whenever a node is
  // selected (one cheap probe, re-read when the diagram re-renders).
  const hasNodeSelection = selection.nodes.length > 0
  const nodeThemeDefaults = useMemo(
    () => (hasNodeSelection ? readNodeThemeDefaults(svgRoot) : null),
    // `model` changes whenever the diagram (and its theme) re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasNodeSelection, svgRoot, model]
  )
  const primaryNodeEl = hasNodeSelection ? (located?.nodes.get(selection.nodes[0]) ?? null) : null
  // Effective rendered colours (classDef / linkStyle-independent / themeVariables / style elsewhere),
  // read once per selection + render.
  const primaryEffectiveStyle = useMemo(
    () => readEffectiveNodeStyle(primaryNodeEl),
    // `model` changes whenever the diagram re-renders (theme included); `primaryNodeEl` is the live node.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [primaryNodeEl, svgRoot, model]
  )
  const primaryLinkState = useMemo(() => {
    if (selection.nodes.length !== 1) return { link: null, blockedReason: null }
    const ctx = buildOpContext(text)
    return {
      link: getNodeLink(ctx, selection.nodes[0]),
      blockedReason: nodeLinkBlockReason(ctx, selection.nodes[0])
    }
  }, [text, selection.nodes])
  const primaryNodeStyle = parseStyleProps(
    model.styles.findLast((style) => style.targetId === selection.nodes[0])?.styles
  )
  const primaryEdgeStyle = parseStyleProps(
    model.linkStyles.findLast(
      (style) => !style.isDefault && style.indices.includes(selection.edges[0])
    )?.styles
  )
  const primaryClusterId =
    selection.clusters?.length === 1 && selection.nodes.length === 0 && selection.edges.length === 0
      ? selection.clusters[0]
      : null
  const primaryCluster = primaryClusterId
    ? model.subgraphs.find((subgraph) => subgraph.id === primaryClusterId)
    : undefined

  const dragEndPoint = useMemo(() => {
    if (!dragConnect) return null
    if (dragConnect.targetId) {
      const targetBox = nodeBoxes.get(dragConnect.targetId)
      if (targetBox) return { x: targetBox.cx, y: targetBox.cy }
    }
    return { x: dragConnect.currentX, y: dragConnect.currentY }
  }, [dragConnect, nodeBoxes])

  return (
    <div
      ref={overlayRef}
      className={`canvas-overlay ${editMode ? 'is-edit-mode' : ''} ${spacePanning ? 'is-space-pan' : ''} ${connectFromId ? 'is-connect-mode' : ''}`}
      data-testid="canvas-overlay"
      aria-label="Diagram visual editor overlay"
    >
      {(showModeToggle || leadingControls) && (
        <div className="canvas-mode-bar panzoom-exclude">
          {leadingControls}
          {showModeToggle && (
            <>
              <button
                type="button"
                className={`canvas-mode-pill ${editMode ? 'is-active' : ''}`}
                aria-pressed={editMode}
                aria-label={editMode ? 'Exit edit mode' : 'Enter edit mode'}
                title={
                  readOnlyReason ??
                  (editMode ? 'Switch to read-only preview' : 'Edit diagram visually')
                }
                disabled={Boolean(readOnlyReason)}
                onClick={() => setEditMode(!editMode)}
              >
                <span className="canvas-mode-dot" aria-hidden="true" />
                {readOnlyReason ? 'Read-only' : editMode ? 'Edit Mode' : 'Edit'}
              </button>

              {editMode && (
                <select
                  className="canvas-direction-select"
                  aria-label="Flowchart direction"
                  value={model.direction ?? 'TB'}
                  onChange={(e) => {
                    const dir = e.target.value as FlowDirection
                    void (async () => {
                      if (layoutMode !== 'manual' || !layoutForText) {
                        await executeOp(ops.setDirection, { direction: dir })
                        return
                      }
                      // Manual positions would mask the new direction: lay the candidate text out
                      // first, then commit direction edit + positions as one undoable transaction.
                      const base = editorView ? editorView.state.doc.toString() : text
                      let positions: PositionMap = {}
                      try {
                        const candidate = await runOp(
                          base,
                          ops.setDirection,
                          { direction: dir },
                          { verify }
                        )
                        if (candidate.ok) positions = await layoutForText(candidate.nextText)
                      } catch (err) {
                        console.error('Direction layout failed', err)
                      }
                      const hasLayout = Object.keys(positions).length > 0
                      await executeOp(
                        ops.setDirection,
                        { direction: dir },
                        hasLayout
                          ? {
                              extraEffects: () => [setPositionsEffect.of(clonePositions(positions))]
                            }
                          : undefined
                      )
                    })()
                  }}
                >
                  {DIRECTIONS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.id} · {d.label}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
        </div>
      )}

      {editMode && (
        <ShapeSidebar
          onAddShape={(entry) => addShape(entry)}
          selectedNodeCount={selection.nodes.length}
          onAddSubgraph={() => {
            if (selection.nodes.length === 0) return
            void executeOp(
              ops.createSubgraph,
              { ids: selection.nodes, title: 'Group' },
              { nextSelectionFallback: { nodes: selection.nodes, edges: [] } }
            )
          }}
        />
      )}

      {editMode && connectFromId && (
        <div className="canvas-connect-hint panzoom-exclude" role="status">
          Click a node to connect · Esc to cancel
        </div>
      )}

      {editMode && (
        <>
          {/* Subgraph cluster hit boxes render below edges, edge labels, and nodes so members stay selectable. */}
          {Array.from(clusterBoxes.entries())
            .sort((a, b) => b[1].width * b[1].height - a[1].width * a[1].height)
            .map(([clusterId, box]) => {
              const isSelected = selection.clusters?.includes(clusterId) ?? false
              return (
                <div
                  key={`cluster-${clusterId}`}
                  role="button"
                  tabIndex={0}
                  data-cluster-id={clusterId}
                  aria-label={`Subgraph ${clusterId}: ${model.subgraphs.find((s) => s.id === clusterId)?.title ?? clusterId}`}
                  aria-pressed={isSelected}
                  className={`canvas-cluster-hit panzoom-exclude ${isSelected ? 'is-selected' : ''}`}
                  style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || spacePanning) return
                    const additive = e.shiftKey || e.metaKey || e.ctrlKey
                    if (!additive) {
                      const rect = e.currentTarget.getBoundingClientRect()
                      const scale = safePanzoomScale(panzoomTransform.scale)
                      const lx = e.clientX - rect.left
                      const ly = e.clientY - rect.top
                      const edge = 8
                      const inZone =
                        ly <= Math.max(28, 32 * scale) ||
                        ly >= rect.height - edge ||
                        lx <= edge ||
                        lx >= rect.width - edge
                      if ((isSelected || inZone) && startMoveDrag({ clusterId }, e)) return
                    }
                    e.stopPropagation()
                    e.preventDefault()
                    startMarquee(e.clientX, e.clientY, additive)
                  }}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (suppressNextClickRef.current) return
                    if (e.shiftKey || e.metaKey || e.ctrlKey) {
                      const cur = selection.clusters ?? []
                      updateSelection({
                        nodes: selection.nodes,
                        edges: selection.edges,
                        clusters: cur.includes(clusterId)
                          ? cur.filter((id) => id !== clusterId)
                          : [...cur, clusterId]
                      })
                      return
                    }
                    updateSelection({ nodes: [], edges: [], clusters: [clusterId] })
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    updateSelection({ nodes: [], edges: [], clusters: [clusterId] })
                    openClusterInlineEdit(clusterId)
                  }}
                />
              )
            })}

          {/* SVG layer for edge hit paths, highlights, and connection drag preview */}
          <svg className="canvas-overlay-svg" aria-hidden="false">
            <defs>
              <marker
                id="canvas-connect-arrow"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M 1 1 L 7 4 L 1 7 z" fill="var(--accent)" />
              </marker>
            </defs>

            {Array.from(edgeGeoms.entries()).map(([edgeIndex, geom]) => {
              const d = pointsToSvgPath(geom.points, geom.fallbackBox)
              const isSelected = selection.edges.includes(edgeIndex)
              const isHovered = hoveredEdgeIdx === edgeIndex
              const edgeInfo = model.edges[edgeIndex]
              const edgeLabel = edgeInfo
                ? `Edge ${edgeInfo.from} to ${edgeInfo.to}${edgeInfo.label ? `: ${edgeInfo.label}` : ''}`
                : `Edge ${edgeIndex}`

              return (
                <g key={edgeIndex}>
                  {(isSelected || isHovered) && (
                    <path
                      d={d}
                      className={`canvas-edge-highlight ${isSelected ? 'is-selected' : 'is-hovered'}`}
                    />
                  )}
                  <path
                    d={d}
                    className="canvas-edge-hit panzoom-exclude"
                    role="button"
                    aria-label={edgeLabel}
                    aria-pressed={isSelected}
                    onMouseEnter={() => setHoveredEdgeIdx(edgeIndex)}
                    onMouseLeave={() =>
                      setHoveredEdgeIdx((prev) => (prev === edgeIndex ? null : prev))
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      if (e.shiftKey) {
                        const exists = selection.edges.includes(edgeIndex)
                        updateSelection({
                          nodes: selection.nodes,
                          edges: exists
                            ? selection.edges.filter((idx) => idx !== edgeIndex)
                            : [...selection.edges, edgeIndex]
                        })
                      } else {
                        updateSelection({ nodes: [], edges: [edgeIndex] })
                      }
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      updateSelection({ nodes: [], edges: [edgeIndex] })
                      openEdgeInlineEdit(edgeIndex)
                    }}
                  />
                </g>
              )
            })}

            {quickAddGhost && (
              <g className="canvas-quick-add-ghost-edge" data-testid="quick-add-ghost-edge">
                <path className="canvas-ghost-arrow-shaft" d={quickAddGhost.shaftPath} />
                <path className="canvas-ghost-arrow-head" d={quickAddGhost.headPath} />
              </g>
            )}

            {dragConnect && dragEndPoint && (
              <line
                className="canvas-connect-preview"
                x1={dragConnect.startX}
                y1={dragConnect.startY}
                x2={dragEndPoint.x}
                y2={dragEndPoint.y}
                markerEnd="url(#canvas-connect-arrow)"
              />
            )}
          </svg>

          {/* Ghost node preview when hovering/focusing a directional quick-add handle */}
          {quickAddGhost && (
            <div
              className="canvas-ghost-node"
              data-testid="quick-add-ghost-node"
              data-ghost-side={quickAddGhost.side}
              aria-hidden="true"
              style={{
                left: quickAddGhost.box.x,
                top: quickAddGhost.box.y,
                width: quickAddGhost.box.width,
                height: quickAddGhost.box.height
              }}
            />
          )}

          {/* Edge label hit boxes */}
          {Array.from(edgeGeoms.entries()).map(([edgeIndex, geom]) => {
            if (!geom.labelBox) return null
            const isSelected = selection.edges.includes(edgeIndex)
            return (
              <div
                key={`edge-lbl-${edgeIndex}`}
                data-edge-label-index={edgeIndex}
                className="canvas-node-hit canvas-edge-label-hit panzoom-exclude"
                style={{
                  left: geom.labelBox.x - 3,
                  top: geom.labelBox.y - 2,
                  width: geom.labelBox.width + 6,
                  height: geom.labelBox.height + 4
                }}
                aria-hidden="true"
                onMouseEnter={() => setHoveredEdgeIdx(edgeIndex)}
                onMouseLeave={() => setHoveredEdgeIdx((prev) => (prev === edgeIndex ? null : prev))}
                onClick={(e) => {
                  e.stopPropagation()
                  if (e.shiftKey) {
                    updateSelection({
                      nodes: selection.nodes,
                      edges: isSelected
                        ? selection.edges.filter((idx) => idx !== edgeIndex)
                        : [...selection.edges, edgeIndex]
                    })
                  } else {
                    updateSelection({ nodes: [], edges: [edgeIndex] })
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  updateSelection({ nodes: [], edges: [edgeIndex] })
                  openEdgeInlineEdit(edgeIndex)
                }}
              />
            )
          })}

          {/* Node hit boxes */}
          {Array.from(nodeBoxes.entries()).map(([nodeId, box]) => {
            const isSelected = selection.nodes.includes(nodeId)
            const isHovered = hoveredNodeId === nodeId && !dragConnect
            const isDropTarget = dragConnect?.targetId === nodeId
            const nodeModel = model.nodes.get(nodeId)

            return (
              <div
                key={nodeId}
                role="button"
                tabIndex={0}
                data-node-id={nodeId}
                aria-label={`Node ${nodeId}: ${nodeModel?.label ?? nodeId}`}
                aria-pressed={isSelected}
                className={`canvas-node-hit panzoom-exclude ${isSelected ? 'is-selected' : ''} ${isHovered ? 'is-hovered' : ''} ${isDropTarget ? 'is-drop-target' : ''} ${layoutMode === 'manual' ? 'is-draggable' : ''} ${draggingNodeId === nodeId ? 'is-dragging' : ''} ${inlineEdit?.kind === 'node' && inlineEdit.nodeId === nodeId ? 'is-editing' : ''}`}
                style={{
                  left: box.x,
                  top: box.y,
                  width: box.width,
                  height: box.height
                }}
                onMouseEnter={() => setHoveredNodeId(nodeId)}
                onMouseLeave={() => setHoveredNodeId((prev) => (prev === nodeId ? null : prev))}
                onPointerDown={(e) => startMoveDrag({ nodeId }, e)}
                onClick={(e) => {
                  e.stopPropagation()
                  if (suppressNextClickRef.current) return
                  if (connectFromId) {
                    const fromId = connectFromId
                    setConnectFromId(null)
                    if (nodeId !== fromId) {
                      void executeOp(
                        ops.connect,
                        { from: fromId, to: nodeId },
                        { anchorNodeId: fromId }
                      )
                    }
                    return
                  }
                  if (e.shiftKey || e.metaKey || e.ctrlKey) {
                    const exists = selection.nodes.includes(nodeId)
                    updateSelection({
                      nodes: exists
                        ? selection.nodes.filter((id) => id !== nodeId)
                        : [...selection.nodes, nodeId],
                      edges: selection.edges,
                      clusters: selection.clusters
                    })
                  } else {
                    updateSelection({ nodes: [nodeId], edges: [] })
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  updateSelection({ nodes: [nodeId], edges: [] })
                  openNodeInlineEdit(nodeId)
                }}
              />
            )
          })}

          {/* Multi-selection: ONE bounding box with 4 corner handles (each node keeps its outline) */}
          {groupBox && (
            <div
              className="canvas-selection-bbox"
              data-testid="canvas-selection-bbox"
              aria-hidden="true"
              style={{
                left: groupBox.x,
                top: groupBox.y,
                width: groupBox.width,
                height: groupBox.height
              }}
            >
              <span className="canvas-selection-corner is-tl" />
              <span className="canvas-selection-corner is-tr" />
              <span className="canvas-selection-corner is-bl" />
              <span className="canvas-selection-corner is-br" />
            </div>
          )}

          {/* Marquee selection rectangle */}
          {marquee && (
            <div
              className="canvas-marquee"
              data-testid="canvas-marquee"
              aria-hidden="true"
              style={{
                left: marquee.x,
                top: marquee.y,
                width: marquee.width,
                height: marquee.height
              }}
            />
          )}

          {/* 4 side handles + '+' addNode button on single selected node */}
          {singleNodeId && singleNodeBox && !inlineEdit && onCommitNodeResize && (
            <>
              {RESIZE_EDGES.map((h) => {
                const horizontal = h === 't' || h === 'b'
                const z = RESIZE_EDGE_ZONE
                const inset = z + 2
                return (
                  <div
                    key={`resize-${h}`}
                    className={`canvas-resize-edge is-${h} panzoom-exclude`}
                    data-resize-handle={h}
                    aria-hidden="true"
                    style={{
                      left: horizontal
                        ? singleNodeBox.x + inset
                        : singleNodeBox.x + (h === 'r' ? singleNodeBox.width : 0) - z / 2,
                      top: horizontal
                        ? singleNodeBox.y + (h === 'b' ? singleNodeBox.height : 0) - z / 2
                        : singleNodeBox.y + inset,
                      width: horizontal ? Math.max(0, singleNodeBox.width - 2 * inset) : z,
                      height: horizontal ? z : Math.max(0, singleNodeBox.height - 2 * inset)
                    }}
                    onPointerDown={(e) => startResize(h, e)}
                    onClick={(e) => e.stopPropagation()}
                  />
                )
              })}
              {RESIZE_CORNERS.map((h) => (
                <button
                  key={`resize-${h}`}
                  type="button"
                  tabIndex={-1}
                  className={`canvas-resize-corner is-${h} panzoom-exclude`}
                  data-resize-handle={h}
                  aria-label={`Resize ${singleNodeId}`}
                  style={{
                    left: singleNodeBox.x + (h === 'tr' || h === 'br' ? singleNodeBox.width : 0),
                    top: singleNodeBox.y + (h === 'bl' || h === 'br' ? singleNodeBox.height : 0)
                  }}
                  onPointerDown={(e) => startResize(h, e)}
                  onClick={(e) => e.stopPropagation()}
                />
              ))}
            </>
          )}
          {singleNodeId &&
            singleNodeBox &&
            !inlineEdit &&
            !draggingNodeId &&
            !resizingId &&
            !dragConnect && (
              <>
                {QUICK_ADD_SIDES.map((side) => {
                  const pt = quickAddHandleCoords(singleNodeBox, side)
                  const primary = side === primaryAddSide
                  const isActive = quickAddHoverSide === side
                  const isNearby = !isActive && quickAddNearSide === side
                  return (
                    <button
                      key={side}
                      type="button"
                      className={`canvas-quick-add panzoom-exclude${isActive ? ' is-active' : isNearby ? ' is-nearby' : ''}`}
                      data-add-side={side}
                      data-handle-side={side}
                      aria-label={
                        primary
                          ? `Add node after ${singleNodeId}`
                          : `Add node ${side} of ${singleNodeId}`
                      }
                      title={`Click to add node (${side}) · Drag to connect`}
                      style={{ left: pt.x, top: pt.y }}
                      onMouseEnter={() => setQuickAddPointerSide(side)}
                      onMouseLeave={() =>
                        setQuickAddPointerSide((prev) => (prev === side ? null : prev))
                      }
                      onFocus={() => setQuickAddFocusSide(side)}
                      onBlur={() => setQuickAddFocusSide((prev) => (prev === side ? null : prev))}
                      onPointerDown={(e) =>
                        startQuickAddPointer(singleNodeId, side, singleNodeBox, e)
                      }
                      onClick={(e) => {
                        e.stopPropagation()
                        if (suppressQuickAddClickRef.current) {
                          suppressQuickAddClickRef.current = false
                          return
                        }
                        clearQuickAddState()
                        addConnectedNode(singleNodeId, side)
                      }}
                    >
                      <span className="canvas-quick-add-dot" aria-hidden="true">
                        <QuickAddArrow side={side} />
                      </span>
                    </button>
                  )
                })}
              </>
            )}

          {/* Inline label editor */}
          {inlineEdit && (
            <div
              ref={inlineEditorRef}
              className={`canvas-inline-editor panzoom-exclude ${inlineEdit.kind === 'edge' ? 'is-edge-edit' : ''}`}
              style={{
                background:
                  inlineEdit.kind === 'edge' || inlineEdit.overflowing
                    ? inlineEdit.fillBg
                    : 'transparent',
                borderRadius:
                  inlineEdit.kind === 'edge' || inlineEdit.overflowing
                    ? 6 * safePanzoomScale(panzoomTransform.scale)
                    : undefined,
                padding:
                  inlineEdit.kind === 'edge' || inlineEdit.overflowing
                    ? `${2 * safePanzoomScale(panzoomTransform.scale)}px ${6 * safePanzoomScale(panzoomTransform.scale)}px`
                    : '0px'
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div
                ref={inlineContentRef}
                contentEditable
                suppressContentEditableWarning
                spellCheck={false}
                role="textbox"
                aria-multiline="true"
                aria-label={
                  inlineEdit.kind === 'node'
                    ? 'Edit node label'
                    : inlineEdit.kind === 'edge'
                      ? 'Edit edge label'
                      : 'Rename subgraph'
                }
                className="canvas-inline-content"
                style={{
                  fontFamily: inlineEdit.fontFamily,
                  fontSize: `${inlineEdit.baseFontSizeSvg * safePanzoomScale(panzoomTransform.scale)}px`,
                  fontWeight: inlineEdit.fontWeight,
                  lineHeight:
                    inlineEdit.baseLineHeight.kind === 'px'
                      ? `${inlineEdit.baseLineHeight.valueSvg * safePanzoomScale(panzoomTransform.scale)}px`
                      : inlineEdit.baseLineHeight.value,
                  color: inlineEdit.color
                }}
                onInput={(e) => {
                  const el = e.currentTarget
                  const scale = safePanzoomScale(panzoomTransform.scale)
                  const geom = inlineGeomRef.current
                  const overflows = geom
                    ? el.scrollHeight > geom.height + 2 * scale ||
                      el.scrollWidth > geom.width + 2 * scale
                    : false
                  if (overflows !== inlineEdit.overflowing) {
                    setInlineEdit((prev) => (prev ? { ...prev, overflowing: overflows } : null))
                  }
                }}
                onPaste={(e) => {
                  e.preventDefault()
                  const plain = e.clipboardData.getData('text/plain')
                  if (!plain) return
                  if (typeof document.execCommand === 'function') {
                    document.execCommand('insertText', false, plain)
                  } else {
                    const sel = window.getSelection()
                    if (sel && sel.rangeCount > 0) {
                      const range = sel.getRangeAt(0)
                      range.deleteContents()
                      range.insertNode(document.createTextNode(plain))
                      range.collapse(false)
                    }
                  }
                }}
                onKeyDown={(e) => {
                  const mod = e.metaKey || e.ctrlKey
                  if (
                    mod &&
                    !e.altKey &&
                    ((!e.shiftKey &&
                      (e.key === '=' || e.key === '-' || e.key === '0' || e.key === '9')) ||
                      e.key === '+')
                  ) {
                    return
                  }
                  e.stopPropagation()
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    cancelInlineEdit()
                    return
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void commitInlineEdit()
                    return
                  }
                  if (e.key === 'Enter' && e.shiftKey) {
                    e.preventDefault()
                    if (typeof document.execCommand === 'function') {
                      document.execCommand('insertLineBreak')
                    } else {
                      const sel = window.getSelection()
                      if (sel && sel.rangeCount > 0) {
                        const range = sel.getRangeAt(0)
                        range.deleteContents()
                        const br = document.createElement('br')
                        range.insertNode(br)
                        range.setStartAfter(br)
                        range.collapse(true)
                        sel.removeAllRanges()
                        sel.addRange(range)
                      }
                    }
                    return
                  }
                  if (mod && !inlineEdit.isMarkdown) {
                    const k = e.key.toLowerCase()
                    if (k === 'b' || k === 'i' || k === 'u') {
                      e.preventDefault()
                      const cmd = k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline'
                      if (typeof document.execCommand === 'function') {
                        document.execCommand(cmd)
                      }
                    }
                  }
                }}
                onBlur={() => {
                  void commitInlineEdit()
                }}
              />
            </div>
          )}

          {/* Contextual floating toolbar */}
          {toolbarPos &&
            (selection.nodes.length > 0 || selection.edges.length > 0 || primaryCluster) &&
            !dragConnect && (
              <div
                className="canvas-floating-toolbar panzoom-exclude"
                role="toolbar"
                aria-label="Selection actions"
                style={{ left: toolbarPos.left, top: toolbarPos.top }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                {primaryCluster ? (
                  <ClusterToolbar
                    direction={primaryCluster.direction as FlowDirection | undefined}
                    onRename={() => openClusterInlineEdit(primaryCluster.id)}
                    directionIgnored={isSubgraphDirectionIgnored(model, primaryCluster.id)}
                    onChangeDirection={(direction) => {
                      const clusterId = primaryCluster.id
                      void (async () => {
                        // Manual positions would mask the new direction: lay the edited text out,
                        // then re-arrange only this subgraph's nodes (kept in place) in the same
                        // undoable transaction. Mermaid ignores the direction while the subgraph
                        // links outside, so there is nothing to re-arrange then.
                        let positions: PositionMap | null = null
                        if (
                          layoutMode === 'manual' &&
                          layoutForText &&
                          manualPositions &&
                          !isSubgraphDirectionIgnored(model, clusterId)
                        ) {
                          try {
                            const base = editorView ? editorView.state.doc.toString() : text
                            const candidate = await runOp(
                              base,
                              ops.setSubgraphDirection,
                              { id: clusterId, direction },
                              { verify }
                            )
                            if (candidate.ok) {
                              const members = subgraphDescendants(model.subgraphs, clusterId).nodes
                              positions = relayoutMembers(
                                manualPositions,
                                await layoutForText(candidate.nextText),
                                members
                              )
                            }
                          } catch (err) {
                            console.error('Subgraph direction layout failed', err)
                          }
                        }
                        const next = positions
                        await executeOp(
                          ops.setSubgraphDirection,
                          { id: clusterId, direction },
                          {
                            nextSelectionFallback: {
                              nodes: [],
                              edges: [],
                              clusters: [clusterId]
                            },
                            ...(next
                              ? {
                                  extraEffects: () => [setPositionsEffect.of(clonePositions(next))]
                                }
                              : {})
                          }
                        )
                      })()
                    }}
                    onUngroup={() => {
                      void executeOp(
                        ops.ungroupSubgraph,
                        { id: primaryCluster.id },
                        { nextSelectionFallback: EMPTY_SELECTION }
                      )
                    }}
                  />
                ) : selection.nodes.length > 0 ? (
                  <NodeToolbar
                    selectedNodeIds={selection.nodes}
                    currentNodeShape={currentNodeShape}
                    primaryNodeStyle={primaryNodeStyle}
                    effectiveStyle={primaryEffectiveStyle}
                    themeDefaults={nodeThemeDefaults}
                    subgraphs={model.subgraphs}
                    openMenu={openMenu as NodeMenuKind}
                    connectModeActive={connectFromId !== null}
                    link={primaryLinkState.link}
                    linkBlockedReason={primaryLinkState.blockedReason}
                    onSetLink={(value) => {
                      setOpenMenu(null)
                      if (selection.nodes.length === 1) {
                        void executeOp(ops.setNodeLink, { id: selection.nodes[0], ...value })
                      }
                    }}
                    onRemoveLink={() => {
                      setOpenMenu(null)
                      if (selection.nodes.length === 1) {
                        void executeOp(ops.removeNodeLink, { id: selection.nodes[0] })
                      }
                    }}
                    onToggleMenu={(m) => setOpenMenu((prev) => (prev === m ? null : m))}
                    onCloseMenu={() => setOpenMenu(null)}
                    onSelectShape={(shape) => {
                      void executeOpForNodes(ops.setShape, selection.nodes, (id) => ({
                        id,
                        shape
                      }))
                    }}
                    onApplyStyle={(props) => {
                      void executeOpForNodes(ops.setNodeStyle, selection.nodes, (id) => ({
                        id,
                        props: props
                          ? withDerivedStroke(props, {
                              declared: parseStyleProps(
                                model.styles
                                  .filter((st) => st.targetId === id)
                                  .map((st) => st.styles)
                                  .join(',')
                              ),
                              effective: readEffectiveNodeStyle(located?.nodes.get(id) ?? null),
                              defaultFill: nodeThemeDefaults?.fill,
                              defaultStroke: nodeThemeDefaults?.stroke
                            })
                          : props
                      }))
                    }}
                    onToggleConnectMode={() => {
                      if (selection.nodes.length === 1) {
                        setOpenMenu(null)
                        setConnectFromId((prev) => (prev ? null : selection.nodes[0]))
                      }
                    }}
                    onCreateSubgraph={() => {
                      void executeOp(
                        ops.createSubgraph,
                        { ids: selection.nodes, title: 'Group' },
                        { nextSelectionFallback: { nodes: selection.nodes, edges: [] } }
                      )
                    }}
                    onMoveToSubgraph={(subgraphId) => {
                      void executeOp(ops.moveToSubgraph, {
                        ids: selection.nodes,
                        subgraphId
                      })
                    }}
                    onDuplicate={() => {
                      if (selection.nodes.length === 1) {
                        const nodeId = selection.nodes[0]
                        void executeOp(ops.duplicateNode, { id: nodeId }, { anchorNodeId: nodeId })
                      }
                    }}
                    onResetSize={
                      selection.nodes.length === 1 &&
                      onCommitNodeResize &&
                      manualPositions?.[selection.nodes[0]]?.w
                        ? () => {
                            const id = selection.nodes[0]
                            const el = located?.nodes.get(id)
                            if (el && containerEl) {
                              const box = bbox(el, containerEl)
                              anchorRef.current = {
                                nodeId: id,
                                beforeCenter: { cx: box.cx, cy: box.cy },
                                prevLocated: located
                              }
                            }
                            onCommitNodeResize(id, null)
                          }
                        : undefined
                    }
                    onShowInCode={revealSelectionInCode}
                    onDelete={() => {
                      void deleteSelected()
                    }}
                  />
                ) : (
                  <EdgeToolbar
                    selectedEdgeCount={selection.edges.length}
                    appearance={primaryEdgeAppearance}
                    primaryEdgeStyle={primaryEdgeStyle}
                    edgeCurves={EDGE_CURVES as readonly EdgeCurve[]}
                    openMenu={openMenu as EdgeMenuKind}
                    onToggleMenu={(m) => setOpenMenu((prev) => (prev === m ? null : m))}
                    onCloseMenu={() => setOpenMenu(null)}
                    onEditLabel={() => {
                      if (selection.edges.length === 1) {
                        openEdgeInlineEdit(selection.edges[0])
                      }
                    }}
                    onSetArrow={(head, both) => {
                      void executeOpForEdges(
                        ops.setEdgeArrow,
                        selection.edges,
                        (index) => ({ index, head, both }),
                        'setEdgeArrow'
                      )
                    }}
                    onSetLine={(line) => {
                      void executeOpForEdges(
                        ops.setEdgeLine,
                        selection.edges,
                        (index) => ({ index, line }),
                        'setEdgeLine'
                      )
                    }}
                    onApplyStyle={(props) => {
                      void executeOpForEdges(
                        ops.setEdgeStyle,
                        selection.edges,
                        (index) => ({ index, props }),
                        'setEdgeStyle'
                      )
                    }}
                    onSetAnimation={(mode) => {
                      void executeOpForEdges(
                        ops.setEdgeMeta,
                        selection.edges,
                        (index) => ({
                          index,
                          animate: mode === 'off' ? null : true,
                          animation: mode === 'off' ? null : mode
                        }),
                        'setEdgeMeta'
                      )
                    }}
                    onSetCurve={(curve) => {
                      void executeOpForEdges(
                        ops.setEdgeMeta,
                        selection.edges,
                        (index) => ({ index, curve }),
                        'setEdgeMeta'
                      )
                    }}
                    onShowInCode={revealSelectionInCode}
                    onDelete={() => {
                      void deleteSelected()
                    }}
                  />
                )}
              </div>
            )}

          {opError && (
            <div className="canvas-error-toast panzoom-exclude" role="alert">
              <span>{opError}</span>
              <button
                type="button"
                className="canvas-error-dismiss"
                aria-label="Dismiss canvas error"
                onClick={() => setOpError(null)}
              >
                ×
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function viewReplaceDoc(
  view: EditorView,
  prevText: string,
  nextText: string,
  effects?: readonly StateEffect<unknown>[]
): boolean {
  return dispatchPatches(view, [{ from: 0, to: prevText.length, insert: nextText }], {
    expectedDoc: prevText,
    effects
  })
}
