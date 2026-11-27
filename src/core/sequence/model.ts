import { findCommentStart } from './labels'

/**
 * Lossless statement model of a Mermaid `sequenceDiagram`. Every statement keeps the exact
 * source offsets of its parts, so ops can patch single tokens (arrow, label, actor id) and
 * leave every other byte (comments, blank lines, indentation, directives, CRLF) untouched.
 */

export interface Range {
  from: number
  to: number
}

export type BlockKeyword =
  'loop' | 'opt' | 'alt' | 'par' | 'par_over' | 'critical' | 'break' | 'rect'
export type BranchKeyword = 'else' | 'and' | 'option'

export const BLOCK_BRANCH: Partial<Record<BlockKeyword, BranchKeyword>> = {
  alt: 'else',
  par: 'and',
  par_over: 'and',
  critical: 'option'
}

export type NotePlacement = 'left of' | 'right of' | 'over'

interface StmtBase {
  /** Position in `SeqModel.stmts`. */
  index: number
  /** Statement text range (no indentation, no trailing whitespace, no `;` separator). */
  from: number
  to: number
  /** Whole source line(s) incl. its EOL; ops that delete/move a statement use this. */
  lineFrom: number
  lineTo: number
  /** Leading whitespace of the line. */
  indent: string
  /** True when this is the only statement on its line. */
  solo: boolean
  /** Index of the enclosing block/box start; else/and/option/end belong to their own block. */
  parent: number
  /** Index of this statement's first message in Mermaid's `db.getMessages()` (-1 when none). */
  dbIndex: number
  /** Number of db messages this statement produces. */
  dbCount: number
}

export interface HeaderStmt extends StmtBase {
  kind: 'header'
}
export interface CommentStmt extends StmtBase {
  kind: 'comment'
}
/** title / accTitle / accDescr (+ its multi-line body) / link / properties / details. */
export interface MetaStmt extends StmtBase {
  kind: 'meta'
}
export interface AutonumberStmt extends StmtBase {
  kind: 'autonumber'
  off: boolean
}
export interface ParticipantStmt extends StmtBase {
  kind: 'participant'
  actorKind: 'participant' | 'actor'
  create: boolean
  id: string
  idRange: Range
  alias?: string
  aliasRange?: Range
  /** Range of the `@{ ... }` config when present. */
  configRange?: Range
  /** Statement index of the enclosing `box`, else -1. */
  box: number
}
export interface DestroyStmt extends StmtBase {
  kind: 'destroy'
  id: string
  idRange: Range
}
export interface BoxStmt extends StmtBase {
  kind: 'box'
  label: string
  endIndex: number
}
export interface BlockStmt extends StmtBase {
  kind: 'block'
  block: BlockKeyword
  label: string
  labelRange: Range
  endIndex: number
  branches: number[]
}
export interface BranchStmt extends StmtBase {
  kind: 'branch'
  keyword: BranchKeyword
  label: string
  labelRange: Range
}
export interface EndStmt extends StmtBase {
  kind: 'end'
  /** Index of the block or box this `end` closes. */
  owner: number
}
export interface MessageStmt extends StmtBase {
  kind: 'message'
  from_: string
  to_: string
  fromRange: Range
  toRange: Range
  arrow: string
  arrowRange: Range
  activation?: '+' | '-'
  activationRange?: Range
  /** Raw text (entities not decoded), without a leading `wrap:` marker. */
  text: string
  /** Range of the editable text (after `:` and an optional wrap marker). */
  textRange: Range
}
export interface NoteStmt extends StmtBase {
  kind: 'note'
  placement: NotePlacement
  actors: string[]
  actorsRange: Range
  text: string
  textRange: Range
}
export interface ActivateStmt extends StmtBase {
  kind: 'activate' | 'deactivate'
  id: string
  idRange: Range
}
export interface OtherStmt extends StmtBase {
  kind: 'other'
}

export type SeqStmt =
  | HeaderStmt
  | CommentStmt
  | MetaStmt
  | AutonumberStmt
  | ParticipantStmt
  | DestroyStmt
  | BoxStmt
  | BlockStmt
  | BranchStmt
  | EndStmt
  | MessageStmt
  | NoteStmt
  | ActivateStmt
  | OtherStmt

export interface SeqActor {
  id: string
  /** Display text (alias when present). */
  label: string
  actorKind: string
  /** Statement that first created it (declaration or first reference). */
  createdBy: number
  /** Declaring statement index (participant/actor), else -1 when implicit. */
  declIndex: number
}

export interface SeqModel {
  text: string
  stmts: SeqStmt[]
  /** Dominant line ending used for inserted lines. */
  eol: string
  actors: SeqActor[]
  /** Total number of db messages. */
  dbCount: number
  /** Index of the header statement, or -1. */
  headerIndex: number
}

export const ARROWS = [
  '->>',
  '-->>',
  '->',
  '-->',
  '-x',
  '--x',
  '-)',
  '--)',
  '<<->>',
  '<<-->>'
] as const

export const ARROW_LINETYPE: Record<string, string> = {
  '->>': 'SOLID',
  '-->>': 'DOTTED',
  '->': 'SOLID_OPEN',
  '-->': 'DOTTED_OPEN',
  '-x': 'SOLID_CROSS',
  '--x': 'DOTTED_CROSS',
  '-)': 'SOLID_POINT',
  '--)': 'DOTTED_POINT',
  '<<->>': 'BIDIRECTIONAL_SOLID',
  '<<-->>': 'BIDIRECTIONAL_DOTTED'
}

const ARROW_SRC = String.raw`(?:<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->|--\|\\|--\\\\|--\|/|--//|-\|\\|-\\\\|-\|/|-//|/\|--|\\\|--|//--|\\\\--|/\|-|\\\|-|//-|\\\\-)`

const MESSAGE_RE = new RegExp(
  `^(.+?)(\\(\\))?\\s*(${ARROW_SRC})\\s*([+-])?(\\(\\))?\\s*(.+?)\\s*:(.*)$`,
  'di'
)
const NOTE_RE = /^note\s+(left of|right of|over)\s+(.+?)\s*:(.*)$/di
const BLOCK_RE = /^(loop|rect|opt|alt|par_over|par|critical|break)\b(.*)$/di
const BRANCH_RE = /^(else|and|option)\b(.*)$/di
const DECL_RE = /^(?:(create)\s+)?(participant|actor)\b\s*(.*)$/di
const ACTIVATE_RE = /^(activate|deactivate)\b\s+(.+)$/di

interface LineInfo {
  from: number
  /** End of line content (before EOL). */
  contentTo: number
  /** End including EOL. */
  to: number
}

function splitLines(text: string): LineInfo[] {
  const out: LineInfo[] = []
  const re = /([^\r\n]*)(\r\n|\n|\r|$)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const from = m.index
    out.push({ from, contentTo: from + m[1].length, to: from + m[0].length })
    if (m[0].length === 0 || from + m[0].length >= text.length) break
  }
  return out
}

function detectEol(text: string): string {
  let crlf = 0
  let lf = 0
  let cr = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\r') {
      if (text[i + 1] === '\n') {
        crlf++
        i++
      } else cr++
    } else if (c === '\n') lf++
  }
  if (crlf > lf && crlf >= cr) return '\r\n'
  if (cr > lf) return '\r'
  return '\n'
}

interface Piece {
  from: number
  to: number
}

/** Splits a line on `;` statement separators (not inside entity codes or comments). */
function splitPieces(text: string, from: number, to: number): Piece[] {
  const pieces: Piece[] = []
  let start = from
  const push = (a: number, b: number): void => {
    let s = a
    let e = b
    while (s < e && /\s/.test(text[s])) s++
    while (e > s && /\s/.test(text[e - 1])) e--
    if (e > s) pieces.push({ from: s, to: e })
  }
  for (let i = from; i < to; i++) {
    const c = text[i]
    if (c === '#') {
      const m = /^#\w+;/.exec(text.slice(i, to))
      if (m) {
        i += m[0].length - 1
        continue
      }
      // Real comment: the rest of the line belongs to the current statement.
      break
    }
    if (c === ';') {
      push(start, i)
      start = i + 1
    }
  }
  push(start, to)
  return pieces
}

interface Draft {
  kind: SeqStmt['kind']
  data: Record<string, unknown>
  from: number
  to: number
}

/** Extracts `text` from the part after the `:` of a message/note. */
function parseTail(
  s: string,
  base: number,
  colonRelEnd: number
): { text: string; textRange: Range } {
  const raw = s.slice(colonRelEnd)
  const cut = findCommentStart(raw)
  const body = cut === -1 ? raw : raw.slice(0, cut)
  const lead = body.length - body.trimStart().length
  let start = lead
  const wrapMatch = /^:?(?:no)?wrap:/i.exec(body.slice(lead))
  if (wrapMatch) {
    start = lead + wrapMatch[0].length
    start += body.length - start - body.slice(start).trimStart().length
  }
  const trimmedEnd = body.trimEnd().length
  const from = base + colonRelEnd + Math.min(start, trimmedEnd)
  const to = base + colonRelEnd + trimmedEnd
  return { text: body.slice(Math.min(start, trimmedEnd), trimmedEnd), textRange: { from, to } }
}

function parseDecl(s: string, base: number, m: RegExpExecArray): Draft {
  const create = Boolean(m[1])
  const actorKind = m[2].toLowerCase() as 'participant' | 'actor'
  const restStart = m.indices![3][0]
  const rest = s.slice(restStart)
  const data: Record<string, unknown> = { actorKind, create }
  let idEnd = rest.length
  const cfg = /\s*@\{/.exec(rest)
  const asM = /\s+as(?=\s|$)/i.exec(rest)
  if (cfg && (!asM || cfg.index < asM.index)) idEnd = cfg.index
  else if (asM) idEnd = asM.index
  const idText = rest.slice(0, idEnd)
  const trimmedId = idText.trimEnd()
  data.id = trimmedId
  data.idRange = { from: base + restStart, to: base + restStart + trimmedId.length }
  let cursor = idEnd
  if (cfg && cfg.index === idEnd) {
    const open = cfg.index + cfg[0].length - 2
    const close = rest.indexOf('}', open)
    const end = close === -1 ? rest.length : close + 1
    data.configRange = { from: base + restStart + open, to: base + restStart + end }
    cursor = end
  }
  const tail = rest.slice(cursor)
  const asTail = /^\s+as(?:\s+(.*))?$/is.exec(tail)
  if (asTail && asTail[1] !== undefined) {
    const aliasStart = cursor + tail.length - asTail[1].length
    const alias = asTail[1].trimEnd()
    data.alias = alias
    data.aliasRange = {
      from: base + restStart + aliasStart,
      to: base + restStart + aliasStart + alias.length
    }
  }
  return { kind: 'participant', data, from: base, to: base + s.length }
}

function classify(s: string, base: number): Draft {
  const whole = { from: base, to: base + s.length }
  if (/^sequenceDiagram\b/i.test(s)) return { kind: 'header', data: {}, ...whole }
  if (s.startsWith('%%') || s.startsWith('#')) return { kind: 'comment', data: {}, ...whole }

  const decl = DECL_RE.exec(s)
  if (decl) return parseDecl(s, base, decl)

  const destroy = /^destroy\b\s*(.+)$/di.exec(s)
  if (destroy) {
    const idx = destroy.indices![1]
    return {
      kind: 'destroy',
      data: {
        id: destroy[1].trim(),
        idRange: { from: base + idx[0], to: base + idx[0] + destroy[1].trim().length }
      },
      ...whole
    }
  }

  if (/^box\b/i.test(s)) {
    return { kind: 'box', data: { label: s.slice(3).trim() }, ...whole }
  }

  const blk = BLOCK_RE.exec(s)
  if (blk) {
    const idx = blk.indices![2]
    const label = blk[2].trim()
    const lead = blk[2].length - blk[2].trimStart().length
    return {
      kind: 'block',
      data: {
        block: blk[1].toLowerCase(),
        label,
        labelRange: { from: base + idx[0] + lead, to: base + idx[0] + lead + label.length }
      },
      ...whole
    }
  }

  const br = BRANCH_RE.exec(s)
  if (br) {
    const idx = br.indices![2]
    const label = br[2].trim()
    const lead = br[2].length - br[2].trimStart().length
    return {
      kind: 'branch',
      data: {
        keyword: br[1].toLowerCase(),
        label,
        labelRange: { from: base + idx[0] + lead, to: base + idx[0] + lead + label.length }
      },
      ...whole
    }
  }

  if (/^end\b/i.test(s) && s.slice(3).trim() === '') return { kind: 'end', data: {}, ...whole }

  const note = NOTE_RE.exec(s)
  if (note) {
    const tail = parseTail(s, base, note.indices![3][0])
    const ar = note.indices![2]
    return {
      kind: 'note',
      data: {
        placement: note[1].toLowerCase().replace(/\s+/g, ' '),
        actors: note[2].split(',').map((a) => a.trim()),
        actorsRange: { from: base + ar[0], to: base + ar[1] },
        text: tail.text,
        textRange: tail.textRange
      },
      ...whole
    }
  }

  const act = ACTIVATE_RE.exec(s)
  if (act) {
    const idx = act.indices![2]
    const id = act[2].trim()
    return {
      kind: act[1].toLowerCase() as 'activate' | 'deactivate',
      data: { id, idRange: { from: base + idx[0], to: base + idx[0] + id.length } },
      ...whole
    }
  }

  if (/^autonumber\b/i.test(s)) {
    return { kind: 'autonumber', data: { off: /^autonumber\s+off\b/i.test(s) }, ...whole }
  }
  if (
    /^(title\b|accTitle\b|accDescr\b|links?\b|properties\b|details\b)/i.test(s) &&
    !MESSAGE_RE.test(s)
  ) {
    return { kind: 'meta', data: {}, ...whole }
  }

  const msg = MESSAGE_RE.exec(s)
  if (msg) {
    const idx = msg.indices!
    const tail = parseTail(s, base, idx[7][0])
    return {
      kind: 'message',
      data: {
        from_: msg[1].trim(),
        to_: msg[6].trim(),
        fromRange: { from: base + idx[1][0], to: base + idx[1][0] + msg[1].trim().length },
        toRange: { from: base + idx[6][0], to: base + idx[6][0] + msg[6].trim().length },
        arrow: msg[3],
        arrowRange: { from: base + idx[3][0], to: base + idx[3][1] },
        activation: msg[4] ? (msg[4] as '+' | '-') : undefined,
        activationRange: idx[4] ? { from: base + idx[4][0], to: base + idx[4][1] } : undefined,
        text: tail.text,
        textRange: tail.textRange
      },
      ...whole
    }
  }
  return { kind: 'other', data: {}, ...whole }
}

/** Builds the statement model. Never throws; unknown syntax becomes `other`. */
export function buildSeqModel(text: string): SeqModel {
  const lines = splitLines(text)
  const stmts: SeqStmt[] = []
  let inFront = false
  let frontDone = false
  let inDirective = false
  let inAccDescr = false
  let sawHeader = false

  const make = (d: Draft, line: LineInfo, indent: string, solo: boolean): SeqStmt =>
    ({
      ...d.data,
      kind: d.kind,
      index: stmts.length,
      from: d.from,
      to: d.to,
      lineFrom: line.from,
      lineTo: line.to,
      indent,
      solo,
      parent: -1,
      dbIndex: -1,
      dbCount: 0
    }) as unknown as SeqStmt

  let seenContent = false
  for (const line of lines) {
    const content = text.slice(line.from, line.contentTo)
    const trimmed = content.trim()
    const indent = content.slice(0, content.length - content.trimStart().length)
    const lineOnly = (kind: 'comment' | 'meta'): void => {
      stmts.push(
        make(
          {
            kind,
            data: {},
            from: line.from + indent.length,
            to: line.from + indent.length + trimmed.length
          },
          line,
          indent,
          true
        )
      )
    }
    const first = !seenContent && trimmed !== ''
    if (trimmed !== '') seenContent = true
    if (inFront) {
      if (trimmed === '---') {
        inFront = false
        frontDone = true
      }
      lineOnly('comment')
      continue
    }
    if (!sawHeader && !frontDone && first && trimmed === '---') {
      inFront = true
      lineOnly('comment')
      continue
    }
    if (inDirective) {
      if (trimmed.includes('}%%')) inDirective = false
      lineOnly('comment')
      continue
    }
    if (inAccDescr) {
      if (trimmed.includes('}')) inAccDescr = false
      lineOnly('meta')
      continue
    }
    if (trimmed === '') continue
    if (trimmed.startsWith('%%{')) {
      if (!trimmed.includes('}%%')) inDirective = true
      lineOnly('comment')
      continue
    }
    if (trimmed.startsWith('%%') || trimmed.startsWith('#')) {
      lineOnly('comment')
      continue
    }
    if (/^accDescr\s*\{/i.test(trimmed)) {
      if (!/\}/.test(trimmed.replace(/^accDescr\s*\{/i, ''))) inAccDescr = true
      lineOnly('meta')
      continue
    }
    if (/^accTitle\b/i.test(trimmed) || /^accDescr\b/i.test(trimmed)) {
      lineOnly('meta')
      continue
    }
    const pieces = splitPieces(text, line.from + indent.length, line.contentTo)
    for (const piece of pieces) {
      const s = text.slice(piece.from, piece.to)
      const d = classify(s, piece.from)
      if (d.kind === 'header') sawHeader = true
      stmts.push(make(d, line, indent, pieces.length === 1))
    }
    // Text after the last `;` could be a trailing comment-only piece: handled by splitPieces.
  }

  return finalizeModel(text, stmts)
}

function finalizeModel(text: string, stmts: SeqStmt[]): SeqModel {
  // Block structure.
  const stack: number[] = []
  for (const st of stmts) {
    const top = stack.length > 0 ? stack[stack.length - 1] : -1
    if (st.kind === 'box') {
      st.parent = top
      stack.push(st.index)
      st.endIndex = -1
    } else if (st.kind === 'block') {
      st.parent = top
      st.endIndex = -1
      st.branches = []
      stack.push(st.index)
    } else if (st.kind === 'branch') {
      st.parent = top
      const owner = stmts[top]
      if (owner && owner.kind === 'block') owner.branches.push(st.index)
    } else if (st.kind === 'end') {
      st.parent = top
      st.owner = top
      const owner = stmts[top]
      if (owner && (owner.kind === 'block' || owner.kind === 'box')) owner.endIndex = st.index
      stack.pop()
    } else {
      st.parent = top
    }
  }

  // Actors + db message numbering.
  const actors: SeqActor[] = []
  const byId = new Map<string, SeqActor>()
  const ensure = (
    id: string,
    createdBy: number,
    actorKind = 'participant',
    label?: string,
    declIndex = -1
  ): void => {
    const existing = byId.get(id)
    if (existing) {
      if (declIndex >= 0) {
        existing.declIndex = declIndex
        existing.actorKind = actorKind
        if (label !== undefined) existing.label = label
      }
      return
    }
    const a: SeqActor = { id, label: label ?? id, actorKind, createdBy, declIndex }
    actors.push(a)
    byId.set(id, a)
  }

  let db = 0
  for (const st of stmts) {
    let count = 0
    switch (st.kind) {
      case 'participant':
        ensure(st.id, st.index, st.actorKind, st.alias ?? st.id, st.index)
        break
      case 'message':
        ensure(st.from_, st.index)
        ensure(st.to_, st.index)
        count = st.activation ? 2 : 1
        break
      case 'note':
        for (const a of st.actors) ensure(a, st.index)
        count = 1
        break
      case 'activate':
      case 'deactivate':
        ensure(st.id, st.index)
        count = 1
        break
      case 'block':
      case 'branch':
      case 'autonumber':
        count = 1
        break
      case 'end': {
        const owner = stmts[st.owner]
        count = owner && owner.kind === 'block' ? 1 : 0
        break
      }
      default:
        break
    }
    st.dbCount = count
    st.dbIndex = count > 0 ? db : -1
    db += count
  }

  const headerIndex = stmts.findIndex((s) => s.kind === 'header')
  return { text, stmts, eol: detectEol(text), actors, dbCount: db, headerIndex }
}

/** True for statements that occupy vertical space in the rendered diagram. */
export function isEventStmt(st: SeqStmt): st is MessageStmt | NoteStmt {
  return st.kind === 'message' || st.kind === 'note'
}

export function actorsReferencedBy(st: SeqStmt): string[] {
  switch (st.kind) {
    case 'message':
      return [st.from_, st.to_]
    case 'note':
      return st.actors
    case 'activate':
    case 'deactivate':
    case 'participant':
    case 'destroy':
      return [st.id]
    default:
      return []
  }
}
