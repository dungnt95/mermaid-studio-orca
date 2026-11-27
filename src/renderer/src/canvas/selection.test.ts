// @vitest-environment jsdom
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { buildModel, splitStatements } from '../../../core/flow'
import {
  canvasHighlightExtension,
  dispatchCanvasHighlight,
  rangeToSelection,
  selectionToRanges
} from './selection'

describe('selection.ts', () => {
  const sample = [
    'flowchart LR',
    '  A[Alpha]',
    '  A -->|go| B((Beta))',
    '  A[Alpha Renamed]',
    '  C[Gamma]',
    '  classDef hot fill:#f9f,stroke:#333',
    '  class C hot',
    '  style B fill:#eef',
    '  linkStyle 0 stroke:#00f'
  ].join('\n')

  const statements = splitStatements(sample)
  const model = buildModel(statements)

  it('maps canvas selection to effective node declaration and edge ranges', () => {
    const nodeRanges = selectionToRanges(model, { nodes: ['A', 'C'], edges: [] }, { statements })
    expect(nodeRanges).toHaveLength(2)
    // A's effective declaration is the last explicit declaration ("A[Alpha Renamed]")
    expect(sample.slice(nodeRanges[0].from, nodeRanges[0].to)).toBe('A[Alpha Renamed]')
    expect(sample.slice(nodeRanges[1].from, nodeRanges[1].to)).toBe('C[Gamma]')

    const edgeRanges = selectionToRanges(model, { nodes: [], edges: [0] })
    expect(edgeRanges).toHaveLength(1)
    expect(sample.slice(edgeRanges[0].from, edgeRanges[0].to)).toContain('-->')
    expect(sample.slice(edgeRanges[0].from, edgeRanges[0].to)).toContain('go')
  })

  it('maps CodeMirror cursor positions to nodes, edges, class/style/linkStyle targets, or empty selection', () => {
    // Cursor inside A[Alpha Renamed]
    const aPos = sample.indexOf('Alpha Renamed') + 2
    expect(rangeToSelection(model, aPos, statements)).toEqual({ nodes: ['A'], edges: [] })

    // Cursor inside edge connector/label
    const edgePos = sample.indexOf('-->|go|') + 4
    expect(rangeToSelection(model, edgePos, statements)).toEqual({ nodes: [], edges: [0] })

    // Cursor inside `class C hot` on C
    const classNodePos = sample.indexOf('class C hot') + 6
    expect(rangeToSelection(model, classNodePos, statements)).toEqual({ nodes: ['C'], edges: [] })

    // Cursor inside `style B fill:#eef`
    const stylePos = sample.indexOf('style B') + 7
    expect(rangeToSelection(model, stylePos, statements)).toEqual({ nodes: ['B'], edges: [] })

    // Cursor inside `linkStyle 0 stroke:#00f`
    const linkStylePos = sample.indexOf('stroke:#00f') + 2
    expect(rangeToSelection(model, linkStylePos, statements)).toEqual({ nodes: [], edges: [0] })

    // Cursor on header line -> empty selection
    expect(rangeToSelection(model, 3, statements)).toEqual({ nodes: [], edges: [] })

    // Cursor in leading whitespace of single-node line `  C[Gamma]` -> selects C when statements passed
    const leadingWsPos = sample.indexOf('  C[Gamma]')
    expect(rangeToSelection(model, leadingWsPos, statements)).toEqual({ nodes: ['C'], edges: [] })
  })

  it('applies canvas highlight decorations in CodeMirror without polluting undo history', () => {
    const host = document.createElement('div')
    const view = new EditorView({
      state: EditorState.create({
        doc: sample,
        extensions: [history(), canvasHighlightExtension()]
      }),
      parent: host
    })

    const ranges = selectionToRanges(model, { nodes: ['C'], edges: [0] })
    dispatchCanvasHighlight(view, ranges)

    // Highlight decorations do not create an undo step
    expect(undo(view)).toBe(false)

    // Clear highlights cleanly
    dispatchCanvasHighlight(view, [])
    view.destroy()
  })
})
