import { defaultKeymap, history, historyKeymap, redoDepth, undoDepth } from '@codemirror/commands'
import { bracketMatching, syntaxHighlighting } from '@codemirror/language'
import { forceLinting, linter, lintGutter, lintKeymap } from '@codemirror/lint'
import type { Diagnostic } from '@codemirror/lint'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import {
  Compartment,
  EditorSelection,
  EditorState,
  Text,
  Transaction,
  type ChangeSet,
  type Extension
} from '@codemirror/state'
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers
} from '@codemirror/view'
import { useEffect, useImperativeHandle, useRef } from 'react'
import { wrapDataDocument } from '../../../core/dataDoc'
import { mermaidHighlightStyle, mermaidLanguage } from '../../../core/highlight'
import { mermaidErrorToDiagnostics, mermaidWarningsToDiagnostics } from '../../../core/lint'
import { prepareMermaid } from '../../../core/mermaidPrepare'
import { canvasHighlightExtension, dispatchCanvasHighlight } from '../canvas'
import type { PositionMap } from '../layout'
import type { LintErrorSummary } from '../types'
import type { EffectiveAppearance } from './appearance'
import {
  dispatchPositions,
  positionsExtension,
  positionsField,
  sidecarLoadAnnotation
} from './positionsField'

export interface EditorPaneHandle {
  focus: () => void
  focusAndSelect: (from: number, to: number) => void
  selectRanges: (ranges: readonly { from: number; to: number }[]) => void
  getView: () => EditorView | null
  highlightRanges: (ranges: readonly { from: number; to: number }[]) => void
  setPositions: (
    positions: PositionMap,
    options?: { addToHistory?: boolean; fromSidecar?: boolean; force?: boolean }
  ) => boolean
  /** Minimal-diff replacement from outside the editor; keeps undo history. */
  applyExternal: (text: string) => boolean
}

interface EditorPaneProps {
  /** Initial document; later changes arrive through `applyExternal`. */
  text: string
  dataKind?: 'json' | 'yaml'
  readOnly: boolean
  appearance: EffectiveAppearance
  initialPositions?: PositionMap
  onChange: (nextText: string, external: boolean, changes: ChangeSet) => void
  onLintChange: (error: LintErrorSummary | null) => void
  onCursorChange: (line: number, column: number, offset: number, fromCanvasOp: boolean) => void
  onPositionsChange?: (positions: PositionMap, fromSidecar: boolean) => void
  onHistoryChange?: (depths: { undoDepth: number; redoDepth: number }) => void
  onViewReady?: (view: EditorView | null) => void
  editorRef?: React.Ref<EditorPaneHandle>
}

export function EditorPane({
  text,
  dataKind,
  readOnly,
  appearance,
  initialPositions,
  onChange,
  onLintChange,
  onCursorChange,
  onPositionsChange,
  onHistoryChange,
  onViewReady,
  editorRef
}: EditorPaneProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const themeCompartmentRef = useRef<Compartment>(new Compartment())
  const readOnlyCompartmentRef = useRef<Compartment>(new Compartment())
  const languageCompartmentRef = useRef<Compartment>(new Compartment())
  const dataKindRef = useRef(dataKind)
  const appearanceRef = useRef<EffectiveAppearance>(appearance)
  const readOnlyRef = useRef(readOnly)
  const onChangeRef = useRef(onChange)
  const onLintRef = useRef(onLintChange)
  const onCursorRef = useRef(onCursorChange)
  const onPositionsChangeRef = useRef(onPositionsChange)
  const onHistoryChangeRef = useRef(onHistoryChange)
  const onViewReadyRef = useRef(onViewReady)

  useEffect(() => {
    onChangeRef.current = onChange
    onLintRef.current = onLintChange
    onCursorRef.current = onCursorChange
    onPositionsChangeRef.current = onPositionsChange
    onHistoryChangeRef.current = onHistoryChange
    onViewReadyRef.current = onViewReady
  }, [onChange, onLintChange, onCursorChange, onPositionsChange, onHistoryChange, onViewReady])

  useImperativeHandle(
    editorRef,
    () => ({
      focus: () => {
        viewRef.current?.focus()
      },
      focusAndSelect: (from: number, to: number) => {
        const view = viewRef.current
        if (!view) return
        const clampedFrom = Math.max(0, Math.min(view.state.doc.length, from))
        const clampedTo = Math.max(clampedFrom, Math.min(view.state.doc.length, to))
        view.dispatch({
          selection: { anchor: clampedFrom, head: clampedTo },
          effects: EditorView.scrollIntoView(clampedFrom, { y: 'center' })
        })
        view.focus()
      },
      selectRanges: (ranges) => {
        const view = viewRef.current
        if (!view || ranges.length === 0) return
        const len = view.state.doc.length
        const selectionRanges = ranges.map((r) => {
          const from = Math.max(0, Math.min(len, r.from))
          const to = Math.max(from, Math.min(len, r.to))
          return EditorSelection.range(from, to)
        })
        view.dispatch({
          selection: EditorSelection.create(selectionRanges, 0),
          effects: EditorView.scrollIntoView(selectionRanges[0].from, { y: 'center' })
        })
        view.focus()
      },
      getView: () => viewRef.current,
      highlightRanges: (ranges) => {
        const view = viewRef.current
        if (view) dispatchCanvasHighlight(view, ranges)
      },
      setPositions: (positions, options) => {
        const view = viewRef.current
        if (!view) return false
        return dispatchPositions(view, positions, options)
      },
      applyExternal: (next) => {
        const view = viewRef.current
        if (!view) return false
        return applyExternalText(view, next)
      }
    }),
    []
  )

  // Mount CodeMirror once
  useEffect(() => {
    const parent = hostRef.current
    if (!parent) return

    const mermaidLinter = linter(
      async (view): Promise<Diagnostic[]> => {
        const doc = view.state.doc
        const raw = doc.toString()
        const kind = dataKindRef.current
        if (!kind && !raw.trim()) {
          onLintRef.current(null)
          return []
        }
        const wrapped = kind ? wrapDataDocument(raw, kind) : null
        const rawSource = wrapped?.mermaidSource ?? raw
        // Mermaid's mindmap parser needs a trailing newline for a header-only `mindmap`.
        const source =
          !kind && /^\s*mindmap\s*$/.test(rawSource) && !rawSource.endsWith('\n')
            ? `${rawSource}\n`
            : rawSource
        try {
          const result = await prepareMermaid(source)
          if (view.state.doc === doc && dataKindRef.current === kind) onLintRef.current(null)
          return mermaidWarningsToDiagnostics(result.warnings, doc, wrapped?.charOffset)
        } catch (err) {
          const sourceDoc = wrapped ? Text.of(source.split('\n')) : doc
          const diags = mermaidErrorToDiagnostics(err, sourceDoc).map((diag) => ({
            ...diag,
            from: Math.max(0, Math.min(doc.length, diag.from - (wrapped?.charOffset ?? 0))),
            to: Math.max(0, Math.min(doc.length, diag.to - (wrapped?.charOffset ?? 0)))
          }))
          if (view.state.doc === doc && dataKindRef.current === kind) {
            const first = diags[0]
            if (first) {
              const lineObj = doc.lineAt(first.from)
              onLintRef.current({
                message: first.message,
                from: first.from,
                to: first.to,
                line: lineObj.number,
                column: first.from - lineObj.from + 1
              })
            } else {
              onLintRef.current(null)
            }
          }
          return diags
        }
      },
      { delay: 220 }
    )

    const state = EditorState.create({
      doc: text,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        highlightSelectionMatches(),
        search({ top: true }),
        languageCompartmentRef.current.of(mermaidLanguage(dataKindRef.current)),
        syntaxHighlighting(mermaidHighlightStyle),
        lintGutter(),
        mermaidLinter,
        canvasHighlightExtension(),
        positionsExtension(initialPositions ?? {}),
        themeCompartmentRef.current.of(
          EditorView.theme({}, { dark: appearanceRef.current === 'dark' })
        ),
        readOnlyCompartmentRef.current.of(readOnlyExtensions(readOnlyRef.current)),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...lintKeymap]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const external = update.transactions.some((tr) => tr.isUserEvent('external'))
            onChangeRef.current(update.state.doc.toString(), external, update.changes)
          }
          const prevPos = update.startState.field(positionsField, false)
          const nextPos = update.state.field(positionsField, false)
          if (prevPos !== nextPos && nextPos) {
            const fromSidecar = update.transactions.some((tr) =>
              Boolean(tr.annotation(sidecarLoadAnnotation))
            )
            onPositionsChangeRef.current?.(nextPos, fromSidecar)
          }
          if (update.transactions.length > 0) {
            onHistoryChangeRef.current?.({
              undoDepth: undoDepth(update.state),
              redoDepth: redoDepth(update.state)
            })
          }
          if (update.selectionSet || update.docChanged) {
            const pos = update.state.selection.main.head
            const line = update.state.doc.lineAt(pos)
            const fromCanvasOp = update.transactions.some((tr) => tr.isUserEvent('canvas.op'))
            onCursorRef.current(
              line.number,
              pos - line.from + 1,
              update.state.selection.main.from,
              fromCanvasOp
            )
          }
        })
      ]
    })

    const view = new EditorView({ state, parent })
    viewRef.current = view
    Reflect.set(parent, '__cmView', view)
    onViewReadyRef.current?.(view)

    const pos = state.selection.main.head
    const line = state.doc.lineAt(pos)
    onCursorRef.current(line.number, pos - line.from + 1, pos, false)
    onHistoryChangeRef.current?.({ undoDepth: undoDepth(state), redoDepth: redoDepth(state) })

    return () => {
      Reflect.set(parent, '__cmView', null)
      onViewReadyRef.current?.(null)
      view.destroy()
      viewRef.current = null
    }
    // Mount once; `text` and `initialPositions` seed the first state only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    appearanceRef.current = appearance
    viewRef.current?.dispatch({
      effects: themeCompartmentRef.current.reconfigure(
        EditorView.theme({}, { dark: appearance === 'dark' })
      )
    })
  }, [appearance])

  useEffect(() => {
    if (dataKindRef.current === dataKind) return
    dataKindRef.current = dataKind
    const view = viewRef.current
    if (view) {
      view.dispatch({
        effects: languageCompartmentRef.current.reconfigure(mermaidLanguage(dataKind))
      })
      forceLinting(view)
    }
  }, [dataKind])

  useEffect(() => {
    readOnlyRef.current = readOnly
    viewRef.current?.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure(readOnlyExtensions(readOnly))
    })
  }, [readOnly])

  return <div className="editor-host" ref={hostRef} />
}

function readOnlyExtensions(readOnly: boolean): Extension {
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]
}

/** Common prefix/suffix diff applied without touching undo history. */
function applyExternalText(view: EditorView, next: string): boolean {
  const current = view.state.doc.toString()
  if (current === next) return false
  let from = 0
  const maxPrefix = Math.min(current.length, next.length)
  while (from < maxPrefix && current.charCodeAt(from) === next.charCodeAt(from)) from++
  let tail = 0
  const maxTail = maxPrefix - from
  while (
    tail < maxTail &&
    current.charCodeAt(current.length - 1 - tail) === next.charCodeAt(next.length - 1 - tail)
  ) {
    tail++
  }
  view.dispatch({
    changes: { from, to: current.length - tail, insert: next.slice(from, next.length - tail) },
    annotations: [Transaction.addToHistory.of(false)],
    userEvent: 'external.replace'
  })
  return true
}
