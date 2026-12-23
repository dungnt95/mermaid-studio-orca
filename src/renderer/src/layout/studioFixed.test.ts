// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { LayoutGraph } from '@mermaid-js/core/layout'
import { seedPositionsFromSvg, studioFixedLayout, withLayoutPositions } from './studioFixed'

const graph: LayoutGraph = {
  direction: 'LR',
  spacing: { node: 30, rank: 50, edge: 20 },
  nodes: [
    { id: 'A', width: 40, height: 30 },
    { id: 'B', width: 40, height: 30 }
  ],
  edges: [{ id: 'e', source: 'A', target: 'B', minLen: 1 }],
  groups: []
}

describe('studio fixed layout', () => {
  it('keeps authored distances and sizes even with negative positions', () => {
    const model = studioFixedLayout(graph, {
      options: {
        studioFixed: { positions: { A: { x: -100, y: -20, w: 80, h: 50 }, B: { x: 100, y: 20 } } }
      }
    })
    const a = model.nodes.get('A')!,
      b = model.nodes.get('B')!
    expect([b.x - a.x, b.y - a.y, a.width, a.height]).toEqual([200, 40, 80, 50])
    expect(a.x - a.width / 2).toBeGreaterThanOrEqual(0)
    expect(model.edges.get('e')!.points).toHaveLength(2)
  })
  it('places new seeded nodes relative to moved anchors', () => {
    const model = studioFixedLayout(graph, {
      options: {
        studioFixed: {
          positions: { A: { x: -100, y: 20 } },
          seedPositions: { A: { x: 10, y: 10 }, B: { x: 150, y: 10 } }
        }
      }
    })
    expect(model.nodes.get('B')!.x - model.nodes.get('A')!.x).toBe(140)
  })
  it('uses the connected anchor instead of the global shift for new nodes', () => {
    const branched: LayoutGraph = {
      ...graph,
      nodes: [...graph.nodes, { id: 'C', width: 40, height: 30 }],
      edges: [{ id: 'e', source: 'A', target: 'C', minLen: 1 }]
    }
    const model = studioFixedLayout(branched, {
      options: {
        studioFixed: {
          positions: { A: { x: -300, y: 0 }, B: { x: 700, y: 0 } },
          seedPositions: { A: { x: 0, y: 0 }, B: { x: 400, y: 0 }, C: { x: 100, y: 0 } }
        }
      }
    })
    expect(model.nodes.get('C')!.x - model.nodes.get('A')!.x).toBe(100)
  })
  it('reads nested SVG transforms and reverses the render offset without a diagram database', () => {
    const host = document.createElement('div')
    host.innerHTML =
      '<svg data-studio-offset-x="80" data-studio-offset-y="30"><g transform="translate(10,20)"><g class="node" data-id="A" transform="translate(40,50)"></g></g></svg>'
    expect(seedPositionsFromSvg(host)).toEqual({ A: { x: -30, y: 40 } })
  })
  it('clears the render scope when rendering fails', async () => {
    await expect(
      withLayoutPositions({ positions: {} }, async () => {
        throw new Error('failed')
      })
    ).rejects.toThrow('failed')
    const result = {
      svg: '<svg></svg>',
      diagramType: 'flowchart',
      width: 1,
      height: 1,
      warnings: []
    }
    expect(await withLayoutPositions({ positions: {} }, async () => result)).toBe(result)
  })
})
