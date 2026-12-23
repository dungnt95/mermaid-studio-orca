import { describe, expect, it } from 'vitest'
import { validateLayout, type LayoutGraph } from '@mermaid-js/core/layout'
import mermaid, { type RenderResult } from 'mermaid'
import { handDrawn } from '@mermaid-js/plugin-hand-drawn'
import { studioFixedLayout, studioFixedLoader, withLayoutPositions } from '../studioFixed'

const graph: LayoutGraph = {
  direction: 'LR',
  spacing: { node: 30, rank: 40, edge: 18 },
  diagramPadding: 8,
  nodes: [
    { id: 'A', width: 40, height: 30, parent: 'inner' },
    { id: 'B', width: 40, height: 30 },
    { id: 'C', width: 40, height: 30, parent: 'outer' }
  ],
  groups: [
    { id: 'outer', padding: { top: 30, bottom: 12, left: 12, right: 12 } },
    {
      id: 'inner',
      parent: 'outer',
      title: { width: 40, height: 15 },
      padding: { top: 25, bottom: 12, left: 12, right: 12 }
    }
  ],
  edges: [
    { id: 'ab', source: 'A', target: 'B', minLen: 1, label: { width: 25, height: 10 } },
    { id: 'ab2', source: 'A', target: 'B', minLen: 1 },
    { id: 'loop', source: 'B', target: 'B', minLen: 1 }
  ]
}
const positions = { A: { x: -200, y: -100 }, B: { x: 200, y: 0 }, C: { x: -100, y: 20 } }

describe('v13 layout contract', () => {
  it('returns a valid complete model with nested groups, parallel edges and self loops', () => {
    const model = studioFixedLayout(graph, { options: { studioFixed: { positions } } })
    expect(validateLayout(graph, model)).toEqual([])
    expect(model.edges.get('ab')!.points).not.toEqual(model.edges.get('ab2')!.points)
    expect(model.edges.get('loop')!.points.length).toBeGreaterThan(2)
  })
  it('renders explicit curves independently on diagonal edges', async () => {
    await mermaid.registerPlugins([studioFixedLoader])
    const render = async (firstCurve: string, secondCurve: string): Promise<[string, string]> => {
      const result = await withLayoutPositions(
        {
          positions: {
            A: { x: 0, y: 0 },
            B: { x: 240, y: 120 },
            C: { x: 0, y: 300 },
            D: { x: 240, y: 420 }
          }
        },
        () =>
          mermaid.render(
            `curves-${firstCurve}-${secondCurve}`,
            `flowchart LR
A first@--> B
C second@--> D
first@{ curve: ${firstCurve} }
second@{ curve: ${secondCurve} }`,
            { config: { layout: 'studio-fixed' } }
          )
      )
      const path = (id: string): string => {
        const d = result.svg.match(
          new RegExp(
            `<g class="edge flowchart-link[^"]*" data-id="${id}"[^>]*>\\s*<path[^>]*\\sd="([^"]+)"`
          )
        )?.[1]
        expect(d).toBeTruthy()
        return d!
      }
      return [path('first'), path('second')]
    }

    const [linear, before] = await render('linear', 'stepBefore')
    const [step, beforeWithStep] = await render('step', 'stepBefore')
    const [basis, beforeWithBasis] = await render('basis', 'stepBefore')
    const [linearWithAfter, after] = await render('linear', 'stepAfter')

    expect(linear).not.toMatch(/[CQ]/)
    expect(step.match(/L/g)?.length ?? 0).toBeGreaterThan(linear.match(/L/g)?.length ?? 0)
    expect(basis).toMatch(/C/)
    expect(beforeWithStep).toBe(before)
    expect(beforeWithBasis).toBe(before)
    expect(linearWithAfter).toBe(linear)
    expect(after).not.toBe(before)
  })
  it('registers through v13 and applies sizes to real SVG shapes including hand-drawn', async () => {
    await mermaid.registerPlugins([studioFixedLoader, handDrawn])
    for (const hand of [false, true]) {
      const render = (w: number): Promise<RenderResult> =>
        withLayoutPositions(
          { positions: { A: { x: 0, y: 0, w, h: w }, B: { x: 400, y: 0, w, h: w } } },
          () =>
            mermaid.render(`fixed-${hand}-${w}`, 'flowchart LR\nA{Diamond} --> B((Circle))', {
              config: { layout: 'studio-fixed', ...{ handDrawn: hand } }
            })
        )
      const small = await render(180)
      const large = await render(280)
      expect(large.svg).toContain('data-studio-offset-x=')
      const offset = Number(large.svg.match(/data-studio-offset-x="([^"]+)"/)?.[1])
      const center = Number(large.svg.match(/data-id="A"[^>]*transform="translate\(([-.\d]+)/)?.[1])
      expect(center - offset).toBeCloseTo(0, 1)
      for (const id of ['A', 'B']) {
        const shape = (svg: string): string | undefined =>
          svg
            .match(
              new RegExp(
                `<g class="node[^"]*" data-id="${id}"[^>]*>[\\s\\S]*?<path[^>]*\\sd="([^"]+)"|<g class="node[^"]*" data-id="${id}"[^>]*>[\\s\\S]*?<circle[^>]*\\sr="([^"]+)"`
              )
            )
            ?.slice(1)
            .find(Boolean)
        expect(shape(small.svg)).toBeTruthy()
        expect(shape(large.svg)).not.toEqual(shape(small.svg))
      }
      expect(large.width).toBeGreaterThan(small.width)
    }
  })
})
