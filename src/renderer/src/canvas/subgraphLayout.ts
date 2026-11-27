import type { PositionMap } from '../layout'
import { snapToGrid } from './manualLayout'

function centerOf(positions: PositionMap, ids: readonly string[]): { x: number; y: number } | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const id of ids) {
    const p = positions[id]
    if (!p) continue
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  return minX === Infinity ? null : { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
}

/**
 * Manual layout: re-arranges only `memberIds` (a subgraph's nodes) as in `candidate` (an engine
 * layout of the edited text) and re-centres that arrangement on the members' current centre, so
 * everything outside the subgraph and the subgraph's place on the canvas stay untouched.
 */
export function relayoutMembers(
  current: PositionMap,
  candidate: PositionMap,
  memberIds: readonly string[]
): PositionMap {
  const ids = memberIds.filter((id) => candidate[id])
  const from = centerOf(candidate, ids)
  if (!from) return current
  const to = centerOf(current, ids) ?? from
  const next: PositionMap = { ...current }
  for (const id of ids) {
    next[id] = {
      ...current[id],
      x: snapToGrid(candidate[id].x - from.x + to.x),
      y: snapToGrid(candidate[id].y - from.y + to.y)
    }
  }
  return next
}
