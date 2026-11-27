/**
 * Verification gate for the state-diagram editor: compares the lossless model (and the effect of
 * every op) against Mermaid's own parser/db. Needs a DOM (browser renderer or jsdom in tests).
 */
import mermaid from 'mermaid'
import { normalizeLabel, parseStateDiagram, type StateModel } from './model'

export interface SnapState {
  label: string
  type: 'default' | 'choice' | 'fork' | 'join'
  composite: boolean
  /** Enclosing composite id (null = root). */
  parent: string | null
}

export interface SnapTransition {
  src: string
  dst: string
  label: string
}

export interface SnapNote {
  target: string
  text: string
}

export interface StateSnapshot {
  direction: string
  states: Record<string, SnapState>
  /** Document order. `[*]` start/end are `[*]start` / `[*]end`. */
  transitions: SnapTransition[]
  notes: SnapNote[]
}

interface DbNode {
  id: string
  label?: string
  shape?: string
  parentId?: string
  isGroup?: boolean
  domId?: string
}
interface DbEdge {
  id: string
  start: string
  end: string
  label?: string
}
interface StateDbLike {
  getData(): { nodes: DbNode[]; edges: DbEdge[] }
  getDirection(): string
}

let initialized = false
function ensureMermaid(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('State gate requires a DOM environment')
  }
  if (!initialized) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
    initialized = true
  }
}

/**
 * The renderer has already initialized Mermaid (through the render queue): parse-only gate calls
 * must not call `initialize` again, it would reset the global config under a queued render.
 */
export function assumeMermaidInitialized(): void {
  initialized = true
}

export interface DbData {
  nodes: DbNode[]
  edges: DbEdge[]
  direction: string
}

/** Parses `text` with Mermaid and returns its flattened render data. Throws on a syntax error. */
export async function loadDb(text: string): Promise<DbData> {
  ensureMermaid()
  const diag = await mermaid.mermaidAPI.getDiagramFromText(text)
  const db = diag.db as unknown as StateDbLike
  const data = db.getData()
  return { nodes: data.nodes, edges: data.edges, direction: db.getDirection() }
}

const NOTE_NODE = /^(.+)----note-\d+$/

export function isNoteEdge(e: DbEdge): boolean {
  return !/^edge\d+$/.test(e.id)
}

export function snapshotFromDbData(data: DbData): StateSnapshot {
  const byId = new Map(data.nodes.map((n) => [n.id, n]))
  const dividerParent = (n: DbNode): string | null => {
    let p = n.parentId ? byId.get(n.parentId) : undefined
    while (p && p.shape === 'divider') p = p.parentId ? byId.get(p.parentId) : undefined
    return p ? p.id : null
  }
  const states: Record<string, SnapState> = {}
  const notes: SnapNote[] = []
  for (const n of data.nodes) {
    const shape = n.shape ?? ''
    if (shape === 'stateStart' || shape === 'stateEnd' || shape === 'divider') continue
    if (shape === 'noteGroup') continue
    if (shape === 'note') {
      const m = NOTE_NODE.exec(n.id)
      notes.push({ target: m ? m[1] : n.id, text: normalizeLabel(n.label ?? '') })
      continue
    }
    const composite = shape === 'roundedWithTitle' || Boolean(n.isGroup)
    states[n.id] = {
      label: normalizeLabel(n.label ?? n.id),
      type:
        shape === 'choice'
          ? 'choice'
          : shape === 'fork'
            ? 'fork'
            : shape === 'join'
              ? 'join'
              : 'default',
      composite,
      parent: dividerParent(n)
    }
  }
  const markerKind = (id: string): '[*]start' | '[*]end' | null => {
    const shape = byId.get(id)?.shape
    return shape === 'stateStart' ? '[*]start' : shape === 'stateEnd' ? '[*]end' : null
  }
  const transitions: SnapTransition[] = []
  for (const e of data.edges) {
    if (isNoteEdge(e)) continue
    transitions.push({
      src: markerKind(e.start) ?? e.start,
      dst: markerKind(e.end) ?? e.end,
      label: normalizeLabel(e.label ?? '')
    })
  }
  return { direction: data.direction || 'TB', states, transitions, notes }
}

export async function snapshotFromText(text: string): Promise<StateSnapshot> {
  return snapshotFromDbData(await loadDb(text))
}

function parentKeyToId(model: StateModel, scope: string): string | null {
  return scope === '' ? null : (model.scopes.get(scope)?.id ?? null)
}

/** What the lossless model says Mermaid should report. */
export function snapshotFromModel(model: StateModel): StateSnapshot {
  const states: Record<string, SnapState> = {}
  for (const info of model.states.values()) {
    states[info.id] = {
      label: normalizeLabel(info.label),
      type: info.type,
      composite: info.openStmt !== undefined,
      parent: parentKeyToId(model, info.parentScope)
    }
  }
  const mk = (e: { kind: string; id?: string }, role: 'start' | 'end'): string =>
    e.kind === 'state' ? e.id! : `[*]${role}`
  return {
    direction: model.direction === 'TD' ? 'TB' : (model.direction ?? 'TB'),
    states,
    transitions: model.transitions.map((t) => ({
      src: mk(t.src, 'start'),
      dst: mk(t.dst, 'end'),
      label: normalizeLabel(t.label)
    })),
    notes: model.notes.map((n) => ({ target: n.target, text: normalizeLabel(n.text) }))
  }
}

function normDirection(d: string): string {
  return d === 'TD' ? 'TB' : d
}

export function diffSnapshots(
  expected: StateSnapshot,
  actual: StateSnapshot,
  options: { orderedTransitions?: boolean } = {}
): string[] {
  const diffs: string[] = []
  if (normDirection(expected.direction) !== normDirection(actual.direction)) {
    diffs.push(`direction ${expected.direction} != ${actual.direction}`)
  }
  const ids = new Set([...Object.keys(expected.states), ...Object.keys(actual.states)])
  for (const id of ids) {
    const e = expected.states[id]
    const a = actual.states[id]
    if (!e) diffs.push(`unexpected state "${id}"`)
    else if (!a) diffs.push(`missing state "${id}"`)
    else {
      if (e.label !== a.label) diffs.push(`label of "${id}": "${e.label}" != "${a.label}"`)
      if (e.type !== a.type) diffs.push(`type of "${id}": ${e.type} != ${a.type}`)
      if (e.composite !== a.composite) diffs.push(`composite flag of "${id}"`)
      if (e.parent !== a.parent) diffs.push(`parent of "${id}": ${e.parent} != ${a.parent}`)
    }
  }
  const tkey = (t: SnapTransition): string => `${t.src}>${t.dst}|${t.label}`
  const et = expected.transitions.map(tkey)
  const at = actual.transitions.map(tkey)
  if (options.orderedTransitions) {
    if (et.length !== at.length || et.some((k, i) => k !== at[i])) {
      diffs.push(`transitions differ: [${et.join(', ')}] != [${at.join(', ')}]`)
    }
  } else {
    const a = [...at].sort()
    const e = [...et].sort()
    if (e.length !== a.length || e.some((k, i) => k !== a[i])) {
      diffs.push(`transitions differ: [${e.join(', ')}] != [${a.join(', ')}]`)
    }
  }
  const nkey = (n: SnapNote): string => `${n.target}|${n.text}`
  const en = expected.notes.map(nkey).sort()
  const an = actual.notes.map(nkey).sort()
  if (en.length !== an.length || en.some((k, i) => k !== an[i])) {
    diffs.push(`notes differ: [${en.join(', ')}] != [${an.join(', ')}]`)
  }
  return diffs
}

export interface CompareResult {
  ok: boolean
  diffs: string[]
}

/** The model must describe exactly what Mermaid parsed (document-ordered transitions). */
export async function compareModel(model: StateModel, text?: string): Promise<CompareResult> {
  if (model.error) return { ok: false, diffs: [model.error] }
  try {
    const actual = await snapshotFromText(text ?? model.text)
    const diffs = diffSnapshots(snapshotFromModel(model), actual, { orderedTransitions: true })
    return { ok: diffs.length === 0, diffs }
  } catch (err) {
    return { ok: false, diffs: [err instanceof Error ? err.message : String(err)] }
  }
}

/** Compares the model with an already loaded db (renderer: one parse per text). */
export function compareModelWithDb(model: StateModel, data: DbData): CompareResult {
  if (model.error) return { ok: false, diffs: [model.error] }
  const diffs = diffSnapshots(snapshotFromModel(model), snapshotFromDbData(data), {
    orderedTransitions: true
  })
  return { ok: diffs.length === 0, diffs }
}

/** Describes how an op changes the Mermaid snapshot. */
export type SnapshotEdit = (before: StateSnapshot) => StateSnapshot

export function cloneSnapshot(s: StateSnapshot): StateSnapshot {
  return {
    direction: s.direction,
    states: Object.fromEntries(Object.entries(s.states).map(([k, v]) => [k, { ...v }])),
    transitions: s.transitions.map((t) => ({ ...t })),
    notes: s.notes.map((n) => ({ ...n }))
  }
}

export interface VerifyResult {
  ok: boolean
  diffs: string[]
}

/**
 * Verifies an op: `after` must parse, its snapshot must equal `expect(snapshot(before))`, and the
 * lossless model of `after` must still match Mermaid (so the canvas stays editable).
 */
export async function verifyStateOp(
  before: string,
  after: string,
  expect: SnapshotEdit | undefined
): Promise<VerifyResult> {
  let afterSnap: StateSnapshot
  try {
    afterSnap = await snapshotFromText(after)
  } catch (err) {
    const msg = err instanceof Error ? err.message.split('\n')[0] : String(err)
    return { ok: false, diffs: [`Result is not valid Mermaid: ${msg}`] }
  }
  {
    let beforeSnap: StateSnapshot
    try {
      beforeSnap = await snapshotFromText(before)
    } catch (err) {
      return { ok: false, diffs: [err instanceof Error ? err.message : String(err)] }
    }
    const diffs = diffSnapshots((expect ?? ((s) => s))(cloneSnapshot(beforeSnap)), afterSnap)
    if (diffs.length > 0) return { ok: false, diffs }
  }
  const modelAfter = parseStateDiagram(after)
  const diffs = diffSnapshots(snapshotFromModel(modelAfter), afterSnap, {
    orderedTransitions: true
  })
  if (modelAfter.error) diffs.unshift(modelAfter.error)
  return { ok: diffs.length === 0, diffs }
}
