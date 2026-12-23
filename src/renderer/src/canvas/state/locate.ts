import { isNoteEdge, type DbData } from '../../../../core/state/gate'
import type { StateModel } from '../../../../core/state/model'

export interface LocatedState {
  el: Element
  composite: boolean
}

export interface LocatedMarker {
  el: Element
  role: 'start' | 'end'
  /** Indexes (model.transitions) of the transitions drawn from/to this marker. */
  transitions: number[]
}

export interface LocatedTransition {
  path: Element | null
  /** `g.label` of the edge label (zero-sized when the transition has no label). */
  label: Element | null
}

export interface StateLocation {
  states: Map<string, LocatedState>
  markers: Map<string, LocatedMarker>
  transitions: Map<number, LocatedTransition>
  notes: Map<number, Element>
}

const NOTE_NODE = /^(.+)----note-\d+$/

/**
 * Finds the rendered SVG elements of every state, marker, transition and note. Mermaid renders state
 * diagrams with `data-ast` on state and transition groups and `data-id` on edge labels.
 * `data` must come from the same text as `svgRoot`.
 */
export function locateState(
  svgRoot: SVGSVGElement,
  data: DbData,
  model: StateModel
): StateLocation {
  const svgId = svgRoot.getAttribute('id') ?? ''
  const byId = new Map<string, Element>()
  svgRoot.querySelectorAll('[id]').forEach((el) => byId.set(el.id, el))
  const byAst = new Map<string, Element>()
  svgRoot.querySelectorAll('[data-ast]').forEach((el) => {
    const ast = el.getAttribute('data-ast')
    if (ast) byAst.set(ast, el)
  })
  const elFor = (
    ast: string | undefined,
    domId: string | undefined,
    fallbackId: string
  ): Element | null =>
    (ast ? byAst.get(ast) : undefined) ?? byId.get(`${svgId}-${domId ?? fallbackId}`) ?? null

  const states = new Map<string, LocatedState>()
  const markers = new Map<string, LocatedMarker>()
  const notes = new Map<number, Element>()
  const noteEls = new Map<string, Element[]>()
  const shapeOf = new Map<string, string>()

  for (const n of data.nodes) {
    const shape = n.shape ?? ''
    shapeOf.set(n.id, shape)
    if (shape === 'divider' || shape === 'noteGroup') continue
    const el = elFor(n.ast, n.domId, n.id)
    if (!el) continue
    if (shape === 'stateStart' || shape === 'stateEnd') {
      markers.set(n.id, { el, role: shape === 'stateStart' ? 'start' : 'end', transitions: [] })
    } else if (shape === 'note') {
      const m = NOTE_NODE.exec(n.id)
      const target = m ? m[1] : n.id
      noteEls.set(target, [...(noteEls.get(target) ?? []), el])
    } else {
      states.set(n.id, { el, composite: shape === 'roundedWithTitle' || Boolean(n.isGroup) })
    }
  }

  const seenPerTarget = new Map<string, number>()
  model.notes.forEach((note, index) => {
    const k = seenPerTarget.get(note.target) ?? 0
    seenPerTarget.set(note.target, k + 1)
    const el = noteEls.get(note.target)?.[k]
    if (el) notes.set(index, el)
  })

  const transitions = new Map<number, LocatedTransition>()
  let index = 0
  for (const e of data.edges) {
    if (isNoteEdge(e)) continue
    const edge = (e.ast ? byAst.get(e.ast) : undefined) ?? byId.get(`${svgId}-${e.id}`) ?? null
    const path = edge?.matches('path') ? edge : (edge?.querySelector('path:not(.marker)') ?? null)
    let label: Element | null = null
    svgRoot.querySelectorAll('.edgeLabel').forEach((l) => {
      if (l.getAttribute('data-id') === e.id) label = l
    })
    transitions.set(index, { path, label })
    const startMarker = markers.get(e.start)
    if (startMarker && shapeOf.get(e.start) === 'stateStart') startMarker.transitions.push(index)
    const endMarker = markers.get(e.end)
    if (endMarker && shapeOf.get(e.end) === 'stateEnd') endMarker.transitions.push(index)
    index++
  }

  return { states, markers, transitions, notes }
}
