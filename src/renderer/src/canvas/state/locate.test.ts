// @vitest-environment jsdom
import mermaid from 'mermaid'
import { describe, expect, it } from 'vitest'
import { loadDb } from '../../../../core/state/gate'
import { parseStateDiagram } from '../../../../core/state/model'
import { locateState } from './locate'

describe('state v13 SVG locator', () => {
  it('locates composite states, markers, transitions and notes in rendered SVG', async () => {
    const text =
      'stateDiagram-v2\n [*] --> A\n state Outer {\n A --> B: Go\n }\n note right of B: hello\n'
    const model = parseStateDiagram(text)
    const data = await loadDb(text)
    const { svg } = await mermaid.render('state-locate-test', text)
    const container = document.createElement('div')
    container.innerHTML = svg
    const location = locateState(container.querySelector('svg')!, data, model)
    expect(location.states.get('Outer')?.composite).toBe(true)
    expect(location.states.get('A')?.el.getAttribute('data-ast')).toBe('n:A')
    expect(location.markers.size).toBe(1)
    expect(location.transitions.get(1)?.path?.closest('[data-ast]')?.getAttribute('data-ast')).toBe(
      'e:A>B'
    )
    expect(location.transitions.get(1)?.label?.textContent).toBe('Go')
    expect(location.notes.get(0)?.textContent).toContain('hello')
  })
})
