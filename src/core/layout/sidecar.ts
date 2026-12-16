export const SIDECAR_VERSION = 1 as const
export const SIDECAR_SUFFIX = '.mermaid-layout.json'

export type LayoutMode = 'auto' | 'manual'
export type LayoutEngine = 'dagre' | 'elk'
export interface NodePosition {
  x: number
  y: number
  /** Custom width / height set by resizing (additive; absent = the renderer's natural size). */
  w?: number
  h?: number
}

export function isValidSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/** Copies a position, keeping only well-formed optional size fields. */
function copyPosition(pos: NodePosition): NodePosition {
  return {
    x: pos.x === 0 ? 0 : pos.x,
    y: pos.y === 0 ? 0 : pos.y,
    ...(isValidSize(pos.w) && isValidSize(pos.h) ? { w: pos.w, h: pos.h } : {})
  }
}

export interface OrphanPosition {
  x: number
  y: number
  removedAt: number
}

export interface BlockKey {
  index: number
  hash: string
}

export interface LayoutBlock {
  key: BlockKey
  mode: LayoutMode
  engine?: LayoutEngine
  nodes: Record<string, NodePosition>
  orphans: Record<string, OrphanPosition>
}

export interface LayoutSidecar {
  version: 1
  blocks: LayoutBlock[]
}

export interface BlockMatchQuery {
  index: number
  hash: string
  nodeIds: Iterable<string>
}

/** Match query with optional lazy `nodeIds` evaluation for multi-block assignment. */
export interface LazyBlockMatchQuery {
  index: number
  hash: string
  nodeIds: Iterable<string> | (() => Iterable<string>)
}

export interface SetPositionsOptions {
  mode?: LayoutMode
  engine?: LayoutEngine
  /** When true, replaces block.nodes completely instead of merging into existing positions. */
  replace?: boolean
}

export function sidecarPathFor(filePath: string): string {
  return `${filePath}${SIDECAR_SUFFIX}`
}

export function createEmptySidecar(): LayoutSidecar {
  return { version: SIDECAR_VERSION, blocks: [] }
}

export function createLayoutBlock(key: BlockKey, mode: LayoutMode = 'auto'): LayoutBlock {
  return {
    key: { index: normalizeIndex(key.index), hash: String(key.hash) },
    mode,
    nodes: {},
    orphans: {}
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeNumber(n: number): number {
  return n === 0 ? 0 : n
}

function normalizeIndex(index: number): number {
  return Number.isInteger(index) && index >= 0 ? normalizeNumber(index) : 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function setOwnProperty<T>(target: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true
  })
}

function cloneSortedRecord<T>(
  source: Record<string, T>,
  mapValue: (value: T) => T
): Record<string, T> {
  const out: Record<string, T> = {}
  const keys = Object.keys(source).sort()
  for (const key of keys) {
    const val = Object.getOwnPropertyDescriptor(source, key)?.value as T | undefined
    if (val !== undefined) {
      setOwnProperty(out, key, mapValue(val))
    }
  }
  return out
}

function parseNodeMap(raw: unknown): Record<string, NodePosition> | null {
  if (!isPlainObject(raw)) return null
  const out: Record<string, NodePosition> = {}
  for (const key of Object.keys(raw).sort()) {
    const entry = Object.getOwnPropertyDescriptor(raw, key)?.value
    if (!isPlainObject(entry)) continue
    if (!isFiniteNumber(entry.x) || !isFiniteNumber(entry.y)) continue
    setOwnProperty(
      out,
      key,
      copyPosition({
        x: entry.x,
        y: entry.y,
        w: entry.w as number | undefined,
        h: entry.h as number | undefined
      })
    )
  }
  return out
}

function parseOrphanMap(raw: unknown): Record<string, OrphanPosition> | null {
  if (raw === undefined) return {}
  if (!isPlainObject(raw)) return null
  const out: Record<string, OrphanPosition> = {}
  for (const key of Object.keys(raw).sort()) {
    const entry = Object.getOwnPropertyDescriptor(raw, key)?.value
    if (!isPlainObject(entry)) continue
    if (!isFiniteNumber(entry.x) || !isFiniteNumber(entry.y) || !isFiniteNumber(entry.removedAt)) {
      continue
    }
    setOwnProperty(out, key, {
      x: normalizeNumber(entry.x),
      y: normalizeNumber(entry.y),
      removedAt: normalizeNumber(entry.removedAt)
    })
  }
  return out
}

function parseBlock(raw: unknown): LayoutBlock | null {
  if (!isPlainObject(raw)) return null
  if (!isPlainObject(raw.key)) return null
  const index = raw.key.index
  const hash = raw.key.hash
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) return null
  if (typeof hash !== 'string') return null
  if (raw.mode !== 'auto' && raw.mode !== 'manual') return null

  const nodes = parseNodeMap(raw.nodes)
  if (!nodes) return null

  const orphans = parseOrphanMap(raw.orphans)
  if (!orphans) return null

  const engine = raw.engine === 'dagre' || raw.engine === 'elk' ? raw.engine : undefined

  return {
    key: { index: normalizeNumber(index), hash },
    mode: raw.mode,
    ...(engine ? { engine } : {}),
    nodes,
    orphans
  }
}

/**
 * Tolerant parser for `<file>.mermaid-layout.json`.
 * Returns `null` when JSON or top-level/block structure is invalid or unsupported.
 * Corrupt individual node/orphan entries are ignored rather than failing the whole file.
 */
export function parseSidecar(raw: string | unknown): LayoutSidecar | null {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return null
    }
  }

  if (!isPlainObject(value)) return null
  if (value.version !== SIDECAR_VERSION) return null
  if (!Array.isArray(value.blocks)) return null

  const blocks: LayoutBlock[] = []
  for (const rawBlock of value.blocks) {
    const parsed = parseBlock(rawBlock)
    if (!parsed) return null
    blocks.push(parsed)
  }

  return {
    version: SIDECAR_VERSION,
    blocks
  }
}

export const parse = parseSidecar

function normalizeBlockForSerialize(block: LayoutBlock): LayoutBlock {
  const key: BlockKey = {
    index: normalizeIndex(block.key.index),
    hash: String(block.key.hash)
  }
  const nodes = cloneSortedRecord(block.nodes, copyPosition)
  const orphans = cloneSortedRecord(block.orphans, (pos) => ({
    x: normalizeNumber(pos.x),
    y: normalizeNumber(pos.y),
    removedAt: normalizeNumber(pos.removedAt)
  }))
  return {
    key,
    mode: block.mode,
    ...(block.engine ? { engine: block.engine } : {}),
    nodes,
    orphans
  }
}

/**
 * Serializes a v1 sidecar with stable key ordering at every object level.
 */
export function serializeSidecar(sidecar: LayoutSidecar): string {
  const normalized: LayoutSidecar = {
    version: SIDECAR_VERSION,
    blocks: sidecar.blocks.map(normalizeBlockForSerialize)
  }
  return JSON.stringify(normalized, null, 2) + '\n'
}

export const serialize = serializeSidecar

function computeNodeOverlap(storedIds: string[], querySet: Set<string>): number {
  if (storedIds.length === 0 || querySet.size === 0) return 0
  let intersection = 0
  for (const id of storedIds) {
    if (querySet.has(id)) intersection++
  }
  return intersection / Math.max(storedIds.length, querySet.size)
}

/**
 * Matches a diagram block against a sidecar:
 * 1. Exact `key.hash` match (preferring `key.index` on hash tie)
 * 2. Else `key.index` match if node-id overlap >= 50%
 * 3. Else highest node-id overlap >= 50% across all blocks
 * 4. Else `null`
 */
export function matchBlock(sidecar: LayoutSidecar, query: BlockMatchQuery): LayoutBlock | null {
  if (sidecar.blocks.length === 0) return null

  // 1. Exact hash match (prefer matching index if duplicate hashes exist)
  const hashMatches = sidecar.blocks.filter((b) => b.key.hash === query.hash)
  if (hashMatches.length > 0) {
    return hashMatches.find((b) => b.key.index === query.index) ?? hashMatches[0]
  }

  const queryIds = query.nodeIds instanceof Set ? query.nodeIds : new Set(query.nodeIds)

  // 2. Index match with >= 50% node-id overlap
  const byIndex = sidecar.blocks.find((b) => b.key.index === query.index)
  if (byIndex) {
    const overlap = computeNodeOverlap(Object.keys(byIndex.nodes), queryIds)
    if (overlap >= 0.5) return byIndex
  }

  // 3. Best overlap >= 50% across any block
  let bestBlock: LayoutBlock | null = null
  let bestOverlap = 0
  for (const block of sidecar.blocks) {
    const overlap = computeNodeOverlap(Object.keys(block.nodes), queryIds)
    if (overlap < 0.5) continue
    if (
      overlap > bestOverlap ||
      (overlap === bestOverlap &&
        bestBlock !== null &&
        (Math.abs(block.key.index - query.index) < Math.abs(bestBlock.key.index - query.index) ||
          (Math.abs(block.key.index - query.index) ===
            Math.abs(bestBlock.key.index - query.index) &&
            block.key.index < bestBlock.key.index)))
    ) {
      bestOverlap = overlap
      bestBlock = block
    }
  }

  return bestBlock
}

/**
 * Matches all diagram blocks in a document against a sidecar via 4-pass 1-to-1 assignment:
 * 1. Exact `key.index` and `key.hash`
 * 2. Exact `key.hash` across remaining blocks (closest index distance first)
 * 3. Exact `key.index` with node-id overlap >= 50% across remaining blocks
 * 4. Highest node-id overlap >= 50% across remaining blocks (closest index distance on ties)
 */
export function matchBlocks(
  sidecar: LayoutSidecar,
  queries: readonly LazyBlockMatchQuery[]
): Array<LayoutBlock | null> {
  const results: Array<LayoutBlock | null> = queries.map(() => null)
  if (sidecar.blocks.length === 0 || queries.length === 0) return results

  const usedQueries = new Array<boolean>(queries.length).fill(false)
  const usedSidecars = new Array<boolean>(sidecar.blocks.length).fill(false)
  const nodeSetCache = new Array<Set<string> | undefined>(queries.length)

  const assign = (qi: number, si: number): void => {
    results[qi] = sidecar.blocks[si]
    usedQueries[qi] = true
    usedSidecars[si] = true
  }

  interface MatchPair {
    qi: number
    si: number
    dist: number
    sbIndex: number
    qIndex: number
  }

  const compareByDistance = (a: MatchPair, b: MatchPair): number =>
    a.dist - b.dist || a.sbIndex - b.sbIndex || a.qIndex - b.qIndex

  const assignSorted = <T extends MatchPair>(pairs: T[], compare: (a: T, b: T) => number): void => {
    pairs.sort(compare)
    for (const p of pairs) {
      if (usedQueries[p.qi] || usedSidecars[p.si]) continue
      assign(p.qi, p.si)
    }
  }

  const getNodeSet = (qi: number): Set<string> => {
    let cached = nodeSetCache[qi]
    if (!cached) {
      const raw = queries[qi].nodeIds
      const ids = typeof raw === 'function' ? raw() : raw
      cached = ids instanceof Set ? ids : new Set(ids)
      nodeSetCache[qi] = cached
    }
    return cached
  }

  // Pass 1: exact (index, hash)
  for (let qi = 0; qi < queries.length; qi++) {
    const q = queries[qi]
    for (let si = 0; si < sidecar.blocks.length; si++) {
      if (usedSidecars[si]) continue
      const sb = sidecar.blocks[si]
      if (sb.key.index === q.index && sb.key.hash === q.hash) {
        assign(qi, si)
        break
      }
    }
  }

  // Pass 2: exact hash across remaining (qi, si), closest index distance first
  const hashPairs: MatchPair[] = []
  for (let qi = 0; qi < queries.length; qi++) {
    if (usedQueries[qi]) continue
    const q = queries[qi]
    for (let si = 0; si < sidecar.blocks.length; si++) {
      if (usedSidecars[si]) continue
      const sb = sidecar.blocks[si]
      if (sb.key.hash === q.hash) {
        hashPairs.push({
          qi,
          si,
          dist: Math.abs(sb.key.index - q.index),
          sbIndex: sb.key.index,
          qIndex: q.index
        })
      }
    }
  }
  assignSorted(hashPairs, compareByDistance)

  // Pass 3: exact index with >= 50% node-id overlap across remaining (qi, si)
  for (let qi = 0; qi < queries.length; qi++) {
    if (usedQueries[qi]) continue
    const q = queries[qi]
    for (let si = 0; si < sidecar.blocks.length; si++) {
      if (usedSidecars[si]) continue
      const sb = sidecar.blocks[si]
      if (sb.key.index !== q.index) continue
      const storedIds = Object.keys(sb.nodes)
      if (storedIds.length === 0) continue
      if (computeNodeOverlap(storedIds, getNodeSet(qi)) >= 0.5) {
        assign(qi, si)
        break
      }
    }
  }

  // Pass 4: remaining (qi, si) with >= 50% node-id overlap, best overlap then closest index
  const overlapPairs: Array<MatchPair & { overlap: number }> = []
  for (let qi = 0; qi < queries.length; qi++) {
    if (usedQueries[qi]) continue
    const q = queries[qi]
    for (let si = 0; si < sidecar.blocks.length; si++) {
      if (usedSidecars[si]) continue
      const sb = sidecar.blocks[si]
      const storedIds = Object.keys(sb.nodes)
      if (storedIds.length === 0) continue
      const overlap = computeNodeOverlap(storedIds, getNodeSet(qi))
      if (overlap >= 0.5) {
        overlapPairs.push({
          qi,
          si,
          overlap,
          dist: Math.abs(sb.key.index - q.index),
          sbIndex: sb.key.index,
          qIndex: q.index
        })
      }
    }
  }
  assignSorted(overlapPairs, (a, b) => b.overlap - a.overlap || compareByDistance(a, b))

  return results
}

function updateBlockByIndex(
  sidecar: LayoutSidecar,
  blockIndex: number,
  updater: (block: LayoutBlock) => LayoutBlock
): LayoutSidecar {
  let changed = false
  const blocks = sidecar.blocks.map((block) => {
    if (block.key.index !== blockIndex) return block
    const next = updater(block)
    if (next !== block) changed = true
    return next
  })
  return changed ? { ...sidecar, blocks } : sidecar
}

export function renameNode(
  sidecar: LayoutSidecar,
  blockIndex: number,
  oldId: string,
  newId: string
): LayoutSidecar {
  if (oldId === newId) return sidecar
  return updateBlockByIndex(sidecar, blockIndex, (block) => {
    const hasNode = Object.prototype.hasOwnProperty.call(block.nodes, oldId)
    const hasOrphan = Object.prototype.hasOwnProperty.call(block.orphans, oldId)
    if (!hasNode && !hasOrphan) return block

    const nodes = cloneSortedRecord(block.nodes, (p) => ({ ...p }))
    const orphans = cloneSortedRecord(block.orphans, (p) => ({ ...p }))

    if (hasNode) {
      const pos = Object.getOwnPropertyDescriptor(nodes, oldId)?.value as NodePosition
      delete nodes[oldId]
      setOwnProperty(nodes, newId, copyPosition(pos))
      delete orphans[newId]
    }
    if (hasOrphan) {
      const pos = Object.getOwnPropertyDescriptor(orphans, oldId)?.value as OrphanPosition
      delete orphans[oldId]
      if (!hasNode) {
        setOwnProperty(orphans, newId, {
          x: pos.x,
          y: pos.y,
          removedAt: pos.removedAt
        })
      }
    }

    return {
      ...block,
      nodes: cloneSortedRecord(nodes, (p) => p),
      orphans: cloneSortedRecord(orphans, (p) => p)
    }
  })
}

export function removeNodes(
  sidecar: LayoutSidecar,
  blockIndex: number,
  nodeIds: readonly string[],
  removedAt: number = Date.now()
): LayoutSidecar {
  if (nodeIds.length === 0) return sidecar
  const ts = normalizeNumber(removedAt)
  return updateBlockByIndex(sidecar, blockIndex, (block) => {
    const nodes = cloneSortedRecord(block.nodes, (p) => ({ ...p }))
    const orphans = cloneSortedRecord(block.orphans, (p) => ({ ...p }))
    let changed = false

    for (const id of nodeIds) {
      if (!Object.prototype.hasOwnProperty.call(nodes, id)) continue
      const pos = Object.getOwnPropertyDescriptor(nodes, id)?.value as NodePosition
      delete nodes[id]
      setOwnProperty(orphans, id, { x: pos.x, y: pos.y, removedAt: ts })
      changed = true
    }

    if (!changed) return block
    return {
      ...block,
      nodes: cloneSortedRecord(nodes, (p) => p),
      orphans: cloneSortedRecord(orphans, (p) => p)
    }
  })
}

export function restoreNode(
  sidecar: LayoutSidecar,
  blockIndex: number,
  nodeId: string
): LayoutSidecar {
  return updateBlockByIndex(sidecar, blockIndex, (block) => {
    if (!Object.prototype.hasOwnProperty.call(block.orphans, nodeId)) return block
    const orphan = Object.getOwnPropertyDescriptor(block.orphans, nodeId)?.value as OrphanPosition
    const nodes = cloneSortedRecord(block.nodes, (p) => ({ ...p }))
    const orphans = cloneSortedRecord(block.orphans, (p) => ({ ...p }))

    delete orphans[nodeId]
    setOwnProperty(nodes, nodeId, { x: orphan.x, y: orphan.y })

    return {
      ...block,
      nodes: cloneSortedRecord(nodes, (p) => p),
      orphans: cloneSortedRecord(orphans, (p) => p)
    }
  })
}

export function pruneOrphans(
  sidecar: LayoutSidecar,
  olderThanMs: number,
  now: number = Date.now(),
  blockIndex?: number
): LayoutSidecar {
  let changed = false
  const blocks = sidecar.blocks.map((block) => {
    if (blockIndex !== undefined && block.key.index !== blockIndex) return block
    const nextOrphans: Record<string, OrphanPosition> = {}
    let blockChanged = false

    for (const key of Object.keys(block.orphans).sort()) {
      const orphan = Object.getOwnPropertyDescriptor(block.orphans, key)?.value as OrphanPosition
      if (now - orphan.removedAt > olderThanMs) {
        blockChanged = true
      } else {
        setOwnProperty(nextOrphans, key, { ...orphan })
      }
    }

    if (!blockChanged) return block
    changed = true
    return {
      ...block,
      orphans: nextOrphans
    }
  })

  return changed ? { ...sidecar, blocks } : sidecar
}

export function setPositions(
  sidecar: LayoutSidecar,
  key: BlockKey,
  positions: Record<string, NodePosition>,
  options: SetPositionsOptions = {}
): LayoutSidecar {
  const index = normalizeIndex(key.index)
  const existingIdx = sidecar.blocks.findIndex((b) => b.key.index === index)

  const sanitizedIncoming: Record<string, NodePosition> = {}
  for (const id of Object.keys(positions).sort()) {
    const pos = Object.getOwnPropertyDescriptor(positions, id)?.value as NodePosition | undefined
    if (!pos || !isFiniteNumber(pos.x) || !isFiniteNumber(pos.y)) continue
    setOwnProperty(sanitizedIncoming, id, copyPosition(pos))
  }

  if (existingIdx === -1) {
    const newBlock: LayoutBlock = {
      key: { index, hash: String(key.hash) },
      mode: options.mode ?? 'manual',
      ...(options.engine ? { engine: options.engine } : {}),
      nodes: sanitizedIncoming,
      orphans: {}
    }
    return {
      ...sidecar,
      blocks: [...sidecar.blocks, newBlock]
    }
  }

  const prev = sidecar.blocks[existingIdx]
  const nextNodes = options.replace
    ? sanitizedIncoming
    : cloneSortedRecord(prev.nodes, (p) => ({ ...p }))

  if (!options.replace) {
    for (const id of Object.keys(sanitizedIncoming)) {
      const pos = Object.getOwnPropertyDescriptor(sanitizedIncoming, id)?.value as NodePosition
      setOwnProperty(nextNodes, id, pos)
    }
  }

  const nextOrphans = cloneSortedRecord(prev.orphans, (p) => ({ ...p }))
  for (const id of Object.keys(nextNodes)) {
    delete nextOrphans[id]
  }

  const engine = options.engine ?? prev.engine
  const updatedBlock: LayoutBlock = {
    key: { index, hash: String(key.hash) },
    mode: options.mode ?? prev.mode,
    ...(engine ? { engine } : {}),
    nodes: cloneSortedRecord(nextNodes, (p) => p),
    orphans: cloneSortedRecord(nextOrphans, (p) => p)
  }

  const blocks = [...sidecar.blocks]
  blocks[existingIdx] = updatedBlock
  return {
    ...sidecar,
    blocks
  }
}

export function setBlockMode(
  sidecar: LayoutSidecar,
  blockIndex: number,
  mode: LayoutMode
): LayoutSidecar {
  return updateBlockByIndex(sidecar, blockIndex, (block) =>
    block.mode === mode ? block : { ...block, mode }
  )
}

export function setBlockEngine(
  sidecar: LayoutSidecar,
  blockIndex: number,
  key: BlockKey,
  engine: LayoutEngine
): LayoutSidecar {
  const index = normalizeIndex(blockIndex)
  const existing = sidecar.blocks.find((b) => b.key.index === index)
  if (!existing) {
    return {
      ...sidecar,
      blocks: [
        ...sidecar.blocks,
        {
          key: { index, hash: String(key.hash) },
          mode: 'auto',
          engine,
          nodes: {},
          orphans: {}
        }
      ]
    }
  }
  return updateBlockByIndex(sidecar, index, (block) =>
    block.engine === engine ? block : { ...block, engine }
  )
}
