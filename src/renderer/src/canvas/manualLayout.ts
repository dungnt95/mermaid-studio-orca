import { hashContent } from '../../../core/fence'
import {
  removeNodes,
  renameNode,
  setBlockMode,
  setPositions,
  type LayoutMode,
  type LayoutSidecar,
  type NodePosition
} from '../../../core/layout'
import type { PositionMap } from '../layout'

export const MANUAL_GRID_SIZE = 8
const MAX_POSITION_HISTORY = 50

export function snapToGrid(value: number, grid = MANUAL_GRID_SIZE): number {
  if (grid <= 0) return value
  const snapped = Math.round(value / grid) * grid
  return snapped === 0 ? 0 : snapped
}

export function clonePositions(positions: PositionMap): PositionMap {
  const out: PositionMap = {}
  for (const [id, pos] of Object.entries(positions)) {
    if (Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      out[id] =
        pos.w && pos.h && pos.w > 0 && pos.h > 0
          ? { x: pos.x, y: pos.y, w: pos.w, h: pos.h }
          : { x: pos.x, y: pos.y }
    }
  }
  return out
}

export function positionsEqual(a: PositionMap, b: PositionMap): boolean {
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const k of keysA) {
    const pa = a[k]
    const pb = b[k]
    if (!pb || pa.x !== pb.x || pa.y !== pb.y || pa.w !== pb.w || pa.h !== pb.h) return false
  }
  return true
}

/**
 * Intersects a ray from `(cx, cy)` toward `(tx, ty)` with an axis-aligned box
 * centered at `(cx, cy)` with half-dimensions `(hw, hh)`.
 */
export function intersectBoxBoundary(
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  tx: number,
  ty: number
): NodePosition {
  const dx = tx - cx
  const dy = ty - cy
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
    return { x: cx, y: cy }
  }
  const sx = Math.abs(dx) > 1e-6 ? hw / Math.abs(dx) : Infinity
  const sy = Math.abs(dy) > 1e-6 ? hh / Math.abs(dy) : Infinity
  const t = Math.min(1, sx, sy)
  return {
    x: cx + dx * t,
    y: cy + dy * t
  }
}

export interface PositionHistoryStack {
  undoStack: PositionMap[]
  redoStack: PositionMap[]
}

export function createPositionHistory(): PositionHistoryStack {
  return { undoStack: [], redoStack: [] }
}

export function pushPositionSnapshot(
  history: PositionHistoryStack,
  snapshot: PositionMap
): PositionHistoryStack {
  const nextUndo = [...history.undoStack, clonePositions(snapshot)]
  if (nextUndo.length > MAX_POSITION_HISTORY) {
    nextUndo.shift()
  }
  return { undoStack: nextUndo, redoStack: [] }
}

export function undoPositionSnapshot(
  history: PositionHistoryStack,
  current: PositionMap
): { nextPositions: PositionMap; nextHistory: PositionHistoryStack } | null {
  if (history.undoStack.length === 0) return null
  const prev = history.undoStack[history.undoStack.length - 1]
  return {
    nextPositions: clonePositions(prev),
    nextHistory: {
      undoStack: history.undoStack.slice(0, -1),
      redoStack: [...history.redoStack, clonePositions(current)].slice(-MAX_POSITION_HISTORY)
    }
  }
}

export function redoPositionSnapshot(
  history: PositionHistoryStack,
  current: PositionMap
): { nextPositions: PositionMap; nextHistory: PositionHistoryStack } | null {
  if (history.redoStack.length === 0) return null
  const next = history.redoStack[history.redoStack.length - 1]
  return {
    nextPositions: clonePositions(next),
    nextHistory: {
      undoStack: [...history.undoStack, clonePositions(current)].slice(-MAX_POSITION_HISTORY),
      redoStack: history.redoStack.slice(0, -1)
    }
  }
}

export function updateSidecarPositions(
  sidecar: LayoutSidecar,
  blockIndex: number,
  diagramText: string,
  positions: PositionMap,
  mode: LayoutMode
): LayoutSidecar {
  return setPositions(sidecar, { index: blockIndex, hash: hashContent(diagramText) }, positions, {
    mode,
    replace: true
  })
}

export function updateSidecarMode(
  sidecar: LayoutSidecar,
  blockIndex: number,
  diagramText: string,
  positions: PositionMap,
  mode: LayoutMode
): LayoutSidecar {
  const existing = sidecar.blocks.find((b) => b.key.index === blockIndex)
  if (!existing) {
    return setPositions(sidecar, { index: blockIndex, hash: hashContent(diagramText) }, positions, {
      mode,
      replace: true
    })
  }
  return setBlockMode(sidecar, blockIndex, mode)
}

export function updateSidecarRemovedNodes(
  sidecar: LayoutSidecar,
  blockIndex: number,
  nodeIds: readonly string[]
): LayoutSidecar {
  return removeNodes(sidecar, blockIndex, nodeIds)
}

export function updateSidecarRenamedNode(
  sidecar: LayoutSidecar,
  blockIndex: number,
  oldId: string,
  newId: string
): LayoutSidecar {
  return renameNode(sidecar, blockIndex, oldId, newId)
}

/**
 * Auto → Manual switch record. `before`/`after` are the editor positions field around the switch
 * (what undo/redo restores); `stored` is the block's saved sidecar positions that undo keeps intact.
 */
export interface ManualSwitch {
  before: PositionMap
  after: PositionMap
  stored: PositionMap
}

/** Entering Manual from Auto always adopts what is rendered; only without a render fall back to stored. */
export function resolveManualEntryPositions(
  existing: PositionMap,
  rendered: PositionMap | undefined
): PositionMap {
  return clonePositions(rendered ?? existing)
}

const MAX_MANUAL_SWITCHES = 20

export function pushManualSwitch(list: ManualSwitch[], entry: ManualSwitch): void {
  list.push(entry)
  if (list.length > MAX_MANUAL_SWITCHES) list.splice(0, list.length - MAX_MANUAL_SWITCHES)
}

/**
 * A non-sidecar positions change produced by undo/redo across a switch: Manual + positions equal to
 * a switch's `before` means undo (back to Auto); Auto + equal to `after` means redo.
 */
export function findManualSwitchTransition(
  list: readonly ManualSwitch[],
  mode: LayoutMode,
  positions: PositionMap
): { to: LayoutMode; entry: ManualSwitch } | undefined {
  for (let i = list.length - 1; i >= 0; i--) {
    const entry = list[i]
    if (mode === 'manual' && positionsEqual(entry.before, positions)) return { to: 'auto', entry }
    if (mode === 'auto' && positionsEqual(entry.after, positions)) return { to: 'manual', entry }
  }
  return undefined
}
