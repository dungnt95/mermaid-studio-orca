import mermaid from 'mermaid'
import type { FlowModel } from './model'
import { shortShapeName } from './shapes'

export interface DbVertexSnapshot {
  id: string
  label: string
  shape: string
  classes: string[]
  styles: string[]
  link?: string
  linkTarget?: string
  tooltip?: string
}

export interface DbEdgeSnapshot {
  index: number
  id?: string
  start: string
  end: string
  label: string
  type: string
  stroke: string
  linkStyle: string[]
  animate?: boolean
  animation?: string
  isUserDefinedId?: boolean
  interpolate?: string
}

export interface DbSubgraphSnapshot {
  id: string
  title: string
  memberIds: string[]
  direction?: string
}

export interface ExtractedFlowDb {
  direction: string | undefined
  vertexIds: string[]
  vertices: Map<string, DbVertexSnapshot>
  edges: DbEdgeSnapshot[]
  classesByVertex: Map<string, string[]>
  subgraphs: DbSubgraphSnapshot[]
  linkStyleByEdgeIndex: Map<number, string[]>
  defaultLinkStyle?: string[]
  defaultInterpolate?: string
}

export type ModelDiffKind =
  | 'vertex_missing_in_model'
  | 'vertex_extra_in_model'
  | 'edge_mismatch'
  | 'class_mismatch'
  | 'subgraph_mismatch'
  | 'link_style_mismatch'
  | 'direction_mismatch'

export interface ModelDbDiff {
  kind: ModelDiffKind
  detail: string
  id?: string
  edgeIndex?: number
}

export interface CompareResult {
  ok: boolean
  diffs: ModelDbDiff[]
}

export interface EdgeEndpoint {
  from: string
  to: string
  label?: string
  type?: string
  stroke?: string
}

export interface EdgeExpectation {
  index?: number
  from: string
  to: string
  label?: string
  type?: string
  stroke?: string
  id?: string
  animate?: boolean | null
  animation?: string | null
  interpolate?: string | null
}

export type ClassChangeSpec =
  | string[]
  | {
      added?: string[]
      removed?: string[]
      exact?: string[]
    }

export interface OpExpectation {
  addedNodes?: string[]
  removedNodes?: string[]
  addedEdges?: EdgeEndpoint[]
  removedEdges?: Array<{ index?: number; from: string; to: string }>
  updatedEdges?: EdgeExpectation[]
  labelChanges?: Record<string, string>
  shapeChanges?: Record<string, string>
  classChanges?: Record<string, ClassChangeSpec>
  styleChanges?: Record<string, string[]>
  direction?: string
  linkChanges?: Record<
    string,
    { link?: string | null; target?: string | null; tooltip?: string | null }
  >
  linkStyleMapping?: {
    indexMap?: Record<number, number | null>
    expectedStyles?: Record<number, string[]>
  }
}

export type OpDiffKind =
  | 'added_nodes_mismatch'
  | 'removed_nodes_mismatch'
  | 'edge_delta_mismatch'
  | 'edge_update_mismatch'
  | 'edge_unchanged_mismatch'
  | 'label_mismatch'
  | 'shape_mismatch'
  | 'class_mismatch'
  | 'style_mismatch'
  | 'direction_mismatch'
  | 'link_style_mismatch'
  | 'link_mismatch'

export interface OpDiff {
  kind: OpDiffKind
  detail: string
  id?: string
  edgeIndex?: number
}

export interface VerifyOpResult {
  ok: boolean
  diffs: OpDiff[]
  beforeDb: ExtractedFlowDb
  afterDb: ExtractedFlowDb
}

interface RawDbVertex {
  id?: string
  text?: string
  type?: string
  classes?: string[]
  styles?: string[]
  link?: string
  linkTarget?: string
}

interface RawDbEdge {
  id?: string
  start: string
  end: string
  text?: string
  type?: string
  stroke?: string
  style?: string[]
  interpolate?: string
  animate?: boolean
  animation?: string
  isUserDefinedId?: boolean
}

interface RawDbEdgeList extends Array<RawDbEdge> {
  defaultStyle?: string[]
  defaultInterpolate?: string
}

interface RawDbSubgraph {
  id: string
  title?: string
  nodes?: string[]
  dir?: string
}

interface FlowDbLike {
  getVertices(): Map<string, RawDbVertex>
  getEdges(): RawDbEdgeList
  getSubGraphs(): RawDbSubgraph[]
  getDirection(): string | undefined
  getTooltip?(id: string): string | undefined
}

let mermaidInitialized = false

function ensureMermaidReady(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error(
      'extractDb requires a DOM environment (browser renderer or Vitest // @vitest-environment jsdom)'
    )
  }
  if (!mermaidInitialized) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
    mermaidInitialized = true
  }
}

function normalizeStyleDeclarations(raw: string | readonly string[] | undefined): string[] {
  if (!raw) return []
  const items = typeof raw === 'string' ? raw.split(',') : raw
  const out: string[] = []
  for (const item of items) {
    const trimmed = item.trim()
    if (!trimmed) continue
    const colonIdx = trimmed.indexOf(':')
    if (colonIdx !== -1) {
      const prop = trimmed.slice(0, colonIdx).trim()
      const val = trimmed.slice(colonIdx + 1).trim()
      out.push(`${prop}:${val}`)
    } else {
      out.push(trimmed)
    }
  }
  if (out.length > 0 && !out.some((d) => d.startsWith('fill:'))) {
    out.push('fill:none')
  }
  return out
}

/** mermaid runs link URLs through `formatUrl`/`sanitizeUrl`, which may canonicalise them (`https://a.dev` -> `https://a.dev/`). */
function canonicalUrl(url: string | null | undefined): string | null {
  if (url === undefined || url === null) return null
  try {
    return new URL(url).href
  } catch {
    return url
  }
}

function linkSig(v: {
  link?: string | null
  linkTarget?: string | null
  tooltip?: string | null
}): string {
  return JSON.stringify([canonicalUrl(v.link), v.linkTarget ?? null, v.tooltip ?? null])
}

function normalizeVertexStyles(raw: string | readonly string[] | undefined): string[] {
  if (!raw) return []
  const items = typeof raw === 'string' ? raw.split(',') : raw
  const out: string[] = []
  for (const item of items) {
    const trimmed = item.trim()
    if (!trimmed) continue
    const colonIdx = trimmed.indexOf(':')
    if (colonIdx !== -1) {
      const prop = trimmed.slice(0, colonIdx).trim()
      const val = trimmed.slice(colonIdx + 1).trim()
      out.push(`${prop}:${val}`)
    } else {
      out.push(trimmed)
    }
  }
  return out
}

function canonicalShape(shape: string): string {
  return shortShapeName(shape)
}

function normalizeLabelForCompare(label: string): string {
  return label
    .trim()
    .replace(/<br\s*\/?>/gi, '<br>')
    .replace(/\r\n/g, '\n')
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const item of a) {
    if (!b.has(item)) return false
  }
  return true
}

export async function extractDb(text: string): Promise<ExtractedFlowDb> {
  ensureMermaidReady()
  const diag = await mermaid.mermaidAPI.getDiagramFromText(text)
  const db = diag.db as unknown as FlowDbLike

  const rawVerts = db.getVertices()
  const rawEdges = db.getEdges()
  const rawSubgraphs = db.getSubGraphs()
  const direction = db.getDirection()

  const vertexIds: string[] = []
  const vertices = new Map<string, DbVertexSnapshot>()
  const classesByVertex = new Map<string, string[]>()

  for (const [id, dv] of rawVerts.entries()) {
    vertexIds.push(id)
    const sortedClasses = [...(dv.classes ?? [])].sort()
    classesByVertex.set(id, sortedClasses)
    vertices.set(id, {
      id,
      label: dv.text ?? id,
      shape: dv.type ?? 'default',
      classes: sortedClasses,
      styles: [...(dv.styles ?? [])],
      link: dv.link,
      linkTarget: dv.linkTarget,
      tooltip: db.getTooltip?.(id)
    })
  }

  const edges: DbEdgeSnapshot[] = []
  const linkStyleByEdgeIndex = new Map<number, string[]>()
  for (let i = 0; i < rawEdges.length; i++) {
    const de = rawEdges[i]
    const normStyle = de.style ? normalizeStyleDeclarations(de.style) : []
    if (de.style && normStyle.length > 0) {
      linkStyleByEdgeIndex.set(i, normStyle)
    }
    edges.push({
      index: i,
      id: de.id,
      start: de.start,
      end: de.end,
      label: de.text ?? '',
      type: de.type ?? 'arrow_point',
      stroke: de.stroke ?? 'normal',
      linkStyle: normStyle,
      interpolate: de.interpolate,
      animate: de.animate,
      animation: de.animation,
      isUserDefinedId: de.isUserDefinedId
    })
  }

  const subgraphs: DbSubgraphSnapshot[] = rawSubgraphs.map((sg) => ({
    id: sg.id,
    title: sg.title ?? sg.id,
    memberIds: [...(sg.nodes ?? [])],
    direction: sg.dir
  }))

  return {
    direction,
    vertexIds,
    vertices,
    edges,
    classesByVertex,
    subgraphs,
    linkStyleByEdgeIndex,
    defaultLinkStyle: rawEdges.defaultStyle
      ? normalizeStyleDeclarations(rawEdges.defaultStyle)
      : undefined,
    defaultInterpolate: rawEdges.defaultInterpolate
  }
}

function buildModelLinkStyles(model: FlowModel): {
  byEdgeIndex: Map<number, string[]>
  defaultStyle?: string[]
  defaultInterpolate?: string
} {
  const byEdgeIndex = new Map<number, string[]>()
  let defaultStyle: string[] | undefined
  let defaultInterpolate: string | undefined

  for (const ls of model.linkStyles) {
    const decls = ls.styles ? normalizeStyleDeclarations(ls.styles) : []
    if (ls.isDefault) {
      if (decls.length > 0) defaultStyle = decls
      if (ls.interpolate) defaultInterpolate = ls.interpolate
      continue
    }
    for (const idx of ls.indices) {
      if (idx >= 0 && idx < model.edges.length && decls.length > 0) {
        byEdgeIndex.set(idx, decls)
      }
    }
  }

  return { byEdgeIndex, defaultStyle, defaultInterpolate }
}

export function compareModel(model: FlowModel, db: ExtractedFlowDb): CompareResult {
  const diffs: ModelDbDiff[] = []

  // 1. Direction
  if ((model.direction ?? undefined) !== db.direction) {
    diffs.push({
      kind: 'direction_mismatch',
      detail: `direction mismatch: model=${model.direction ?? 'undefined'} db=${db.direction ?? 'undefined'}`
    })
  }

  // 2. Vertex IDs
  const modelVSet = new Set(model.nodes.keys())
  const dbVSet = new Set(db.vertexIds)
  for (const id of dbVSet) {
    if (!modelVSet.has(id)) {
      diffs.push({
        kind: 'vertex_missing_in_model',
        id,
        detail: `vertex "${id}" present in db but missing in model`
      })
    }
  }
  for (const id of modelVSet) {
    if (!dbVSet.has(id)) {
      diffs.push({
        kind: 'vertex_extra_in_model',
        id,
        detail: `vertex "${id}" present in model but missing in db`
      })
    }
  }

  // 3. Ordered edges (start, end)
  const maxEdges = Math.max(model.edges.length, db.edges.length)
  if (model.edges.length !== db.edges.length) {
    diffs.push({
      kind: 'edge_mismatch',
      detail: `edge count mismatch: model=${model.edges.length} db=${db.edges.length}`
    })
  }
  for (let i = 0; i < maxEdges; i++) {
    const me = model.edges[i]
    const de = db.edges[i]
    if (!me || !de) break
    if (me.from !== de.start || me.to !== de.end) {
      diffs.push({
        kind: 'edge_mismatch',
        edgeIndex: i,
        detail: `edge[${i}] mismatch: model=${me.from}->${me.to} db=${de.start}->${de.end}`
      })
    }
  }

  // 4. Classes per vertex
  const allIds = new Set([...modelVSet, ...dbVSet])
  for (const id of allIds) {
    const mCls = [...(model.nodes.get(id)?.classes ?? [])].sort()
    const dCls = [...(db.classesByVertex.get(id) ?? [])].sort()
    if (!arraysEqual(mCls, dCls)) {
      diffs.push({
        kind: 'class_mismatch',
        id,
        detail: `classes for "${id}": model=[${mCls.join(',')}] db=[${dCls.join(',')}]`
      })
    }
  }

  // 5. Subgraphs (id + member set + direction)
  const dbSgById = new Map(db.subgraphs.map((s) => [s.id, s]))
  const modelSgById = new Map(model.subgraphs.map((s) => [s.id, s]))
  if (model.subgraphs.length !== db.subgraphs.length) {
    diffs.push({
      kind: 'subgraph_mismatch',
      detail: `subgraph count mismatch: model=${model.subgraphs.length} db=${db.subgraphs.length}`
    })
  }
  for (const [id, dSg] of dbSgById) {
    const mSg = modelSgById.get(id)
    if (!mSg) {
      diffs.push({
        kind: 'subgraph_mismatch',
        id,
        detail: `subgraph "${id}" present in db but missing in model`
      })
      continue
    }
    const mMembers = new Set(mSg.memberIds)
    const dMembers = new Set(dSg.memberIds)
    if (!setsEqual(mMembers, dMembers)) {
      diffs.push({
        kind: 'subgraph_mismatch',
        id,
        detail: `subgraph "${id}" members mismatch: model=[${[...mMembers].join(',')}] db=[${[...dMembers].join(',')}]`
      })
    }
    if ((mSg.direction ?? undefined) !== dSg.direction) {
      diffs.push({
        kind: 'subgraph_mismatch',
        id,
        detail: `subgraph "${id}" direction mismatch: model=${mSg.direction} db=${dSg.direction}`
      })
    }
  }
  for (const id of modelSgById.keys()) {
    if (!dbSgById.has(id)) {
      diffs.push({
        kind: 'subgraph_mismatch',
        id,
        detail: `subgraph "${id}" present in model but missing in db`
      })
    }
  }

  // 6. linkStyle per edge index
  const modelLinkStyles = buildModelLinkStyles(model)
  const allStyledEdgeIdx = new Set([
    ...modelLinkStyles.byEdgeIndex.keys(),
    ...db.linkStyleByEdgeIndex.keys()
  ])
  for (const idx of allStyledEdgeIdx) {
    const mStyle = modelLinkStyles.byEdgeIndex.get(idx) ?? []
    const dStyle = db.linkStyleByEdgeIndex.get(idx) ?? []
    if (!arraysEqual(mStyle, dStyle)) {
      diffs.push({
        kind: 'link_style_mismatch',
        edgeIndex: idx,
        detail: `linkStyle[${idx}] mismatch: model=[${mStyle.join(',')}] db=[${dStyle.join(',')}]`
      })
    }
  }

  return { ok: diffs.length === 0, diffs }
}

async function resolveDb(input: string | ExtractedFlowDb): Promise<ExtractedFlowDb> {
  return typeof input === 'string' ? extractDb(input) : input
}

export async function verifyOp(
  before: string | ExtractedFlowDb,
  after: string | ExtractedFlowDb,
  expectation: OpExpectation = {}
): Promise<VerifyOpResult> {
  const beforeDb = await resolveDb(before)
  const afterDb = await resolveDb(after)
  const diffs: OpDiff[] = []

  // 1. Direction
  const expectedDir =
    expectation.direction !== undefined ? expectation.direction : beforeDb.direction
  if (afterDb.direction !== expectedDir) {
    diffs.push({
      kind: 'direction_mismatch',
      detail: `expected direction=${expectedDir ?? 'undefined'}, got ${afterDb.direction ?? 'undefined'}`
    })
  }

  // 2. Added / Removed node IDs
  const beforeVSet = new Set(beforeDb.vertexIds)
  const afterVSet = new Set(afterDb.vertexIds)
  // Mermaid creates a vertex entry for a subgraph id when a `style <subgraph>` statement exists;
  // that entry is styling state of the subgraph, not a node, so it never counts as added/removed.
  const subgraphIds = new Set([...beforeDb.subgraphs, ...afterDb.subgraphs].map((sg) => sg.id))
  const actualAddedNodes = afterDb.vertexIds.filter(
    (id) => !beforeVSet.has(id) && !subgraphIds.has(id)
  )
  const actualRemovedNodes = beforeDb.vertexIds.filter(
    (id) => !afterVSet.has(id) && !subgraphIds.has(id)
  )
  const expectedAddedNodes = new Set(expectation.addedNodes ?? [])
  const expectedRemovedNodes = new Set(expectation.removedNodes ?? [])

  if (!setsEqual(new Set(actualAddedNodes), expectedAddedNodes)) {
    diffs.push({
      kind: 'added_nodes_mismatch',
      detail: `expected addedNodes=[${[...expectedAddedNodes].join(',')}], got [${actualAddedNodes.join(',')}]`
    })
  }
  if (!setsEqual(new Set(actualRemovedNodes), expectedRemovedNodes)) {
    diffs.push({
      kind: 'removed_nodes_mismatch',
      detail: `expected removedNodes=[${[...expectedRemovedNodes].join(',')}], got [${actualRemovedNodes.join(',')}]`
    })
  }

  // 3. Surviving node labels, shapes, classes
  const labelChanges = expectation.labelChanges ?? {}
  const shapeChanges = expectation.shapeChanges ?? {}
  const classChanges = expectation.classChanges ?? {}
  const styleChanges = expectation.styleChanges ?? {}
  for (const [id, expectedLabel] of Object.entries(labelChanges)) {
    const av = afterDb.vertices.get(id)
    if (!av) {
      diffs.push({ kind: 'label_mismatch', id, detail: `node "${id}" missing in after db` })
      continue
    }
    if (normalizeLabelForCompare(av.label) !== normalizeLabelForCompare(expectedLabel)) {
      diffs.push({
        kind: 'label_mismatch',
        id,
        detail: `label for "${id}": expected ${JSON.stringify(expectedLabel)}, got ${JSON.stringify(av.label)}`
      })
    }
  }

  for (const [id, expectedShape] of Object.entries(shapeChanges)) {
    const av = afterDb.vertices.get(id)
    if (!av) {
      diffs.push({ kind: 'shape_mismatch', id, detail: `node "${id}" missing in after db` })
      continue
    }
    if (canonicalShape(av.shape) !== canonicalShape(expectedShape)) {
      diffs.push({
        kind: 'shape_mismatch',
        id,
        detail: `shape for "${id}": expected ${expectedShape}, got ${av.shape}`
      })
    }
  }

  for (const [id, spec] of Object.entries(classChanges)) {
    const av = afterDb.vertices.get(id)
    if (!av) {
      diffs.push({ kind: 'class_mismatch', id, detail: `node "${id}" missing in after db` })
      continue
    }
    const afterCls = [...av.classes].sort()
    if (Array.isArray(spec)) {
      const expected = [...spec].sort()
      if (!arraysEqual(afterCls, expected)) {
        diffs.push({
          kind: 'class_mismatch',
          id,
          detail: `classes for "${id}": expected [${expected.join(',')}], got [${afterCls.join(',')}]`
        })
      }
    } else if (spec.exact !== undefined) {
      const expected = [...spec.exact].sort()
      if (!arraysEqual(afterCls, expected)) {
        diffs.push({
          kind: 'class_mismatch',
          id,
          detail: `classes for "${id}": expected [${expected.join(',')}], got [${afterCls.join(',')}]`
        })
      }
    } else {
      const base = [...(beforeDb.classesByVertex.get(id) ?? [])]
      const removed = new Set(spec.removed ?? [])
      const next = base.filter((c) => !removed.has(c))
      for (const c of spec.added ?? []) {
        next.push(c)
      }
      next.sort()
      if (!arraysEqual(afterCls, next)) {
        diffs.push({
          kind: 'class_mismatch',
          id,
          detail: `classes for "${id}": expected [${next.join(',')}], got [${afterCls.join(',')}]`
        })
      }
    }
  }

  const linkChanges = expectation.linkChanges ?? {}
  for (const [id, expectedStyles] of Object.entries(styleChanges)) {
    const av = afterDb.vertices.get(id)
    if (!av) {
      // A subgraph without `style` statements has no vertex entry: that means "no styles".
      if (subgraphIds.has(id) && normalizeVertexStyles(expectedStyles).length === 0) continue
      diffs.push({ kind: 'style_mismatch', id, detail: `node "${id}" missing in after db` })
      continue
    }
    const actualNorm = normalizeVertexStyles(av.styles)
    const expectedNorm = normalizeVertexStyles(expectedStyles)
    if (!arraysEqual(actualNorm, expectedNorm)) {
      diffs.push({
        kind: 'style_mismatch',
        id,
        detail: `styles for "${id}": expected [${expectedNorm.join(',')}], got [${actualNorm.join(',')}]`
      })
    }
  }

  for (const [id, exp] of Object.entries(linkChanges)) {
    const av = afterDb.vertices.get(id)
    if (!av) {
      diffs.push({ kind: 'link_mismatch', id, detail: `node "${id}" missing in after db` })
      continue
    }
    const expected = linkSig({ link: exp.link, linkTarget: exp.target, tooltip: exp.tooltip })
    const actual = linkSig(av)
    if (expected !== actual) {
      diffs.push({
        kind: 'link_mismatch',
        id,
        detail: `link for "${id}": expected ${expected}, got ${actual}`
      })
    }
  }

  // Unspecified surviving nodes must not unexpectedly drift
  for (const id of beforeDb.vertexIds) {
    if (!afterVSet.has(id)) continue
    const bv = beforeDb.vertices.get(id)!
    const av = afterDb.vertices.get(id)!
    if (!(id in labelChanges)) {
      if (normalizeLabelForCompare(bv.label) !== normalizeLabelForCompare(av.label)) {
        diffs.push({
          kind: 'label_mismatch',
          id,
          detail: `unexpected label change on "${id}": ${JSON.stringify(bv.label)} -> ${JSON.stringify(av.label)}`
        })
      }
    }
    if (!(id in shapeChanges)) {
      if (canonicalShape(bv.shape) !== canonicalShape(av.shape)) {
        diffs.push({
          kind: 'shape_mismatch',
          id,
          detail: `unexpected shape change on "${id}": ${bv.shape} -> ${av.shape}`
        })
      }
    }
    if (!(id in classChanges)) {
      if (!arraysEqual(bv.classes, av.classes)) {
        diffs.push({
          kind: 'class_mismatch',
          id,
          detail: `unexpected class change on "${id}": [${bv.classes.join(',')}] -> [${av.classes.join(',')}]`
        })
      }
    }
    if (!(id in styleChanges)) {
      const bStyles = normalizeVertexStyles(bv.styles)
      const aStyles = normalizeVertexStyles(av.styles)
      if (!arraysEqual(bStyles, aStyles)) {
        diffs.push({
          kind: 'style_mismatch',
          id,
          detail: `unexpected style change on "${id}": [${bStyles.join(',')}] -> [${aStyles.join(',')}]`
        })
      }
    }
    if (!(id in linkChanges)) {
      const b = linkSig(bv)
      const a = linkSig(av)
      if (b !== a) {
        diffs.push({
          kind: 'link_mismatch',
          id,
          detail: `unexpected link change on "${id}": ${b} -> ${a}`
        })
      }
    }
  }

  // 4. Edges delta (added / removed / updated / surviving)
  const removedIndices = new Set<number>()
  for (const rem of expectation.removedEdges ?? []) {
    if (rem.index !== undefined) {
      const target = beforeDb.edges[rem.index]
      if (!target || target.start !== rem.from || target.end !== rem.to) {
        diffs.push({
          kind: 'edge_delta_mismatch',
          edgeIndex: rem.index,
          detail: `removedEdge[${rem.index}] (${rem.from}->${rem.to}) not found at before[${rem.index}]`
        })
      } else {
        removedIndices.add(rem.index)
      }
    } else {
      const idx = beforeDb.edges.findIndex(
        (e, i) => !removedIndices.has(i) && e.start === rem.from && e.end === rem.to
      )
      if (idx === -1) {
        diffs.push({
          kind: 'edge_delta_mismatch',
          detail: `removedEdge (${rem.from}->${rem.to}) not found in before db`
        })
      } else {
        removedIndices.add(idx)
      }
    }
  }

  const survivingBefore = beforeDb.edges.filter((_, i) => !removedIndices.has(i))
  const addedEdges = expectation.addedEdges ?? []
  const expectedAfterEdgeCount = survivingBefore.length + addedEdges.length
  if (afterDb.edges.length !== expectedAfterEdgeCount) {
    diffs.push({
      kind: 'edge_delta_mismatch',
      detail: `edge count mismatch: expected ${expectedAfterEdgeCount} (surviving=${survivingBefore.length} + added=${addedEdges.length}), got ${afterDb.edges.length}`
    })
  }

  // Match surviving edges in order against afterDb.edges; unmatched slots in afterDb must match addedEdges
  let sIdx = 0
  const unmatchedAfterIndices: number[] = []
  const matchedAfterByBeforeIdx = new Map<number, DbEdgeSnapshot>()
  for (let aIdx = 0; aIdx < afterDb.edges.length; aIdx++) {
    const ae = afterDb.edges[aIdx]
    const be = survivingBefore[sIdx]
    if (be && ae.start === be.start && ae.end === be.end) {
      matchedAfterByBeforeIdx.set(be.index, ae)
      sIdx++
    } else {
      unmatchedAfterIndices.push(aIdx)
    }
  }
  if (sIdx !== survivingBefore.length) {
    diffs.push({
      kind: 'edge_delta_mismatch',
      detail: `surviving edge order mismatch: matched ${sIdx}/${survivingBefore.length} surviving edges`
    })
  }

  const remainingAdded = [...addedEdges]
  for (const aIdx of unmatchedAfterIndices) {
    const ae = afterDb.edges[aIdx]
    const matchIdx = remainingAdded.findIndex((exp) => {
      if (exp.from !== ae.start || exp.to !== ae.end) return false
      if (
        exp.label !== undefined &&
        normalizeLabelForCompare(exp.label) !== normalizeLabelForCompare(ae.label)
      ) {
        return false
      }
      if (exp.type !== undefined && exp.type !== ae.type) return false
      if (exp.stroke !== undefined && exp.stroke !== ae.stroke) return false
      return true
    })
    if (matchIdx === -1) {
      diffs.push({
        kind: 'edge_delta_mismatch',
        edgeIndex: aIdx,
        detail: `unexpected edge in after db at [${aIdx}]: ${ae.start}->${ae.end} (label=${JSON.stringify(ae.label)}, type=${ae.type}, stroke=${ae.stroke})`
      })
    } else {
      remainingAdded.splice(matchIdx, 1)
    }
  }
  for (const missing of remainingAdded) {
    diffs.push({
      kind: 'edge_delta_mismatch',
      detail: `expected addedEdge ${missing.from}->${missing.to} not found in after db`
    })
  }

  // Check updatedEdges and unchanged surviving edges
  const updatedByIndex = new Map<number, EdgeExpectation>()
  const updatedList: EdgeExpectation[] = []
  for (const upd of expectation.updatedEdges ?? []) {
    if (upd.index !== undefined) {
      updatedByIndex.set(upd.index, upd)
      const ae = afterDb.edges[upd.index]
      if (!ae || ae.start !== upd.from || ae.end !== upd.to) {
        diffs.push({
          kind: 'edge_update_mismatch',
          edgeIndex: upd.index,
          detail: `updatedEdge[${upd.index}] (${upd.from}->${upd.to}) not found at after[${upd.index}]`
        })
        continue
      }
      if (
        upd.label !== undefined &&
        normalizeLabelForCompare(ae.label) !== normalizeLabelForCompare(upd.label)
      ) {
        diffs.push({
          kind: 'edge_update_mismatch',
          edgeIndex: upd.index,
          detail: `edge[${upd.index}] label: expected ${JSON.stringify(upd.label)}, got ${JSON.stringify(ae.label)}`
        })
      }
      if (upd.type !== undefined && ae.type !== upd.type) {
        diffs.push({
          kind: 'edge_update_mismatch',
          edgeIndex: upd.index,
          detail: `edge[${upd.index}] type: expected ${upd.type}, got ${ae.type}`
        })
      }
      if (upd.stroke !== undefined && ae.stroke !== upd.stroke) {
        diffs.push({
          kind: 'edge_update_mismatch',
          edgeIndex: upd.index,
          detail: `edge[${upd.index}] stroke: expected ${upd.stroke}, got ${ae.stroke}`
        })
      }
      if (upd.id !== undefined && ae.id !== upd.id) {
        diffs.push({
          kind: 'edge_update_mismatch',
          edgeIndex: upd.index,
          detail: `edge[${upd.index}] id: expected ${JSON.stringify(upd.id)}, got ${JSON.stringify(ae.id)}`
        })
      }
      if (upd.animate !== undefined) {
        const expectedAnim = upd.animate === null ? undefined : upd.animate
        if (ae.animate !== expectedAnim) {
          diffs.push({
            kind: 'edge_update_mismatch',
            edgeIndex: upd.index,
            detail: `edge[${upd.index}] animate: expected ${String(expectedAnim)}, got ${String(ae.animate)}`
          })
        }
      }
      if (upd.animation !== undefined) {
        const expectedAnimation = upd.animation === null ? undefined : upd.animation
        if (ae.animation !== expectedAnimation) {
          diffs.push({
            kind: 'edge_update_mismatch',
            edgeIndex: upd.index,
            detail: `edge[${upd.index}] animation: expected ${String(expectedAnimation)}, got ${String(ae.animation)}`
          })
        }
      }
      if (upd.interpolate !== undefined) {
        const expectedCurve =
          upd.interpolate === null ? afterDb.defaultInterpolate : upd.interpolate
        if (ae.interpolate !== expectedCurve) {
          diffs.push({
            kind: 'edge_update_mismatch',
            edgeIndex: upd.index,
            detail: `edge[${upd.index}] interpolate: expected ${String(expectedCurve)}, got ${String(ae.interpolate)}`
          })
        }
      }
    } else {
      updatedList.push(upd)
    }
  }
  for (const upd of updatedList) {
    const ae = afterDb.edges.find((e) => e.start === upd.from && e.end === upd.to)
    if (!ae) {
      diffs.push({
        kind: 'edge_update_mismatch',
        detail: `updatedEdge (${upd.from}->${upd.to}) not found in after db`
      })
      continue
    }
    updatedByIndex.set(ae.index, upd)
    if (
      upd.label !== undefined &&
      normalizeLabelForCompare(ae.label) !== normalizeLabelForCompare(upd.label)
    ) {
      diffs.push({
        kind: 'edge_update_mismatch',
        edgeIndex: ae.index,
        detail: `edge[${ae.index}] label: expected ${JSON.stringify(upd.label)}, got ${JSON.stringify(ae.label)}`
      })
    }
    if (upd.type !== undefined && ae.type !== upd.type) {
      diffs.push({
        kind: 'edge_update_mismatch',
        edgeIndex: ae.index,
        detail: `edge[${ae.index}] type: expected ${upd.type}, got ${ae.type}`
      })
    }
    if (upd.stroke !== undefined && ae.stroke !== upd.stroke) {
      diffs.push({
        kind: 'edge_update_mismatch',
        edgeIndex: ae.index,
        detail: `edge[${ae.index}] stroke: expected ${upd.stroke}, got ${ae.stroke}`
      })
    }
    if (upd.id !== undefined && ae.id !== upd.id) {
      diffs.push({
        kind: 'edge_update_mismatch',
        edgeIndex: ae.index,
        detail: `edge[${ae.index}] id: expected ${JSON.stringify(upd.id)}, got ${JSON.stringify(ae.id)}`
      })
    }
    if (upd.animate !== undefined) {
      const expectedAnim = upd.animate === null ? undefined : upd.animate
      if (ae.animate !== expectedAnim) {
        diffs.push({
          kind: 'edge_update_mismatch',
          edgeIndex: ae.index,
          detail: `edge[${ae.index}] animate: expected ${String(expectedAnim)}, got ${String(ae.animate)}`
        })
      }
    }
    if (upd.animation !== undefined) {
      const expectedAnimation = upd.animation === null ? undefined : upd.animation
      if (ae.animation !== expectedAnimation) {
        diffs.push({
          kind: 'edge_update_mismatch',
          edgeIndex: ae.index,
          detail: `edge[${ae.index}] animation: expected ${String(expectedAnimation)}, got ${String(ae.animation)}`
        })
      }
    }
    if (upd.interpolate !== undefined) {
      const expectedCurve = upd.interpolate === null ? afterDb.defaultInterpolate : upd.interpolate
      if (ae.interpolate !== expectedCurve) {
        diffs.push({
          kind: 'edge_update_mismatch',
          edgeIndex: ae.index,
          detail: `edge[${ae.index}] interpolate: expected ${String(expectedCurve)}, got ${String(ae.interpolate)}`
        })
      }
    }
  }

  for (const [beforeIdx, ae] of matchedAfterByBeforeIdx) {
    if (updatedByIndex.has(ae.index)) continue
    const be = beforeDb.edges[beforeIdx]
    if (
      normalizeLabelForCompare(be.label) !== normalizeLabelForCompare(ae.label) ||
      be.type !== ae.type ||
      be.stroke !== ae.stroke ||
      be.animate !== ae.animate ||
      be.animation !== ae.animation ||
      be.interpolate !== ae.interpolate ||
      (be.isUserDefinedId && be.id !== ae.id)
    ) {
      diffs.push({
        kind: 'edge_unchanged_mismatch',
        edgeIndex: ae.index,
        detail: `surviving edge[${ae.index}] (${ae.start}->${ae.end}) changed unexpectedly`
      })
    }
  }

  // 5. linkStyle mapping
  if (expectation.linkStyleMapping) {
    const { indexMap, expectedStyles } = expectation.linkStyleMapping
    if (indexMap) {
      for (const [bStr, aIdx] of Object.entries(indexMap)) {
        const bIdx = Number(bStr)
        const bStyle = beforeDb.linkStyleByEdgeIndex.get(bIdx) ?? []
        if (aIdx === null) {
          if (!removedIndices.has(bIdx)) {
            diffs.push({
              kind: 'link_style_mismatch',
              edgeIndex: bIdx,
              detail: `linkStyle indexMap[${bIdx}]=null requires edge ${bIdx} to be removed`
            })
          }
        } else {
          const expected = expectedStyles?.[aIdx]
            ? normalizeStyleDeclarations(expectedStyles[aIdx])
            : bStyle
          const aStyle = afterDb.linkStyleByEdgeIndex.get(aIdx) ?? []
          if (!arraysEqual(aStyle, expected)) {
            diffs.push({
              kind: 'link_style_mismatch',
              edgeIndex: aIdx,
              detail: `linkStyle[${aIdx}] (mapped from ${bIdx}): expected [${expected.join(',')}], got [${aStyle.join(',')}]`
            })
          }
        }
      }
    }
    if (expectedStyles) {
      for (const [aStr, decls] of Object.entries(expectedStyles)) {
        const aIdx = Number(aStr)
        const expected = normalizeStyleDeclarations(decls)
        const aStyle = afterDb.linkStyleByEdgeIndex.get(aIdx) ?? []
        if (!arraysEqual(aStyle, expected)) {
          diffs.push({
            kind: 'link_style_mismatch',
            edgeIndex: aIdx,
            detail: `linkStyle[${aIdx}]: expected [${expected.join(',')}], got [${aStyle.join(',')}]`
          })
        }
      }
    }
  } else if (removedIndices.size === 0 && addedEdges.length === 0) {
    const allIdx = new Set([
      ...beforeDb.linkStyleByEdgeIndex.keys(),
      ...afterDb.linkStyleByEdgeIndex.keys()
    ])
    for (const idx of allIdx) {
      const bs = beforeDb.linkStyleByEdgeIndex.get(idx) ?? []
      const as = afterDb.linkStyleByEdgeIndex.get(idx) ?? []
      if (!arraysEqual(bs, as)) {
        diffs.push({
          kind: 'link_style_mismatch',
          edgeIndex: idx,
          detail: `unexpected linkStyle[${idx}] change: [${bs.join(',')}] -> [${as.join(',')}]`
        })
      }
    }
  }

  return { ok: diffs.length === 0, diffs, beforeDb, afterDb }
}
