// @vitest-environment jsdom
import { history, redo, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { connect, setEdgeKind, setEdgeLabel } from '../../../core/ops/edge'
import { deleteNode } from '../../../core/ops/node-delete'
import { dispatchPatches, runOp } from './opRunner'

describe('opRunner.ts', () => {
  it('runs real connect / setEdgeKind / setEdgeLabel / deleteNode ops through real verifyOp gate', async () => {
    const src = ['flowchart LR', '  A[Start] --> B[End]', '  C[Extra]'].join('\n')

    const connected = await runOp(src, connect, { from: 'B', to: 'C' })
    expect(connected.ok).toBe(true)
    if (!connected.ok) return
    expect(connected.nextText).toContain('B --> C')

    const relabeled = await runOp(connected.nextText, setEdgeLabel, { index: 1, label: 'next' })
    expect(relabeled.ok).toBe(true)
    if (!relabeled.ok) return
    expect(relabeled.nextText).toContain('B -->|next| C')

    const rekinded = await runOp(relabeled.nextText, setEdgeKind, {
      index: 1,
      kind: 'dotted-arrow'
    })
    expect(rekinded.ok).toBe(true)
    if (!rekinded.ok) return
    expect(rekinded.nextText).toContain('B -.->|next| C')

    const deleted = await runOp(rekinded.nextText, deleteNode, { ids: ['C'] })
    expect(deleted.ok).toBe(true)
    if (!deleted.ok) return
    expect(deleted.nextText).not.toContain('B -.->|next| C')
    expect(deleted.nextText).toContain('A[Start] --> B[End]')
  })

  it('rejects an op when verifyOp detects a db expectation mismatch', async () => {
    const src = 'flowchart LR\n  A --> B\n'
    const badOp = (): {
      ok: true
      patches: Array<{ from: number; to: number; insert: string }>
      expectation: { addedNodes: string[] }
    } => ({
      ok: true as const,
      patches: [{ from: src.length, to: src.length, insert: '  B --> C\n' }],
      // Claim node C was NOT added, causing verifyOp to reject!
      expectation: { addedNodes: [] }
    })

    const res = await runOp(src, badOp, {})
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error).toContain('addedNodes')
    }
  })

  it('returns { ok: false, error } for failing ops or overlapping/out-of-bounds patches', async () => {
    const src = 'flowchart LR\n  A --> B\n'

    const failed = await runOp(src, () => ({ ok: false, reason: 'Cannot perform op' }), {})
    expect(failed).toEqual({ ok: false, error: 'Cannot perform op' })

    const overlapping = await runOp(
      src,
      () => ({
        ok: true,
        patches: [
          { from: 0, to: 10, insert: 'x' },
          { from: 5, to: 12, insert: 'y' }
        ],
        expectation: {}
      }),
      {}
    )
    expect(overlapping.ok).toBe(false)
  })

  it('dispatches multiple patches as ONE atomic CodeMirror transaction tagged canvas.op and shares undo/redo with typing', () => {
    const host = document.createElement('div')
    const initial = 'flowchart LR\n  A[Alpha] --> B[Beta]\n  C[Gamma]'
    let sawCanvasOpEvent = false

    const view = new EditorView({
      state: EditorState.create({
        doc: initial,
        extensions: [
          history(),
          EditorView.updateListener.of((u) => {
            if (u.transactions.some((tr) => tr.isUserEvent('canvas.op'))) {
              sawCanvasOpEvent = true
            }
          })
        ]
      }),
      parent: host
    })

    // Empty patch list is a no-op
    expect(dispatchPatches(view, [])).toBe(false)

    // User types a comment first
    const commentInsert = '\n  %% user note'
    view.dispatch({
      changes: { from: initial.length, to: initial.length, insert: commentInsert },
      userEvent: 'input.type'
    })
    const afterTyping = view.state.doc.toString()

    // Dispatch two separate non-overlapping patches as ONE atomic canvas.op transaction
    const alphaPos = afterTyping.indexOf('Alpha')
    const gammaPos = afterTyping.indexOf('Gamma')
    const ok = dispatchPatches(view, [
      { from: gammaPos, to: gammaPos + 5, insert: 'Three' },
      { from: alphaPos, to: alphaPos + 5, insert: 'One' }
    ])
    expect(ok).toBe(true)
    expect(sawCanvasOpEvent).toBe(true)
    expect(view.state.doc.toString()).toContain('A[One] --> B[Beta]\n  C[Three]')

    // ONE undo reverts BOTH canvas patches together while keeping user typing
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe(afterTyping)

    // Next undo reverts the user typing
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe(initial)

    // Redo restores typing, then second redo restores BOTH canvas patches atomically
    expect(redo(view)).toBe(true)
    expect(redo(view)).toBe(true)
    expect(view.state.doc.toString()).toContain('A[One] --> B[Beta]\n  C[Three]')

    view.destroy()
  })
})
