// @vitest-environment jsdom
import mermaid from 'mermaid'
import { describe, expect, it } from 'vitest'
import { buildSeqModel } from '../../../../core/sequence'
import { locateSequence } from './geometry'

describe('sequence v13 SVG geometry', () => {
  it('locates participants, repeated messages and notes from real rendered SVG', async () => {
    const text =
      'sequenceDiagram\n participant A as Alice\n A->>B: one\n A->>B: two\n Note over A,B: note\n'
    const model = buildSeqModel(text)
    const { svg } = await mermaid.render('sequence-geometry-test', text)
    const container = document.createElement('div')
    container.innerHTML = svg
    const root = container.querySelector('svg')!
    const geometry = locateSequence(model, root, container)
    expect(geometry).not.toBeNull()
    expect(geometry!.participants.get('A')?.topText?.textContent).toBe('Alice')
    expect(geometry!.participants.get('B')?.bottom).toBeDefined()
    const messages = model.stmts.filter((s) => s.kind === 'message')
    expect(geometry!.rows.get(messages[0].index)?.textEl?.textContent).toBe('one')
    expect(geometry!.rows.get(messages[1].index)?.textEl?.textContent).toBe('two')
    const note = model.stmts.find((s) => s.kind === 'note')!
    expect(geometry!.rows.get(note.index)?.textEl?.textContent).toBe('note')
  })
})
