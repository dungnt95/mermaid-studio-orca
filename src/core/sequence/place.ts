import { boundaryParent } from './ops'
import type { SeqModel } from './model'

/**
 * Vertical placement: turns a drop height into a statement boundary. `ys` maps statement
 * indices to the rendered y of messages/notes (event rows) and of block start / else / end
 * lines (any consistent unit, e.g. SVG or viewport pixels). Block lines missing from `ys`
 * (rect blocks, unmatched else lines) are estimated from their neighbours.
 */
export type RowYs = ReadonlyMap<number, number>

const TOKEN_KINDS = new Set(['block', 'branch', 'end'])
const ESTIMATE_GAP = 24

function isToken(model: SeqModel, i: number): boolean {
  const st = model.stmts[i]
  if (st.kind === 'end') return model.stmts[st.owner]?.kind === 'block'
  return TOKEN_KINDS.has(st.kind)
}

/** Fills in y for block tokens that the renderer gave no position for. */
export function withEstimates(model: SeqModel, ys: RowYs, skip = -1): Map<number, number> {
  const out = new Map<number, number>()
  for (const [i, y] of ys) if (i !== skip) out.set(i, y)
  const known = [...out.keys()].sort((a, b) => a - b)
  const prevKnown = (i: number): number | undefined => {
    let best: number | undefined
    for (const k of known) {
      if (k < i) best = k
      else break
    }
    return best
  }
  const nextKnown = (i: number): number | undefined => known.find((k) => k > i)
  for (const st of model.stmts) {
    if (st.index === skip || out.has(st.index) || !isToken(model, st.index)) continue
    const p = prevKnown(st.index)
    const n = nextKnown(st.index)
    const py = p === undefined ? undefined : out.get(p)
    const ny = n === undefined ? undefined : out.get(n)
    let y: number | undefined
    if (st.kind === 'block') y = ny !== undefined ? ny - ESTIMATE_GAP : py
    else if (st.kind === 'end') y = py !== undefined ? py + ESTIMATE_GAP : ny
    else y = py !== undefined && ny !== undefined ? (py + ny) / 2 : (py ?? ny)
    if (y !== undefined) out.set(st.index, y)
  }
  return out
}

export interface Slot {
  boundary: number
  bias: 'before' | 'after'
}

function skipGluedFrom(model: SeqModel, b: number): number {
  let i = b
  while (i < model.stmts.length) {
    const k = model.stmts[i].kind
    if ((k === 'activate' || k === 'deactivate') && model.stmts[i].solo) i++
    else break
  }
  return i
}

/** Boundary where a statement dropped at height `y` belongs (before snapping to a block). */
export function slotForY(model: SeqModel, ys: RowYs, y: number, skip = -1): Slot {
  const all = withEstimates(model, ys, skip)
  let anchor = -1
  let first = -1
  for (const i of [...all.keys()].sort((a, b) => a - b)) {
    if (first < 0) first = i
    if ((all.get(i) as number) < y) anchor = i
  }
  if (anchor >= 0) {
    let b = skipGluedFrom(model, anchor + 1)
    if (b === skip) b = skip + 1
    return { boundary: b, bias: 'after' }
  }
  if (first >= 0) {
    // Before the first row: stay ahead of any create/destroy line that belongs to it.
    let b = first
    while (b > 0 && (model.stmts[b - 1].kind === 'destroy' || isCreate(model, b - 1))) b--
    return { boundary: b, bias: 'before' }
  }
  return { boundary: model.stmts.length, bias: 'after' }
}

function isCreate(model: SeqModel, i: number): boolean {
  const st = model.stmts[i]
  return st.kind === 'participant' && st.create
}

/**
 * Slot for moving statement `index` to height `y`, kept inside the statement's own block:
 * a drop inside a nested block lands before or after that block as a whole.
 */
export function moveSlot(model: SeqModel, ys: RowYs, y: number, index: number): Slot {
  const st = model.stmts[index]
  const parent = st.parent
  const all = withEstimates(model, ys, index)
  let { boundary: b } = slotForY(model, ys, y, index)
  const n = model.stmts.length
  const owner = parent >= 0 ? model.stmts[parent] : undefined
  const lo = parent + 1
  const hi =
    owner && (owner.kind === 'block' || owner.kind === 'box') && owner.endIndex >= 0
      ? owner.endIndex
      : n
  if (b < lo) b = lo
  if (b > hi) b = hi
  let guard = 0
  while (boundaryParent(model, b) !== parent && guard++ < 64) {
    let cur = boundaryParent(model, b)
    if (cur < 0) break
    while (cur >= 0 && model.stmts[cur].parent !== parent) cur = model.stmts[cur].parent
    if (cur < 0) break
    const child = model.stmts[cur]
    if (child.kind !== 'block' && child.kind !== 'box') break
    const top = all.get(child.index)
    const bottom = child.endIndex >= 0 ? all.get(child.endIndex) : undefined
    const mid = top !== undefined && bottom !== undefined ? (top + bottom) / 2 : (top ?? y)
    b = y < mid ? child.index : (child.endIndex >= 0 ? child.endIndex : child.index) + 1
  }
  return { boundary: b, bias: 'before' }
}
