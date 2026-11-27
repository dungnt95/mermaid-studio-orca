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
 * Maps Mermaid's sequence SVG back onto the model. Every rendered element carries
 * `data-et` + `data-id` (`iN` = index in Mermaid's message list), so the mapping goes through
 * the statements' `dbIndex` instead of counting elements. Returns null when the SVG does not
 * match the model (a render of different text is still on screen).
 */
export function locateSequence(
  model: SeqModel,
  svg: SVGSVGElement,
  container: Element
): SeqGeometry | null {
  const byDb = new Map<number, number>()
  for (const st of model.stmts) if (st.dbIndex >= 0) byDb.set(st.dbIndex, st.index)
  const dbIndexOf = (el: Element): number | null => {
    const id = el.getAttribute('data-id')
    if (!id || id[0] !== 'i') return null
    const n = Number(id.slice(1))
    return Number.isInteger(n) ? n : null
  }

  const participants = new Map<string, ParticipantGeo>()
  const geoFor = (id: string): ParticipantGeo => {
    let g = participants.get(id)
    if (!g) {
      g = { id }
      participants.set(id, g)
    }
    return g
  }

  for (const el of queryAll<SVGElement>(svg, '[data-et="participant"][data-id]')) {
    const id = el.getAttribute('data-id') as string
    const g = geoFor(id)
    if (!g.top) {
      g.top = bbox(el, container)
      g.topText = (el.querySelector('text') as SVGElement | null) ?? undefined
    }
  }
  for (const el of queryAll<SVGElement>(svg, '.actor-bottom[name]')) {
    const g = geoFor(el.getAttribute('name') as string)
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
  const lines = queryAll<SVGElement>(svg, '[data-et="message"][data-id]')
  let expectedMessages = 0
  for (const st of model.stmts) if (st.kind === 'message') expectedMessages++
  if (lines.length !== expectedMessages) return null
  for (const line of lines) {
    const n = dbIndexOf(line)
    const index = n === null ? undefined : byDb.get(n)
    if (index === undefined) return null
    const lineBox = bbox(line, container)
    let textEl: SVGElement | undefined
    let prev = line.previousElementSibling
    while (prev && !prev.classList.contains('messageText')) {
      // Text precedes its line directly; stop at another message line.
      if (prev.hasAttribute('data-et')) break
      prev = prev.previousElementSibling
    }
    if (prev?.classList.contains('messageText')) textEl = prev as SVGElement
    const textBox = textEl ? bbox(textEl, container) : undefined
    const self = line.tagName.toLowerCase() === 'path'
    rows.set(index, {
      box: unionBox(lineBox, textBox),
      y: self ? lineBox.y + lineBox.height / 2 : lineBox.cy,
      textEl,
      textBox,
      self
    })
  }

  const notes = queryAll<SVGElement>(svg, '[data-et="note"][data-id]')
  let expectedNotes = 0
  for (const st of model.stmts) if (st.kind === 'note') expectedNotes++
  if (notes.length !== expectedNotes) return null
  for (const note of notes) {
    const n = dbIndexOf(note)
    const index = n === null ? undefined : byDb.get(n)
    if (index === undefined) return null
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
  for (const g of queryAll<SVGElement>(svg, '[data-et="control-structure"][data-id]')) {
    const n = dbIndexOf(g)
    const endIdx = n === null ? undefined : byDb.get(n)
    const end = endIdx === undefined ? undefined : model.stmts[endIdx]
    if (!end || end.kind !== 'end') continue
    const owner = model.stmts[end.owner]
    if (!owner || owner.kind !== 'block') continue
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
