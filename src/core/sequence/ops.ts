import { applyPatches, type Patch } from '../patch'
import { encodeLabel, normalizeLabel } from './labels'
import {
  ARROW_LINETYPE,
  actorsReferencedBy,
  buildSeqModel,
  type NotePlacement,
  type SeqModel,
  type SeqStmt
} from './model'
import type { SeqExpectation, SnapMessage } from './snapshot'

/** What the canvas should select after an op (statement indices refer to the NEW text). */
export type SeqSelection =
  | { kind: 'participant'; id: string }
  | { kind: 'message'; index: number }
  | { kind: 'note'; index: number }

export type SeqOpResult =
  | { ok: true; patches: Patch[]; selection?: SeqSelection; expect?: SeqExpectation }
  | { ok: false; reason: string }

const fail = (reason: string): SeqOpResult => ({ ok: false, reason })

// ---------------------------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------------------------

/** Parent block of the position just before statement `b` (b === stmts.length: top level). */
export function boundaryParent(model: SeqModel, b: number): number {
  return b < model.stmts.length ? model.stmts[b].parent : -1
}

/** Position of statement `b` in Mermaid's message list (insert-before semantics). */
export function dbPosAt(model: SeqModel, b: number): number {
  for (let i = b; i < model.stmts.length; i++) {
    if (model.stmts[i].dbIndex >= 0) return model.stmts[i].dbIndex
  }
  return model.dbCount
}

function unitIndent(model: SeqModel): string {
  for (const st of model.stmts) {
    if (st.parent < 0 || st.kind === 'end' || st.kind === 'branch') continue
    const parent = model.stmts[st.parent]
    if (parent && st.indent.startsWith(parent.indent) && st.indent.length > parent.indent.length) {
      return st.indent.slice(parent.indent.length)
    }
  }
  return model.stmts.some((s) => s.indent.includes('\t')) ? '\t' : '    '
}

/** Indentation for a new statement placed at boundary `b` inside `parent`. */
export function indentAt(model: SeqModel, b: number, parent: number): string {
  const isChild = (s: SeqStmt): boolean =>
    s.parent === parent && s.kind !== 'end' && s.kind !== 'branch' && s.kind !== 'comment' && s.solo
  for (let i = b - 1; i >= 0; i--) {
    const s = model.stmts[i]
    if (isChild(s) && s.kind !== 'header') return s.indent
  }
  for (let i = b; i < model.stmts.length; i++) {
    const s = model.stmts[i]
    if (isChild(s) && s.kind !== 'header') return s.indent
  }
  if (parent >= 0) return model.stmts[parent].indent + unitIndent(model)
  const header = model.stmts[model.headerIndex]
  return (header ? header.indent : '') + unitIndent(model)
}

function endsWithEol(text: string, st: SeqStmt): boolean {
  return st.lineTo > st.to && /[\r\n]$/.test(text.slice(st.lineFrom, st.lineTo))
}

/** Offset where lines inserted at boundary `b` start, plus whether an EOL must lead them. */
function insertionPoint(
  model: SeqModel,
  b: number,
  bias: 'before' | 'after'
): { pos: number; leadEol: boolean } | null {
  const { stmts, text } = model
  if (b < stmts.length) {
    const next = stmts[b]
    if (next.from !== next.lineFrom + next.indent.length) return null
    if (bias === 'after' && b > 0) {
      const prev = stmts[b - 1]
      if (prev.solo && endsWithEol(text, prev)) return { pos: prev.lineTo, leadEol: false }
    }
    return { pos: next.lineFrom, leadEol: false }
  }
  const last = stmts[stmts.length - 1]
  if (!last) return null
  return { pos: last.lineTo, leadEol: !endsWithEol(text, last) }
}

function insertLines(
  model: SeqModel,
  b: number,
  lines: string[],
  bias: 'before' | 'after' = 'before'
): Patch | null {
  const point = insertionPoint(model, b, bias)
  if (!point) return null
  const indent = indentAt(model, b, boundaryParent(model, b))
  const body = lines.map((l) => indent + l).join(model.eol)
  return {
    from: point.pos,
    to: point.pos,
    insert: point.leadEol ? model.eol + body : body + model.eol
  }
}

/** Range that removes the whole line of `st` (also its preceding EOL on an unterminated last line). */
function lineRemoval(model: SeqModel, st: SeqStmt): Patch {
  const { text } = model
  let from = st.lineFrom
  if (st.lineTo === text.length && !endsWithEol(text, st) && from > 0) {
    if (text.startsWith('\r\n', from - 2)) from -= 2
    else if (/[\r\n]/.test(text[from - 1])) from -= 1
  }
  return { from, to: st.lineTo, insert: '' }
}

function mergeRanges(ranges: Patch[]): Patch[] {
  const sorted = [...ranges].sort((a, b) => a.from - b.from || a.to - b.to)
  const out: Patch[] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && r.from <= last.to) last.to = Math.max(last.to, r.to)
    else out.push({ ...r })
  }
  return out
}

/** Patches that delete a set of statements (whole lines where possible). */
function removalPatches(model: SeqModel, indices: ReadonlySet<number>): Patch[] {
  const ranges: Patch[] = []
  const byLine = new Map<number, SeqStmt[]>()
  for (const st of model.stmts) {
    const list = byLine.get(st.lineFrom) ?? []
    list.push(st)
    byLine.set(st.lineFrom, list)
  }
  for (const line of byLine.values()) {
    if (line.every((s) => indices.has(s.index))) {
      ranges.push(lineRemoval(model, line[0]))
      continue
    }
    line.forEach((s, i) => {
      if (!indices.has(s.index)) return
      const next = line[i + 1]
      const prev = line[i - 1]
      if (next) ranges.push({ from: s.from, to: next.from, insert: '' })
      else if (prev) ranges.push({ from: prev.to, to: s.to, insert: '' })
    })
  }
  return mergeRanges(ranges)
}

/** Skips activate/deactivate lines that visually belong to the statement before `b`. */
function skipGlued(model: SeqModel, b: number): number {
  let i = b
  while (i < model.stmts.length) {
    const k = model.stmts[i].kind
    if ((k === 'activate' || k === 'deactivate') && model.stmts[i].solo) i++
    else break
  }
  return i
}

const nextActorId = (model: SeqModel): string => {
  const taken = new Set(model.actors.map((a) => a.id))
  for (let n = model.actors.length + 1; ; n++) {
    if (!taken.has(`P${n}`)) return `P${n}`
  }
}

// ---------------------------------------------------------------------------------------------
// Ops
// ---------------------------------------------------------------------------------------------

export interface AddParticipantArgs {
  kind?: 'participant' | 'actor'
  id?: string
  label?: string
}

export function addParticipant(model: SeqModel, args: AddParticipantArgs = {}): SeqOpResult {
  if (model.headerIndex < 0) return fail('Not a sequence diagram')
  const kind = args.kind ?? 'participant'
  const id = args.id ?? nextActorId(model)
  if (!/^[^<>:,;@\s#][^<>:,;@#]*$/.test(id) || /\s(as)\s/i.test(id)) {
    return fail(`"${id}" can't be used as a participant id`)
  }
  if (model.actors.some((a) => a.id === id)) return fail(`Participant ${id} already exists`)
  const label = args.label !== undefined ? encodeLabel(args.label) : ''
  const line = `${kind} ${id}${label && label !== id ? ` as ${label}` : ''}`

  // Insert after the declaration that created the last participant (so it renders rightmost);
  // when that participant is implicit, append at the end of the diagram.
  const last = model.actors[model.actors.length - 1]
  let boundary = model.stmts.length
  if (!last) boundary = model.headerIndex + 1
  else if (last.declIndex >= 0) {
    let c = last.declIndex
    while (model.stmts[c].parent >= 0) c = model.stmts[c].parent
    const st = model.stmts[c]
    if (st.kind === 'block' || st.kind === 'box') c = st.endIndex >= 0 ? st.endIndex : c
    boundary = c + 1
    const decl = model.stmts[last.declIndex]
    if (decl.kind === 'participant' && decl.create) {
      let m = last.declIndex + 1
      while (m < model.stmts.length && model.stmts[m].kind !== 'message') m++
      boundary = skipGlued(model, m + 1)
    }
  }
  const patch = insertLines(model, boundary, [line], 'after')
  if (!patch) return fail('Cannot insert here')
  return {
    ok: true,
    patches: [patch],
    selection: { kind: 'participant', id },
    expect: (before) => ({
      actors: [...before.actors, { id, label: normalizeLabel(label || id), type: kind }],
      messages: before.messages
    })
  }
}

export interface RenameParticipantArgs {
  id: string
  label: string
}

export function renameParticipant(model: SeqModel, args: RenameParticipantArgs): SeqOpResult {
  const actor = model.actors.find((a) => a.id === args.id)
  if (!actor) return fail(`Unknown participant ${args.id}`)
  const encoded = encodeLabel(args.label)
  if (!encoded) return fail("A participant name can't be empty")
  const expectLabel = normalizeLabel(encoded)
  const expect: SeqExpectation = (before) => ({
    actors: before.actors.map((a) => (a.id === args.id ? { ...a, label: expectLabel } : a)),
    messages: before.messages
  })
  const sel: SeqSelection = { kind: 'participant', id: args.id }

  if (actor.declIndex >= 0) {
    const decl = model.stmts[actor.declIndex]
    if (decl.kind !== 'participant') return fail('Cannot edit this participant')
    if (encoded === decl.id) {
      if (!decl.aliasRange) return { ok: true, patches: [], selection: sel, expect }
      const from = decl.configRange?.to ?? decl.idRange.to
      return {
        ok: true,
        patches: [{ from, to: decl.aliasRange.to, insert: '' }],
        selection: sel,
        expect
      }
    }
    if (decl.aliasRange) {
      return {
        ok: true,
        patches: [{ from: decl.aliasRange.from, to: decl.aliasRange.to, insert: encoded }],
        selection: sel,
        expect
      }
    }
    const at = decl.configRange?.to ?? decl.idRange.to
    return {
      ok: true,
      patches: [{ from: at, to: at, insert: ` as ${encoded}` }],
      selection: sel,
      expect
    }
  }

  // Implicit participant: declare it right before its first use, together with every other
  // participant that the same statement creates ahead of it so the left-to-right order holds.
  if (encoded === args.id) return { ok: true, patches: [], selection: sel, expect }
  const first = model.stmts[actor.createdBy]
  const created = actorsReferencedBy(first).filter(
    (id, i, all) =>
      all.indexOf(id) === i && model.actors.find((a) => a.id === id)?.createdBy === first.index
  )
  const upto = created.slice(0, created.indexOf(args.id) + 1)
  const lines = upto.map((id) =>
    id === args.id ? `participant ${id} as ${encoded}` : `participant ${id}`
  )
  const patch = insertLines(model, first.index, lines)
  if (!patch) return fail('Cannot declare this participant here')
  return { ok: true, patches: [patch], selection: sel, expect }
}

export interface SetTextArgs {
  index: number
  text: string
}

function textPatch(
  model: SeqModel,
  st: SeqStmt & { textRange: { from: number; to: number } },
  encoded: string
): Patch {
  const needsSpace = st.textRange.from > 0 && model.text[st.textRange.from - 1] === ':'
  return { from: st.textRange.from, to: st.textRange.to, insert: (needsSpace ? ' ' : '') + encoded }
}

export function setMessageText(model: SeqModel, args: SetTextArgs): SeqOpResult {
  const st = model.stmts[args.index]
  if (!st || (st.kind !== 'message' && st.kind !== 'note')) return fail('Not a message or note')
  const encoded = encodeLabel(args.text)
  if (!encoded) return fail("Text can't be empty")
  const expectText = normalizeLabel(encoded)
  return {
    ok: true,
    patches: [textPatch(model, st, encoded)],
    selection: { kind: st.kind, index: st.index },
    expect: (before) => ({
      messages: before.messages.map((m, i) => (i === st.dbIndex ? { ...m, text: expectText } : m))
    })
  }
}

export interface AddMessageArgs {
  from: string
  to: string
  /** Insert before statement `boundary` (stmts.length = at the end). */
  boundary: number
  bias?: 'before' | 'after'
  arrow?: string
  text?: string
}

export function addMessage(model: SeqModel, args: AddMessageArgs): SeqOpResult {
  const known = new Set(model.actors.map((a) => a.id))
  if (!known.has(args.from) || !known.has(args.to)) return fail('Unknown participant')
  const parent = boundaryParent(model, args.boundary)
  if (parent >= 0 && model.stmts[parent].kind === 'box')
    return fail("Can't add a message inside a box")
  const arrow = args.arrow ?? '->>'
  if (!(arrow in ARROW_LINETYPE)) return fail(`Unsupported arrow ${arrow}`)
  const text = encodeLabel(args.text ?? 'Message') || 'Message'
  const patch = insertLines(
    model,
    args.boundary,
    [`${args.from}${arrow}${args.to}: ${text}`],
    args.bias
  )
  if (!patch) return fail('Cannot insert here')
  const dbPos = dbPosAt(model, args.boundary)
  const entry: SnapMessage = {
    type: ARROW_LINETYPE[arrow],
    from: args.from,
    to: args.to,
    text: normalizeLabel(text)
  }
  return {
    ok: true,
    patches: [patch],
    selection: { kind: 'message', index: args.boundary },
    expect: (before) => ({
      actors: before.actors,
      messages: [...before.messages.slice(0, dbPos), entry, ...before.messages.slice(dbPos)]
    })
  }
}

export interface AddNoteArgs {
  actor: string
  placement?: NotePlacement
  text?: string
  /** Optional explicit position; default: after the participant's last message/note. */
  boundary?: number
  bias?: 'before' | 'after'
}

export function addNote(model: SeqModel, args: AddNoteArgs): SeqOpResult {
  if (!model.actors.some((a) => a.id === args.actor)) return fail('Unknown participant')
  const placement = args.placement ?? 'right of'
  let boundary = args.boundary
  let bias = args.bias ?? 'after'
  if (boundary === undefined) {
    let lastRef = -1
    for (const st of model.stmts) {
      if (
        (st.kind === 'message' || st.kind === 'note') &&
        actorsReferencedBy(st).includes(args.actor)
      ) {
        lastRef = st.index
      }
    }
    if (lastRef >= 0) boundary = skipGlued(model, lastRef + 1)
    else {
      boundary = model.stmts.length
      bias = 'after'
    }
  }
  const parent = boundaryParent(model, boundary)
  if (parent >= 0 && model.stmts[parent].kind === 'box')
    return fail("Can't add a note inside a box")
  const text = encodeLabel(args.text ?? 'Note') || 'Note'
  const patch = insertLines(model, boundary, [`Note ${placement} ${args.actor}: ${text}`], bias)
  if (!patch) return fail('Cannot insert here')
  const dbPos = dbPosAt(model, boundary)
  const entry: SnapMessage = {
    type: 'NOTE',
    from: args.actor,
    to: args.actor,
    text: normalizeLabel(text),
    placement: placement === 'left of' ? '0' : placement === 'right of' ? '1' : '2'
  }
  return {
    ok: true,
    patches: [patch],
    selection: { kind: 'note', index: boundary },
    expect: (before) => ({
      actors: before.actors,
      messages: [...before.messages.slice(0, dbPos), entry, ...before.messages.slice(dbPos)]
    })
  }
}

export interface SetArrowArgs {
  index: number
  arrow: string
}

export function setArrow(model: SeqModel, args: SetArrowArgs): SeqOpResult {
  const st = model.stmts[args.index]
  if (!st || st.kind !== 'message') return fail('Not a message')
  if (!(args.arrow in ARROW_LINETYPE)) return fail(`Unsupported arrow ${args.arrow}`)
  const sel: SeqSelection = { kind: 'message', index: st.index }
  if (st.arrow === args.arrow) return { ok: true, patches: [], selection: sel }
  return {
    ok: true,
    patches: [{ from: st.arrowRange.from, to: st.arrowRange.to, insert: args.arrow }],
    selection: sel,
    expect: (before) => ({
      messages: before.messages.map((m, i) =>
        i === st.dbIndex ? { ...m, type: ARROW_LINETYPE[args.arrow] } : m
      )
    })
  }
}

export function swapDirection(model: SeqModel, args: { index: number }): SeqOpResult {
  const st = model.stmts[args.index]
  if (!st || st.kind !== 'message') return fail('Not a message')
  if (st.from_ === st.to_) return fail('A message to itself has no direction')
  return {
    ok: true,
    patches: [
      { from: st.fromRange.from, to: st.fromRange.to, insert: st.to_ },
      { from: st.toRange.from, to: st.toRange.to, insert: st.from_ }
    ],
    selection: { kind: 'message', index: st.index },
    expect: (before) => ({
      messages: before.messages.map((m, i) => {
        if (i === st.dbIndex) return { ...m, from: st.to_, to: st.from_ }
        if (i === st.dbIndex + 1 && st.dbCount > 1) return { ...m, from: undefined }
        return m
      })
    })
  }
}

function expectWithout(
  model: SeqModel,
  removed: ReadonlySet<number>,
  absent: string[] = []
): SeqExpectation {
  const drop = new Set<number>()
  for (const idx of removed) {
    const st = model.stmts[idx]
    for (let k = 0; k < st.dbCount; k++) drop.add(st.dbIndex + k)
  }
  return (before) => ({
    absentActors: absent,
    messages: before.messages.filter((_, i) => !drop.has(i))
  })
}

export function deleteStatement(model: SeqModel, args: { index: number }): SeqOpResult {
  const st = model.stmts[args.index]
  if (!st || (st.kind !== 'message' && st.kind !== 'note')) return fail('Not a message or note')
  const removed = new Set([st.index])
  return {
    ok: true,
    patches: removalPatches(model, removed),
    expect: expectWithout(model, removed)
  }
}

export interface DeleteParticipantResult {
  messages: number
  notes: number
}

/** Statement indices removed together with participant `id`. */
export function participantFootprint(model: SeqModel, id: string): Set<number> {
  const out = new Set<number>()
  for (const st of model.stmts) {
    switch (st.kind) {
      case 'participant':
      case 'destroy':
      case 'activate':
      case 'deactivate':
        if (st.id === id) out.add(st.index)
        break
      case 'message':
        if (st.from_ === id || st.to_ === id) out.add(st.index)
        break
      case 'note':
        if (st.actors.includes(id)) out.add(st.index)
        break
      default:
        break
    }
  }
  // Boxes left without participants disappear with them.
  for (const st of model.stmts) {
    if (st.kind !== 'box' || st.endIndex < 0) continue
    const inner = model.stmts.slice(st.index + 1, st.endIndex)
    if (inner.length > 0 && inner.every((s) => out.has(s.index) || s.kind === 'comment')) {
      out.add(st.index)
      out.add(st.endIndex)
    }
  }
  return out
}

export function deleteParticipant(model: SeqModel, args: { id: string }): SeqOpResult {
  if (!model.actors.some((a) => a.id === args.id)) return fail(`Unknown participant ${args.id}`)
  const removed = participantFootprint(model, args.id)
  return {
    ok: true,
    patches: removalPatches(model, removed),
    expect: expectWithout(model, removed, [args.id])
  }
}

export interface MoveArgs {
  index: number
  /** Move before statement `boundary` (stmts.length = to the end of the parent). */
  boundary: number
}

export function moveStatement(model: SeqModel, args: MoveArgs): SeqOpResult {
  const st = model.stmts[args.index]
  if (!st || (st.kind !== 'message' && st.kind !== 'note'))
    return fail('Only messages and notes can be moved')
  if (!st.solo) return fail('This statement shares its line with others')
  const b = args.boundary
  if (b === st.index || b === st.index + 1)
    return { ok: true, patches: [], selection: { kind: st.kind, index: st.index } }
  if (boundaryParent(model, b) !== st.parent)
    return fail('A message can only move within its own block')
  const point = insertionPoint(model, b, 'before')
  if (!point) return fail('Cannot move here')
  const lineText = model.text.slice(st.lineFrom, st.lineTo)
  const body = endsWithEol(model.text, st) ? lineText : lineText + model.eol
  const insert = point.leadEol ? model.eol + body.replace(/(\r\n|\n|\r)$/, '') : body
  const removal = lineRemoval(model, st)
  if (point.pos > removal.from && point.pos < removal.to) return fail('Cannot move here')
  const dbPos = dbPosAt(model, b)
  const moved = { start: st.dbIndex, count: st.dbCount }
  let newIndex = b > st.index ? b - 1 : b
  const patches: Patch[] = [removal, { from: point.pos, to: point.pos, insert }]

  // Implicit participants are ordered by first use: moving their first message would reorder
  // the lifelines, so pin the current order with explicit declarations first.
  const reordered = (list: Patch[]): boolean => {
    const next = buildSeqModel(applyPatches(model.text, list)).actors.map((a) => a.id)
    return next.join('\u0000') !== model.actors.map((a) => a.id).join('\u0000')
  }
  if (reordered(patches)) {
    const implicit = model.actors.filter((a) => a.declIndex < 0)
    const firstRow = model.stmts.find((s) => s.kind === 'message' || s.kind === 'note')
    const decl =
      firstRow &&
      insertLines(
        model,
        firstRow.index,
        implicit.map((a) => `participant ${a.id}`)
      )
    if (!decl || !firstRow || !firstRow.solo || reordered([decl, ...patches])) {
      return fail('Moving this message would reorder the participants; declare them first')
    }
    patches.unshift(decl)
    newIndex += implicit.length
  }
  return {
    ok: true,
    patches,
    selection: { kind: st.kind, index: newIndex },
    expect: (before) => {
      const chunk = before.messages.slice(moved.start, moved.start + moved.count)
      const rest = before.messages.filter(
        (_, i) => i < moved.start || i >= moved.start + moved.count
      )
      const at = dbPos > moved.start ? dbPos - moved.count : dbPos
      return {
        actors: before.actors,
        messages: [...rest.slice(0, at), ...chunk, ...rest.slice(at)]
      }
    }
  }
}

export function isAutonumberOn(model: SeqModel): boolean {
  const first = model.stmts.find((s) => s.kind === 'autonumber')
  return first !== undefined && first.kind === 'autonumber' && !first.off
}

export function toggleAutonumber(model: SeqModel): SeqOpResult {
  const header = model.stmts[model.headerIndex]
  if (!header) return fail('Not a sequence diagram')
  const existing = model.stmts.filter((s) => s.kind === 'autonumber')
  if (existing.length > 0) {
    const removed = new Set(existing.map((s) => s.index))
    if (existing.some((s) => !s.solo)) return fail('autonumber shares a line with other statements')
    return {
      ok: true,
      patches: removalPatches(model, removed),
      expect: expectWithout(model, removed)
    }
  }
  if (!header.solo) return fail('The diagram header shares its line with other statements')
  const boundary = header.index + 1
  const patch = insertLines(model, boundary, ['autonumber'], 'after')
  if (!patch) return fail('Cannot insert here')
  const dbPos = dbPosAt(model, boundary)
  return {
    ok: true,
    patches: [patch],
    expect: (before) => ({
      actors: before.actors,
      messages: [
        ...before.messages.slice(0, dbPos),
        { type: 'AUTONUMBER' },
        ...before.messages.slice(dbPos)
      ]
    })
  }
}

// ---------------------------------------------------------------------------------------------
// Convenience for tests and the runner
// ---------------------------------------------------------------------------------------------

export const SEQ_OPS = {
  addParticipant,
  renameParticipant,
  setMessageText,
  addMessage,
  addNote,
  setArrow,
  swapDirection,
  deleteStatement,
  deleteParticipant,
  moveStatement,
  toggleAutonumber
} as const

export { buildSeqModel }
