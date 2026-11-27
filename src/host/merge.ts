import { serializeSidecar } from '../core/layout/sidecar'
import type { DocValue } from './types'

type Hunk = { start: number; end: number; lines: string[] }

/** Largest changed-region area (lines × lines) the LCS diff will tabulate. */
const MAX_LCS_CELLS = 4e6

/** Changed ranges of `base` (half-open, line indexes) that turn it into `next`; null if too large. */
function diffHunks(base: string[], next: string[]): Hunk[] | null {
  let pre = 0
  while (pre < base.length && pre < next.length && base[pre] === next[pre]) pre++
  let suf = 0
  while (
    suf < base.length - pre &&
    suf < next.length - pre &&
    base[base.length - 1 - suf] === next[next.length - 1 - suf]
  ) {
    suf++
  }
  const a = base.slice(pre, base.length - suf)
  const b = next.slice(pre, next.length - suf)
  const n = a.length
  const m = b.length
  const hunks: Hunk[] = []
  if (n === 0 && m === 0) return hunks
  // The LCS table is (n+1)(m+1) cells; refuse huge changed regions instead of exhausting memory.
  if (n * m > MAX_LCS_CELLS) return null

  // lcs[i][j] = LCS length of a[i..] and b[j..]
  const w = m + 1
  const lcs = new Uint32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * w + j + 1] + 1
          : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1])
    }
  }

  let i = 0
  let j = 0
  let cur: Hunk | null = null
  const close = (): void => {
    if (cur) hunks.push(cur)
    cur = null
  }
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      close()
      i++
      j++
    } else if (j < m && (i === n || lcs[i * w + j + 1] >= lcs[(i + 1) * w + j])) {
      cur ??= { start: pre + i, end: pre + i, lines: [] }
      cur.lines.push(b[j++])
    } else {
      cur ??= { start: pre + i, end: pre + i, lines: [] }
      i++
      cur.end = pre + i
    }
  }
  close()
  return hunks
}

function overlaps(a: Hunk, b: Hunk): boolean {
  return (a.start < b.end && b.start < a.end) || a.start === b.start
}

function sameHunk(a: Hunk, b: Hunk): boolean {
  return (
    a.start === b.start &&
    a.end === b.end &&
    a.lines.length === b.lines.length &&
    a.lines.every((l, i) => l === b.lines[i])
  )
}

/**
 * Line-based 3-way merge. Disjoint edits combine, identical edits apply once, and overlapping
 * different edits resolve to the outside side with `conflicted: true`.
 */
export function merge3(
  base: string,
  outside: string,
  mine: string
): { text: string; conflicted: boolean } {
  if (outside === mine || mine === base) return { text: outside, conflicted: false }
  if (outside === base) return { text: mine, conflicted: false }

  const baseLines = base.split('\n')
  const outHunks = diffHunks(baseLines, outside.split('\n'))
  const mineHunks = diffHunks(baseLines, mine.split('\n'))
  if (outHunks === null || mineHunks === null) return { text: outside, conflicted: true }

  let conflicted = false
  const kept: Hunk[] = [...outHunks]
  for (const h of mineHunks) {
    const hits = outHunks.filter((o) => overlaps(o, h))
    if (hits.length === 0) kept.push(h)
    else if (!(hits.length === 1 && sameHunk(hits[0], h))) conflicted = true
  }
  kept.sort((x, y) => x.start - y.start || x.end - y.end)

  const out: string[] = []
  let pos = 0
  for (const h of kept) {
    for (; pos < h.start; pos++) out.push(baseLines[pos])
    out.push(...h.lines)
    pos = h.end
  }
  for (; pos < baseLines.length; pos++) out.push(baseLines[pos])
  return { text: out.join('\n'), conflicted }
}

function layoutKey(layout: DocValue['layout']): string {
  return layout ? serializeSidecar(layout) : ''
}

/** Text merges line-wise; the layout follows the outside file unless it was dragged locally. */
export function mergeDocValues(
  base: DocValue,
  outside: DocValue,
  mine: DocValue
): { value: DocValue; conflicted: boolean } {
  const { text, conflicted } = merge3(base.text, outside.text, mine.text)
  const layout = layoutKey(mine.layout) === layoutKey(base.layout) ? outside.layout : mine.layout
  return { value: { text, layout }, conflicted }
}
