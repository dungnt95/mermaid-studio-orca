import type { EditorView } from '@codemirror/view'
import Panzoom from '@panzoom/panzoom'
import type { PanzoomObject } from '@panzoom/panzoom'
import { resizeLabels } from '../resizeLabels'
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { wrapDataDocument, type DataKind } from '../../../core/dataDoc'
import { compareModel, extractDb, type ExtractedFlowDb, type FlowModel } from '../../../core/flow'
import type { LayoutMode } from '../../../core/layout'
import * as flowOps from '../../../core/ops'
import {
  Overlay,
  locate,
  type CanvasSelection,
  type LocateResult,
  type OverlayProps,
  type PanzoomTransform
} from '../canvas'
import { STUDIO_FIXED_LAYOUT, seedPositionsFromSvg, type PositionMap } from '../layout'
import { computeEngineLayout } from '../canvas/engineLayout'
import { renderMermaid } from '../mermaidRender'
import { shortcutKeys } from '../shortcuts'
import type { PreviewLayoutSetting, PreviewSettings, ViewportState } from '../types'
import { resolveCanvasSurface, resolveDiagramTheme, type EffectiveAppearance } from './appearance'
import {
  LayoutModeToggle,
  LayoutPicker,
  type AutoLayoutChoice,
  type LayoutChoice
} from './LayoutPicker'
import { classifyWheel, isWheelNativeTarget } from './wheelPan'
import { diagramEditorFor } from '../canvas/diagramEditors'

// Dot grid: 3 × MANUAL_GRID_SIZE (8) canvas units; coarsened ×2 below this on-screen step.
const GRID_BASE_SIZE = 24
const GRID_MIN_SCREEN_STEP = 12

export interface PreviewPaneHandle {
  zoomIn: () => void
  zoomOut: () => void
  resetZoom: () => void
  fitToView: () => void
  focusCanvas: () => void
  getSvgElement: () => SVGSVGElement | null
}
interface PreviewPaneProps {
  tabId: string
  text: string
  dataKind?: DataKind
  cursorOffset?: number
  diagramKind: string
  flowModel?: FlowModel
  settings: PreviewSettings
  appearance: EffectiveAppearance
  editorView: EditorView | null
  selection: CanvasSelection
  onSelectionChange: (next: CanvasSelection) => void
  editMode: boolean
  onEditModeChange: (next: boolean) => void
  layoutMode: LayoutMode
  effectiveLayout: PreviewLayoutSetting
  frontmatterLayout?: PreviewLayoutSetting | null
  manualPositions: PositionMap
  layoutPickerOpen: boolean
  onLayoutPickerOpenChange: (open: boolean) => void
  onSelectLayout: (choice: LayoutChoice, seededPositions?: PositionMap) => void
  onAutoSwitchToManual?: (before: PositionMap, after: PositionMap) => void
  /** Manual mode: an engine was picked; `positions` are its auto-layout node centres. */
  onApplyEngineLayout?: (
    choice: AutoLayoutChoice,
    positions: PositionMap,
    /** Diagram text the layout was computed for; the host drops results for a different block. */
    forText: string
  ) => void
  onResolvedManualPositions?: (positions: PositionMap) => void
  onCommitNodeDrag?: (nodeId: string, position: { x: number; y: number }) => void
  onCommitNodeResize?: (
    nodeId: string,
    box: { x: number; y: number; w: number; h: number } | null
  ) => void
  onCommitNodesMove?: (nodeIds: readonly string[], delta: { dx: number; dy: number }) => void
  onNodesDeleted?: (nodeIds: readonly string[]) => void
  onRevealInCode?: (ranges: { from: number; to: number }[]) => void
  opEffects?: OverlayProps['opEffects']
  onHasSvgChange?: (hasSvg: boolean) => void
  previewRef?: React.Ref<PreviewPaneHandle>
}

function isFlowchartKind(kind: string): boolean {
  return kind === 'flowchart' || kind === 'flowchart-v2' || kind === 'graph'
}

export function PreviewPane({
  tabId,
  text,
  dataKind,
  cursorOffset,
  diagramKind,
  flowModel,
  settings,
  appearance,
  editorView,
  selection,
  onSelectionChange,
  editMode,
  onEditModeChange,
  layoutMode,
  effectiveLayout,
  frontmatterLayout,
  manualPositions,
  layoutPickerOpen,
  onLayoutPickerOpenChange,
  onSelectLayout,
  onAutoSwitchToManual,
  onApplyEngineLayout,
  onResolvedManualPositions,
  onCommitNodeDrag,
  onCommitNodeResize,
  onCommitNodesMove,
  onNodesDeleted,
  onRevealInCode,
  opEffects,
  onHasSvgChange,
  previewRef
}: PreviewPaneProps): React.JSX.Element {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [viewportEl, setViewportEl] = useState<HTMLDivElement | null>(null)
  const setViewportRef = useCallback((el: HTMLDivElement | null) => {
    viewportRef.current = el
    setViewportEl(el)
  }, [])
  const stageRef = useRef<HTMLDivElement>(null)
  const svgHostRef = useRef<HTMLDivElement>(null)
  const pzRef = useRef<PanzoomObject | null>(null)
  const viewportByTabRef = useRef<Map<string, ViewportState>>(new Map())
  const fittedTabsRef = useRef<Set<string>>(new Set())
  const activeTabRef = useRef<string>(tabId)
  const renderSeqRef = useRef<number>(0)
  const flowModelRef = useRef<FlowModel | undefined>(flowModel)
  const diagramKindRef = useRef<string>(diagramKind)
  const dagreSeedsByTabRef = useRef<Map<string, PositionMap>>(new Map())
  const prevRenderKeyRef = useRef<{ tabId: string; text: string }>({ tabId, text })
  const onResolvedManualRef = useRef(onResolvedManualPositions)
  const onHasSvgChangeRef = useRef(onHasSvgChange)

  useEffect(() => {
    flowModelRef.current = flowModel
    diagramKindRef.current = diagramKind
    onResolvedManualRef.current = onResolvedManualPositions
    onHasSvgChangeRef.current = onHasSvgChange
  }, [flowModel, diagramKind, onResolvedManualPositions, onHasSvgChange])
  const [scalePercent, setScalePercent] = useState<number>(100)
  const [panzoomTransform, setPanzoomTransform] = useState<PanzoomTransform>({
    x: 0,
    y: 0,
    scale: 1
  })
  const [renderResult, setRenderResult] = useState<{
    tabId: string
    hasSvg: boolean
    error: string | null
    svgEl: SVGSVGElement | null
    located: LocateResult | null
    extractedDb: ExtractedFlowDb | null
    gateReason: string | null
  }>({
    tabId,
    hasSvg: false,
    error: null,
    svgEl: null,
    located: null,
    extractedDb: null,
    gateReason: null
  })
  const [isRendering, setIsRendering] = useState<boolean>(false)
  const [spacePressed, setSpacePressed] = useState<boolean>(false)
  const effectiveTheme = resolveDiagramTheme(settings.theme, appearance)
  const canvasSurface = resolveCanvasSurface(effectiveTheme)

  const isData = /^(json|yaml)(-beta)?$/.test(diagramKind)
  const isArchitecture = diagramKind === 'architecture' || diagramKind === 'architecture-beta'
  const source = useMemo(
    () => (dataKind ? wrapDataDocument(text, dataKind).mermaidSource : text),
    [text, dataKind]
  )
  // A fold is a view, never a CodeMirror edit. Mermaid writes view directives to this
  // temporary copy (before YAML, after JSON); discard them when the real source changes.
  const [fold, setFold] = useState<{ tabId: string; base: string; source: string }>()
  const [depthChoice, setDepthChoice] = useState<{ tabId: string; depth: number }>()
  const renderSource =
    isData && fold?.tabId === tabId && fold.base === source ? fold.source : source
  const estimatedNodeCount = useMemo(() => {
    if (flowModel) return flowModel.nodes.size
    let count = 1
    // Count entries in minified arrays and objects as well as block-style YAML.
    const entry = isData ? /:|,(?!\s*"[^"\n]*"\s*:)|^[ \t]*-\s/gm : /\n/g
    while (entry.test(text) && count <= 250) count++
    return count
  }, [text, isData, flowModel])
  const depth = depthChoice?.tabId === tabId ? depthChoice.depth : estimatedNodeCount > 80 ? 2 : 0
  const renderDelayMs = estimatedNodeCount > 250 ? 750 : estimatedNodeCount > 120 ? 450 : 200
  const activeAutoLayout = frontmatterLayout ?? effectiveLayout
  const showLargeElkWarning = activeAutoLayout === 'elk' && estimatedNodeCount > 120

  const hasValidSvg = renderResult.tabId === tabId && renderResult.hasSvg
  const renderError = renderResult.tabId === tabId ? renderResult.error : null

  const resetZoom = useCallback(() => {
    const pz = pzRef.current
    if (!pz) return
    pz.zoom(1, { animate: false })
    pz.pan(0, 0, { animate: false })
    setScalePercent(100)
  }, [])

  const fitToView = useCallback(() => {
    const pz = pzRef.current
    const viewport = viewportRef.current
    const svg = svgHostRef.current?.querySelector('svg')
    if (!pz || !viewport || !svg) return

    const vw = viewport.clientWidth
    const vh = viewport.clientHeight
    if (vw <= 0 || vh <= 0) return

    // Measure SVG natural size at current scale
    const currentScale = pz.getScale() || 1
    const rect = svg.getBoundingClientRect()
    const natW = rect.width / currentScale
    const natH = rect.height / currentScale
    if (natW <= 0 || natH <= 0) return

    const pad = 40
    const targetScale = Math.min(1, Math.max(0.2, Math.min((vw - pad) / natW, (vh - pad) / natH)))
    pz.zoom(targetScale, { animate: false })
    pz.pan(0, 0, { animate: false })
    setScalePercent(Math.round(targetScale * 100))
  }, [])

  const handlePanBy = useCallback((dx: number, dy: number) => {
    const pz = pzRef.current
    if (!pz) return
    const cur = pz.getPan()
    pz.pan(cur.x + dx, cur.y + dy, { animate: false })
  }, [])

  const seedCurrentSvgPositions = useCallback((): PositionMap | null => {
    const svgEl = svgHostRef.current?.querySelector('svg')
    if (svgEl) return seedPositionsFromSvg(svgEl)
    return dagreSeedsByTabRef.current.get(tabId) ?? null
  }, [tabId])
  useImperativeHandle(
    previewRef,
    () => ({
      zoomIn: () => pzRef.current?.zoomIn(),
      zoomOut: () => pzRef.current?.zoomOut(),
      resetZoom,
      fitToView,
      focusCanvas: () => viewportRef.current?.focus(),
      getSvgElement: () => svgHostRef.current?.querySelector('svg') ?? null
    }),
    [resetZoom, fitToView]
  )
  // Dot grid lives in canvas space: size/offset follow the panzoom transform via CSS vars.
  const updateGrid = useCallback(() => {
    const viewport = viewportRef.current
    const svg = svgHostRef.current?.querySelector('svg')
    if (!viewport) return
    const scale = pzRef.current?.getScale() || 1
    // Fine layer step f in [MIN, BASE] (or >BASE when zoomed in); the coarser layer is 2f.
    // t = log2(BASE/f) crossfades the layers, and each layer's alpha is scaled so
    // ink per area stays constant (alpha ∝ step², total = BASE² reference density).
    let fine = GRID_BASE_SIZE * scale
    while (fine < GRID_MIN_SCREEN_STEP) fine *= 2
    const t = fine < GRID_BASE_SIZE ? Math.log2(GRID_BASE_SIZE / fine) : 0
    const ratio = fine / GRID_BASE_SIZE
    const alphaFine = Math.min(1, (1 - t) * ratio * ratio)
    const alphaCoarse = Math.min(1, t * 4 * ratio * ratio)
    let ox = 0
    let oy = 0
    if (svg) {
      const vr = viewport.getBoundingClientRect()
      const sr = svg.getBoundingClientRect()
      const vb = svg.viewBox.baseVal
      const k = vb && vb.width > 0 ? sr.width / vb.width : scale
      ox = sr.left - vr.left - (vb ? vb.x * k : 0)
      oy = sr.top - vr.top - (vb ? vb.y * k : 0)
    }
    const wrap = (v: number, step: number): number => (((v % step) + step) % step) - step / 2
    const style = viewport.style
    style.setProperty('--grid-size', `${fine}px`)
    style.setProperty('--grid-x', `${wrap(ox, fine)}px`)
    style.setProperty('--grid-y', `${wrap(oy, fine)}px`)
    style.setProperty('--grid-size-2', `${fine * 2}px`)
    style.setProperty('--grid-x-2', `${wrap(ox, fine * 2)}px`)
    style.setProperty('--grid-y-2', `${wrap(oy, fine * 2)}px`)
    style.setProperty('--grid-a', `${(alphaFine * 100).toFixed(1)}%`)
    style.setProperty('--grid-a-2', `${(alphaCoarse * 100).toFixed(1)}%`)
  }, [])

  // Initialize @panzoom/panzoom once
  useEffect(() => {
    const viewport = viewportRef.current
    const stage = stageRef.current
    if (!viewport || !stage) return

    const pz = Panzoom(stage, {
      maxScale: 8,
      minScale: 0.15,
      step: 0.18,
      canvas: true,
      animate: false,
      cursor: 'default'
    })
    pzRef.current = pz

    const onZoom = (e: Event): void => {
      updateGrid()
      const detail = (e as CustomEvent<{ scale: number; x: number; y: number }>).detail
      if (detail) {
        setScalePercent(Math.round(detail.scale * 100))
        setPanzoomTransform({ scale: detail.scale, x: detail.x, y: detail.y })
        viewportByTabRef.current.set(activeTabRef.current, {
          scale: detail.scale,
          x: detail.x,
          y: detail.y
        })
      }
    }
    const onPan = (e: Event): void => {
      updateGrid()
      const detail = (e as CustomEvent<{ scale: number; x: number; y: number }>).detail
      if (detail) {
        setPanzoomTransform({ scale: detail.scale, x: detail.x, y: detail.y })
        viewportByTabRef.current.set(activeTabRef.current, {
          scale: detail.scale,
          x: detail.x,
          y: detail.y
        })
      }
    }
    const onWheel = (e: WheelEvent): void => {
      if (isWheelNativeTarget(e.target)) return
      e.preventDefault()
      const action = classifyWheel(e, pz.getScale(), viewport.clientWidth, viewport.clientHeight)
      if (action.kind === 'zoom') {
        pz.zoomWithWheel(e)
        return
      }
      const cur = pz.getPan()
      pz.pan(cur.x + action.dx, cur.y + action.dy, { relative: false, animate: false })
    }
    const onScroll = (): void => {
      if (viewport.scrollLeft !== 0) viewport.scrollLeft = 0
      if (viewport.scrollTop !== 0) viewport.scrollTop = 0
    }

    stage.addEventListener('panzoomchange', onZoom)
    window.addEventListener('resize', updateGrid)
    updateGrid()
    stage.addEventListener('panzoompan', onPan)
    viewport.addEventListener('wheel', onWheel, { passive: false })
    viewport.addEventListener('scroll', onScroll)

    return () => {
      window.removeEventListener('resize', updateGrid)
      stage.removeEventListener('panzoomchange', onZoom)
      stage.removeEventListener('panzoompan', onPan)
      viewport.removeEventListener('wheel', onWheel)
      viewport.removeEventListener('scroll', onScroll)
      pz.destroy()
      pzRef.current = null
    }
  }, [updateGrid])

  // Re-anchor the grid when a new SVG is rendered (no panzoom event fires then).
  useEffect(() => {
    updateGrid()
  }, [renderResult.svgEl, updateGrid])

  // Space + drag affordance
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code !== 'Space') return
      const target = e.target as HTMLElement | null
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          Boolean(target.closest('.cm-editor')))
      if (!inEditable) {
        e.preventDefault()
        setSpacePressed(true)
      }
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code === 'Space') setSpacePressed(false)
    }
    const onBlur = (): void => setSpacePressed(false)

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  // Preserve/restore viewport when switching tabs (panzoom DOM only)
  useEffect(() => {
    const prevTab = activeTabRef.current
    const pz = pzRef.current
    if (prevTab !== tabId && pz) {
      const pan = pz.getPan()
      viewportByTabRef.current.set(prevTab, {
        scale: pz.getScale(),
        x: pan.x,
        y: pan.y
      })
      activeTabRef.current = tabId

      if (svgHostRef.current) {
        svgHostRef.current.innerHTML = ''
      }

      const saved = viewportByTabRef.current.get(tabId)
      if (saved) {
        pz.zoom(saved.scale, { animate: false })
        pz.pan(saved.x, saved.y, { animate: false })
        setPanzoomTransform({ scale: saved.scale, x: saved.x, y: saved.y })
        setScalePercent(Math.round(saved.scale * 100))
      } else {
        pz.zoom(1, { animate: false })
        pz.pan(0, 0, { animate: false })
        setPanzoomTransform({ scale: 1, x: 0, y: 0 })
        setScalePercent(100)
      }
    } else {
      activeTabRef.current = tabId
    }
  }, [tabId])

  // Debounced Mermaid render with a longer quiet period for large diagrams.
  useEffect(() => {
    const seq = ++renderSeqRef.current
    const trimmed = renderSource.trim()

    const prevKey = prevRenderKeyRef.current
    const onlyLayoutChanged = prevKey.tabId === tabId && prevKey.text === text && Boolean(trimmed)
    prevRenderKeyRef.current = { tabId, text }
    const delayMs = !trimmed || onlyLayoutChanged ? 0 : renderDelayMs

    const timer = window.setTimeout(async () => {
      if (seq !== renderSeqRef.current) return
      if (!trimmed) {
        if (svgHostRef.current) svgHostRef.current.innerHTML = ''
        onHasSvgChangeRef.current?.(false)
        setRenderResult({
          tabId,
          hasSvg: false,
          error: null,
          svgEl: null,
          located: null,
          extractedDb: null,
          gateReason: null
        })
        setIsRendering(false)
        return
      }
      setIsRendering(true)
      const isFlow = isFlowchartKind(diagramKindRef.current)
      const useStudioFixed = isFlow && layoutMode === 'manual'
      const renderId = `ms-svg-${seq}-${Date.now()}`

      try {
        const config = {
          look: settings.look,
          theme: effectiveTheme,
          ...(settings.themeVariables && { themeVariables: settings.themeVariables }),
          ...(isData && depth ? { json: { collapseDepth: depth } } : {}),
          layout: useStudioFixed
            ? STUDIO_FIXED_LAYOUT
            : activeAutoLayout === 'elk'
              ? 'elk'
              : isArchitecture
                ? 'compass'
                : undefined
        }
        const manual = useStudioFixed
          ? { positions: manualPositions, seedPositions: dagreSeedsByTabRef.current.get(tabId) }
          : undefined
        const mermaidInput =
          diagramKindRef.current === 'mindmap' && !renderSource.endsWith('\n')
            ? `${renderSource}\n`
            : renderSource
        let result = await renderMermaid(renderId, mermaidInput, config, manual)
        if (seq !== renderSeqRef.current) return
        const host = svgHostRef.current
        let svgEl: SVGSVGElement | null = null
        if (host) {
          host.innerHTML = result.svg
          svgEl = host.querySelector('svg')
          if (svgEl && manual) {
            const taller = resizeLabels(svgEl, manual.positions)
            if (taller) {
              // Re-route against the actual wrapped height, without writing to the file on open.
              result = await renderMermaid(renderId, text, config, { ...manual, positions: taller })
              if (seq !== renderSeqRef.current) return
              host.innerHTML = result.svg
              svgEl = host.querySelector('svg')
              if (svgEl) resizeLabels(svgEl, taller)
            }
          }
          result.bindFunctions?.(
            host,
            isData
              ? {
                  source: renderSource,
                  rerender: async (next: string) => {
                    if (seq === renderSeqRef.current) setFold({ tabId, base: source, source: next })
                  }
                }
              : undefined
          )
          if (svgEl) {
            const vb = svgEl.getAttribute('viewBox')
            if (vb) {
              const parts = vb
                .trim()
                .split(/[\s,]+/)
                .map(Number)
              if (
                parts.length === 4 &&
                parts.every((n) => Number.isFinite(n)) &&
                parts[2] > 0 &&
                parts[3] > 0
              ) {
                svgEl.style.width = `${parts[2]}px`
                svgEl.style.height = `${parts[3]}px`
                svgEl.style.maxWidth = 'none'
              }
            }
          }
        }

        if (svgEl && !fittedTabsRef.current.has(tabId)) {
          fittedTabsRef.current.add(tabId)
          fitToView()
        }

        let located: LocateResult | null = null
        let extractedDb: ExtractedFlowDb | null = null
        let gateReason: string | null = null

        if (svgEl && isFlow) {
          try {
            extractedDb = await extractDb(text)
            if (seq !== renderSeqRef.current) return
            located = locate(svgEl, extractedDb, svgEl.getAttribute('id') ?? undefined)
            const renderedPositions = seedPositionsFromSvg(svgEl)
            if (!useStudioFixed) {
              dagreSeedsByTabRef.current.set(tabId, renderedPositions)
            } else {
              // Persist resolved positions for newly added nodes that lacked a manual coordinate
              const missingEntries = Object.entries(renderedPositions).filter(
                ([id]) => manualPositions[id] === undefined
              )
              if (missingEntries.length > 0) {
                const merged: PositionMap = { ...manualPositions }
                for (const [id, pos] of missingEntries) {
                  merged[id] = pos
                }
                onResolvedManualRef.current?.(merged)
              }
            }

            const modelSnapshot = flowModelRef.current
            if (modelSnapshot) {
              const cmp = compareModel(modelSnapshot, extractedDb)
              if (!cmp.ok) {
                gateReason = `Model mismatch (${cmp.diffs[0]?.kind ?? 'diff'})`
              }
            }
          } catch (gateErr) {
            gateReason = gateErr instanceof Error ? gateErr.message : String(gateErr)
          }
        }

        onHasSvgChangeRef.current?.(Boolean(svgEl))
        setRenderResult({
          tabId,
          hasSvg: true,
          error: null,
          svgEl,
          located,
          extractedDb,
          gateReason
        })
      } catch (err) {
        if (seq !== renderSeqRef.current) return
        const msg =
          err instanceof Error && 'shortMessage' in err
            ? String(err.shortMessage)
            : err instanceof Error
              ? err.message
              : String(err)
        setRenderResult((prev) => ({
          tabId,
          hasSvg: prev.tabId === tabId ? prev.hasSvg : false,
          error: msg,
          svgEl: prev.tabId === tabId ? prev.svgEl : null,
          located: prev.tabId === tabId ? prev.located : null,
          extractedDb: prev.tabId === tabId ? prev.extractedDb : null,
          gateReason: prev.tabId === tabId ? prev.gateReason : null
        }))
      } finally {
        if (seq === renderSeqRef.current) {
          setIsRendering(false)
        }
      }
    }, delayMs)

    return () => {
      renderSeqRef.current = seq + 1
      window.clearTimeout(timer)
    }
  }, [
    tabId,
    text,
    source,
    renderSource,
    depth,
    isData,
    isArchitecture,
    settings,
    activeAutoLayout,
    appearance,
    effectiveTheme,
    fitToView,
    layoutMode,
    manualPositions,
    renderDelayMs
  ])
  const kindEditor = diagramEditorFor(diagramKind)
  const readOnlyReason =
    !isFlowchartKind(diagramKind) && !kindEditor
      ? `Visual editing is not available for ${diagramKind} diagrams yet`
      : renderError && hasValidSvg
        ? 'Fix syntax errors before editing visually'
        : renderResult.tabId === tabId
          ? renderResult.gateReason
          : null
  return (
    <section className="preview-pane" data-canvas-theme={canvasSurface}>
      <div className="preview-toolbar">
        <div className="preview-status">
          {renderError && hasValidSvg ? (
            <span className="preview-stale-pill" title={renderError}>
              Syntax error — showing last valid SVG
            </span>
          ) : isRendering ? (
            <span className="preview-status-text">Rendering…</span>
          ) : (
            <span className="preview-status-text">
              {settings.look === 'handDrawn'
                ? 'Hand-drawn'
                : settings.look === 'neo'
                  ? 'Neo'
                  : 'Classic'}{' '}
              ·{' '}
              {isFlowchartKind(diagramKind) && layoutMode === 'manual'
                ? 'Manual'
                : activeAutoLayout === 'elk'
                  ? 'Balanced'
                  : isArchitecture
                    ? 'Compass'
                    : isData
                      ? 'Tree'
                      : 'Layered'}
            </span>
          )}
          {showLargeElkWarning && (
            <span className="preview-large-warning">
              Large diagram (&gt;120 nodes) · ELK may be slow
            </span>
          )}
        </div>
        <div className="preview-controls">
          {isData && (
            <div className="layout-mode-segmented" role="group" aria-label="Tree depth">
              <span className="preview-status-text">Depth:</span>
              {[1, 2, 3, 0].map((n) => (
                <button
                  type="button"
                  key={n}
                  aria-label={`Depth ${n || 'All'}`}
                  aria-pressed={depth === n}
                  className={`layout-seg-btn${depth === n ? ' is-active' : ''}`}
                  onClick={() => {
                    setFold(undefined)
                    setDepthChoice({ tabId, depth: n })
                    fittedTabsRef.current.delete(tabId)
                  }}
                >
                  {n || 'All'}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="mini-btn"
            onClick={() => pzRef.current?.zoomOut()}
            title={`Zoom Out (${shortcutKeys('zoomOut')})`}
          >
            −
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={resetZoom}
            title={`Reset Zoom 100% (${shortcutKeys('zoomReset')})`}
          >
            {scalePercent}%
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={() => pzRef.current?.zoomIn()}
            title={`Zoom In (${shortcutKeys('zoomIn')})`}
          >
            +
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={fitToView}
            title={`Fit Diagram (${shortcutKeys('zoomFit')})`}
          >
            Fit
          </button>
        </div>
      </div>

      <div
        className={`preview-viewport ${spacePressed ? 'is-space-pan' : ''}`}
        ref={setViewportRef}
        tabIndex={-1}
      >
        <div className="preview-stage" ref={stageRef}>
          <div className="preview-svg-host" ref={svgHostRef} />
        </div>

        {(() => {
          const isFlow = isFlowchartKind(diagramKind)
          const selectManual = (extra?: { id: string; box: PositionMap[string] }): void => {
            const seeded = seedCurrentSvgPositions() ?? undefined
            // A resize from Auto rides in the same switch transaction: ONE undo returns to Auto.
            onSelectLayout(
              'manual',
              extra && seeded ? { ...seeded, [extra.id]: extra.box } : seeded
            )
          }
          const layoutPickerEl = (
            <>
              {isFlow && (
                <LayoutModeToggle
                  layoutMode={layoutMode}
                  onChange={(mode) => {
                    if (mode === 'manual') selectManual()
                    else onSelectLayout(activeAutoLayout === 'elk' ? 'elk' : 'dagre')
                  }}
                />
              )}
              <LayoutPicker
                diagramKind={diagramKind}
                layout={effectiveLayout}
                layoutMode={layoutMode}
                frontmatterLayout={frontmatterLayout}
                open={layoutPickerOpen}
                onOpenChange={onLayoutPickerOpenChange}
                onSelect={(choice) => {
                  if (isFlow && layoutMode === 'manual' && onApplyEngineLayout) {
                    void computeEngineLayout(text, choice, {
                      look: settings.look,
                      theme: effectiveTheme
                    }).then(
                      (positions) => onApplyEngineLayout(choice, positions, text),
                      (err) => console.error('Auto layout failed', err)
                    )
                  } else onSelectLayout(choice)
                }}
              />
            </>
          )
          if (hasValidSvg && kindEditor) {
            const KindOverlay = kindEditor.Overlay
            return (
              <KindOverlay
                text={text}
                dataKind={dataKind}
                cursorOffset={cursorOffset}
                svgRoot={renderResult.tabId === tabId ? renderResult.svgEl : null}
                containerEl={viewportEl}
                panzoomTransform={panzoomTransform}
                editorView={editorView}
                editMode={editMode}
                onEditModeChange={onEditModeChange}
                readOnlyReason={readOnlyReason}
                spacePanning={spacePressed}
                onRevealInCode={onRevealInCode}
                leadingControls={layoutPickerEl}
              />
            )
          }
          if (hasValidSvg) {
            return (
              <Overlay
                text={text}
                model={flowModel}
                svgRoot={renderResult.tabId === tabId ? renderResult.svgEl : null}
                containerEl={viewportEl}
                located={renderResult.tabId === tabId ? renderResult.located : null}
                panzoomTransform={panzoomTransform}
                onPanBy={handlePanBy}
                ops={flowOps}
                editorView={editorView}
                beforeDb={
                  renderResult.tabId === tabId ? (renderResult.extractedDb ?? undefined) : undefined
                }
                selection={selection}
                onSelectionChange={onSelectionChange}
                editMode={editMode}
                onEditModeChange={onEditModeChange}
                readOnlyReason={readOnlyReason}
                spacePanning={spacePressed}
                layoutMode={isFlowchartKind(diagramKind) ? layoutMode : 'auto'}
                manualPositions={manualPositions}
                onCommitNodeDrag={onCommitNodeDrag}
                onCommitNodeResize={
                  onCommitNodeResize
                    ? (id, box) => {
                        if (layoutMode === 'auto' && box) {
                          selectManual({ id, box })
                          return
                        }
                        onCommitNodeResize(id, box)
                      }
                    : undefined
                }
                onCommitNodesMove={(ids, delta) => {
                  // Auto layout: switch to Manual seeded with the rendered positions first.
                  if (layoutMode === 'auto') selectManual()
                  onCommitNodesMove?.(ids, delta)
                }}
                onNodesDeleted={onNodesDeleted}
                layoutForText={(candidate) =>
                  computeEngineLayout(candidate, activeAutoLayout === 'elk' ? 'elk' : 'dagre', {
                    look: settings.look,
                    theme: effectiveTheme
                  })
                }
                onRevealInCode={onRevealInCode}
                opEffects={opEffects}
                seedManualPositions={isFlow ? seedCurrentSvgPositions : undefined}
                onAutoSwitchToManual={isFlow ? onAutoSwitchToManual : undefined}
                leadingControls={layoutPickerEl}
              />
            )
          }
          return <div className="layout-picker-standalone">{layoutPickerEl}</div>
        })()}
        {hasValidSvg && isFlowchartKind(diagramKind) && layoutMode === 'manual' && (
          <div className="manual-info-chip" data-testid="manual-layout-chip">
            Manual layout · saved in the diagram as a comment · GitHub/Obsidian show Auto
          </div>
        )}
        {!hasValidSvg && !source.trim() && (
          <div className="preview-placeholder">Write Mermaid code to preview…</div>
        )}
        {!hasValidSvg && renderError && (
          <div className="preview-placeholder is-error">{renderError}</div>
        )}
      </div>
    </section>
  )
}
