/**
 * Pure state-diagram ops: `(model, args) => { patches, selection?, expect? }`. Patches are byte-offset
 * edits of the original text (lossless); `expect` says how Mermaid's own view of the diagram must
 * change, which `verifyStateOp` checks before anything is dispatched.
 */
import {
  appendAnchor,
  commonScope,
  fail,
  indentUnit,
  isRealMention,
  PatchBuilder,
  scopeId,
  stmtLines,
  uniqueId,
  type StateOpResult
} from './edit'
import {
  normalizeLabel,
  plainToLabel,
  type StateDirection,
  type StateModel,
  type StateType
} from './model'
import type { SnapshotEdit, StateSnapshot } from './gate'

export type { StateOpResult } from './edit'

type Placement = { scope: string; section: number }

function placement(m: StateModel, id: string): Placement {
  const info = m.states.get(id)!
  return { scope: info.parentScope, section: info.parentSection }
}

function quote(label: string): string {
  return label.replace(/"/g, "'")
}

function appendLines(pb: PatchBuilder, p: Placement, lines: string[]): void {
  const a = appendAnchor(pb.m, p.scope, p.section)
  pb.insertAfter(a.after, lines, a.indent)
}

const done = (
  pb: PatchBuilder,
  extra: Partial<Extract<StateOpResult, { ok: true }>> = {}
): StateOpResult => ({
  ok: true,
  patches: pb.patches(),
  ...extra
})

// ---------------------------------------------------------------- rename / label

export function renameState(m: StateModel, args: { id: string; label: string }): StateOpResult {
  const info = m.states.get(args.id)
  if (!info) return fail(`Unknown state "${args.id}"`)
  const label = plainToLabel(args.label)
  const pb = new PatchBuilder(m)
  const first = info.descStmts[0] !== undefined ? m.stmts[info.descStmts[0]] : undefined
  for (const index of info.descStmts.slice(1)) pb.deleteStmt(index)

  if (label === '') {
    if (!first) return fail('Nothing to clear')
    // A bare `state X` line swallows the next line in Mermaid's lexer: keep braces/types, else use a plain mention.
    if (first.quoted && (first.opens || first.type))
      pb.replace(first.textFrom! - 1, first.idFrom!, '')
    else if (first.quoted) pb.replace(first.from, first.to, info.id)
    else if (info.mentions.every((index) => info.descStmts.includes(index)))
      pb.replace(first.from, first.to, info.id)
    else pb.deleteStmt(first.index)
    return done(pb, {
      expect: (s) => {
        s.states[info.id].label = normalizeLabel(info.id)
        return s
      }
    })
  }

  if (first) {
    pb.replace(first.textFrom!, first.textTo!, first.quoted ? quote(label) : label)
  } else if (info.openStmt !== undefined) {
    const open = m.stmts[info.openStmt]
    pb.replace(open.idFrom!, open.idFrom!, `"${quote(label)}" as `)
  } else {
    const anchor = m.stmts[info.anchorStmt]
    pb.insertAfter(anchor.index, [`${info.id} : ${label}`], anchor.indent)
  }
  return done(pb, {
    expect: (s) => {
      s.states[info.id].label = normalizeLabel(label)
      return s
    }
  })
}

// ---------------------------------------------------------------- add / connect

function transitionLine(src: string, dst: string, label?: string): string {
  const l = label ? plainToLabel(label) : ''
  return l ? `${src} --> ${dst} : ${l}` : `${src} --> ${dst}`
}

export function addState(m: StateModel, args: { after: string; label?: string }): StateOpResult {
  const from = m.states.get(args.after)
  if (!from) return fail(`Unknown state "${args.after}"`)
  const id = uniqueId(m, 'State')
  const p = placement(m, from.id)
  const pb = new PatchBuilder(m)
  appendLines(pb, p, [transitionLine(from.id, id)])
  const parent = scopeId(m, p.scope)
  return done(pb, {
    selection: { states: [id] },
    expect: (s) => {
      s.states[id] = { label: id, type: 'default', composite: false, parent }
      s.transitions.push({ src: from.id, dst: id, label: '' })
      return s
    }
  })
}

export function addStandaloneState(
  m: StateModel,
  args: { type?: StateType; label?: string; withStart?: boolean } = {}
): StateOpResult {
  const type: StateType = args.type ?? 'default'
  const label = args.label ? plainToLabel(args.label) : ''
  const p: Placement = { scope: '', section: 0 }
  const pb = new PatchBuilder(m)

  if (args.withStart) {
    const id = uniqueId(m, 'State')
    const lines = label ? [`[*] --> ${id}`, `${id} : ${label}`] : [`[*] --> ${id}`]
    appendLines(pb, p, lines)
    return done(pb, {
      selection: { states: [id] },
      expect: (s) => {
        s.states[id] = {
          label: normalizeLabel(label || id),
          type: 'default',
          composite: false,
          parent: null
        }
        s.transitions.push({ src: '[*]start', dst: id, label: '' })
        return s
      }
    })
  }

  if (type === 'choice' || type === 'fork' || type === 'join') {
    const base = type === 'choice' ? 'Choice' : type === 'fork' ? 'Fork' : 'Join'
    const id = uniqueId(m, base)
    appendLines(pb, p, [`state ${id} <<${type}>>`])
    return done(pb, {
      selection: { states: [id] },
      expect: (s) => {
        s.states[id] = { label: id, type, composite: false, parent: null }
        return s
      }
    })
  }

  const id = uniqueId(m, 'State')
  const line = label ? `state "${quote(label)}" as ${id}` : id
  appendLines(pb, p, [line])
  return done(pb, {
    selection: { states: [id] },
    expect: (s) => {
      s.states[id] = {
        label: normalizeLabel(label || id),
        type: 'default',
        composite: false,
        parent: null
      }
      return s
    }
  })
}

export function addComposite(m: StateModel, args: { title?: string } = {}): StateOpResult {
  const gid = uniqueId(m, 'Group')
  const childId = uniqueId(m, 'State')
  const title = args.title ? plainToLabel(args.title) : ''
  const open = title ? `state "${quote(title)}" as ${gid} {` : `state ${gid} {`
  const pb = new PatchBuilder(m)
  const a = appendAnchor(m, '', 0)
  const unit = indentUnit(m)
  pb.insertAfter(a.after, [open, unit + childId, '}'], a.indent)
  return done(pb, {
    selection: { states: [gid] },
    expect: (s) => {
      s.states[gid] = {
        label: normalizeLabel(title || gid),
        type: 'default',
        composite: true,
        parent: null
      }
      s.states[childId] = { label: childId, type: 'default', composite: false, parent: gid }
      return s
    }
  })
}

export function connect(
  m: StateModel,
  args: { from: string; to: string; label?: string }
): StateOpResult {
  const a = m.states.get(args.from)
  const b = m.states.get(args.to)
  if (!a || !b) return fail('Unknown state')
  const where = commonScope(m, placement(m, a.id), placement(m, b.id))
  const pb = new PatchBuilder(m)
  appendLines(pb, where, [transitionLine(a.id, b.id, args.label)])
  const label = args.label ? normalizeLabel(plainToLabel(args.label)) : ''
  return done(pb, {
    expect: (s) => {
      s.transitions.push({ src: a.id, dst: b.id, label })
      return s
    }
  })
}

export function addStart(m: StateModel, args: { id: string }): StateOpResult {
  const info = m.states.get(args.id)
  if (!info) return fail(`Unknown state "${args.id}"`)
  const pb = new PatchBuilder(m)
  appendLines(pb, placement(m, info.id), [`[*] --> ${info.id}`])
  return done(pb, {
    expect: (s) => {
      s.transitions.push({ src: '[*]start', dst: info.id, label: '' })
      return s
    }
  })
}

export function addEnd(m: StateModel, args: { id: string }): StateOpResult {
  const info = m.states.get(args.id)
  if (!info) return fail(`Unknown state "${args.id}"`)
  const pb = new PatchBuilder(m)
  appendLines(pb, placement(m, info.id), [`${info.id} --> [*]`])
  return done(pb, {
    expect: (s) => {
      s.transitions.push({ src: info.id, dst: '[*]end', label: '' })
      return s
    }
  })
}

// ---------------------------------------------------------------- transitions

export function setTransitionLabel(
  m: StateModel,
  args: { index: number; label: string | null }
): StateOpResult {
  const t = m.transitions[args.index]
  if (!t) return fail('Unknown transition')
  const s = m.stmts[t.stmt]
  const next = args.label === null ? '' : plainToLabel(args.label)
  const pb = new PatchBuilder(m)
  if (s.labelFrom !== undefined) {
    if (next === '') pb.replace(s.dst!.to, s.labelTo!, '')
    else pb.replace(s.labelFrom, s.labelTo!, next)
  } else if (next !== '') {
    // Mermaid keeps a `%%` after a label as label text: move a trailing comment onto its own line above.
    const lineEnd = m.lines[s.lineLast].end
    const tail = m.text.slice(s.to, lineEnd).trim()
    if (tail === '') {
      pb.replace(s.dst!.to, s.dst!.to, ` : ${next}`)
    } else {
      pb.replace(s.dst!.to, lineEnd, ` : ${next}`)
      pb.insertBefore(s.index, [tail], s.indent)
    }
  }
  return done(pb, {
    expect: (snap) => {
      snap.transitions[args.index].label = normalizeLabel(next)
      return snap
    }
  })
}

export function reverseTransition(m: StateModel, args: { index: number }): StateOpResult {
  const t = m.transitions[args.index]
  if (!t) return fail('Unknown transition')
  if (t.src.kind !== 'state' && t.dst.kind !== 'state')
    return fail('Cannot reverse a transition between markers')
  const a = m.text.slice(t.src.from, t.src.to)
  const b = m.text.slice(t.dst.from, t.dst.to)
  const pb = new PatchBuilder(m)
  pb.replace(t.src.from, t.src.to, b)
  pb.replace(t.dst.from, t.dst.to, a)
  const flip = (e: typeof t.src, role: 'start' | 'end'): string =>
    e.kind === 'state' ? e.id! : `[*]${role}`
  return done(pb, {
    expect: (snap) => {
      snap.transitions[args.index] = {
        src: flip(t.dst, 'start'),
        dst: flip(t.src, 'end'),
        label: snap.transitions[args.index].label
      }
      return snap
    }
  })
}

// ---------------------------------------------------------------- delete

function endpointText(m: StateModel, e: { from: number; to: number }): string {
  return m.text.slice(e.from, e.to)
}

/** Does `id` still have a mention that keeps it alive once the statements in `gone` are removed? */
function survives(
  m: StateModel,
  id: string,
  gone: ReadonlySet<number>,
  kept: ReadonlySet<string>
): boolean {
  if (kept.has(id)) return true
  const info = m.states.get(id)
  if (!info) return false
  return info.mentions.some(
    (i) => !gone.has(i) && (isRealMention(m.stmts[i]) || m.stmts[i].kind === 'note')
  )
}

interface DeletePlan {
  /** Statements removed wholesale. */
  gone: Set<number>
  /** Transition statements removed (subset of `gone`) outside deleted blocks, to be replaced by bare ids when needed. */
  loose: number[]
  removeIds: Set<string>
  /** States that must be kept alive by a bare mention. */
  keep: Map<string, string>
}

function applyDeletion(m: StateModel, plan: DeletePlan, pb: PatchBuilder): void {
  const kept = new Set<string>()
  for (const idx of plan.loose) {
    const s = m.stmts[idx]
    const keepTexts: string[] = []
    for (const e of [s.src!, s.dst!]) {
      if (e.kind === 'state' && plan.keep.has(e.id!) && !kept.has(e.id!)) {
        kept.add(e.id!)
        keepTexts.push(endpointText(m, e))
      }
    }
    if (keepTexts.length === 0) pb.deleteStmt(idx)
    else pb.replace(s.from, s.to, keepTexts.join(m.eol + s.indent))
  }
  for (const idx of plan.gone) {
    if (plan.loose.includes(idx)) continue
    pb.deleteStmt(idx)
  }
}

export function deleteTransitions(m: StateModel, args: { indexes: number[] }): StateOpResult {
  const idxs = [...new Set(args.indexes)].filter((i) => m.transitions[i])
  if (idxs.length === 0) return fail('Unknown transition')
  const gone = new Set(idxs.map((i) => m.transitions[i].stmt))
  const keep = new Map<string, string>()
  const kept = new Set<string>()
  for (const i of idxs) {
    const t = m.transitions[i]
    for (const e of [t.src, t.dst]) {
      if (e.kind === 'state' && !survives(m, e.id!, gone, kept)) {
        keep.set(e.id!, endpointText(m, e))
        kept.add(e.id!)
      }
    }
  }
  const pb = new PatchBuilder(m)
  applyDeletion(m, { gone, loose: [...gone], removeIds: new Set(), keep }, pb)
  const drop = new Set(idxs)
  return done(pb, {
    expect: (s) => {
      s.transitions = s.transitions.filter((_, i) => !drop.has(i))
      return s
    }
  })
}

export function deleteStates(m: StateModel, args: { ids: string[] }): StateOpResult {
  const ids = new Set(args.ids)
  for (const id of ids) if (!m.states.has(id)) return fail(`Unknown state "${id}"`)
  const gone = new Set<number>()
  const deletedScopes = new Set<string>()

  for (const id of ids) {
    const info = m.states.get(id)!
    if (info.openStmt === undefined) continue
    const open = m.stmts[info.openStmt]
    const sc = m.scopes.get(open.scopeKey!)!
    deletedScopes.add(sc.key)
    const closeIdx = sc.closeStmt ?? m.stmts.length - 1
    for (let i = open.index; i <= closeIdx; i++) gone.add(i)
  }
  for (const sc of m.scopes.values()) {
    if (sc.parent !== null && sc.openStmt !== null && gone.has(sc.openStmt))
      deletedScopes.add(sc.key)
  }

  const loose: number[] = []
  const refEdits: { idx: number; rest: string[] }[] = []
  for (const s of m.stmts) {
    if (gone.has(s.index)) continue
    switch (s.kind) {
      case 'transition': {
        const hit =
          (s.src!.kind === 'state' && ids.has(s.src!.id!)) ||
          (s.dst!.kind === 'state' && ids.has(s.dst!.id!))
        if (hit) {
          gone.add(s.index)
          loose.push(s.index)
        }
        break
      }
      case 'state':
      case 'desc':
      case 'mention':
      case 'note':
        if (ids.has(s.id!)) gone.add(s.index)
        break
      case 'ref': {
        const rest = (s.ids ?? []).filter((x) => !ids.has(x))
        if (rest.length === 0 && (s.ids ?? []).length > 0) gone.add(s.index)
        else if (rest.length !== (s.ids ?? []).length) refEdits.push({ idx: s.index, rest })
        break
      }
      default:
        break
    }
  }

  const keep = new Map<string, string>()
  const keptIds = new Set<string>()
  for (const idx of loose) {
    const s = m.stmts[idx]
    for (const e of [s.src!, s.dst!]) {
      if (e.kind !== 'state' || ids.has(e.id!)) continue
      if (!survives(m, e.id!, gone, keptIds)) {
        keep.set(e.id!, endpointText(m, e))
        keptIds.add(e.id!)
      }
    }
  }

  const pb = new PatchBuilder(m)
  applyDeletion(m, { gone, loose, removeIds: ids, keep }, pb)
  for (const r of refEdits) {
    const s = m.stmts[r.idx]
    pb.replace(s.idsFrom!, s.idsTo!, r.rest.join(','))
  }

  const goneTransitions = new Set(m.transitions.filter((t) => gone.has(t.stmt)).map((t) => t.index))
  const removed = new Set<string>(ids)
  const reparent = new Map<string, string | null>()
  for (const info of m.states.values()) {
    if (ids.has(info.id)) continue
    if (!deletedScopes.has(info.parentScope)) continue
    const remaining = info.mentions.filter(
      (i) => !gone.has(i) && (isRealMention(m.stmts[i]) || m.stmts[i].kind === 'note')
    )
    if (remaining.length === 0 && !keptIds.has(info.id)) removed.add(info.id)
    else {
      const inComp = remaining
        .map((i) => m.stmts[i].scope)
        .filter((sc) => sc !== '' && !deletedScopes.has(sc))
      reparent.set(info.id, inComp.length ? scopeId(m, inComp[inComp.length - 1]) : null)
    }
  }
  const goneNotes = new Set(
    m.notes.filter((n) => gone.has(n.stmt) || removed.has(n.target)).map((n) => n.index)
  )
  return done(pb, {
    expect: (s) => {
      for (const id of removed) delete s.states[id]
      for (const [id, parent] of reparent) if (s.states[id]) s.states[id].parent = parent
      s.transitions = s.transitions.filter((_, i) => !goneTransitions.has(i))
      s.notes = s.notes.filter((_, i) => !goneNotes.has(i))
      return s
    }
  })
}

// ---------------------------------------------------------------- type

export function setStateType(m: StateModel, args: { id: string; type: StateType }): StateOpResult {
  const info = m.states.get(args.id)
  if (!info) return fail(`Unknown state "${args.id}"`)
  if (info.openStmt !== undefined) return fail('A composite state cannot change type')
  if (info.type === args.type) return done(new PatchBuilder(m))
  if (args.type !== 'default' && info.descStmts.length > 0) {
    return fail('Mermaid ignores the type of a state that has a description: clear its label first')
  }
  const pb = new PatchBuilder(m)
  const token = `<<${args.type}>>`
  if (info.typeStmt !== undefined) {
    const s = m.stmts[info.typeStmt]
    if (args.type === 'default') {
      if (s.quoted) pb.replace(s.idTo!, s.typeTo!, '')
      else pb.replace(s.from, s.to, info.id)
    } else pb.replace(s.typeFrom!, s.typeTo!, token)
  } else {
    // A type declared after the first use is ignored by Mermaid: declare it before the first mention.
    const first = m.stmts[info.mentions[0]]
    pb.insertBefore(first.index, [`state ${info.id} ${token}`], first.indent)
  }
  return done(pb, {
    expect: (s) => {
      s.states[info.id].type = args.type
      return s
    }
  })
}

// ---------------------------------------------------------------- composites

export function groupIntoComposite(
  m: StateModel,
  args: { ids: string[]; title?: string }
): StateOpResult {
  const ids = [...new Set(args.ids)]
  if (ids.length === 0) return fail('Select at least one state')
  for (const id of ids) if (!m.states.has(id)) return fail(`Unknown state "${id}"`)
  let where = placement(m, ids[0])
  for (const id of ids.slice(1)) where = commonScope(m, where, placement(m, id))
  const gid =
    args.title && /^[^\s:{}]+$/.test(args.title) && !m.states.has(args.title)
      ? args.title
      : uniqueId(m, 'Group')
  const pb = new PatchBuilder(m)
  const a = appendAnchor(m, where.scope, where.section)
  const unit = indentUnit(m)
  pb.insertAfter(a.after, [`state ${gid} {`, ...ids.map((id) => unit + id), '}'], a.indent)
  const parent = scopeId(m, where.scope)
  return done(pb, {
    selection: { states: [gid] },
    expect: (s) => {
      s.states[gid] = { label: gid, type: 'default', composite: true, parent }
      for (const id of ids) s.states[id].parent = gid
      return s
    }
  })
}

function descendsFrom(m: StateModel, scope: string, ancestorScope: string): boolean {
  let k: string | null = scope
  while (k !== null) {
    if (k === ancestorScope) return true
    k = m.scopes.get(k)?.parent ?? null
  }
  return false
}

export function moveToComposite(
  m: StateModel,
  args: { ids: string[]; composite: string }
): StateOpResult {
  const comp = m.states.get(args.composite)
  if (!comp || comp.openStmt === undefined) return fail('Target is not a composite state')
  const compScope = m.stmts[comp.openStmt].scopeKey!
  const ids = [...new Set(args.ids)].filter((id) => id !== args.composite)
  for (const id of ids) {
    const info = m.states.get(id)
    if (!info) return fail(`Unknown state "${id}"`)
    if (
      info.openStmt !== undefined &&
      descendsFrom(m, compScope, m.stmts[info.openStmt].scopeKey!)
    ) {
      return fail('Cannot move a composite into itself')
    }
  }
  const todo = ids.filter((id) => m.states.get(id)!.parentScope !== compScope)
  if (todo.length === 0) return fail('Already inside that composite')
  const pb = new PatchBuilder(m)
  appendLines(pb, { scope: compScope, section: 0 }, todo)
  return done(pb, {
    expect: (s) => {
      for (const id of todo) s.states[id].parent = args.composite
      return s
    }
  })
}

export function moveOutOfComposite(m: StateModel, args: { ids: string[] }): StateOpResult {
  const ids = [...new Set(args.ids)]
  const pb = new PatchBuilder(m)
  const moved = new Map<string, string | null>()
  const relocate = new Map<string, string[]>() // key `${outerScope}|${section}` -> lines
  const touched = new Set<number>()
  const idSet = new Set(ids)
  const bareKeep = new Map<string, Set<string>>() // comp scope -> ids to keep inside

  for (const id of ids) {
    const info = m.states.get(id)
    if (!info) return fail(`Unknown state "${id}"`)
    if (info.openStmt !== undefined)
      return fail('Composite states can only be moved by editing the code')
    if (info.parentScope === '') return fail(`"${id}" is not inside a composite`)
    const sc = m.scopes.get(info.parentScope)!
    const open = m.stmts[sc.openStmt!]
    const outer = sc.parent ?? ''
    const key = `${outer}|${open.section}`
    for (const idx of info.mentions) {
      const s = m.stmts[idx]
      if (s.scope !== sc.key || touched.has(idx)) continue
      if (s.kind === 'transition') {
        if (s.src!.kind !== 'state' || s.dst!.kind !== 'state') {
          return fail(
            `"${id}" is connected to the composite's start/end marker; remove that transition first`
          )
        }
        for (const e of [s.src!, s.dst!]) {
          if (!idSet.has(e.id!)) {
            const set = bareKeep.get(sc.key) ?? new Set<string>()
            set.add(e.id!)
            bareKeep.set(sc.key, set)
          }
        }
      }
      touched.add(idx)
      const lines = relocate.get(key) ?? []
      lines.push(...stmtLines(m, s))
      relocate.set(key, lines)
      pb.deleteStmt(idx)
    }
    moved.set(id, scopeId(m, outer))
  }
  if (touched.size === 0) return fail('Nothing to move')
  // The other end of a moved transition must stay inside the composite.
  for (const [scope, set] of bareKeep) {
    const keepLines: string[] = []
    for (const id of set) {
      const info = m.states.get(id)!
      const stays = info.mentions.some(
        (i) => m.stmts[i].scope === scope && !touched.has(i) && isRealMention(m.stmts[i])
      )
      if (!stays && info.parentScope === scope) keepLines.push(id)
    }
    if (keepLines.length) {
      const open = m.scopes.get(scope)!.openStmt!
      pb.insertAfter(open, keepLines, m.stmts[open].indent + indentUnit(m))
    }
  }
  for (const [key, lines] of relocate) {
    const [outer, section] = key.split('|')
    appendLines(pb, { scope: outer, section: Number(section) }, lines)
  }
  return done(pb, {
    expect: (s) => {
      for (const [id, parent] of moved) s.states[id].parent = parent
      return s
    }
  })
}

// ---------------------------------------------------------------- notes

export function addNote(m: StateModel, args: { id: string; text?: string }): StateOpResult {
  const info = m.states.get(args.id)
  if (!info) return fail(`Unknown state "${args.id}"`)
  if (m.notes.some((n) => n.target === info.id)) return fail('This state already has a note')
  const text = plainToLabel(args.text ?? 'Note')
  const pb = new PatchBuilder(m)
  let anchor = m.stmts[info.anchorStmt]
  if (info.openStmt !== undefined) {
    const open = m.stmts[info.openStmt]
    const close = m.scopes.get(open.scopeKey!)!.closeStmt
    anchor = m.stmts[close ?? open.index]
  }
  pb.insertAfter(anchor.index, [`note right of ${info.id} : ${text}`], anchor.indent)
  return done(pb, {
    expect: (s) => {
      s.notes.push({ target: info.id, text: normalizeLabel(text) })
      return s
    }
  })
}

export function setNoteText(m: StateModel, args: { index: number; text: string }): StateOpResult {
  const n = m.notes[args.index]
  if (!n) return fail('Unknown note')
  const s = m.stmts[n.stmt]
  const raw = args.text.replace(/\r\n?/g, '\n').trim()
  if (raw === '') return fail('A note cannot be empty')
  const pb = new PatchBuilder(m)
  if (!s.multi) {
    if (raw.includes('\n')) {
      // Convert to a block note.
      const unit = indentUnit(m)
      const first = m.lines[s.lineFirst]
      const header = `note ${s.position} ${s.id}`
      const body = raw.split('\n').map((l) => s.indent + unit + l.trim())
      pb.replace(s.from, first.end, [header, ...body, `${s.indent}end note`].join(m.eol))
    } else {
      pb.replace(s.textFrom!, s.textTo!, raw)
    }
  } else {
    const [a, b] = s.noteTextLines!
    const unit = indentUnit(m)
    const bodyIndent =
      a <= b ? m.text.slice(m.lines[a].start, m.lines[a].end).match(/^\s*/)![0] : s.indent + unit
    const body = raw.split('\n').map((l) => bodyIndent + l.trim())
    if (a > b) {
      pb.replace(m.lines[s.lineLast].start, m.lines[s.lineLast].start, body.join(m.eol) + m.eol)
    } else {
      pb.replace(m.lines[a].start, m.lines[b].end, body.join(m.eol))
    }
  }
  return done(pb, {
    expect: (snap) => {
      snap.notes[args.index] = { target: n.target, text: normalizeLabel(raw) }
      return snap
    }
  })
}

export function deleteNote(m: StateModel, args: { index: number }): StateOpResult {
  const n = m.notes[args.index]
  if (!n) return fail('Unknown note')
  const pb = new PatchBuilder(m)
  pb.deleteStmt(n.stmt)
  const target = n.target
  return done(pb, {
    expect: (s) => {
      const i = s.notes.findIndex((x) => x.target === target)
      if (i >= 0) s.notes.splice(i, 1)
      return s
    }
  })
}

// ---------------------------------------------------------------- direction

export function setDirection(m: StateModel, args: { direction: StateDirection }): StateOpResult {
  const pb = new PatchBuilder(m)
  if (m.directionStmt !== null) {
    const s = m.stmts[m.directionStmt]
    pb.replace(s.dirFrom!, s.dirTo!, args.direction)
  } else {
    pb.insertAfter(m.headerStmt, [`direction ${args.direction}`], indentUnit(m))
  }
  return done(pb, {
    expect: (s: StateSnapshot) => {
      s.direction = args.direction === 'TD' ? 'TB' : args.direction
      return s
    }
  })
}

export const stateOps = {
  renameState,
  addState,
  addStandaloneState,
  addComposite,
  connect,
  addStart,
  addEnd,
  setTransitionLabel,
  reverseTransition,
  deleteTransitions,
  deleteStates,
  setStateType,
  groupIntoComposite,
  moveToComposite,
  moveOutOfComposite,
  addNote,
  setNoteText,
  deleteNote,
  setDirection
}

export type StateOps = typeof stateOps
export type { SnapshotEdit }
