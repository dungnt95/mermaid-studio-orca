import type { Mermaid } from 'mermaid'
import {
  clearLayoutPositions,
  getLastRenderTelemetry,
  registerStudioFixed,
  seedPositionsFromSvg,
  setLayoutPositions,
  type DiagramDbLike,
  type PositionMap,
  type RenderTelemetry
} from '../studioFixed'
import {
  SAMPLE_CHAIN,
  SAMPLE_CHAIN_FRONTMATTER,
  SAMPLE_INCREMENTAL_NODE,
  SAMPLE_OST_RETENTION,
  SAMPLE_PARALLEL_AND_SELF_LOOP,
  SAMPLE_SUBGRAPH_LABELS
} from './fixtures'

export interface NodeMetric {
  id: string
  domId: string
  x: number
  y: number
  width: number
  height: number
  fill: string
  stroke: string
  hasForeignObject: boolean
}

export interface ClusterMetric {
  id: string
  domId: string
  x: number
  y: number
  width: number
  height: number
  titleBBox: { x: number; y: number; width: number; height: number } | null
}

export interface EdgeMetric {
  dataId: string
  d: string
  startPoint: { x: number; y: number } | null
  endPoint: { x: number; y: number } | null
  labelText: string
  labelPos: { x: number; y: number } | null
}

export interface ContractRenderResult {
  telemetry: RenderTelemetry | null
  seedPositions: PositionMap
  nodes: NodeMetric[]
  clusters: ClusterMetric[]
  edges: EdgeMetric[]
  allPathDs: string[]
  allTransforms: string[]
}

declare global {
  interface Window {
    mermaid?: Mermaid
    __studioLayoutContract?: {
      samples: Record<string, string>
      renderScenario: (opts: {
        name: string
        code: string
        initLayout?: 'dagre' | 'studio-fixed'
        overrides?: PositionMap
        seedWithDagre?: boolean
        shiftOverridesBySeedDelta?: { dx: number; dy: number; exceptIds?: string[] }
      }) => Promise<ContractRenderResult>
    }
  }
}

function getRelativeTransform(
  el: SVGGraphicsElement,
  rootG: SVGGraphicsElement
): { x: number; y: number } {
  const rootCTM = rootG.getCTM()
  const elCTM = el.getCTM()
  if (rootCTM && elCTM) {
    const rel = rootCTM.inverse().multiply(elCTM)
    return { x: rel.e, y: rel.f }
  }
  const tr = el.getAttribute('transform') ?? ''
  const m = tr.match(/translate\(\s*([-\d.eE]+)\s*,\s*([-\d.eE]+)\s*\)/)
  return m ? { x: parseFloat(m[1]), y: parseFloat(m[2]) } : { x: 0, y: 0 }
}

function measureSvg(
  svgEl: SVGSVGElement,
  idMap: Map<string, string>
): Omit<ContractRenderResult, 'telemetry' | 'seedPositions'> {
  const rootG = (svgEl.querySelector('g') ?? svgEl) as SVGGraphicsElement
  const rootCTM = rootG.getCTM()

  const nodes: NodeMetric[] = []
  svgEl.querySelectorAll('g.node').forEach((el) => {
    const g = el as SVGGraphicsElement
    const domId = g.getAttribute('id') ?? ''
    const sourceId = idMap.get(domId) ?? domId
    const pos = getRelativeTransform(g, rootG)
    const bbox = g.getBBox()
    const shapeEl = g.querySelector('rect, circle, ellipse, polygon, path') as SVGElement | null
    const cs = shapeEl ? getComputedStyle(shapeEl) : null
    nodes.push({
      id: sourceId,
      domId,
      x: pos.x,
      y: pos.y,
      width: bbox.width,
      height: bbox.height,
      fill: cs?.fill ?? '',
      stroke: cs?.stroke ?? '',
      hasForeignObject: g.querySelector('foreignObject') !== null
    })
  })

  const clusters: ClusterMetric[] = []
  svgEl.querySelectorAll('g.cluster').forEach((el) => {
    const g = el as SVGGraphicsElement
    const domId = g.getAttribute('id') ?? ''
    const sourceId = idMap.get(domId) ?? domId
    const rectEl = g.querySelector('rect') as SVGRectElement | null
    const rectBBox = rectEl ? rectEl.getBBox() : g.getBBox()
    const gCTM = g.getCTM()
    let offsetX = 0
    let offsetY = 0
    if (rootCTM && gCTM) {
      const rel = rootCTM.inverse().multiply(gCTM)
      offsetX = rel.e
      offsetY = rel.f
    }
    const labelG = g.querySelector('g.cluster-label') as SVGGraphicsElement | null
    let titleBBox: { x: number; y: number; width: number; height: number } | null = null
    if (labelG) {
      const lb = labelG.getBBox()
      const lPos = getRelativeTransform(labelG, rootG)
      titleBBox = {
        x: lPos.x + lb.x,
        y: lPos.y + lb.y,
        width: lb.width,
        height: lb.height
      }
    }
    clusters.push({
      id: sourceId,
      domId,
      x: offsetX + rectBBox.x + rectBBox.width / 2,
      y: offsetY + rectBBox.y + rectBBox.height / 2,
      width: rectBBox.width,
      height: rectBBox.height,
      titleBBox
    })
  })

  const edgeLabelMap = new Map<string, { text: string; pos: { x: number; y: number } }>()
  svgEl.querySelectorAll('g.edgeLabel').forEach((el) => {
    const g = el as SVGGraphicsElement
    const inner = g.querySelector('[data-id]')
    const dataId = inner?.getAttribute('data-id') ?? ''
    const text = (g.textContent ?? '').trim()
    const pos = getRelativeTransform(g, rootG)
    if (dataId) {
      edgeLabelMap.set(dataId, { text, pos })
    }
  })

  const edges: EdgeMetric[] = []
  svgEl.querySelectorAll('path[data-edge="true"]').forEach((el) => {
    const pathEl = el as SVGPathElement
    const dataId = pathEl.getAttribute('data-id') ?? ''
    const d = pathEl.getAttribute('d') ?? ''
    let startPoint: { x: number; y: number } | null = null
    let endPoint: { x: number; y: number } | null = null
    if (typeof pathEl.getTotalLength === 'function') {
      const total = pathEl.getTotalLength()
      if (total > 0) {
        const p0 = pathEl.getPointAtLength(0)
        const p1 = pathEl.getPointAtLength(total)
        const pathCTM = pathEl.getCTM()
        if (rootCTM && pathCTM) {
          const rel = rootCTM.inverse().multiply(pathCTM)
          startPoint = {
            x: rel.a * p0.x + rel.c * p0.y + rel.e,
            y: rel.b * p0.x + rel.d * p0.y + rel.f
          }
          endPoint = {
            x: rel.a * p1.x + rel.c * p1.y + rel.e,
            y: rel.b * p1.x + rel.d * p1.y + rel.f
          }
        } else {
          startPoint = { x: p0.x, y: p0.y }
          endPoint = { x: p1.x, y: p1.y }
        }
      }
    }
    const labelInfo = edgeLabelMap.get(dataId)
    edges.push({
      dataId,
      d,
      startPoint,
      endPoint,
      labelText: labelInfo?.text ?? '',
      labelPos: labelInfo?.pos ?? null
    })
  })

  const allPathDs: string[] = []
  svgEl.querySelectorAll('path').forEach((p) => {
    allPathDs.push(p.getAttribute('d') ?? '')
  })

  const allTransforms: string[] = []
  svgEl.querySelectorAll('[transform]').forEach((el) => {
    allTransforms.push(el.getAttribute('transform') ?? '')
  })

  return { nodes, clusters, edges, allPathDs, allTransforms }
}

window.__studioLayoutContract = {
  samples: {
    chain: SAMPLE_CHAIN,
    'chain-frontmatter': SAMPLE_CHAIN_FRONTMATTER,
    'subgraph-labels': SAMPLE_SUBGRAPH_LABELS,
    'parallel-self-loop': SAMPLE_PARALLEL_AND_SELF_LOOP,
    'incremental-node': SAMPLE_INCREMENTAL_NODE,
    'ost-retention': SAMPLE_OST_RETENTION
  },
  async renderScenario({
    name,
    code,
    initLayout = 'studio-fixed',
    overrides = {},
    seedWithDagre = true,
    shiftOverridesBySeedDelta
  }) {
    const mermaid = window.mermaid
    if (!mermaid) throw new Error('window.mermaid missing')

    // Calling registerStudioFixed twice tests idempotent once-per-instance registration
    registerStudioFixed(mermaid)
    registerStudioFixed(mermaid)

    const stage = document.getElementById('stage')!
    const seedHost = document.getElementById('seed-host')!
    stage.innerHTML = ''
    seedHost.innerHTML = ''
    clearLayoutPositions()

    let seeded: PositionMap = {}
    if (seedWithDagre) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        look: 'classic',
        theme: 'default',
        layout: 'dagre'
      })
      const seedId = `seed-${name}`
      const { svg: seedSvg } = await mermaid.render(seedId, code)
      seedHost.innerHTML = seedSvg
      const seedDiag = await mermaid.mermaidAPI.getDiagramFromText(code)
      const seedSvgEl = seedHost.querySelector('svg')
      if (!seedSvgEl) throw new Error(`Seed render failed for ${name}`)
      seeded = seedPositionsFromSvg(seedSvgEl, seedDiag.db as DiagramDbLike)
      seedHost.innerHTML = ''
    }

    const effectiveOverrides: PositionMap = { ...overrides }
    if (shiftOverridesBySeedDelta) {
      const { dx, dy, exceptIds = [] } = shiftOverridesBySeedDelta
      const excluded = new Set(exceptIds)
      for (const [id, pos] of Object.entries(seeded)) {
        if (!excluded.has(id)) {
          effectiveOverrides[id] = { x: pos.x + dx, y: pos.y + dy }
        }
      }
    }

    const renderId = `render-${name}`
    setLayoutPositions(renderId, {
      positions: effectiveOverrides,
      seedPositions: seeded
    })

    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      look: 'classic',
      theme: 'default',
      layout: initLayout
    })

    const { svg } = await mermaid.render(renderId, code)
    stage.innerHTML = svg

    const diag = await mermaid.mermaidAPI.getDiagramFromText(code)
    const db = diag.db as {
      getVertices?: () => Map<string, { domId?: string }>
      getSubGraphs?: () => Array<{ id: string }>
    }
    const idMap = new Map<string, string>()
    db.getVertices?.().forEach((v, id) => {
      idMap.set(`${renderId}-${v.domId ?? id}`, id)
      if (v.domId) idMap.set(v.domId, id)
    })
    db.getSubGraphs?.().forEach((sg) => {
      idMap.set(`${renderId}-${sg.id}`, sg.id)
      idMap.set(sg.id, sg.id)
    })

    const svgEl = stage.querySelector('svg')
    if (!svgEl) throw new Error(`No SVG rendered for ${name}`)

    const measured = measureSvg(svgEl, idMap)
    return {
      telemetry: getLastRenderTelemetry(),
      seedPositions: seeded,
      ...measured
    }
  }
}
