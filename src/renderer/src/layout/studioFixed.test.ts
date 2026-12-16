// @vitest-environment jsdom
import type { InternalHelpers, LayoutData, Mermaid, SVG } from 'mermaid'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearLayoutPositions,
  getLastRenderTelemetry,
  getLayoutPositions,
  registerStudioFixed,
  renderStudioFixed,
  resolveNodePositions,
  seedPositionsFromSvg,
  setLayoutPositions,
  setSeedPositions,
  STUDIO_FIXED_LAYOUT
} from './studioFixed'

interface MockSelection {
  tag: string
  attrs: Record<string, string>
  children: MockSelection[]
  insert: (tag: string) => MockSelection
  append: (tag: string) => MockSelection
  attr: (name: string, val?: string) => MockSelection | string | null
  select: (selector: string) => MockSelection
  node: () => { getBBox: () => { width: number; height: number } }
  remove: () => void
}

function createMockSelection(tag: string): MockSelection {
  const attrs: Record<string, string> = {}
  const children: MockSelection[] = []
  const sel: MockSelection = {
    tag,
    attrs,
    children,
    insert(childTag: string) {
      const child = createMockSelection(childTag)
      children.push(child)
      return child
    },
    append(childTag: string) {
      const child = createMockSelection(childTag)
      children.push(child)
      return child
    },
    attr(name: string, val?: string) {
      if (val === undefined) return attrs[name] ?? null
      attrs[name] = String(val)
      return sel
    },
    select() {
      const g = createMockSelection('g')
      children.push(g)
      return g
    },
    node() {
      return { getBBox: () => ({ width: 80, height: 40 }) }
    },
    remove() {
      // no-op
    }
  }
  return sel
}

function createMockHelpers(subGraphTitleMargin = { top: 10, bottom: 6 }): {
  helpers: InternalHelpers
  insertedNodes: Map<string, MockSelection>
  insertedClusters: LayoutData['nodes'][number][]
  insertedEdges: Array<{
    edge: LayoutData['edges'][number]
    skipIntersect: boolean | undefined
  }>
  positionedLabels: Array<LayoutData['edges'][number]>
} {
  const insertedNodes = new Map<string, MockSelection>()
  const insertedClusters: LayoutData['nodes'][number][] = []
  const insertedEdges: Array<{
    edge: LayoutData['edges'][number]
    skipIntersect: boolean | undefined
  }> = []
  const positionedLabels: Array<LayoutData['edges'][number]> = []

  const helpers = {
    insertMarkers: vi.fn(),
    getConfig: vi.fn(() => ({
      flowchart: { subGraphTitleMargin }
    })),
    insertNode: vi.fn(async (group: MockSelection, node: LayoutData['nodes'][number]) => {
      node.width = node.width ?? 100
      node.height = node.height ?? 40
      const hw = node.width / 2
      const hh = node.height / 2
      const isDiamond =
        !node.isGroup &&
        (node.shape === 'diamond' ||
          node.shape === 'diam' ||
          node.shape === 'decision' ||
          node.shape === 'question')
      node.intersect = (pt: { x: number; y: number }) => {
        const cx = node.x ?? 0
        const cy = node.y ?? 0
        const dx = pt.x - cx
        const dy = pt.y - cy
        if (dx === 0 && dy === 0) return { x: cx, y: cy }
        const scale = isDiamond
          ? 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
          : Math.min(
              dx !== 0 ? hw / Math.abs(dx) : Infinity,
              dy !== 0 ? hh / Math.abs(dy) : Infinity
            )
        return { x: cx + dx * scale, y: cy + dy * scale }
      }
      const el = group.insert('g')
      insertedNodes.set(node.id, el)
      return el
    }),
    labelHelper: vi.fn(async (group: MockSelection) => {
      const shapeSvg = group.insert('g')
      return {
        shapeSvg,
        bbox: { width: 90, height: 24 },
        halfPadding: 4,
        label: shapeSvg
      }
    }),
    insertCluster: vi.fn(async (_group: MockSelection, cluster: LayoutData['nodes'][number]) => {
      insertedClusters.push({ ...cluster })
      cluster.intersect = (pt: { x: number; y: number }) => ({
        x: pt.x,
        y: pt.y
      })
      return createMockSelection('g')
    }),
    insertEdgeLabel: vi.fn(async () => document.createElementNS('http://www.w3.org/2000/svg', 'g')),
    insertEdge: vi.fn(
      (
        _group: MockSelection,
        edge: LayoutData['edges'][number],
        _clusterDb: unknown,
        _diagramType: unknown,
        _startNode: unknown,
        _endNode: unknown,
        _diagramId: unknown,
        skipIntersect?: boolean
      ) => {
        insertedEdges.push({ edge: { ...edge }, skipIntersect })
        return { updatedPath: undefined, originalPath: undefined }
      }
    ),
    positionEdgeLabel: vi.fn((edge: LayoutData['edges'][number]) => {
      positionedLabels.push({ ...edge })
    }),
    log: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      fatal: vi.fn(),
      trace: vi.fn()
    },
    common: {},
    interpolateToCurve: vi.fn()
  }

  return {
    helpers: helpers as unknown as InternalHelpers,
    insertedNodes,
    insertedClusters,
    insertedEdges,
    positionedLabels
  }
}

describe('studioFixed.ts', () => {
  afterEach(() => {
    clearLayoutPositions()
  })

  it('registers studio-fixed once per Mermaid instance', () => {
    const m1 = { registerLayoutLoaders: vi.fn() } as unknown as Mermaid
    const m2 = { registerLayoutLoaders: vi.fn() } as unknown as Mermaid

    registerStudioFixed(m1)
    registerStudioFixed(m1)
    registerStudioFixed(m2)

    expect(m1.registerLayoutLoaders).toHaveBeenCalledTimes(1)
    expect(m2.registerLayoutLoaders).toHaveBeenCalledTimes(1)
    const loaders = vi.mocked(m1.registerLayoutLoaders).mock.calls[0][0]
    expect(loaders[0].name).toBe(STUDIO_FIXED_LAYOUT)
  })

  it('stores and clears per-render positions keyed by diagramKey', () => {
    setLayoutPositions('d1', { A: { x: 10, y: 20 } })
    setSeedPositions('d1', { B: { x: 200, y: 300 } })
    setLayoutPositions('d2', {
      positions: { C: { x: 50, y: 60 } },
      edgeCurve: 'basis'
    })

    expect(getLayoutPositions('d1')).toEqual({
      positions: { A: { x: 10, y: 20 } },
      seedPositions: { B: { x: 200, y: 300 } },
      edgeCurve: 'linear'
    })
    expect(getLayoutPositions('d2')).toEqual({
      positions: { C: { x: 50, y: 60 } },
      seedPositions: {},
      edgeCurve: 'basis'
    })

    clearLayoutPositions('d1')
    expect(getLayoutPositions('d1')).toBeUndefined()
    expect(getLayoutPositions('d2')).toBeDefined()
  })

  it('seedPositionsFromSvg resolves nested cluster transforms via getCTM and transform fallback', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('id', 'seed-1')
    const rootG = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    const clusterG = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    clusterG.setAttribute('transform', 'translate(100, 50)')
    const nodeA = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    nodeA.setAttribute('class', 'node')
    nodeA.setAttribute('id', 'seed-1-flowchart-A-0')
    nodeA.setAttribute('transform', 'translate(25, 30)')
    const nodeB = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    nodeB.setAttribute('class', 'node')
    nodeB.setAttribute('data-id', 'B')
    nodeB.setAttribute('transform', 'translate(300, 120)')

    clusterG.appendChild(nodeA)
    rootG.appendChild(clusterG)
    rootG.appendChild(nodeB)
    svg.appendChild(rootG)

    const db = {
      getVertices: () =>
        new Map([
          ['A', { domId: 'flowchart-A-0' }],
          ['B', { domId: 'flowchart-B-1' }]
        ])
    }

    // 1. Transform-accumulation fallback (jsdom has no getCTM by default)
    expect(seedPositionsFromSvg(svg, db)).toEqual({
      A: { x: 125, y: 80 },
      B: { x: 300, y: 120 }
    })

    // 2. getCTM() matrix multiplication (Pitfall 4)
    const rootMatrix = {
      inverse: () => ({
        multiply: (m: { e: number; f: number }) => ({ e: m.e - 10, f: m.f - 20 })
      })
    }
    Object.defineProperty(rootG, 'getCTM', { value: () => rootMatrix, configurable: true })
    Object.defineProperty(nodeA, 'getCTM', {
      value: () => ({ e: 135, f: 100 }),
      configurable: true
    })
    Object.defineProperty(nodeB, 'getCTM', {
      value: () => ({ e: 310, f: 140 }),
      configurable: true
    })

    expect(seedPositionsFromSvg(svg, db)).toEqual({
      A: { x: 125, y: 80 },
      B: { x: 300, y: 120 }
    })
  })

  it('resolveNodePositions places unpositioned nodes relative to seeded dagre positions', () => {
    const nodes = [
      { id: 'A', width: 80, height: 40 },
      { id: 'B', width: 80, height: 40 },
      { id: 'NewConnected', width: 80, height: 40 },
      { id: 'NewDetached', width: 80, height: 40 }
    ]
    const edges = [
      { start: 'A', end: 'B' },
      { start: 'B', end: 'NewConnected' }
    ]
    const overrides = {
      A: { x: 500, y: 500 },
      B: { x: 700, y: 500 }
    }
    const seed = {
      A: { x: 100, y: 100 },
      B: { x: 300, y: 100 },
      NewConnected: { x: 500, y: 100 },
      NewDetached: { x: 100, y: 260 }
    }

    // B shifted by (+400, +400) from seed; NewConnected (200px right of B in dagre) lands at (900, 500)
    // NewDetached shifts by global centroid delta (+400, +400) -> (500, 660)
    const res = resolveNodePositions(nodes, edges, overrides, seed)
    expect(res.positions.A).toEqual({ x: 500, y: 500 })
    expect(res.positions.B).toEqual({ x: 700, y: 500 })
    expect(res.positions.NewConnected).toEqual({ x: 900, y: 500 })
    expect(res.positions.NewDetached).toEqual({ x: 500, y: 660 })
    expect(res.usedOverrideIds).toEqual(['A', 'B'])
    expect(res.usedSeedIds).toEqual(['NewConnected', 'NewDetached'])
    expect(res.usedFallbackIds).toEqual([])
  })

  it('renderStudioFixed guards all 4 pitfalls, nested clusters, parallel edges, and self-loops', async () => {
    const { helpers, insertedNodes, insertedClusters, insertedEdges, positionedLabels } =
      createMockHelpers({ top: 10, bottom: 6 })

    const diagramKey = 'render-pitfalls'
    setLayoutPositions(diagramKey, {
      A: { x: 100, y: 100 },
      // Overlapping with A at exact same center to exercise Pitfall 2 NaN guard
      B: { x: 100, y: 100 },
      C: { x: 400, y: 100 }
    })

    const data4Layout: LayoutData = {
      diagramId: diagramKey,
      type: 'flowchart-v2',
      direction: 'LR',
      markers: ['point'],
      config: {},
      nodes: [
        { id: 'Outer', label: 'Outer', isGroup: true, padding: 16 },
        { id: 'Inner', label: 'Inner', isGroup: true, parentId: 'Outer', padding: 16 },
        { id: 'A', label: 'A', isGroup: false, parentId: 'Inner' },
        { id: 'B', label: 'B', isGroup: false, parentId: 'Inner' },
        { id: 'C', label: 'C', isGroup: false }
      ],
      edges: [
        { id: 'e_overlap', start: 'A', end: 'B', label: 'overlap' },
        { id: 'e_p1', start: 'B', end: 'C', label: 'forward' },
        { id: 'e_p2', start: 'C', end: 'B', label: 'backward' },
        { id: 'e_self1', start: 'C', end: 'C', label: 'loop1' },
        { id: 'e_self2', start: 'C', end: 'C', label: 'loop2' }
      ]
    }

    const mockSvg = createMockSelection('svg') as unknown as SVG
    await renderStudioFixed(data4Layout, mockSvg, helpers)

    // Node transforms applied
    expect(insertedNodes.get('A')?.attr('transform')).toBe('translate(100, 100)')
    expect(insertedNodes.get('C')?.attr('transform')).toBe('translate(400, 100)')

    // Pitfall 1: skipIntersect is always true
    expect(insertedEdges).toHaveLength(5)
    for (const call of insertedEdges) {
      expect(call.skipIntersect).toBe(true)
      expect(call.edge.points).toBeDefined()
      for (const pt of call.edge.points!) {
        expect(Number.isFinite(pt.x)).toBe(true)
        expect(Number.isFinite(pt.y)).toBe(true)
      }
    }

    // Pitfall 2: coincident overlap produces >= 2px segment
    const overlapEdge = insertedEdges.find((e) => e.edge.id === 'e_overlap')!.edge
    const [op0, op1] = overlapEdge.points!
    expect(Math.hypot(op1.x - op0.x, op1.y - op0.y)).toBeGreaterThanOrEqual(2)
    expect(overlapEdge.curve).toBe('linear')

    // Pitfall 3: edge.y compensates - subGraphTitleTotalMargin / 2 (= -8)
    const overlapLabel = positionedLabels.find((e) => e.id === 'e_overlap')!
    expect(overlapLabel.x).toBe((op0.x + op1.x) / 2)
    expect(overlapLabel.y).toBe((op0.y + op1.y) / 2 - 8)

    // Parallel edges use curve='basis' and separate symmetrically on opposite sides
    const p1 = insertedEdges.find((e) => e.edge.id === 'e_p1')!.edge
    const p2 = insertedEdges.find((e) => e.edge.id === 'e_p2')!.edge
    expect(p1.curve).toBe('basis')
    expect(p2.curve).toBe('basis')
    expect(p1.points![1].y).not.toBe(p2.points![1].y)

    // Self-loops stack vertically without overlapping
    const s1 = insertedEdges.find((e) => e.edge.id === 'e_self1')!.edge
    const s2 = insertedEdges.find((e) => e.edge.id === 'e_self2')!.edge
    expect(s1.curve).toBe('basis')
    expect(s2.curve).toBe('basis')
    expect(s2.points![1].y).toBeLessThan(s1.points![1].y)

    // Nested clusters: Outer inserted before Inner, and Outer strictly encloses Inner
    expect(insertedClusters.map((c) => c.id)).toEqual(['Outer', 'Inner'])
    const [outer, inner] = insertedClusters
    expect(outer.width!).toBeGreaterThan(inner.width!)
    expect(outer.height!).toBeGreaterThan(inner.height!)

    const telemetry = getLastRenderTelemetry()
    expect(telemetry?.layoutName).toBe('studio-fixed')
    expect(telemetry?.nodeCount).toBe(3)
    expect(telemetry?.clusterCount).toBe(2)
    expect(telemetry?.edgeCount).toBe(5)
  })

  it('orders root SVG groups as clusters -> edgePaths -> nodes -> edgeLabels so nodes never cover edge labels', async () => {
    const { helpers } = createMockHelpers()
    const mockSvg = createMockSelection('svg')
    const diagramKey = 'svg-layer-order'
    setLayoutPositions(diagramKey, {
      A: { x: 100, y: 100 },
      B: { x: 100, y: 260 }
    })

    const data4Layout: LayoutData = {
      diagramId: diagramKey,
      type: 'flowchart-v2',
      direction: 'TD',
      markers: ['point'],
      config: {},
      nodes: [
        { id: 'A', label: 'A', isGroup: false },
        { id: 'B', label: 'B', isGroup: false }
      ],
      edges: [{ id: 'e1', start: 'A', end: 'B', label: 'go' }]
    }

    await renderStudioFixed(data4Layout, mockSvg as unknown as SVG, helpers)

    const rootGroup = mockSvg.children[0]?.children.find((child) => child.attrs.class === 'root')
    expect(rootGroup).toBeDefined()
    expect(rootGroup!.children.map((child) => child.attrs.class)).toEqual([
      'clusters',
      'edgePaths',
      'nodes',
      'edgeLabels'
    ])
  })

  it('centers bidirectional edge labels in the visible gap between asymmetric shapes (rect -> diamond)', async () => {
    const { helpers, insertedEdges, positionedLabels } = createMockHelpers({ top: 0, bottom: 0 })
    const diagramKey = 'asymmetric-bidirectional'
    setLayoutPositions(diagramKey, {
      Maker: { x: 107, y: 148 },
      Checker: { x: 107, y: 348 }
    })

    const data4Layout: LayoutData = {
      diagramId: diagramKey,
      type: 'flowchart-v2',
      direction: 'TD',
      markers: ['point'],
      config: {},
      nodes: [
        { id: 'Maker', label: 'Maker', shape: 'rect', width: 180, height: 54, isGroup: false },
        {
          id: 'Checker',
          label: 'Checker',
          shape: 'diamond',
          width: 198,
          height: 198,
          isGroup: false
        }
      ],
      edges: [
        { id: 'e_down', start: 'Maker', end: 'Checker' },
        { id: 'e_back', start: 'Checker', end: 'Maker', label: 'Trả về' }
      ]
    }

    const mockSvg = createMockSelection('svg') as unknown as SVG
    await renderStudioFixed(data4Layout, mockSvg, helpers)

    const p1 = insertedEdges.find((e) => e.edge.id === 'e_down')!.edge
    const p2 = insertedEdges.find((e) => e.edge.id === 'e_back')!.edge
    const backLabel = positionedLabels.find((e) => e.id === 'e_back')!

    // Visible gap spans Maker bottom (148 + 27 = 175) to Checker top (348 - 99 = 249); midpoint = 212
    expect(backLabel.y).toBeGreaterThan(175)
    expect(backLabel.y).toBeLessThan(249)
    expect(Math.abs(backLabel.y! - 212)).toBeLessThanOrEqual(8)

    // Parallel midpoints are separated laterally by >= 30px
    expect(Math.abs(p1.points![1].x - p2.points![1].x)).toBeGreaterThanOrEqual(30)
  })
})
