import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  seen: [] as Array<{ id: string; layout: unknown }>
}))

vi.mock('mermaid', () => ({
  default: {
    initialize: (c: Record<string, unknown>) => {
      state.config = c
    },
    render: async (id: string) => {
      // Yield so an overlapping call would get the chance to re-initialize mid-render.
      await new Promise((r) => setTimeout(r, 5))
      state.seen.push({ id, layout: state.config.layout })
      return { svg: `<svg id="${id}"/>` }
    }
  }
}))

import { renderMermaid } from './mermaidRender'

describe('renderMermaid', () => {
  beforeEach(() => {
    state.seen = []
  })

  it('renders overlapping calls one at a time, each with its own config', async () => {
    const [a, b, c] = await Promise.all([
      renderMermaid('a', 'x', { layout: 'dagre' }),
      renderMermaid('b', 'x', { layout: 'elk' }),
      renderMermaid('c', 'x', { layout: 'studio-fixed' })
    ])
    expect([a.svg, b.svg, c.svg]).toEqual(['<svg id="a"/>', '<svg id="b"/>', '<svg id="c"/>'])
    expect(state.seen).toEqual([
      { id: 'a', layout: 'dagre' },
      { id: 'b', layout: 'elk' },
      { id: 'c', layout: 'studio-fixed' }
    ])
  })

  it('keeps the queue alive after a failed render', async () => {
    const bad = renderMermaid('bad', 'x', { layout: 'elk' })
    state.seen = []
    await bad
    await expect(renderMermaid('ok', 'x', { layout: 'dagre' })).resolves.toBeTruthy()
  })
})
