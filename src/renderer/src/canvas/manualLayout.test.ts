import { describe, expect, it } from 'vitest'
import { createEmptySidecar, setPositions } from '../../../core/layout'
import {
  createPositionHistory,
  findManualSwitchTransition,
  intersectBoxBoundary,
  pushManualSwitch,
  resolveManualEntryPositions,
  type ManualSwitch,
  pushPositionSnapshot,
  redoPositionSnapshot,
  snapToGrid,
  undoPositionSnapshot,
  updateSidecarRemovedNodes,
  updateSidecarRenamedNode
} from './manualLayout'

describe('manualLayout.ts', () => {
  it('snaps coordinates to 8px grid', () => {
    expect(snapToGrid(11)).toBe(8)
    expect(snapToGrid(12)).toBe(16)
    expect(snapToGrid(-3)).toBe(0)
    expect(snapToGrid(-5)).toBe(-8)
    expect(snapToGrid(13, 0)).toBe(13)
  })

  it('intersects node boundary cleanly for live incident edge redraw', () => {
    // Ray from (100,100) with half-size (40,20) toward (300,100) hits right edge at (140,100)
    expect(intersectBoxBoundary(100, 100, 40, 20, 300, 100)).toEqual({ x: 140, y: 100 })
    // Ray straight down hits bottom edge at (100,120)
    expect(intersectBoxBoundary(100, 100, 40, 20, 100, 250)).toEqual({ x: 100, y: 120 })
  })

  it('maintains separate undo/redo position history stack', () => {
    let history = createPositionHistory()
    const p0 = { A: { x: 10, y: 20 } }
    const p1 = { A: { x: 130, y: 60 } }
    const p2 = { A: { x: 200, y: 100 } }

    history = pushPositionSnapshot(history, p0)
    history = pushPositionSnapshot(history, p1)

    const u1 = undoPositionSnapshot(history, p2)
    expect(u1?.nextPositions).toEqual(p1)
    history = u1!.nextHistory

    const u2 = undoPositionSnapshot(history, u1!.nextPositions)
    expect(u2?.nextPositions).toEqual(p0)
    history = u2!.nextHistory

    expect(undoPositionSnapshot(history, u2!.nextPositions)).toBeNull()

    const r1 = redoPositionSnapshot(history, p0)
    expect(r1?.nextPositions).toEqual(p1)
  })

  it('updates sidecar on removeNodes / renameNode', () => {
    let sidecar = setPositions(
      createEmptySidecar(),
      { index: 0, hash: 'h1' },
      { A: { x: 80, y: 40 }, B: { x: 200, y: 40 } },
      { mode: 'manual' }
    )
    sidecar = updateSidecarRenamedNode(sidecar, 0, 'A', 'A1')
    sidecar = updateSidecarRemovedNodes(sidecar, 0, ['B'])
    expect(sidecar.blocks[0].nodes).toEqual({ A1: { x: 80, y: 40 } })
    expect(sidecar.blocks[0].orphans.B).toBeTruthy()
  })
})

describe('Auto → Manual seeding', () => {
  const stored = { A: { x: 10, y: 10 }, B: { x: 90, y: 90 } }
  const rendered = { A: { x: 0, y: 0 }, B: { x: 0, y: 120 }, C: { x: 0, y: 240 } }

  it('replaces stored positions with the rendered layout (no merge)', () => {
    const next = resolveManualEntryPositions(stored, rendered)
    expect(next).toEqual(rendered)
    expect(next).not.toBe(rendered)
  })

  it('falls back to the existing positions only when nothing is rendered', () => {
    expect(resolveManualEntryPositions(stored, undefined)).toEqual(stored)
  })

  it('maps undo/redo positions to a mode flip', () => {
    const list: ManualSwitch[] = []
    pushManualSwitch(list, { before: stored, after: rendered, stored })
    expect(findManualSwitchTransition(list, 'manual', stored)?.to).toBe('auto')
    expect(findManualSwitchTransition(list, 'auto', rendered)?.to).toBe('manual')
    expect(findManualSwitchTransition(list, 'manual', rendered)).toBeUndefined()
    expect(findManualSwitchTransition(list, 'auto', stored)).toBeUndefined()
  })
})
