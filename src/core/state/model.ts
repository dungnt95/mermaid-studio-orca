/**
 * Lossless, line-oriented model of a Mermaid `stateDiagram` / `stateDiagram-v2` source.
 *
 * Every line becomes one statement (a multi-line `note … end note` block is ONE statement) that
 * remembers exact byte offsets, so ops can patch sub-spans and leave everything else (comments,
 * blank lines, indentation, directives, frontmatter, CRLF) untouched. The model is verified against
 * Mermaid's own db by `gate.ts`; anything it cannot represent shows up there as a mismatch and
 * locks the canvas instead of risking a wrong edit.
 */

export type StateDirection = 'TB' | 'TD' | 'BT' | 'LR' | 'RL'
export type StateType = 'default' | 'choice' | 'fork' | 'join'

export interface StateLine {
  /** Offset of the first character of the line. */
  start: number
  /** Offset just before the line break (or end of text). */
  end: number
  /** Offset just after the line break (== end for the last line without one). */
  eolEnd: number
}

export interface EndpointRef {
  kind: 'state' | 'start' | 'end'
  /** State id (kind 'state' only). */
  id?: string
  /** Span of the whole endpoint text, including a `:::class` suffix. */
  from: number
  to: number
  /** Span of the id (or `[*]`) alone. */
  idFrom: number
  idTo: number
  cls?: string
}

export type StmtKind =
  | 'trivia'
  | 'header'
  | 'direction'
  | 'state'
  | 'transition'
  | 'desc'
  | 'mention'
  | 'note'
  | 'ref'
  | 'close'
  | 'divider'
  | 'other'

export interface StateStmt {
  index: number
  kind: StmtKind
  /** First/last line index (into `model.lines`) covered by this statement. */
  lineFirst: number
  lineLast: number
  /** Content span: first non-blank character .. end of content (trailing comment excluded). */
  from: number
  to: number
  /** Indentation text of the first line. */
  indent: string
  /** Key of the scope this statement sits in (`''` = root). A composite's open/close lines sit in the OUTER scope. */
  scope: string
  /** Concurrency section (0-based) inside `scope`. */
  section: number

  // direction
  dir?: string
  dirFrom?: number
  dirTo?: number

  // state declaration / desc / mention / note target
  id?: string
  idFrom?: number
  idTo?: number
  /** `state "Desc" as ID` / `ID : Desc` text and span (span excludes the quotes). */
  text?: string
  textFrom?: number
  textTo?: number
  quoted?: boolean
  /** `ID : text` — offset of the colon. */
  colonFrom?: number
  /** `state ID <<choice>>`. */
  type?: StateType
  typeFrom?: number
  typeTo?: number
  /** `state … {` opens a composite; `scopeKey` is that composite's scope key. */
  opens?: boolean
  scopeKey?: string
  /** `}` closes this scope. */
  closes?: string
  cls?: string

  // transition
  src?: EndpointRef
  dst?: EndpointRef
  label?: string
  labelFrom?: number
  labelTo?: number
  /** Offset of the `:` separating the destination from the label. */
  labelColon?: number
  arrowFrom?: number
  arrowTo?: number

  // note
  position?: string
  multi?: boolean
  /** Multi-line note: first/last text line index (between header and `end note`). */
  noteTextLines?: [number, number]

  // class / style / click references
  ref?: 'class' | 'style' | 'click'
  ids?: string[]
  idsFrom?: number
  idsTo?: number
}

export interface StateInfo {
  id: string
  /** Statements mentioning this state (any kind, including class/style/click/notes). */
  mentions: number[]
  /** Statements giving descriptions, in document order (`state "D" as X`, `X : D`). */
  descStmts: number[]
  /** The `state X <<type>>` statement, if any. */
  typeStmt?: number
  type: StateType
  /** `state X {` statement (composite). */
  openStmt?: number
  /** Scope key of the composite this state lives in (`''` = root). */
  parentScope: string
  parentSection: number
  /** First "real" mention (transition / decl / mention / desc), used as insertion anchor. */
  anchorStmt: number
  label: string
}

export interface ScopeInfo {
  key: string
  /** Composite state id (null for root). */
  id: string | null
  parent: string | null
  openStmt: number | null
  closeStmt: number | null
  sections: number
}

export interface TransitionInfo {
  index: number
  stmt: number
  src: EndpointRef
  dst: EndpointRef
  label: string
  scope: string
  section: number
}

export interface NoteInfo {
  index: number
  stmt: number
  target: string
  position: string
  text: string
}

export interface StateModel {
  text: string
  lines: StateLine[]
  eol: string
  stmts: StateStmt[]
  headerStmt: number
  /** Header keyword is `stateDiagram-v2`. */
  v2: boolean
  direction: StateDirection | null
  directionStmt: number | null
  states: Map<string, StateInfo>
  scopes: Map<string, ScopeInfo>
  transitions: TransitionInfo[]
  notes: NoteInfo[]
  /** Set when the structure could not be understood (the canvas stays read-only). */
  error: string | null
}

const COMMENT_RE = /\s%%.*$/
const ID_RE = '[^\\s:{}]+'
const DIRS = new Set(['TB', 'TD', 'BT', 'LR', 'RL'])

function splitLines(text: string): StateLine[] {
  const lines: StateLine[] = []
  let pos = 0
  while (pos <= text.length) {
    const nl = text.indexOf('\n', pos)
    if (nl === -1) {
      lines.push({ start: pos, end: text.length, eolEnd: text.length })
      break
    }
    const end = nl > pos && text[nl - 1] === '\r' ? nl - 1 : nl
    lines.push({ start: pos, end, eolEnd: nl + 1 })
    pos = nl + 1
    if (pos === text.length) {
      lines.push({ start: pos, end: pos, eolEnd: pos })
      break
    }
  }
  return lines
}

function parseEndpoint(raw: string, abs: number): EndpointRef | null {
  const lead = raw.length - raw.trimStart().length
  const body = raw.trim()
  if (!body) return null
  const from = abs + lead
  const to = from + body.length
  if (body === '[*]') return { kind: 'start', from, to, idFrom: from, idTo: to }
  const m = new RegExp(`^(${ID_RE}?)(:::[^\\s:]+)?$`).exec(body)
  if (!m || m[1] === '[*]') return null
  return {
    kind: 'state',
    id: m[1],
    from,
    to,
    idFrom: from,
    idTo: from + m[1].length,
    cls: m[2]?.slice(3)
  }
}

export function normalizeLabel(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/<br\s*\/?>/gi, '<br>')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Drops a trailing ` %% comment` unless it sits inside a `: label` (Mermaid keeps it there). */
function stripComment(content: string): string {
  const at = content.search(COMMENT_RE)
  if (at === -1) return content
  if (/(^|[^:]):(?!:)/.test(content.slice(0, at))) return content
  return content.slice(0, at)
}

interface Parsed {
  stmts: StateStmt[]
}

function parseStatements(text: string, lines: StateLine[]): Parsed & { error: string | null } {
  const stmts: StateStmt[] = []
  let error: string | null = null
  let headerSeen = false
  let i = 0
  const scopeStack: string[] = ['']
  const sectionStack: number[] = [0]
  let scopeCounter = 0

  const push = (
    s: Omit<StateStmt, 'index' | 'scope' | 'section'> & Partial<StateStmt>
  ): StateStmt => {
    const st = {
      ...s,
      index: stmts.length,
      scope: scopeStack[scopeStack.length - 1],
      section: sectionStack[sectionStack.length - 1]
    } as StateStmt
    stmts.push(st)
    return st
  }

  // Frontmatter
  if (lines.length > 0 && text.slice(lines[0].start, lines[0].end).trim() === '---') {
    let j = 1
    while (j < lines.length && text.slice(lines[j].start, lines[j].end).trim() !== '---') j++
    if (j < lines.length) {
      for (let k = 0; k <= j; k++) {
        push({
          kind: 'trivia',
          lineFirst: k,
          lineLast: k,
          from: lines[k].start,
          to: lines[k].end,
          indent: ''
        })
      }
      i = j + 1
    }
  }

  while (i < lines.length) {
    const ln = lines[i]
    const full = text.slice(ln.start, ln.end)
    const lead = full.length - full.trimStart().length
    const indent = full.slice(0, lead)
    const trimmedAll = full.trim()
    const base = { lineFirst: i, lineLast: i, indent }

    if (trimmedAll === '' || (trimmedAll.startsWith('%%') && !trimmedAll.startsWith('%%{'))) {
      push({ ...base, kind: 'trivia', from: ln.start + lead, to: ln.end })
      i++
      continue
    }
    if (trimmedAll.startsWith('%%{')) {
      // Directive; may span several lines until `}%%`.
      let j = i
      while (j < lines.length && !text.slice(lines[j].start, lines[j].end).includes('}%%')) j++
      if (j >= lines.length) j = i
      for (let k = i; k <= j; k++) {
        push({
          kind: 'trivia',
          lineFirst: k,
          lineLast: k,
          from: lines[k].start,
          to: lines[k].end,
          indent: ''
        })
      }
      i = j + 1
      continue
    }

    // Strip a trailing ` %% comment`.
    const body = stripComment(full.slice(lead)).trimEnd()
    const from = ln.start + lead
    const to = from + body.length
    const common = { ...base, from, to }

    if (!headerSeen) {
      headerSeen = true
      if (/^stateDiagram(-v2)?$/.test(body)) {
        push({ ...common, kind: 'header' })
      } else {
        push({ ...common, kind: 'other' })
        error = 'Not a state diagram header'
      }
      i++
      continue
    }

    let m: RegExpExecArray | null

    if ((m = /^direction\s+(\w+)$/.exec(body))) {
      const dirFrom = from + body.length - m[1].length
      push({ ...common, kind: 'direction', dir: m[1], dirFrom, dirTo: to })
      i++
      continue
    }

    if (body === '}') {
      const closed = scopeStack.length > 1 ? scopeStack[scopeStack.length - 1] : null
      if (closed === null) {
        error = 'Unbalanced "}"'
        push({ ...common, kind: 'other' })
      } else {
        scopeStack.pop()
        sectionStack.pop()
        push({ ...common, kind: 'close', closes: closed })
      }
      i++
      continue
    }

    if (/^--$/.test(body)) {
      if (scopeStack.length > 1) {
        sectionStack[sectionStack.length - 1] += 1
        push({ ...common, kind: 'divider' })
      } else {
        push({ ...common, kind: 'other' })
      }
      i++
      continue
    }

    if ((m = /^note\s+(left of|right of)\s+(\S+?)\s*(?::\s*(.*))?$/i.exec(body))) {
      const target = m[2]
      const idFrom = from + body.indexOf(target, 4)
      if (m[3] !== undefined) {
        const tEnd = to
        const tStart = tEnd - m[3].length
        push({
          ...common,
          kind: 'note',
          position: m[1].toLowerCase(),
          id: target,
          idFrom,
          idTo: idFrom + target.length,
          text: m[3].trim(),
          textFrom: tStart,
          textTo: tEnd,
          multi: false
        })
        i++
        continue
      }
      let j = i + 1
      while (
        j < lines.length &&
        !/^\s*end\s+note\s*$/i.test(text.slice(lines[j].start, lines[j].end))
      )
        j++
      if (j >= lines.length) {
        error = 'Unterminated note block'
        push({ ...common, kind: 'other' })
        i++
        continue
      }
      const textLines: string[] = []
      for (let k = i + 1; k < j; k++)
        textLines.push(text.slice(lines[k].start, lines[k].end).trim())
      push({
        kind: 'note',
        lineFirst: i,
        lineLast: j,
        from,
        to: lines[j].end,
        indent,
        position: m[1].toLowerCase(),
        id: target,
        idFrom,
        idTo: idFrom + target.length,
        text: textLines.join('\n'),
        multi: true,
        noteTextLines: [i + 1, j - 1]
      })
      i = j + 1
      continue
    }

    if ((m = /^(classDef|class|style|click|hide|scale|accTitle|accDescr)(?=\s|:|$)/.exec(body))) {
      const kw = m[1]
      if (kw === 'class' || kw === 'style' || kw === 'click') {
        const mm = new RegExp(`^${kw}\\s+(\\S+)`).exec(body)
        if (mm) {
          const idsFrom = from + body.indexOf(mm[1], kw.length)
          push({
            ...common,
            kind: 'ref',
            ref: kw,
            ids: mm[1].split(',').filter(Boolean),
            idsFrom,
            idsTo: idsFrom + mm[1].length
          })
          i++
          continue
        }
      }
      if (kw !== 'class' && kw !== 'style' && kw !== 'click') {
        // Multi-line accDescr { ... } blocks.
        if (kw === 'accDescr' && /\{\s*$/.test(body)) {
          let j = i + 1
          while (j < lines.length && text.slice(lines[j].start, lines[j].end).trim() !== '}') j++
          if (j < lines.length) {
            push({ ...common, kind: 'other', lineLast: j, to: lines[j].end })
            i = j + 1
            continue
          }
        }
        push({ ...common, kind: 'other' })
        i++
        continue
      }
    }

    if (body.startsWith('state ') || body.startsWith('state\t')) {
      const typeRe = '(<<\\w+>>|\\[\\[\\w+\\]\\])'
      const asM = new RegExp(
        `^state\\s+"([^"]*)"\\s+as\\s+(${ID_RE})(?:\\s*${typeRe})?\\s*(\\{)?$`
      ).exec(body)
      const plainM = new RegExp(`^state\\s+(${ID_RE})(?:\\s*${typeRe})?\\s*(\\{)?$`).exec(body)
      const mm = asM ?? plainM
      if (mm) {
        const id = asM ? asM[2] : plainM![1]
        const typeTok = asM ? asM[3] : plainM![2]
        const opens = Boolean(asM ? asM[4] : plainM![3])
        const idFrom = from + body.lastIndexOf(id, typeTok ? body.indexOf(typeTok) : body.length)
        const st: Partial<StateStmt> = { id, idFrom, idTo: idFrom + id.length }
        if (asM) {
          const q1 = from + body.indexOf('"')
          st.text = asM[1]
          st.textFrom = q1 + 1
          st.textTo = q1 + 1 + asM[1].length
          st.quoted = true
        }
        if (typeTok) {
          const tf = from + body.indexOf(typeTok, (st.idTo ?? 0) - from)
          const name = typeTok.replace(/[<>[\]]/g, '')
          st.type =
            name === 'choice'
              ? 'choice'
              : name === 'fork'
                ? 'fork'
                : name === 'join'
                  ? 'join'
                  : 'default'
          st.typeFrom = tf
          st.typeTo = tf + typeTok.length
        }
        if (opens) {
          scopeCounter += 1
          const key = `c${scopeCounter}`
          st.opens = true
          st.scopeKey = key
          const stmt = push({ ...common, kind: 'state', ...st })
          void stmt
          scopeStack.push(key)
          sectionStack.push(0)
        } else {
          push({ ...common, kind: 'state', ...st })
        }
        i++
        continue
      }
      push({ ...common, kind: 'other' })
      i++
      continue
    }

    const arrow = body.indexOf('-->')
    if (arrow !== -1) {
      const src = parseEndpoint(body.slice(0, arrow), from)
      const restAbs = from + arrow + 3
      const rest = body.slice(arrow + 3)
      const lead2 = rest.length - rest.trimStart().length
      const dm = new RegExp(`^(\\[\\*\\]|${ID_RE}?)(:::[^\\s:]+)?(?=\\s*(?::|$))`).exec(
        rest.trimStart()
      )
      if (src && dm) {
        const dstRaw = dm[0]
        const dst = parseEndpoint(dstRaw, restAbs + lead2)
        const after = rest.slice(lead2 + dstRaw.length)
        const cm = /^\s*:\s?(.*)$/.exec(after)
        if (dst) {
          const dstEnd = restAbs + lead2 + dstRaw.length
          if (dst.kind === 'start') dst.kind = 'end'
          const st: Partial<StateStmt> = {
            src,
            dst,
            arrowFrom: from + arrow,
            arrowTo: from + arrow + 3
          }
          if (cm) {
            const colonRel = after.indexOf(':')
            const labelRaw = after.slice(colonRel + 1)
            const leadL = labelRaw.length - labelRaw.trimStart().length
            const lt = labelRaw.trim()
            st.labelColon = dstEnd + colonRel
            st.label = lt
            st.labelFrom = dstEnd + colonRel + 1 + leadL
            st.labelTo = st.labelFrom + lt.length
          }
          push({ ...common, kind: 'transition', ...st })
          i++
          continue
        }
      }
      push({ ...common, kind: 'other' })
      i++
      continue
    }

    if ((m = new RegExp(`^(${ID_RE})(:::[^\\s:]+)\\s*$`).exec(body))) {
      push({
        ...common,
        kind: 'mention',
        id: m[1],
        idFrom: from,
        idTo: from + m[1].length,
        cls: m[2].slice(3)
      })
      i++
      continue
    }
    if ((m = new RegExp(`^(${ID_RE})(:::[^\\s:]+)?\\s*:\\s*(.+)$`).exec(body))) {
      const colon = body.indexOf(':', m[1].length + (m[2]?.length ?? 0))
      const textStart =
        from + colon + 1 + (body.slice(colon + 1).length - body.slice(colon + 1).trimStart().length)
      push({
        ...common,
        kind: 'desc',
        id: m[1],
        idFrom: from,
        idTo: from + m[1].length,
        cls: m[2]?.slice(3),
        text: m[3].trim(),
        textFrom: textStart,
        textTo: textStart + m[3].trim().length,
        colonFrom: from + colon
      })
      i++
      continue
    }
    if (new RegExp(`^${ID_RE}$`).test(body)) {
      push({ ...common, kind: 'mention', id: body, idFrom: from, idTo: to })
      i++
      continue
    }
    push({ ...common, kind: 'other' })
    i++
  }
  return { stmts, error }
}

export function parseStateDiagram(text: string): StateModel {
  const lines = splitLines(text)
  const firstEol = /\r?\n/.exec(text)
  const { stmts, error: parseError } = parseStatements(text, lines)
  let error = parseError
  const headerStmt = stmts.findIndex((s) => s.kind === 'header')
  if (headerStmt === -1) error ??= 'No stateDiagram header'

  const v2 = headerStmt >= 0 && /v2/.test(text.slice(stmts[headerStmt].from, stmts[headerStmt].to))
  const scopes = new Map<string, ScopeInfo>()
  scopes.set('', { key: '', id: null, parent: null, openStmt: null, closeStmt: null, sections: 1 })

  for (const s of stmts) {
    if (s.kind === 'state' && s.opens && s.scopeKey) {
      scopes.set(s.scopeKey, {
        key: s.scopeKey,
        id: s.id!,
        parent: s.scope,
        openStmt: s.index,
        closeStmt: null,
        sections: 1
      })
    }
  }
  for (const s of stmts) {
    if (s.kind === 'close' && s.closes) scopes.get(s.closes)!.closeStmt = s.index
    if (s.kind === 'divider') {
      const sc = scopes.get(s.scope)
      if (sc) sc.sections = Math.max(sc.sections, s.section + 1)
    }
  }
  for (const sc of scopes.values()) {
    if (sc.key !== '' && sc.closeStmt === null) error ??= `Unclosed composite "${sc.id}"`
  }

  const states = new Map<string, StateInfo>()
  const transitions: TransitionInfo[] = []
  const notes: NoteInfo[] = []
  let direction: StateDirection | null = null
  let directionStmt: number | null = null

  const touch = (id: string, stmt: StateStmt, real: boolean): StateInfo => {
    let info = states.get(id)
    if (!info) {
      info = {
        id,
        mentions: [],
        descStmts: [],
        type: 'default',
        parentScope: '',
        parentSection: 0,
        anchorStmt: -1,
        label: id
      }
      states.set(id, info)
    }
    info.mentions.push(stmt.index)
    if (real && info.anchorStmt === -1) info.anchorStmt = stmt.index
    if (stmt.scope !== '') {
      info.parentScope = stmt.scope
      info.parentSection = stmt.section
    }
    return info
  }

  for (const s of stmts) {
    switch (s.kind) {
      case 'direction':
        if (s.scope === '' && s.dir && DIRS.has(s.dir)) {
          direction = s.dir as StateDirection
          directionStmt = s.index
        }
        break
      case 'state': {
        // A composite's open line belongs to the OUTER scope, same as a normal declaration.
        const info = touch(s.id!, s, true)
        if (s.text !== undefined) info.descStmts.push(s.index)
        if (s.type !== undefined) {
          info.typeStmt = s.index
          info.type = s.type
        }
        if (s.opens) info.openStmt = s.index
        break
      }
      case 'desc': {
        const info = touch(s.id!, s, true)
        info.descStmts.push(s.index)
        break
      }
      case 'mention':
        touch(s.id!, s, true)
        break
      case 'transition': {
        const t: TransitionInfo = {
          index: transitions.length,
          stmt: s.index,
          src: s.src!,
          dst: s.dst!,
          label: s.label ?? '',
          scope: s.scope,
          section: s.section
        }
        transitions.push(t)
        if (s.src!.kind === 'state') touch(s.src!.id!, s, true)
        if (s.dst!.kind === 'state') touch(s.dst!.id!, s, true)
        break
      }
      case 'note':
        touch(s.id!, s, false)
        notes.push({
          index: notes.length,
          stmt: s.index,
          target: s.id!,
          position: s.position!,
          text: s.text ?? ''
        })
        break
      case 'ref':
        for (const id of s.ids ?? []) if (states.has(id)) touch(id, s, false)
        break
      default:
        break
    }
  }

  for (const info of states.values()) {
    if (info.anchorStmt === -1) info.anchorStmt = info.mentions[0]
    const descriptions = info.descStmts.map((index) => stmts[index].text ?? '').filter(Boolean)
    if (descriptions.length) info.label = descriptions.join('<br/>')
  }

  return {
    text,
    lines,
    eol: firstEol ? firstEol[0] : '\n',
    stmts,
    headerStmt,
    v2,
    direction,
    directionStmt,
    states,
    scopes,
    transitions,
    notes,
    error
  }
}

/** Label as shown in the inline editor (`<br/>` becomes a real line break). */
export function labelToPlain(label: string): string {
  return label.replace(/<br\s*\/?>/gi, '\n')
}

/** Inverse of `labelToPlain`, safe for a one-line `: text` / quoted description. */
export function plainToLabel(plain: string): string {
  return plain
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l, idx, arr) => l !== '' || (idx > 0 && idx < arr.length - 1))
    .join('<br/>')
}

/** Direction that applies inside `scope` (nearest `direction` statement, falling back to the root's). */
export function scopeDirection(model: StateModel, scope: string): StateDirection | null {
  let key: string | null = scope
  while (key !== null) {
    let found: StateDirection | null = null
    for (const s of model.stmts) {
      if (s.kind === 'direction' && s.scope === key && s.dir && DIRS.has(s.dir))
        found = s.dir as StateDirection
    }
    if (found) return found
    key = model.scopes.get(key)?.parent ?? null
  }
  return null
}
