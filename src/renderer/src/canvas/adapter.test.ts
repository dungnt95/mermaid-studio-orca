// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { extractDb } from '../../../core/flow'
import {
  bbox,
  computeAnchorPanDelta,
  edgeMidpoint,
  locate,
  projectBoxWithPanzoom,
  sampleEdgePathPoints
} from './adapter'

function mountSvg(markup: string): SVGSVGElement {
  const host = document.createElement('div')
  host.innerHTML = markup.trim()
  const svg = host.querySelector('svg')
  if (!svg) throw new Error('Expected <svg> element in fixture')
  return svg
}

function mockRect(
  el: Element,
  rect: { left: number; top: number; width: number; height: number }
): void {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({})
  })
}

describe('adapter.ts', () => {
  it('locates v13 nodes, clusters, labels and stroke paths in source order', async () => {
    const svg = mountSvg(`
      <svg id="ms-1">
        <defs><g class="node" data-id="A" /></defs>
        <g class="clusters"><g class="cluster" data-id="G" data-ast="s:G" /></g>
        <g class="edgePaths">
          <g class="edge" data-id="L_B_A_0"><path class="marker" d="M 0 0" /><path d="M 2 2 L 1 1" /></g>
          <g class="edge" data-id="L_A_B_0"><path d="M 1 1 L 2 2" /><path class="marker" /></g>
        </g>
        <g class="edgeLabels"><g class="edgeLabel" data-id="L_A_B_0"><text>first</text></g></g>
        <g class="nodes">
          <g class="node" data-id="A" data-ast="n:A"><text>Alpha</text></g>
          <g class="node" data-id="B" data-ast="n:B"><text>Beta</text></g>
        </g>
      </svg>
    `)
    const db = await extractDb('flowchart LR\nsubgraph G\nA -->|first| B\nend\nB --> A')
    const res = locate(svg, db)
    expect(res.nodes.get('A')?.textContent).toBe('Alpha')
    expect(res.nodes.get('B')?.textContent).toBe('Beta')
    expect(res.clusters.get('G')?.getAttribute('data-ast')).toBe('s:G')
    expect(res.edgesByIndex.get(0)?.getAttribute('d')).toBe('M 1 1 L 2 2')
    expect(res.edgesByIndex.get(1)?.getAttribute('d')).toBe('M 2 2 L 1 1')
    expect(res.edgeLabelsByIndex.get(0)?.textContent).toBe('first')
    expect(res.unlocated).toEqual({ nodes: [], edges: [], clusters: [] })
  })

  it('reports source elements absent from the rendered SVG', async () => {
    const db = await extractDb('flowchart LR\nA --> B')
    const res = locate(mountSvg('<svg><g class="nodes"><g data-id="A" /></g></svg>'), db)
    expect(res.unlocated.nodes).toEqual([{ id: 'B', reason: 'missing_node_element' }])
    expect(res.unlocated.edges).toEqual([
      { id: 'L_A_B_0', index: 0, reason: 'missing_edge_element' }
    ])
  })

  it('computes bbox in container coordinates including scroll offsets', () => {
    const container = document.createElement('div')
    const el = document.createElement('div')
    mockRect(container, { left: 100, top: 50, width: 600, height: 400 })
    mockRect(el, { left: 220, top: 130, width: 80, height: 40 })
    Object.defineProperty(container, 'scrollLeft', { value: 15, configurable: true })
    Object.defineProperty(container, 'scrollTop', { value: 5, configurable: true })

    expect(bbox(el, container)).toEqual({
      x: 135,
      y: 85,
      width: 80,
      height: 40,
      cx: 175,
      cy: 105
    })
  })

  it('projects local boxes with panzoom scale+translate and computes inverse anchoring pan delta', () => {
    const local = { x: 350, y: 250, width: 100, height: 50, cx: 400, cy: 275 }
    const projected = projectBoxWithPanzoom(
      local,
      { width: 800, height: 600 },
      { scale: 2, x: 20, y: -10 }
    )
    // origin=(400,300), x = 400 + 2*(350 - 400 + 20) = 340, y = 300 + 2*(250 - 300 - 10) = 180
    expect(projected).toEqual({
      x: 340,
      y: 180,
      width: 200,
      height: 100,
      cx: 440,
      cy: 230
    })

    // If re-render shifts screen center from (440, 230) to (490, 210) at scale=2:
    expect(computeAnchorPanDelta({ cx: 440, cy: 230 }, { cx: 490, cy: 210 }, 2)).toEqual({
      dx: -25,
      dy: 10
    })
  })

  it('computes edgeMidpoint and sampleEdgePathPoints via SVGGeometryElement with bbox fallback', () => {
    const container = document.createElement('div')
    mockRect(container, { left: 10, top: 20, width: 400, height: 400 })

    const svg = mountSvg(`<svg><path d="M 0 0 L 100 50" /></svg>`)
    const pathEl = svg.querySelector('path')!

    // Without SVGGeometryElement methods (jsdom default), falls back to bbox center
    mockRect(pathEl, { left: 60, top: 70, width: 100, height: 40 })
    expect(edgeMidpoint(pathEl, container)).toEqual({ x: 100, y: 70 })
    expect(sampleEdgePathPoints(pathEl, container)).toEqual([])

    // With SVGGeometryElement methods mocked (simulating Chromium)
    Object.assign(pathEl, {
      getTotalLength: () => 100,
      getPointAtLength: (d: number) => ({ x: d, y: d * 0.5 }),
      getScreenCTM: () => ({ a: 2, b: 0, c: 0, d: 2, e: 30, f: 40 }) as DOMMatrix
    })

    // Midpoint at len=50 -> svg(50, 25) -> screen(130, 90) -> container(120, 70)
    expect(edgeMidpoint(pathEl, container)).toEqual({ x: 120, y: 70 })
    const pts = sampleEdgePathPoints(pathEl, container, 2)
    expect(pts).toEqual([
      { x: 20, y: 20 },
      { x: 120, y: 70 },
      { x: 220, y: 120 }
    ])
  })
})
