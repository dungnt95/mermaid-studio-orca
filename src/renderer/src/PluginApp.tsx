import { redo, undo } from '@codemirror/commands'
import type { ChangeSet } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { findBlocks, hashContent, type Block } from '../../core/fence'
import { buildModel, splitStatements } from '../../core/flow'
import { countCustomColourNodes, resetColors } from '../../core/ops'
import {
  createEmptySidecar,
  matchBlock,
  matchBlocks,
  setBlockEngine,
  type LayoutBlock,
  type LayoutMode,
  type LayoutSidecar
} from '../../core/layout'
import { detectDiagramKind } from '../../core/lint'
import type { StudioHost } from '../../host/types'
import {
  EMPTY_SELECTION,
  clonePositions,
  dispatchCanvasHighlight,
  positionsEqual,
  rangeToSelection,
  selectionToRanges,
  selectionsEqual,
  updateSidecarMode,
  updateSidecarPositions,
  updateSidecarRemovedNodes,
  updateSidecarRenamedNode,
  type CanvasSelection
} from './canvas'
import { composeBlockView, openBlockView, type BlockView } from './blockView'
import { DiagramStarter } from './components/DiagramStarter'
import { isStarterSource } from './components/starterTemplates'
import { EditorPane, type EditorPaneHandle } from './components/EditorPane'
import type { AutoLayoutChoice, LayoutChoice } from './components/LayoutPicker'
import {
  findEngineSnapshot,
  minimalChange,
  pushEngineSnapshots,
  type EngineSnapshot
} from './canvas/engineLayout'
import { PreviewPane, type PreviewPaneHandle } from './components/PreviewPane'
import { ShortcutsDialog } from './components/ShortcutsDialog'
import { TopBar, type BlockOption, type ExportKind } from './components/TopBar'
import { applyDocumentChanges, replaceDocument } from './components/docEdit'
import { dispatchPatches, runOp } from './canvas/opRunner'
import {
  readConfigLayoutFrontmatter,
  readDiagramStyle,
  withFrontmatterLayout,
  writeDiagramStyle,
  type DiagramStylePatch
} from './components/frontmatter'
import { setPositionsEffect } from './components/positionsField'
import { isolateHistory } from '@codemirror/commands'
import {
  findManualSwitchTransition,
  pushManualSwitch,
  resolveManualEntryPositions,
  type ManualSwitch
} from './canvas/manualLayout'
import { isPlainInputElement, isTypingTarget, matchAnyShortcut } from './components/shortcutMatch'
import { exportPng, exportSvg } from './export'
import type { PositionMap } from './layout'
import { SHORTCUTS } from './shortcuts'
import type {
  LintErrorSummary,
  PreviewLayoutSetting,
  PreviewLookSetting,
  PreviewSettings,
  PreviewThemeSetting
} from './types'

const KNOWN_THEMES: readonly PreviewThemeSetting[] = [
  'default',
  'dark',
  'forest',
  'neutral',
  'base',
  'classic',
  'classic-dark',
  'neo',
  'neo-dark',
  'redux',
  'redux-color',
  'redux-dark',
  'redux-dark-color',
  'auto'
]
const KNOWN_LOOKS: readonly string[] = ['classic', 'neo', 'handDrawn']
const NEW_BLOCK_TEMPLATE = 'flowchart TD\n  A[Start] --> B[Next]\n'
const SHORTCUT_KEYS = new Map(SHORTCUTS.map((s) => [s.id, s.keys]))
const EXPORT_PREPARING = 'Preparing export… try again'

/** Pre-rendered export payload: PNG bytes or the error that stopped rendering. */
type ExportPayload = ArrayBuffer | Error

function isFlowchartKind(kind: string): boolean {
  return kind === 'flowchart' || kind === 'flowchart-v2' || kind === 'graph'
}

interface BlockLayout {
  mode: LayoutMode
  engine: PreviewLayoutSetting | null
  positions: PositionMap
}

const AUTO_LAYOUT: BlockLayout = { mode: 'auto', engine: null, positions: {} }

/** Reads the saved layout of one diagram out of the in-memory sidecar. */
function loadBlockLayout(
  sidecar: LayoutSidecar,
  index: number,
  text: string,
  allBlocks?: readonly Block[]
): BlockLayout {
  if (sidecar.blocks.length === 0 || !isFlowchartKind(detectDiagramKind(text))) {
    return AUTO_LAYOUT
  }
  let matched: LayoutBlock | null
  if (allBlocks) {
    const flowBlocks = allBlocks.filter((b) => isFlowchartKind(detectDiagramKind(b.content)))
    const queries = flowBlocks.map((b) => {
      const isEditedTarget = b.index === index && b.content !== text
      const content = isEditedTarget ? text : b.content
      return {
        index: b.index,
        hash: isEditedTarget ? hashContent(text) : b.hash,
        nodeIds: () => buildModel(splitStatements(content)).nodes.keys()
      }
    })
    const targetPos = queries.findIndex((q) => q.index === index)
    if (targetPos === -1) return AUTO_LAYOUT
    matched = matchBlocks(sidecar, queries)[targetPos] ?? null
  } else {
    const nodeIds = Array.from(buildModel(splitStatements(text)).nodes.keys())
    matched = matchBlock(sidecar, { index, hash: hashContent(text), nodeIds })
  }
  if (!matched) return AUTO_LAYOUT
  return {
    mode: matched.mode,
    engine: matched.engine ?? null,
    positions: matched.mode === 'manual' ? clonePositions(matched.nodes) : {}
  }
}

function locateBlock(blocks: readonly Block[], index: number, text: string): Block | null {
  if (blocks.length === 0) return null
  const hash = hashContent(text)
  return (
    blocks.find((b) => b.index === index && b.hash === hash) ??
    blocks.find((b) => b.hash === hash) ??
    blocks[index] ??
    blocks[blocks.length - 1]
  )
}

interface InitialState {
  fileText: string
  blocks: Block[]
  blockIndex: number
  diagramText: string
  layout: BlockLayout
  blockView: BlockView | null
}

function computeInitial(host: StudioHost): InitialState {
  const { text, layout } = host.initial
  const sidecar = layout ?? createEmptySidecar()
  if (host.fileKind !== 'markdown') {
    return {
      fileText: text,
      blocks: [],
      blockIndex: 0,
      diagramText: text.replace(/\r\n?/g, '\n'),
      layout: loadBlockLayout(sidecar, 0, text),
      blockView: null
    }
  }
  const blocks = findBlocks(text)
  const first = blocks[0]
  if (!first) {
    return {
      fileText: text,
      blocks,
      blockIndex: -1,
      diagramText: '',
      layout: AUTO_LAYOUT,
      blockView: null
    }
  }
  return {
    fileText: text,
    blocks,
    blockIndex: first.index,
    diagramText: first.content,
    layout: loadBlockLayout(sidecar, first.index, first.content, blocks),
    blockView: openBlockView(text, first)
  }
}

export default function PluginApp({ host }: { host: StudioHost }): React.JSX.Element {
  const isMarkdown = host.fileKind === 'markdown'
  const dataKind = host.fileKind === 'json' || host.fileKind === 'yaml' ? host.fileKind : undefined
  const [dataStyle, setDataStyle] = useState(() => readDiagramStyle(''))
  const readOnly = host.readOnly
  const initial = useMemo(() => computeInitial(host), [host])

  const [fileText, setFileTextState] = useState(initial.fileText)
  const [blockIndex, setBlockIndexState] = useState(initial.blockIndex)
  const [diagramText, setDiagramTextState] = useState(initial.diagramText)
  const [layoutMode, setLayoutModeState] = useState<LayoutMode>(initial.layout.mode)
  const [layoutEngine, setLayoutEngineState] = useState<PreviewLayoutSetting | null>(
    initial.layout.engine
  )
  const [manualPositions, setManualPositionsState] = useState<PositionMap>(initial.layout.positions)
  const [scheme, setScheme] = useState<'light' | 'dark'>(() => host.colorScheme())
  const [splitRatio, setSplitRatio] = useState(0.46)
  const [editorView, setEditorView] = useState<EditorView | null>(null)
  const [selection, setSelection] = useState<CanvasSelection>(EMPTY_SELECTION)
  const [editMode, setEditMode] = useState(false)
  const [starterScratch, setStarterScratch] = useState(false)
  const [themeOpen, setThemeOpen] = useState(false)
  const [layoutPickerOpen, setLayoutPickerOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [historyDepth, setHistoryDepth] = useState({ undoDepth: 0, redoDepth: 0 })
  const [hasExportableSvg, setHasExportableSvg] = useState(false)
  const [svgTick, setSvgTick] = useState(0)
  const [lintError, setLintError] = useState<LintErrorSummary | null>(null)
  const [cursorPos, setCursorPos] = useState({ line: 1, column: 1, offset: 0 })
  const [notice, setNotice] = useState<string | null>(null)
  const [conflictBanner, setConflictBanner] = useState(false)

  const editorRef = useRef<EditorPaneHandle>(null)
  const previewRef = useRef<PreviewPaneHandle>(null)
  const workspaceRef = useRef<HTMLDivElement>(null)

  // Latest values for callbacks that must not close over stale state.
  const fileTextRef = useRef(initial.fileText)
  const blockIndexRef = useRef(initial.blockIndex)
  const diagramTextRef = useRef(initial.diagramText)
  const layoutModeRef = useRef<LayoutMode>(initial.layout.mode)
  const positionsRef = useRef<PositionMap>(initial.layout.positions)
  const sidecarRef = useRef<LayoutSidecar>(host.initial.layout ?? createEmptySidecar())
  const prevNodeIdsRef = useRef<string[] | null>(null)
  const blockViewRef = useRef<BlockView | null>(initial.blockView)
  const exportCacheRef = useRef<{ stamp: string; entries: Map<ExportKind, ExportPayload> }>({
    stamp: '',
    entries: new Map()
  })
  const exportPendingRef = useRef(new Map<ExportKind, string>())

  const setFileText = useCallback((v: string) => {
    fileTextRef.current = v
    setFileTextState(v)
  }, [])
  const setBlockIndex = useCallback((v: number) => {
    blockIndexRef.current = v
    setBlockIndexState(v)
  }, [])
  const setDiagramText = useCallback((v: string) => {
    diagramTextRef.current = v
    setDiagramTextState(v)
    if (isStarterSource(v)) setHasExportableSvg(false)
    if (v !== '') setStarterScratch(false)
  }, [])
  const setLayoutMode = useCallback((v: LayoutMode) => {
    layoutModeRef.current = v
    setLayoutModeState(v)
  }, [])
  const layoutEngineRef = useRef<PreviewLayoutSetting | null>(initial.layout.engine)
  /** Engine that produced each applied layout, so Cmd+Z/Cmd+Shift+Z restore the engine with it. */
  const engineSnapshotsRef = useRef<EngineSnapshot[]>([])
  /** Auto → Manual switches, so Cmd+Z/Cmd+Shift+Z flip the mode back with the positions. */
  const manualSwitchesRef = useRef<ManualSwitch[]>([])
  const setLayoutEngine = useCallback((v: PreviewLayoutSetting | null) => {
    layoutEngineRef.current = v
    setLayoutEngineState(v)
  }, [])
  const setManualPositions = useCallback((v: PositionMap) => {
    positionsRef.current = v
    setManualPositionsState(v)
  }, [])

  const emitChange = useCallback(() => {
    const sidecar = sidecarRef.current
    host.change({
      text: fileTextRef.current,
      layout: sidecar.blocks.length > 0 ? sidecar : null
    })
  }, [host])

  const persistSidecar = useCallback(
    (next: LayoutSidecar) => {
      sidecarRef.current = next
      emitChange()
    },
    [emitChange]
  )

  const blocks = useMemo(
    () =>
      !isMarkdown ? [] : fileText === initial.fileText ? initial.blocks : findBlocks(fileText),
    [fileText, initial, isMarkdown]
  )
  const blockOptions = useMemo<BlockOption[] | null>(
    () =>
      isMarkdown && blocks.length > 0
        ? blocks.map((b) => ({
            index: b.index,
            label: `#${b.index + 1} · ${detectDiagramKind(b.content)}`
          }))
        : null,
    [blocks, isMarkdown]
  )

  const diagramKind = useMemo(
    () => dataKind ?? detectDiagramKind(diagramText),
    [diagramText, dataKind]
  )
  const isArchitecture = diagramKind === 'architecture' || diagramKind === 'architecture-beta'
  const isFlowchart = isFlowchartKind(diagramKind)
  const flowParsed = useMemo(() => {
    if (!isFlowchart) return null
    const statements = splitStatements(diagramText)
    return { statements, model: buildModel(statements) }
  }, [diagramText, isFlowchart])

  const customColourCount = useMemo(
    () => (flowParsed ? countCustomColourNodes({ text: diagramText, ...flowParsed }) : 0),
    [diagramText, flowParsed]
  )

  const hasDiagram = !isMarkdown || blockIndex >= 0
  const isBlankStarter = diagramText === ''
  const showStarter = host.fileKind === 'mermaid' && !readOnly && isStarterSource(diagramText)
  const effectiveEditMode = editMode && !readOnly && !/^(json|yaml)(-beta)?$/.test(diagramKind)
  const frontmatterLayout = useMemo(
    () => (dataKind ? null : readConfigLayoutFrontmatter(diagramText)),
    [diagramText, dataKind]
  )
  // Raw data never carries Mermaid settings, even if a YAML file starts with `---`.
  const diagramStyle = useMemo(
    () => (dataKind ? dataStyle : readDiagramStyle(diagramText)),
    [dataKind, dataStyle, diagramText]
  )
  const settings = useMemo<PreviewSettings>(
    () => ({
      theme: (diagramStyle.theme && KNOWN_THEMES.some((theme) => theme === diagramStyle.theme)
        ? diagramStyle.theme
        : diagramStyle.theme
          ? 'default'
          : 'auto') as PreviewThemeSetting,
      look: (diagramStyle.look && KNOWN_LOOKS.includes(diagramStyle.look)
        ? diagramStyle.look
        : 'classic') as PreviewLookSetting,
      themeVariables: dataKind ? diagramStyle.themeVariables : undefined,
      layout: 'dagre'
    }),
    [diagramStyle, dataKind]
  )
  const effectiveLayoutEngine: PreviewLayoutSetting = layoutEngine ?? settings.layout

  // ── Host sync ───────────────────────────────────────────────────────────────

  const applyBlockView = useCallback(
    (index: number, nextFileText: string, knownBlocks?: readonly Block[]) => {
      const resolvedBlocks = index >= 0 ? (knownBlocks ?? findBlocks(nextFileText)) : []
      const block = resolvedBlocks.find((b) => b.index === index) ?? null
      const text = block?.content ?? ''
      const loaded = block
        ? loadBlockLayout(sidecarRef.current, block.index, text, resolvedBlocks)
        : AUTO_LAYOUT
      blockViewRef.current = block ? openBlockView(nextFileText, block) : null
      prevNodeIdsRef.current = null
      engineSnapshotsRef.current = []
      manualSwitchesRef.current = []
      setSelection(EMPTY_SELECTION)
      setBlockIndex(block ? block.index : -1)
      setDiagramText(text)
      setLayoutMode(loaded.mode)
      setLayoutEngine(loaded.engine)
      setManualPositions(loaded.positions)
    },
    [setBlockIndex, setDiagramText, setLayoutEngine, setLayoutMode, setManualPositions]
  )

  useEffect(() => {
    return host.onReplace((value, info) => {
      sidecarRef.current = value.layout ?? createEmptySidecar()
      setFileText(value.text)
      if (info.conflicted) setConflictBanner(true)

      if (!isMarkdown) {
        const loaded = loadBlockLayout(sidecarRef.current, 0, value.text)
        const source = value.text.replace(/\r\n?/g, '\n')
        setDiagramText(source)
        editorRef.current?.applyExternal(source)
        applyLayout(loaded)
        return
      }

      const nextBlocks = findBlocks(value.text)
      const target = locateBlock(nextBlocks, blockIndexRef.current, diagramTextRef.current)
      if (!target) {
        applyBlockView(-1, value.text, nextBlocks)
        return
      }
      if (target.index !== blockIndexRef.current || blockIndexRef.current < 0) {
        applyBlockView(target.index, value.text, nextBlocks)
        return
      }
      blockViewRef.current = openBlockView(value.text, target)
      setDiagramText(target.content)
      editorRef.current?.applyExternal(target.content)
      applyLayout(loadBlockLayout(sidecarRef.current, target.index, target.content, nextBlocks))
    })

    function applyLayout(loaded: BlockLayout): void {
      prevNodeIdsRef.current = null
      manualSwitchesRef.current = []
      setLayoutMode(loaded.mode)
      setLayoutEngine(loaded.engine)
      setManualPositions(loaded.positions)
      editorRef.current?.setPositions(loaded.positions, {
        addToHistory: false,
        fromSidecar: true
      })
    }
  }, [
    applyBlockView,
    host,
    isMarkdown,
    setDiagramText,
    setFileText,
    setLayoutEngine,
    setLayoutMode,
    setManualPositions
  ])

  useEffect(() => host.onColorScheme(setScheme), [host])

  const handleEditorChange = useCallback(
    (nextText: string, external: boolean, changes: ChangeSet) => {
      setDiagramText(nextText)
      if (external) return // onReplace already stored the exact text from the host.
      if (isMarkdown) {
        const view = blockViewRef.current
        if (!view) return
        setFileText(composeBlockView(view, nextText))
      } else {
        setFileText(applyDocumentChanges(fileTextRef.current, nextText, changes))
      }
      emitChange()
    },
    [emitChange, isMarkdown, setDiagramText, setFileText]
  )

  const handleEditorPositionsChange = useCallback(
    (positions: PositionMap, fromSidecar: boolean) => {
      if (!positionsEqual(positionsRef.current, positions)) setManualPositions(positions)
      if (fromSidecar) return
      // Undo/redo across an Auto → Manual switch flips the mode with the positions.
      const transition = findManualSwitchTransition(
        manualSwitchesRef.current,
        layoutModeRef.current,
        positions
      )
      if (transition) {
        const index = blockIndexRef.current
        const text = diagramTextRef.current
        setLayoutMode(transition.to)
        persistSidecar(
          transition.to === 'auto'
            ? updateSidecarPositions(
                sidecarRef.current,
                index,
                text,
                transition.entry.stored,
                'auto'
              )
            : updateSidecarPositions(sidecarRef.current, index, text, positions, 'manual')
        )
        return
      }
      // Undo/redo across an engine re-apply: bring the engine (picker label + sidecar) back too.
      const snap = findEngineSnapshot(engineSnapshotsRef.current, positions)
      if (snap && snap.engine !== layoutEngineRef.current) {
        setLayoutEngine(snap.engine)
        const text = diagramTextRef.current
        const index = blockIndexRef.current
        sidecarRef.current = setBlockEngine(
          sidecarRef.current,
          index,
          { index, hash: hashContent(text) },
          snap.engine
        )
      }
      persistSidecar(
        updateSidecarPositions(
          sidecarRef.current,
          blockIndexRef.current,
          diagramTextRef.current,
          positions,
          'manual'
        )
      )
    },
    [persistSidecar, setLayoutEngine, setLayoutMode, setManualPositions]
  )

  // ── Canvas selection ↔ code ────────────────────────────────────────────────

  const handleCanvasSelectionChange = useCallback((next: CanvasSelection) => {
    setSelection((cur) => (selectionsEqual(cur, next) ? cur : next))
  }, [])

  useEffect(() => {
    if (!editorView) return
    if (!flowParsed) {
      dispatchCanvasHighlight(editorView, [])
      return
    }
    dispatchCanvasHighlight(
      editorView,
      selectionToRanges(flowParsed.model, selection, { statements: flowParsed.statements })
    )
  }, [selection, editorView, flowParsed])

  // ── Manual layout ──────────────────────────────────────────────────────────

  // Track code-driven 1-to-1 node renames in Manual mode so positions stay attached.
  useEffect(() => {
    if (!flowParsed) {
      prevNodeIdsRef.current = null
      return
    }
    const nextIds = Array.from(flowParsed.model.nodes.keys())
    const prevIds = prevNodeIdsRef.current
    prevNodeIdsRef.current = nextIds
    if (!prevIds || layoutMode !== 'manual') return

    const nextSet = new Set(nextIds)
    const prevSet = new Set(prevIds)
    const removed = prevIds.filter((id) => !nextSet.has(id))
    const added = nextIds.filter((id) => !prevSet.has(id))
    if (removed.length !== 1 || added.length !== 1) return
    const [oldId] = removed
    const [newId] = added
    const cur = positionsRef.current
    if (!cur[oldId] || cur[newId]) return
    const nextPos = { ...cur, [newId]: cur[oldId] }
    delete nextPos[oldId]
    setManualPositions(nextPos)
    editorRef.current?.setPositions(nextPos, { addToHistory: false, fromSidecar: true })
    persistSidecar(
      updateSidecarRenamedNode(sidecarRef.current, blockIndexRef.current, oldId, newId)
    )
  }, [flowParsed, layoutMode, persistSidecar, setManualPositions])

  const handleSwitchLayoutMode = useCallback(
    (mode: LayoutMode, renderedPositions?: PositionMap) => {
      if (readOnly) return
      const index = blockIndexRef.current
      const text = diagramTextRef.current

      if (mode === 'manual') {
        if (layoutModeRef.current === 'manual') return
        // Auto → Manual is a switch, not a load: adopt what is on screen, replacing stored positions.
        const before = clonePositions(positionsRef.current)
        const after = resolveManualEntryPositions(before, renderedPositions)
        const stored = clonePositions(
          sidecarRef.current.blocks.find((b) => b.key.index === index)?.nodes ?? {}
        )
        const view = editorView
        if (view) {
          // One transaction = one Cmd+Z; the position listener persists the new Manual positions.
          view.dispatch({
            effects: setPositionsEffect.of(clonePositions(after)),
            annotations: isolateHistory.of('full'),
            userEvent: 'canvas.layout'
          })
        } else {
          setManualPositions(after)
          persistSidecar(updateSidecarPositions(sidecarRef.current, index, text, after, 'manual'))
        }
        setLayoutMode('manual')
        pushManualSwitch(manualSwitchesRef.current, { before, after, stored })
        return
      }

      setLayoutMode(mode)
      persistSidecar(
        updateSidecarMode(sidecarRef.current, index, text, positionsRef.current, 'auto')
      )
    },
    [editorView, persistSidecar, readOnly, setLayoutMode, setManualPositions]
  )

  /**
   * Registers an Auto → Manual transition whose CodeMirror transaction is dispatched by
   * Overlay (e.g. quick-adding a node on a non-flow side from Auto mode). Runs right before
   * `view.dispatch` so the synchronous `onPositionsChange` sees Manual mode and persists `after`,
   * while ONE Cmd+Z reverts both the op and `positionsField` back to `before` → Auto.
   */
  const handleAutoSwitchToManual = useCallback(
    (before: PositionMap, after: PositionMap) => {
      if (readOnly || layoutModeRef.current === 'manual') return
      const index = blockIndexRef.current
      const stored = clonePositions(
        sidecarRef.current.blocks.find((b) => b.key.index === index)?.nodes ?? {}
      )
      layoutModeRef.current = 'manual'
      setLayoutMode('manual')
      pushManualSwitch(manualSwitchesRef.current, {
        before: clonePositions(before),
        after: clonePositions(after),
        stored
      })
    },
    [readOnly, setLayoutMode]
  )

  const handleCommitNodeDrag = useCallback(
    (nodeId: string, position: { x: number; y: number }) => {
      if (readOnly) return
      const cur = positionsRef.current
      const next: PositionMap = {
        ...cur,
        [nodeId]: { ...cur[nodeId], x: position.x, y: position.y }
      }
      if (positionsEqual(cur, next)) return
      // The editor's position listener updates state and sidecar.
      const dispatched = editorRef.current?.setPositions(next, { addToHistory: true })
      if (!dispatched) {
        setManualPositions(next)
        persistSidecar(
          updateSidecarPositions(
            sidecarRef.current,
            blockIndexRef.current,
            diagramTextRef.current,
            next,
            'manual'
          )
        )
      }
    },
    [persistSidecar, readOnly, setManualPositions]
  )

  /** Sets (or with `null` clears) one node's custom size and centre as ONE undo step. */
  const handleCommitNodeResize = useCallback(
    (nodeId: string, box: { x: number; y: number; w: number; h: number } | null) => {
      if (readOnly) return
      const cur = positionsRef.current
      const prev = cur[nodeId]
      if (!prev && !box) return
      const next: PositionMap = { ...cur }
      if (box) next[nodeId] = { x: box.x, y: box.y, w: box.w, h: box.h }
      else if (prev) next[nodeId] = { x: prev.x, y: prev.y }
      if (positionsEqual(cur, next)) return
      const dispatched = editorRef.current?.setPositions(next, { addToHistory: true })
      if (!dispatched) {
        setManualPositions(next)
        persistSidecar(
          updateSidecarPositions(
            sidecarRef.current,
            blockIndexRef.current,
            diagramTextRef.current,
            next,
            'manual'
          )
        )
      }
    },
    [persistSidecar, readOnly, setManualPositions]
  )

  /** Moves several nodes by one shared delta as ONE undo step (group drag, subgraph drag, nudge). */
  const handleCommitNodesMove = useCallback(
    (nodeIds: readonly string[], delta: { dx: number; dy: number }) => {
      if (readOnly) return
      const cur = positionsRef.current
      const next: PositionMap = { ...cur }
      for (const id of nodeIds) {
        const p = cur[id]
        if (p) next[id] = { ...p, x: p.x + delta.dx, y: p.y + delta.dy }
      }
      if (positionsEqual(cur, next)) return
      const dispatched = editorRef.current?.setPositions(next, { addToHistory: true })
      if (!dispatched) {
        setManualPositions(next)
        persistSidecar(
          updateSidecarPositions(
            sidecarRef.current,
            blockIndexRef.current,
            diagramTextRef.current,
            next,
            'manual'
          )
        )
      }
    },
    [persistSidecar, readOnly, setManualPositions]
  )

  const handleResolvedManualPositions = useCallback(
    (merged: PositionMap) => {
      if (readOnly || positionsEqual(positionsRef.current, merged)) return
      setManualPositions(merged)
      editorRef.current?.setPositions(merged, { addToHistory: false, fromSidecar: true })
      // Seeded positions are not a user edit: keep them in memory and write them with the next
      // real change instead of sending the file back to the host on open.
      sidecarRef.current = updateSidecarPositions(
        sidecarRef.current,
        blockIndexRef.current,
        diagramTextRef.current,
        merged,
        'manual'
      )
    },
    [readOnly, setManualPositions]
  )

  const handleNodesDeleted = useCallback(
    (nodeIds: readonly string[]) => {
      if (readOnly || nodeIds.length === 0) return
      const next = clonePositions(positionsRef.current)
      let removedAny = false
      for (const id of nodeIds) {
        if (next[id]) {
          delete next[id]
          removedAny = true
        }
      }
      if (prevNodeIdsRef.current) {
        const del = new Set(nodeIds)
        prevNodeIdsRef.current = prevNodeIdsRef.current.filter((id) => !del.has(id))
      }
      if (removedAny) setManualPositions(next)
      if (sidecarRef.current.blocks.length > 0) {
        persistSidecar(
          updateSidecarRemovedNodes(sidecarRef.current, blockIndexRef.current, nodeIds)
        )
      }
    },
    [persistSidecar, readOnly, setManualPositions]
  )

  const handleSelectLayout = useCallback(
    (choice: LayoutChoice, seededPositions?: PositionMap) => {
      if (readOnly) return
      if (choice === 'manual') {
        handleSwitchLayoutMode('manual', seededPositions)
        return
      }
      const text = diagramTextRef.current
      if (isArchitecture && frontmatterLayout && editorView) {
        const engine = choice === 'elk' ? 'elk' : 'compass'
        replaceDocument(editorView, withFrontmatterLayout(text, engine), 'input.layout')
        return
      }
      setLayoutEngine(choice)
      const index = blockIndexRef.current
      if (isFlowchart) {
        const withEngine = setBlockEngine(
          sidecarRef.current,
          index,
          { index, hash: hashContent(text) },
          choice
        )
        persistSidecar(
          layoutModeRef.current !== 'auto'
            ? updateSidecarMode(withEngine, index, text, positionsRef.current, 'auto')
            : withEngine
        )
      }
      if (layoutModeRef.current !== 'auto') setLayoutMode('auto')
    },
    [
      handleSwitchLayoutMode,
      isFlowchart,
      isArchitecture,
      frontmatterLayout,
      editorView,
      persistSidecar,
      readOnly,
      setLayoutEngine,
      setLayoutMode
    ]
  )

  /** Manual mode: an engine was picked; adopt its auto-layout positions as ONE undoable step. */
  const handleApplyEngineLayout = useCallback(
    (choice: AutoLayoutChoice, positions: PositionMap, forText: string) => {
      if (readOnly || Object.keys(positions).length === 0) return
      const index = blockIndexRef.current
      const text = diagramTextRef.current
      // The layout is computed asynchronously: drop it when another block/mode was opened meanwhile.
      if (text !== forText || layoutModeRef.current !== 'manual') return
      pushEngineSnapshots(
        engineSnapshotsRef.current,
        {
          positions: clonePositions(positionsRef.current),
          engine: layoutEngineRef.current === 'elk' ? 'elk' : 'dagre'
        },
        { positions: clonePositions(positions), engine: choice }
      )
      setLayoutEngine(choice)
      sidecarRef.current = setBlockEngine(
        sidecarRef.current,
        index,
        { index, hash: hashContent(text) },
        choice
      )
      const next = clonePositions(positions)
      const view = editorView
      if (!view) {
        setManualPositions(next)
        persistSidecar(updateSidecarPositions(sidecarRef.current, index, text, next, 'manual'))
        return
      }
      const change = minimalChange(view.state.doc.toString(), withFrontmatterLayout(text, choice))
      if (!change && positionsEqual(positionsRef.current, next)) {
        persistSidecar(sidecarRef.current)
        return
      }
      // One transaction (doc change + positions effect) = one Cmd+Z; the position listener persists.
      view.dispatch({
        changes: change ?? undefined,
        effects: setPositionsEffect.of(next),
        userEvent: 'canvas.layout'
      })
    },
    [editorView, persistSidecar, readOnly, setLayoutEngine, setManualPositions]
  )

  const handleOpEffects = useCallback(
    (info: {
      opName: string
      deletedNodeIds: string[]
      renamedNodeIds: Record<string, string>
    }) => {
      const cur = positionsRef.current
      if (Object.keys(cur).length === 0) return []
      const next = clonePositions(cur)
      let changed = false
      for (const id of info.deletedNodeIds) {
        if (next[id]) {
          delete next[id]
          changed = true
        }
      }
      for (const [oldId, newId] of Object.entries(info.renamedNodeIds)) {
        if (oldId !== newId && next[oldId] && !next[newId]) {
          next[newId] = next[oldId]
          delete next[oldId]
          changed = true
        }
      }
      return changed ? [setPositionsEffect.of(next)] : []
    },
    []
  )

  const handleRevealInCode = useCallback((ranges: { from: number; to: number }[]) => {
    editorRef.current?.selectRanges(ranges)
  }, [])

  // ── Settings, undo, export ─────────────────────────────────────────────────

  const startDiagram = (source?: string): void => {
    // A host update or a paste may have reached CodeMirror before React removes the picker.
    if (!editorView || readOnly) return
    const current = editorView.state.doc.toString()
    if (!isStarterSource(current)) return
    const next = source ?? ''
    if (next !== current) {
      replaceDocument(editorView, next, 'input.template')
    }
    if (source) {
      setStarterScratch(false)
      setEditMode(true)
    } else {
      setStarterScratch(true)
    }
    editorView.focus()
  }

  const handleStyleChange = useCallback(
    (patch: DiagramStylePatch) => {
      if (!editorView || readOnly) return
      if (dataKind) {
        setDataStyle((style) => ({
          theme: patch.theme === undefined ? style.theme : patch.theme,
          look: patch.look === undefined ? style.look : patch.look,
          themeVariables:
            patch.themeVariables === undefined ? style.themeVariables : (patch.themeVariables ?? {})
        }))
        return
      }
      const next = writeDiagramStyle(diagramTextRef.current, patch)
      if (next === null) {
        setNotice('Cannot change theme: this diagram uses inline YAML config.')
        return
      }
      replaceDocument(editorView, next, 'input.theme')
    },
    [dataKind, editorView, readOnly]
  )

  const handleResetColors = useCallback(async () => {
    if (!editorView || readOnly) return
    const text = diagramTextRef.current
    const out = await runOp(text, resetColors, undefined)
    if (!out.ok) {
      setNotice(`Cannot reset colours: ${out.error}`)
      return
    }
    dispatchPatches(editorView, out.patches, { expectedDoc: text })
  }, [editorView, readOnly])

  const performUndo = useCallback(() => {
    if (isPlainInputElement(document.activeElement)) {
      document.execCommand('undo')
      return
    }
    if (editorView && !readOnly) undo(editorView)
  }, [editorView, readOnly])

  const performRedo = useCallback(() => {
    if (isPlainInputElement(document.activeElement)) {
      document.execCommand('redo')
      return
    }
    if (editorView && !readOnly) redo(editorView)
  }, [editorView, readOnly])

  const exportStamp = useCallback(
    (svgEl: SVGSVGElement): string =>
      [
        exportSvg(svgEl),
        diagramTextRef.current,
        settings.theme,
        settings.look,
        settings.layout,
        scheme,
        layoutModeRef.current,
        JSON.stringify(positionsRef.current)
      ].join('\u0000'),
    [scheme, settings]
  )

  /** Renders the payload for a PNG export ahead of time and caches it by content stamp. */
  const prepareExport = useCallback(
    async (kind: ExportKind): Promise<void> => {
      if (kind === 'svg') return
      const svgEl = previewRef.current?.getSvgElement()
      if (!svgEl) return
      const stamp = exportStamp(svgEl)
      const cache = exportCacheRef.current
      if (cache.stamp !== stamp) {
        cache.stamp = stamp
        cache.entries.clear()
      }
      if (cache.entries.has(kind) || exportPendingRef.current.get(kind) === stamp) return
      exportPendingRef.current.set(kind, stamp)
      let payload: ExportPayload
      try {
        const scale = kind === 'png-1' ? 1 : kind === 'png-2' ? 2 : 4
        const blob = await exportPng(svgEl, { scale, background: 'transparent' })
        payload = await blob.arrayBuffer()
      } catch (err) {
        payload = err instanceof Error ? err : new Error(String(err))
      }
      if (exportPendingRef.current.get(kind) === stamp) exportPendingRef.current.delete(kind)
      if (exportCacheRef.current.stamp === stamp) {
        exportCacheRef.current.entries.set(kind, payload)
        setNotice((n) => (n === EXPORT_PREPARING ? null : n))
      }
    },
    [exportStamp]
  )

  const prepareAllExports = useCallback(() => {
    for (const kind of ['png-2', 'png-1', 'png-4'] as const) void prepareExport(kind)
  }, [prepareExport])

  // Keep the 2× PNG ready once the preview has settled so Mod+Shift+E can save synchronously.
  useEffect(() => {
    if (!hasExportableSvg) return
    const t = setTimeout(() => void prepareExport('png-2'), 500)
    return () => clearTimeout(t)
  }, [hasExportableSvg, svgTick, prepareExport])

  const handleExport = useCallback(
    (kind: ExportKind): void => {
      const svgEl = previewRef.current?.getSvgElement()
      if (!svgEl) {
        setNotice('Render a valid diagram before exporting.')
        return
      }
      const baseName = isMarkdown ? `diagram-${blockIndexRef.current + 1}` : 'diagram'
      const report = (result: 'saved' | 'cancelled' | 'unavailable'): void => {
        if (result === 'unavailable') setNotice('Export is not available in this environment.')
        else if (result === 'saved') setNotice(null)
      }
      const fail = (err: unknown): void =>
        setNotice(`Export failed: ${err instanceof Error ? err.message : String(err)}`)
      // saveAs needs the click/key activation, so it is called synchronously, never after an await.
      const save = (
        request: Parameters<StudioHost['saveAs']>[0],
        onResult: (r: 'saved' | 'cancelled' | 'unavailable') => void = report
      ): void => {
        try {
          host.saveAs(request).then(onResult, fail)
        } catch (err) {
          fail(err)
        }
      }

      if (kind === 'svg') {
        save({
          suggestedName: `${baseName}.svg`,
          mimeType: 'image/svg+xml',
          data: exportSvg(svgEl)
        })
        return
      }

      const cache = exportCacheRef.current
      const payload = cache.stamp === exportStamp(svgEl) ? cache.entries.get(kind) : undefined
      if (payload === undefined) {
        setNotice(EXPORT_PREPARING)
        void prepareExport(kind)
        return
      }
      if (payload instanceof Error) {
        cache.entries.delete(kind)
        fail(payload)
        return
      }
      if (payload instanceof ArrayBuffer) {
        const scale = kind === 'png-1' ? 1 : kind === 'png-2' ? 2 : 4
        save({
          suggestedName: scale === 1 ? `${baseName}.png` : `${baseName}@${scale}x.png`,
          mimeType: 'image/png',
          data: payload.slice(0)
        })
        return
      }
    },
    [exportStamp, host, isMarkdown, prepareExport]
  )

  // ── Markdown blocks ────────────────────────────────────────────────────────

  const handleSelectBlock = useCallback(
    (index: number) => {
      if (index === blockIndexRef.current) return
      applyBlockView(index, fileTextRef.current)
    },
    [applyBlockView]
  )

  const handleInsertBlock = useCallback(() => {
    if (readOnly) return
    const base = fileTextRef.current
    const sep = base.length === 0 ? '' : base.endsWith('\n') ? '\n' : '\n\n'
    const next = `${base}${sep}\`\`\`mermaid\n${NEW_BLOCK_TEMPLATE}\`\`\`\n`
    setFileText(next)
    emitChange()
    const created = findBlocks(next)
    applyBlockView(created.length - 1, next, created)
  }, [applyBlockView, emitChange, readOnly, setFileText])

  // ── Keyboard ───────────────────────────────────────────────────────────────

  const actionsRef = useRef({
    performUndo,
    performRedo,
    handleExport,
    hasExportableSvg
  })
  useEffect(() => {
    actionsRef.current = { performUndo, performRedo, handleExport, hasExportableSvg }
  })

  useEffect(() => {
    const keys = (id: string): readonly string[] => SHORTCUT_KEYS.get(id) ?? []
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      const actions = actionsRef.current

      if (matchAnyShortcut(e, keys('undo'))) {
        if (isPlainInputElement(target) || target?.closest('.cm-content')) return
        e.preventDefault()
        actions.performUndo()
      } else if (matchAnyShortcut(e, keys('redo'))) {
        if (isPlainInputElement(target) || target?.closest('.cm-content')) return
        e.preventDefault()
        actions.performRedo()
      } else if (matchAnyShortcut(e, keys('settings'))) {
        e.preventDefault()
        setThemeOpen((v) => !v)
      } else if (matchAnyShortcut(e, keys('exportPng'))) {
        e.preventDefault()
        if (actions.hasExportableSvg) actions.handleExport('png-2')
      } else if (matchAnyShortcut(e, keys('toggleEdit'))) {
        e.preventDefault()
        setEditMode((v) => !v)
      } else if (matchAnyShortcut(e, keys('layoutPicker'))) {
        e.preventDefault()
        setLayoutPickerOpen((v) => !v)
      } else if (matchAnyShortcut(e, keys('focusEditor'))) {
        e.preventDefault()
        editorRef.current?.focus()
      } else if (matchAnyShortcut(e, keys('focusCanvas'))) {
        e.preventDefault()
        previewRef.current?.focusCanvas()
      } else if (matchAnyShortcut(e, keys('zoomIn'))) {
        e.preventDefault()
        previewRef.current?.zoomIn()
      } else if (matchAnyShortcut(e, keys('zoomOut'))) {
        e.preventDefault()
        previewRef.current?.zoomOut()
      } else if (matchAnyShortcut(e, keys('zoomReset'))) {
        e.preventDefault()
        previewRef.current?.resetZoom()
      } else if (matchAnyShortcut(e, keys('zoomFit'))) {
        e.preventDefault()
        previewRef.current?.fitToView()
      } else if (matchAnyShortcut(e, ['Mod+Shift+/'])) {
        e.preventDefault()
        setShortcutsOpen((v) => !v)
      } else if (matchAnyShortcut(e, ['?']) && !isTypingTarget(target)) {
        e.preventDefault()
        setShortcutsOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const onMove = (ev: MouseEvent): void => {
      const box = workspaceRef.current?.getBoundingClientRect()
      if (!box || box.width <= 0) return
      setSplitRatio(Math.min(0.8, Math.max(0.2, (ev.clientX - box.left) / box.width)))
    }
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [])

  return (
    <div className="app-shell">
      <TopBar
        title={dataKind?.toUpperCase() ?? (isMarkdown ? 'Markdown' : 'Mermaid')}
        blocks={blockOptions}
        blockIndex={blockIndex}
        onSelectBlock={handleSelectBlock}
        diagramKind={
          showStarter ? (isBlankStarter ? 'blank' : 'new') : hasDiagram ? diagramKind : 'none'
        }
        hasExportableSvg={hasDiagram && !showStarter && hasExportableSvg}
        readOnly={readOnly}
        diagramStyle={diagramStyle}
        undoDepth={historyDepth.undoDepth}
        redoDepth={historyDepth.redoDepth}
        themeOpen={themeOpen}
        onThemeOpenChange={setThemeOpen}
        onUndo={performUndo}
        onRedo={performRedo}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onExport={handleExport}
        onExportMenuOpen={prepareAllExports}
        onStyleChange={handleStyleChange}
        customColourCount={customColourCount}
        onResetColors={handleResetColors}
      />

      <main className="main-area">
        {notice && (
          <div className="notice-banner" data-testid="notice-banner">
            <span>{notice}</span>
            <button type="button" className="mini-btn" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        )}
        {conflictBanner && (
          <div className="conflict-banner" data-testid="conflict-banner">
            <span>
              File changed outside; overlapping edits were replaced by the outside version.
            </span>
            <div className="conflict-banner-actions">
              <button type="button" className="mini-btn" onClick={() => setConflictBanner(false)}>
                Dismiss
              </button>
            </div>
          </div>
        )}

        {hasDiagram ? (
          <div className="split-workspace" ref={workspaceRef}>
            <div className="split-left" style={{ width: `${splitRatio * 100}%` }}>
              <EditorPane
                key={blockIndex}
                text={diagramText}
                dataKind={dataKind}
                readOnly={readOnly}
                appearance={scheme}
                initialPositions={manualPositions}
                editorRef={editorRef}
                onPositionsChange={handleEditorPositionsChange}
                onHistoryChange={setHistoryDepth}
                onViewReady={setEditorView}
                onChange={handleEditorChange}
                onLintChange={setLintError}
                onCursorChange={(line, column, offset, fromCanvasOp) => {
                  setCursorPos({ line, column, offset })
                  if (!fromCanvasOp && flowParsed) {
                    handleCanvasSelectionChange(
                      rangeToSelection(flowParsed.model, offset, flowParsed.statements)
                    )
                  }
                }}
              />
            </div>

            <div
              className="split-handle"
              role="separator"
              aria-orientation="vertical"
              onMouseDown={startResize}
              title="Drag to resize editor and preview"
            />

            <div className="split-right" style={{ width: `${(1 - splitRatio) * 100}%` }}>
              {showStarter ? (
                <DiagramStarter
                  scratch={starterScratch && isBlankStarter}
                  onBrowseTemplates={() => setStarterScratch(false)}
                  onStart={startDiagram}
                />
              ) : (
                <PreviewPane
                  tabId={`block-${blockIndex}`}
                  text={diagramText}
                  dataKind={dataKind}
                  cursorOffset={cursorPos.offset}
                  diagramKind={diagramKind}
                  flowModel={flowParsed?.model}
                  settings={settings}
                  appearance={scheme}
                  editorView={editorView}
                  selection={selection}
                  onSelectionChange={handleCanvasSelectionChange}
                  editMode={effectiveEditMode}
                  onEditModeChange={(next) => setEditMode(next && !readOnly)}
                  layoutMode={layoutMode}
                  effectiveLayout={effectiveLayoutEngine}
                  frontmatterLayout={frontmatterLayout}
                  manualPositions={manualPositions}
                  layoutPickerOpen={layoutPickerOpen}
                  onLayoutPickerOpenChange={setLayoutPickerOpen}
                  onSelectLayout={handleSelectLayout}
                  onAutoSwitchToManual={handleAutoSwitchToManual}
                  onApplyEngineLayout={handleApplyEngineLayout}
                  onResolvedManualPositions={handleResolvedManualPositions}
                  onCommitNodeDrag={handleCommitNodeDrag}
                  onCommitNodeResize={handleCommitNodeResize}
                  onCommitNodesMove={handleCommitNodesMove}
                  onNodesDeleted={handleNodesDeleted}
                  onRevealInCode={handleRevealInCode}
                  opEffects={handleOpEffects}
                  onHasSvgChange={(has) => {
                    setHasExportableSvg(has)
                    setSvgTick((t) => t + 1)
                  }}
                  previewRef={previewRef}
                />
              )}
            </div>
          </div>
        ) : (
          <div className="empty-state" data-testid="empty-state">
            <div className="empty-card">
              <div className="empty-logo">◈</div>
              <h2>No Mermaid diagrams</h2>
              <p>
                This Markdown file has no <code>```mermaid</code> fenced blocks.
              </p>
              {!readOnly && (
                <div className="empty-actions">
                  <button
                    type="button"
                    className="tb-btn tb-btn-primary"
                    data-testid="insert-block"
                    onClick={handleInsertBlock}
                  >
                    Insert Mermaid block
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        <footer className="error-strip">
          {hasDiagram && !showStarter ? (
            lintError ? (
              <button
                type="button"
                className="error-strip-btn"
                onClick={() => editorRef.current?.focusAndSelect(lintError.from, lintError.to)}
                title="Jump to error in editor"
              >
                <span className="error-pill">Error</span>
                <span className="error-loc">
                  Ln {lintError.line}, Col {lintError.column}:
                </span>
                <span className="error-msg">{lintError.message}</span>
              </button>
            ) : (
              <div className="status-ok">
                <span className="ok-dot" />
                <span>Valid · {diagramKind}</span>
                <span className="status-right">
                  Ln {cursorPos.line}, Col {cursorPos.column}
                </span>
              </div>
            )
          ) : (
            <div className="status-ok">
              <span>Ready</span>
            </div>
          )}
        </footer>
      </main>

      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
    </div>
  )
}
