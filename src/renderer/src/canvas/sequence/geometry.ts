import type { SeqModel } from '../../../../core/sequence'
import { bbox, type Box } from '../adapter'

/** Hit-testing geometry of a rendered Mermaid sequence SVG, in `container` pixel coordinates. */
export interface ParticipantGeo {
  id: string
  top?: Box
  bottom?: Box
  /** Lifeline x (container px) and its vertical extent. */
  lifeline?: { x: number; y1: number; y2: number }
  /** Text element of the top box (hidden while the inline editor is open). */
  topText?: SVGElement
}

export interface RowGeo {
  /** Hit box (line + label for messages, the rect for notes). */
  box: Box
  /** y of the arrow line (messages) or the note centre. */
  y: number
  textEl?: SVGElement
  textBox?: Box
  self?: boolean
}

export interface SeqGeometry {
  participants: Map<string, ParticipantGeo>
  /** Messages and notes by statement index. */
  rows: Map<number, RowGeo>
  /** y of block start / else / end lines by statement index (when the renderer drew them). */
  tokenYs: Map<number, number>
}

function queryAll<T extends Element>(root: Element, selector: string): T[] {
  return Array.from(root.querySelectorAll<T>(selector))
}

function unionBox(a: Box, b: Box | undefined): Box {
  if (!b) return a
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  const right = Math.max(a.x + a.width, b.x + b.width)
  const bottom = Math.max(a.y + a.height, b.y + b.height)
  return { x, y, width: right - x, height: bottom - y, cx: (x + right) / 2, cy: (y + bottom) / 2 }
}

/**
 * Maps Mermaid's sequence SVG back onto the model. Mermaid v13 renders participants, messages,
 * notes and fragments in separate groups, each in source order. Returns null when the SVG does
 * not match the model (a render of different text is still on screen).
 */
export function locateSequence(
  model: SeqModel,
  svg: SVGSVGElement,
  container: Element
): SeqGeometry | null {
  const messageStmts = model.stmts.filter((st) => st.kind === 'message')
  const noteStmts = model.stmts.filter((st) => st.kind === 'note')
  const blocks = model.stmts.filter((st) => st.kind === 'block')
  const blockStmts = blocks.filter((st) => st.block !== 'rect')
  const rectStmts = blocks.filter((st) => st.block === 'rect')

  const participants = new Map<string, ParticipantGeo>()
  const geoFor = (id: string): ParticipantGeo => {
    let g = participants.get(id)
    if (!g) {
      g = { id }
      participants.set(id, g)
    }
    return g
  }

  for (const el of queryAll<SVGElement>(svg, '.actor-top[data-id]')) {
    const id = el.getAttribute('data-id') as string
    const g = geoFor(id)
    if (!g.top) {
      g.top = bbox(el, container)
      g.topText = (el.querySelector('text') as SVGElement | null) ?? undefined
    }
  }
  for (const el of queryAll<SVGElement>(svg, '.actor-bottom[data-id]')) {
    const g = geoFor(el.getAttribute('data-id') as string)
    if (!g.bottom) g.bottom = bbox(el, container)
  }
  for (const el of queryAll<SVGElement>(svg, 'line.actor-line[data-id]')) {
    const box = bbox(el, container)
    geoFor(el.getAttribute('data-id') as string).lifeline = {
      x: box.cx,
      y1: box.y,
      y2: box.y + box.height
    }
  }
  for (const a of model.actors) {
    if (!participants.get(a.id)?.top && !participants.get(a.id)?.lifeline) return null
  }

  const rows = new Map<number, RowGeo>()
  const lines = queryAll<SVGElement>(svg, 'g.message[data-ast]')
  if (lines.length !== messageStmts.length) return null
  for (const [order, group] of lines.entries()) {
    const st = messageStmts[order]
    const line = group.querySelector<SVGElement>('.messageLine0, .messageLine1')
    if (!line) return null
    const lineBox = bbox(line, container)
    const textEl = group.querySelector<SVGElement>('.messageText') ?? undefined
    const textBox = textEl ? bbox(textEl, container) : undefined
    const self = st.from_ === st.to_
    rows.set(st.index, {
      box: unionBox(lineBox, textBox),
      y: self ? lineBox.y + lineBox.height / 2 : lineBox.cy,
      textEl,
      textBox,
      self
    })
  }

  const notes = queryAll<SVGElement>(svg, 'g[data-ast^="note:"]')
  if (notes.length !== noteStmts.length) return null
  for (const [order, note] of notes.entries()) {
    const index = noteStmts[order].index
    const rect = (note.querySelector('rect.note') as SVGElement | null) ?? note
    const box = bbox(rect, container)
    rows.set(index, {
      box,
      y: box.cy,
      textEl: (note.querySelector('text.noteText') as SVGElement | null) ?? undefined,
      textBox: undefined
    })
  }

  // Block frames: top / bottom edges and the dashed dividers of else/and/option sections.
  const tokenYs = new Map<number, number>()
  for (const [order, rect] of queryAll<SVGElement>(svg, 'rect.rect[data-ast]').entries()) {
    const owner = rectStmts[order]
    if (!owner) continue
    const box = bbox(rect, container)
    tokenYs.set(owner.index, box.y)
    tokenYs.set(owner.endIndex, box.y + box.height)
  }
  for (const [order, g] of queryAll<SVGElement>(svg, 'g.fragment[data-ast]').entries()) {
    const owner = blockStmts[order]
    if (!owner) continue
    const end = model.stmts[owner.endIndex]
    if (!end || end.kind !== 'end') continue
    const hs = queryAll<SVGElement>(g, 'line.loopLine')
      .map((l) => bbox(l, container))
      .filter((b) => b.width > b.height)
    if (hs.length === 0) continue
    const sorted = hs.map((b) => b.cy).sort((a, b) => a - b)
    const top = sorted[0]
    const bottom = sorted[sorted.length - 1]
    tokenYs.set(owner.index, top)
    tokenYs.set(end.index, bottom)
    const dividers = sorted.slice(1, -1)
    if (dividers.length === owner.branches.length) {
      owner.branches.forEach((b, i) => tokenYs.set(b, dividers[i]))
    }
  }

  return { participants, rows, tokenYs }
}

/** y of each row (messages/notes) and known block line, for vertical placement. */
export function rowYs(geo: SeqGeometry): Map<number, number> {
  const out = new Map<number, number>(geo.tokenYs)
  for (const [i, r] of geo.rows) out.set(i, r.y)
  return out
}
