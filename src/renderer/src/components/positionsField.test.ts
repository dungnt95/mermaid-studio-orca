// @vitest-environment jsdom
import { history, redo, redoDepth, undo, undoDepth } from '@codemirror/commands'
import { EditorState, StateEffect } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import {
  dispatchPositions,
  positionsExtension,
  positionsField,
  setPositionsEffect,
  sidecarLoadAnnotation
} from './positionsField'

function createView(doc = 'flowchart TD\n  A --> B', initialPositions = {}): EditorView {
  const host = document.createElement('div')
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [history(), positionsExtension(initialPositions)]
    }),
    parent: host
  })
}

describe('positionsField', () => {
  it('undo and redo restore manual positions', () => {
    const view = createView('flowchart TD\n  A --> B', { A: { x: 10, y: 20 } })
    expect(view.state.field(positionsField)).toEqual({ A: { x: 10, y: 20 } })
    expect(undoDepth(view.state)).toBe(0)

    const changed = dispatchPositions(view, { A: { x: 120, y: 80 } })
    expect(changed).toBe(true)
    expect(view.state.field(positionsField)).toEqual({ A: { x: 120, y: 80 } })
    expect(undoDepth(view.state)).toBe(1)

    expect(undo(view)).toBe(true)
    expect(view.state.field(positionsField)).toEqual({ A: { x: 10, y: 20 } })
    expect(redoDepth(view.state)).toBe(1)

    expect(redo(view)).toBe(true)
    expect(view.state.field(positionsField)).toEqual({ A: { x: 120, y: 80 } })
    view.destroy()
  })

  it('sidecar load with addToHistory: false does not create undo history', () => {
    const view = createView()
    const changed = dispatchPositions(
      view,
      { A: { x: 50, y: 60 } },
      { addToHistory: false, fromSidecar: true }
    )
    expect(changed).toBe(true)
    expect(view.state.field(positionsField)).toEqual({ A: { x: 50, y: 60 } })
    expect(undoDepth(view.state)).toBe(0)

    // Subsequent drag undoes back to sidecar-loaded positions, not empty
    dispatchPositions(view, { A: { x: 150, y: 160 } })
    expect(undoDepth(view.state)).toBe(1)
    expect(undo(view)).toBe(true)
    expect(view.state.field(positionsField)).toEqual({ A: { x: 50, y: 60 } })
    view.destroy()
  })

  it('merges text edit and position update in a single transaction and undoes both together', () => {
    const view = createView('flowchart TD\n  A --> B', { A: { x: 10, y: 20 } })

    // Simulate a 1-to-1 rename transaction that updates both text and positions together
    const idx = view.state.doc.toString().indexOf('A --> B')
    view.dispatch({
      changes: { from: idx, to: idx + 1, insert: 'Start' },
      effects: setPositionsEffect.of({ Start: { x: 10, y: 20 } })
    })

    expect(view.state.doc.toString()).toBe('flowchart TD\n  Start --> B')
    expect(view.state.field(positionsField)).toEqual({ Start: { x: 10, y: 20 } })
    expect(undoDepth(view.state)).toBe(1)

    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('flowchart TD\n  A --> B')
    expect(view.state.field(positionsField)).toEqual({ A: { x: 10, y: 20 } })

    expect(redo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('flowchart TD\n  Start --> B')
    expect(view.state.field(positionsField)).toEqual({ Start: { x: 10, y: 20 } })
    view.destroy()
  })

  it('annotates sidecar loads with sidecarLoadAnnotation', () => {
    const view = createView()
    let sawSidecar = false
    const sub = EditorView.updateListener.of((u) => {
      if (u.transactions.some((tr) => tr.annotation(sidecarLoadAnnotation))) {
        sawSidecar = true
      }
    })
    view.dispatch({ effects: StateEffect.appendConfig.of(sub) })
    dispatchPositions(view, { A: { x: 1, y: 2 } }, { addToHistory: false, fromSidecar: true })
    expect(sawSidecar).toBe(true)
    view.destroy()
  })
})
