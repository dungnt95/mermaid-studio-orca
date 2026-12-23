import { useEffect, useMemo, useState } from 'react'
import {
  dataEntryAtOffset,
  mapDataAst,
  wrapDataDocument,
  type DataAstEntry,
  type DataKind
} from '../../../../core/dataDoc'
import { prepareMermaid } from '../../../../core/mermaidPrepare'
import type { DiagramOverlayProps } from '../diagramEditors'
import './data.css'

/** Read-only source navigation; folding remains owned by Mermaid's interaction mount. */
export function DataOverlay({
  text,
  dataKind,
  cursorOffset,
  svgRoot,
  spacePanning,
  onRevealInCode
}: DiagramOverlayProps): null {
  const [parsed, setParsed] = useState<{
    text: string
    dataKind?: DataKind
    entries: DataAstEntry[]
  }>()
  const entries = parsed?.text === text && parsed.dataKind === dataKind ? parsed.entries : undefined

  useEffect(() => {
    let active = true
    const wrapped = dataKind ? wrapDataDocument(text, dataKind) : null
    void prepareMermaid(wrapped?.mermaidSource ?? text)
      .then((prepared) => {
        if (active)
          setParsed({
            text,
            dataKind,
            entries: mapDataAst(prepared.parse.ast, wrapped?.charOffset ?? 0, text.length)
          })
      })
      .catch(() => {
        if (active) setParsed({ text, dataKind, entries: [] })
      })
    return () => {
      active = false
    }
  }, [text, dataKind])

  const index = useMemo(() => {
    if (!svgRoot || !entries) return
    const byId = new Map(entries.map((entry) => [entry.id, entry]))
    const elements = Array.from(
      svgRoot.querySelectorAll<SVGElement>('.json-row[data-ast], .json-box[data-ast]')
    )
    const byElementId = new Map<string, SVGElement>()
    for (const el of elements) {
      const id = el.getAttribute('data-ast')
      if (id && (!byElementId.has(id) || el.classList.contains('json-row'))) byElementId.set(id, el)
    }
    return { byId, byElementId }
  }, [entries, svgRoot])

  useEffect(() => {
    if (!entries || !index || cursorOffset === undefined) return
    const { byId, byElementId } = index
    let selected = dataEntryAtOffset(entries, cursorOffset)
    while (selected && !byElementId.has(selected.id))
      selected = selected.parentId ? byId.get(selected.parentId) : undefined
    const highlighted = selected && byElementId.get(selected.id)
    highlighted?.classList.add('data-overlay-selected')
    return () => highlighted?.classList.remove('data-overlay-selected')
  }, [entries, index, cursorOffset])

  useEffect(() => {
    if (!svgRoot || !index) return
    const { byId } = index
    const click = (event: MouseEvent): void => {
      if (spacePanning || !(event.target instanceof Element)) return
      const target = event.target.closest<SVGElement>('.json-row[data-ast], .json-box[data-ast]')
      if (!target || !svgRoot.contains(target)) return
      const entry = byId.get(target.getAttribute('data-ast') ?? '')
      if (!entry) return
      const key = event.target.closest('.json-key')
      const value = event.target.closest('.json-value')
      const range = key
        ? (entry.keyRange ?? entry.valueRange)
        : value || target.classList.contains('json-box')
          ? entry.valueRange
          : entry.range
      if (range) onRevealInCode?.([range])
    }
    svgRoot.addEventListener('click', click)
    return () => svgRoot.removeEventListener('click', click)
  }, [svgRoot, index, onRevealInCode, spacePanning])

  return null
}
