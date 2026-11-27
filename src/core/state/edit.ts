import type { Patch } from '../patch'
import type { SnapshotEdit } from './gate'
import type { StateModel, StateStmt } from './model'

export type StateOpResult =
  | {
      ok: true
      patches: Patch[]
      /** States to select after the op (the new ones). */
      selection?: { states: string[] }
      /** How Mermaid's snapshot must change; omitted = must stay identical. */
      expect?: SnapshotEdit
    }
  | { ok: false; reason: string }

export function fail(reason: string): StateOpResult {
  return { ok: false, reason }
}

/** Accumulates patches; inserts at the same offset keep call order. */
export class PatchBuilder {
  private readonly inserts = new Map<number, string>()
  private readonly other: Patch[] = []
  private readonly deleted = new Set<number>()

  constructor(readonly m: StateModel) {}

  replace(from: number, to: number, insert: string): void {
    this.other.push({ from, to, insert })
  }

  /** Inserts `lines` (each indented with `indent`) on new lines after statement `idx`. */
  insertAfter(idx: number, lines: readonly string[], indent: string): void {
    const m = this.m
    const last = m.lines[m.stmts[idx].lineLast]
    if (last.eolEnd > last.end) {
      const eol = m.text.slice(last.end, last.eolEnd)
      this.add(last.eolEnd, lines.map((l) => indent + l + eol).join(''))
    } else {
      this.add(last.end, lines.map((l) => m.eol + indent + l).join(''))
    }
  }

  insertBefore(idx: number, lines: readonly string[], indent: string): void {
    const m = this.m
    const first = m.lines[m.stmts[idx].lineFirst]
    const eol = m.eol
    this.add(first.start, lines.map((l) => indent + l + eol).join(''))
  }

  private add(pos: number, text: string): void {
    this.inserts.set(pos, (this.inserts.get(pos) ?? '') + text)
  }

  deleteStmt(idx: number): void {
    const s = this.m.stmts[idx]
    for (let l = s.lineFirst; l <= s.lineLast; l++) this.deleted.add(l)
  }

  patches(): Patch[] {
    const m = this.m
    const out: Patch[] = [...this.other]
    for (const [pos, text] of this.inserts) out.push({ from: pos, to: pos, insert: text })
    const lines = [...this.deleted].sort((a, b) => a - b)
    let i = 0
    while (i < lines.length) {
      let j = i
      while (j + 1 < lines.length && lines[j + 1] === lines[j] + 1) j++
      const a = lines[i]
      const b = lines[j]
      const lastLine = m.lines[b]
      if (lastLine.eolEnd > lastLine.end) {
        out.push({ from: m.lines[a].start, to: lastLine.eolEnd, insert: '' })
      } else if (a > 0) {
        out.push({ from: m.lines[a - 1].end, to: lastLine.end, insert: '' })
      } else {
        out.push({ from: m.lines[a].start, to: lastLine.end, insert: '' })
      }
      i = j + 1
    }
    return out.sort((x, y) => x.from - y.from || x.to - y.to)
  }
}

export function indentUnit(m: StateModel): string {
  for (const s of m.stmts) {
    if (s.scope === '' && s.kind !== 'trivia' && s.kind !== 'header' && s.indent !== '')
      return s.indent
  }
  return '    '
}

/** Where to append a new line at the end of `scope`/`section`: after which statement, with what indent. */
export function appendAnchor(
  m: StateModel,
  scope: string,
  section: number
): { after: number; indent: string } {
  let last = -1
  for (const s of m.stmts) {
    if (s.scope === scope && s.section === section && s.kind !== 'trivia') last = s.index
  }
  const unit = indentUnit(m)
  if (last !== -1) {
    const st = m.stmts[last]
    return {
      after: last,
      indent: st.kind === 'header' ? unit : st.indent
    }
  }
  const open = m.scopes.get(scope)?.openStmt
  if (open != null) return { after: open, indent: m.stmts[open].indent + unit }
  return { after: Math.max(0, m.headerStmt), indent: unit }
}

export function scopeChain(m: StateModel, key: string): string[] {
  const chain: string[] = []
  let k: string | null = key
  while (k !== null) {
    chain.unshift(k)
    k = m.scopes.get(k)?.parent ?? null
  }
  return chain
}

/** Deepest scope containing both, and the section to append to inside it. */
export function commonScope(
  m: StateModel,
  a: { scope: string; section: number },
  b: { scope: string; section: number }
): { scope: string; section: number } {
  const ca = scopeChain(m, a.scope)
  const cb = scopeChain(m, b.scope)
  let n = 0
  while (n < ca.length && n < cb.length && ca[n] === cb[n]) n++
  const scope = ca[n - 1]
  if (scope === a.scope && scope === b.scope)
    return { scope, section: Math.min(a.section, b.section) }
  if (scope === a.scope) return { scope, section: a.section }
  if (scope === b.scope) return { scope, section: b.section }
  // Section of the composite (on a's path) that sits directly in `scope`.
  const child = ca[n]
  const open = m.scopes.get(child)?.openStmt
  return { scope, section: open != null ? m.stmts[open].section : 0 }
}

export function uniqueId(m: StateModel, base: string): string {
  let i = 1
  while (m.states.has(`${base}${i}`) || m.text.includes(`${base}${i}`)) i++
  return `${base}${i}`
}

export function scopeId(m: StateModel, scope: string): string | null {
  return scope === '' ? null : (m.scopes.get(scope)?.id ?? null)
}

/** Text of a statement's content span (single-line statements only). */
export function stmtText(m: StateModel, s: StateStmt): string {
  return m.text.slice(s.from, s.to)
}

/** Single-line statement text, or a multi-line block's trimmed lines re-indented. */
export function stmtLines(m: StateModel, s: StateStmt, innerIndent = '  '): string[] {
  if (s.lineFirst === s.lineLast) return [stmtText(m, s)]
  const out: string[] = []
  for (let l = s.lineFirst; l <= s.lineLast; l++) {
    const t = m.text.slice(m.lines[l].start, m.lines[l].end).trim()
    out.push(l === s.lineFirst || l === s.lineLast ? t : innerIndent + t)
  }
  return out
}

export function isRealMention(s: StateStmt): boolean {
  return s.kind === 'transition' || s.kind === 'state' || s.kind === 'desc' || s.kind === 'mention'
}
