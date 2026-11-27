// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import {
  bbox,
  computeAnchorPanDelta,
  edgeMidpoint,
  locate,
  projectBoxWithPanzoom,
  sampleEdgePathPoints,
  type FlowDbLike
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
  it('locates standard nodes, special-char IDs, icon/rough shapes, edges by id/index, edge labels, and clusters while ignoring <defs>', () => {
    const svg = mountSvg(`
      <svg id="ms-1" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <filter id="ms-1-drop-shadow"><feDropShadow /></filter>
        </defs>
        <g class="clusters">
          <g class="cluster" id="ms-1-drop-shadow"><rect /></g>
          <g class="cluster" id="ms-1-S1"><rect /></g>
        </g>
        <g class="edgePaths">
          <!-- Deliberately out of source order to mimic Dagre cluster painting -->
          <path data-edge="true" data-et="edge" data-id="e1" id="ms-1-e1" d="M 10 10 L 80 10" />
          <path data-edge="true" data-et="edge" data-id="L_a.b_c:d_0" id="ms-1-L_a.b_c:d_0" d="M 0 0 L 50 50" />
          <path data-edge="true" data-et="edge" data-id="L_a.b_c:d_2" id="ms-1-L_a.b_c:d_2" d="M 0 10 L 50 60" />
        </g>
        <g class="edgeLabels">
          <g class="edgeLabel"><g class="label" data-id="L_a.b_c:d_0"><foreignObject><span>first</span></foreignObject></g></g>
          <g class="edgeLabel"><g class="label" data-id="e1"><foreignObject><span>custom</span></foreignObject></g></g>
        </g>
        <g class="nodes">
          <g class="node default" id="ms-1-flowchart-a.b-0"><rect /></g>
          <g class="icon-shape default" id="ms-1-flowchart-c:d-1"><rect /></g>
          <g class="rough-node default" id="ms-1-flowchart-e/f-3"><path /></g>
        </g>
      </svg>
    `)

    const db: FlowDbLike = {
      getVertices: () =>
        new Map([
          ['a.b', { id: 'a.b', domId: 'flowchart-a.b-0', text: 'Alpha' }],
          ['c:d', { id: 'c:d', domId: 'flowchart-c:d-1', text: 'Beta' }],
          ['e/f', { id: 'e/f', domId: 'flowchart-e/f-3', text: 'Gamma' }]
        ]),
      getEdges: () => [
        { id: 'L_a.b_c:d_0', start: 'a.b', end: 'c:d', text: 'first' },
        { id: 'L_a.b_c:d_2', start: 'a.b', end: 'c:d' },
        { id: 'e1', start: 'c:d', end: 'e/f', text: 'custom', isUserDefinedId: true }
      ],
      getSubGraphs: () => [
        { id: 'drop-shadow', title: 'Shadow Group', nodes: ['a.b'] },
        { id: 'S1', title: 'Group 1', nodes: ['c:d'] }
      ]
    }

    const res = locate(svg, db, 'ms-1')

    expect(res.diagramId).toBe('ms-1')
    expect(res.nodes.get('a.b')?.getAttribute('id')).toBe('ms-1-flowchart-a.b-0')
    expect(res.nodes.get('c:d')?.getAttribute('class')).toContain('icon-shape')
    expect(res.nodes.get('e/f')?.getAttribute('class')).toContain('rough-node')

    // Edges preserve 0-based source order despite DOM reordering
    expect(res.edgesByIndex.get(0)?.getAttribute('data-id')).toBe('L_a.b_c:d_0')
    expect(res.edgesByIndex.get(1)?.getAttribute('data-id')).toBe('L_a.b_c:d_2')
    expect(res.edgesByIndex.get(2)?.getAttribute('data-id')).toBe('e1')
    expect(res.edges.get('e1')?.getAttribute('id')).toBe('ms-1-e1')

    // Edge labels mapped by id and index
    expect(res.edgeLabels.get('L_a.b_c:d_0')?.textContent).toBe('first')
    expect(res.edgeLabelsByIndex.get(2)?.textContent).toBe('custom')
    expect(res.edgeLabelsByIndex.get(1)).toBeUndefined()

    // Cluster named 'drop-shadow' resolved outside <defs>
    expect(res.clusters.get('drop-shadow')?.tagName.toLowerCase()).toBe('g')
    expect(res.clusters.get('S1')?.getAttribute('id')).toBe('ms-1-S1')

    expect(res.unlocated).toEqual({ nodes: [], edges: [], clusters: [] })
  })

  it('reports collapsed subgraph omissions in unlocated when getData() excludes hidden items', () => {
    const svg = mountSvg(`
      <svg id="d2">
        <g class="nodes">
          <g class="node default" id="d2-SG1"><rect /></g>
          <g class="node default" id="d2-flowchart-Z-1"><rect /></g>
        </g>
        <g class="edgePaths">
          <path data-edge="true" data-id="L_SG1_Z_0" d="M 0 0 L 10 10" />
        </g>
      </svg>
    `)

    const db: FlowDbLike = {
      getVertices: () =>
        new Map([
          ['A', { id: 'A', domId: 'flowchart-A-0' }],
          ['Z', { id: 'Z', domId: 'flowchart-Z-1' }]
        ]),
      getEdges: () => [
        { id: 'L_A_B_0', start: 'A', end: 'B' },
        { id: 'L_SG1_Z_0', start: 'SG1', end: 'Z' }
      ],
      getSubGraphs: () => [{ id: 'SG1', title: 'Collapsed', nodes: ['A'] }],
      getData: () => ({
        nodes: [
          { id: 'SG1', domId: 'SG1', isGroup: true, shape: 'collapsedGroup' },
          { id: 'Z', domId: 'flowchart-Z-1' }
        ],
        edges: [{ id: 'L_SG1_Z_0', start: 'SG1', end: 'Z' }]
      })
    }

    const res = locate(svg, db)
    expect(res.clusters.get('SG1')?.getAttribute('id')).toBe('d2-SG1')
    expect(res.nodes.get('Z')?.getAttribute('id')).toBe('d2-flowchart-Z-1')
    expect(res.unlocated.nodes).toEqual([{ id: 'A', reason: 'hidden_by_collapsed_subgraph' }])
    expect(res.unlocated.edges).toEqual([
      { id: 'L_A_B_0', index: 0, reason: 'dropped_by_collapsed_subgraph' }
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
