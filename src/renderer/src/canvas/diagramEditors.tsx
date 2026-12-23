import type { EditorView } from '@codemirror/view'
import type { ComponentType, ReactNode } from 'react'
import type { PanzoomTransform } from './adapter'
import type { DataKind } from '../../../core/dataDoc'
import { ArchitectureOverlay } from './architecture/ArchitectureOverlay'
import { DataOverlay } from './data/DataOverlay'
import { MindmapOverlay } from './mindmap/MindmapOverlay'
import { SequenceOverlay } from './sequence/SequenceOverlay'
import { StateOverlay } from './state/StateOverlay'

/**
 * Canvas editors for non-flowchart diagram kinds. Each one owns its parser, ops and overlay
 * (src/core/<kind>/**, src/renderer/src/canvas/<kind>/**) and edits the diagram only by
 * dispatching minimal text patches through `dispatchPatches` (opRunner.ts) on `editorView`,
 * so code and canvas share one undo history and the host sync is unchanged.
 */
export interface DiagramOverlayProps {
  /** Current diagram source (the selected block in Markdown files). */
  text: string
  cursorOffset?: number
  dataKind?: DataKind
  /** Rendered Mermaid SVG of `text`, null while rendering or on error. */
  svgRoot: SVGSVGElement | null
  /** `.preview-viewport` element; overlays position themselves inside it. */
  containerEl: HTMLElement | null
  panzoomTransform: PanzoomTransform
  editorView: EditorView | null | undefined
  editMode: boolean
  onEditModeChange: (next: boolean) => void
  /** Non-null locks the canvas (render error, read-only file). */
  readOnlyReason: string | null
  /** Space+drag panning in progress: ignore pointer input. */
  spacePanning: boolean
  /** Select the given source ranges in the code editor. */
  onRevealInCode?: (ranges: { from: number; to: number }[]) => void
  /** Controls to show first in the canvas mode bar (shared chrome). */
  leadingControls?: ReactNode
}

export interface DiagramEditor {
  /** Values of `detectDiagramKind` this editor handles. */
  kinds: readonly string[]
  Overlay: ComponentType<DiagramOverlayProps>
}

export const DIAGRAM_EDITORS: readonly DiagramEditor[] = [
  { kinds: ['sequenceDiagram'], Overlay: SequenceOverlay },
  { kinds: ['stateDiagram', 'stateDiagram-v2'], Overlay: StateOverlay },
  { kinds: ['mindmap'], Overlay: MindmapOverlay },
  { kinds: ['architecture', 'architecture-beta'], Overlay: ArchitectureOverlay },
  { kinds: ['json', 'json-beta', 'yaml', 'yaml-beta'], Overlay: DataOverlay }
]

export function diagramEditorFor(kind: string): DiagramEditor | null {
  return DIAGRAM_EDITORS.find((e) => e.kinds.includes(kind)) ?? null
}
