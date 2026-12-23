import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { CircleDot, Diamond, Folder, GitFork, Square } from 'lucide-react'
import { compareModelWithDb, loadDb, type DbData } from '../../../../core/state/gate'
import {
  labelToPlain,
  parseStateDiagram,
  scopeDirection,
  type StateDirection,
  type StateModel,
  type StateType
} from '../../../../core/state/model'
import { stateOps } from '../../../../core/state/ops'
import { runStateOp, type StateOpFn } from '../../../../core/state/run'
import { bbox, sampleEdgePathPoints, type Box } from '../adapter'
import type { DiagramOverlayProps } from '../diagramEditors'
import { dispatchPatches } from '../opRunner'
import { dispatchCanvasHighlight } from '../selection'
import { locateState, type StateLocation } from './locate'
import { StateToolbar, type StateMenuKind } from './StateToolbar'
import { ToolbarTooltips } from '../toolbar/Tooltip'
import '../canvas.css'
import '../toolbar/toolbar-menus.css'
import './state.css'

type HandleSide = 'top' | 'right' | 'bottom' | 'left'

interface Sel {
  states: string[]
  transitions: number[]
  markers: string[]
  notes: number[]
}
const EMPTY: Sel = { states: [], transitions: [], markers: [], notes: [] }
const isEmptySel = (s: Sel): boolean =>
  s.states.length + s.transitions.length + s.markers.length + s.notes.length === 0

interface EdgeGeo {
  d: string
  mid: { x: number; y: number }
  labelBox: Box | null
}
interface Geo {
  states: Map<string, Box>
  /** Full outline of composites (the hit box is only the title bar). */
  outer: Map<string, Box>
  markers: Map<string, Box>
  notes: Map<number, Box>
  edges: Map<number, EdgeGeo>
}

interface InlineEdit {
  kind: 'state' | 'transition' | 'note'
  key: string | number
  initial: string
  fontSize: number
  fontFamily: string
  fontWeight: string
  color: string
}

interface DragConnect {
  fromId: string
  startX: number
  startY: number
  currentX: number
  currentY: number
  targetId: string | null
}

const DIRECTIONS: readonly { id: StateDirection; label: string }[] = [
  { id: 'TB', label: 'Top → Down' },
  { id: 'LR', label: 'Left → Right' },
  { id: 'BT', label: 'Bottom → Top' },
  { id: 'RL', label: 'Right → Left' }
]

const MIN_HIT = 22
const ADD_BTN_OFFSET = 22

function flowSide(direction: StateDirection | null): HandleSide {
  switch (direction) {
    case 'LR':
      return 'right'
    case 'RL':
      return 'left'
    case 'BT':
      return 'top'
    default:
      return 'bottom'
  }
}

function handleCoords(box: Box, side: HandleSide): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: box.cx, y: box.y }
    case 'right':
      return { x: box.x + box.width, y: box.cy }
    case 'bottom':
      return { x: box.cx, y: box.y + box.height }
    case 'left':
      return { x: box.x, y: box.cy }
  }
}

function addBtnCoords(box: Box, side: HandleSide): { x: number; y: number } {
  const pt = handleCoords(box, side)
  switch (side) {
    case 'top':
      return { x: pt.x, y: pt.y - ADD_BTN_OFFSET }
    case 'right':
      return { x: pt.x + ADD_BTN_OFFSET, y: pt.y }
    case 'bottom':
      return { x: pt.x, y: pt.y + ADD_BTN_OFFSET }
    case 'left':
      return { x: pt.x - ADD_BTN_OFFSET, y: pt.y }
  }
}

function padBox(b: Box, min: number): Box {
  const width = Math.max(b.width, min)
  const height = Math.max(b.height, min)
  return { x: b.cx - width / 2, y: b.cy - height / 2, width, height, cx: b.cx, cy: b.cy }
}

function unionBoxes(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  const r = Math.max(...boxes.map((b) => b.x + b.width))
  const bt = Math.max(...boxes.map((b) => b.y + b.height))
  return { x, y, width: r - x, height: bt - y, cx: (x + r) / 2, cy: (y + bt) / 2 }
}

function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false
  return t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)
}

function safeScale(s: number): number {
  return Number.isFinite(s) && s > 0 ? s : 1
}

function computeGeo(loc: StateLocation, container: HTMLElement): Geo {
  const geo: Geo = {
    states: new Map(),
    outer: new Map(),
    markers: new Map(),
    notes: new Map(),
    edges: new Map()
  }
  for (const [id, s] of loc.states) {
    if (s.composite) {
      const outerEl = s.el.querySelector('rect.outer') ?? s.el
      const innerEl = s.el.querySelector('rect.inner')
      const outer = bbox(outerEl, container)
      geo.outer.set(id, outer)
      const innerTop = innerEl ? bbox(innerEl, container).y : outer.y + 30
      const h = Math.max(MIN_HIT, innerTop - outer.y)
      geo.states.set(id, {
        x: outer.x,
        y: outer.y,
        width: outer.width,
        height: h,
        cx: outer.cx,
        cy: outer.y + h / 2
      })
    } else {
      geo.states.set(id, padBox(bbox(s.el, container), MIN_HIT))
    }
  }
  for (const [id, m] of loc.markers) geo.markers.set(id, padBox(bbox(m.el, container), MIN_HIT))
  for (const [i, el] of loc.notes) geo.notes.set(i, bbox(el, container))
  for (const [i, t] of loc.transitions) {
    if (!t.path) continue
    const pts = sampleEdgePathPoints(t.path, container, 24)
    if (pts.length < 2) continue
    const d = pts.map((p, k) => `${k === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
    const mid = pts[Math.floor(pts.length / 2)]
    let labelBox: Box | null = null
    if (t.label) {
      const lb = bbox(t.label, container)
      if (lb.width > 1 && lb.height > 1) labelBox = lb
    }
    geo.edges.set(i, { d, mid, labelBox })
  }
  return geo
}

interface Analysis {
  text: string
  db: DbData | null
  lock: string | null
}

export function StateOverlay(props: DiagramOverlayProps): React.JSX.Element | null {
  const {
    text,
    svgRoot,
    containerEl,
    panzoomTransform,
    editorView,
    editMode,
    onEditModeChange,
    readOnlyReason,
    spacePanning,
    onRevealInCode,
    leadingControls
  } = props

  const model: StateModel = useMemo(() => parseStateDiagram(text), [text])
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [rawSel, setSel] = useState<Sel>(EMPTY)
  const [hover, setHover] = useState<string | null>(null)
  const [openMenu, setOpenMenu] = useState<StateMenuKind>(null)
  const [opError, setOpError] = useState<string | null>(null)
  const [resizeTick, setResizeTick] = useState(0)
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 })
  const [inline, setInline] = useState<InlineEdit | null>(null)
  const [dragConnect, setDragConnect] = useState<DragConnect | null>(null)
  const [connectFrom, setConnectFrom] = useState<string | null>(null)

  const overlayRef = useRef<HTMLDivElement>(null)
  const inlineRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  const pendingAutoEdit = useRef<string | null>(null)
  const inlineCancelled = useRef(false)
  const inlineBusy = useRef(false)
  const suppressClick = useRef(false)

  // ---- Mermaid agreement (lossless model vs Mermaid's own db) ---------------------------------
  useEffect(() => {
    let cancelled = false
    void (async () => {
      let next: Analysis
      try {
        const db = await loadDb(text)
        const res = compareModelWithDb(model, db)
        next = {
          text,
          db,
          lock: res.ok ? null : `Visual editing is unavailable for this diagram (${res.diffs[0]})`
        }
      } catch (err) {
        next = {
          text,
          db: null,
          lock: `Visual editing is unavailable (${err instanceof Error ? err.message.split('\n')[0] : String(err)})`
        }
      }
      if (!cancelled) setAnalysis(next)
    })()
    return () => {
      cancelled = true
    }
  }, [text, model])

  const ready = analysis?.text === text
  const lockReason = readOnlyReason ?? (ready ? analysis.lock : null)
  const interactive = editMode && !lockReason && ready && analysis.db !== null

  const location = useMemo(
    () => (svgRoot && ready && analysis.db ? locateState(svgRoot, analysis.db, model) : null),
    [svgRoot, ready, analysis, model]
  )

  useEffect(() => {
    if (!containerEl) return
    const update = (): void => {
      setContainerSize({ width: containerEl.clientWidth, height: containerEl.clientHeight })
      setResizeTick((t) => t + 1)
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(update)
    ro.observe(containerEl)
    return () => ro.disconnect()
  }, [containerEl])

  const geo = useMemo<Geo | null>(() => {
    if (!interactive || !location || !containerEl) return null
    void panzoomTransform
    void resizeTick
    return computeGeo(location, containerEl)
  }, [interactive, location, containerEl, panzoomTransform, resizeTick])

  // Drop selection entries that no longer exist after a re-render.
  const sel = useMemo<Sel>(() => {
    if (!location) return rawSel
    return {
      states: rawSel.states.filter((id) => location.states.has(id)),
      transitions: rawSel.transitions.filter((i) => location.transitions.has(i)),
      markers: rawSel.markers.filter((id) => location.markers.has(id)),
      notes: rawSel.notes.filter((i) => location.notes.has(i))
    }
  }, [rawSel, location])

  const [seenEdit, setSeenEdit] = useState(editMode)
  if (seenEdit !== editMode) {
    setSeenEdit(editMode)
    if (!editMode) {
      setSel(EMPTY)
      setInline(null)
      setOpenMenu(null)
      setConnectFrom(null)
    }
  }

  // ---- Running ops ------------------------------------------------------------------------------
  const run = useCallback(
    async <A,>(op: StateOpFn<A>, args: A, opts?: { autoEdit?: boolean }): Promise<boolean> => {
      if (lockReason || busyRef.current) return false
      busyRef.current = true
      setOpError(null)
      try {
        const base = editorView ? editorView.state.doc.toString() : text
        const out = await runStateOp(base, op, args)
        if (!out.ok) {
          setOpError(out.error)
          return false
        }
        if (out.patches.length === 0) return true
        if (!editorView) {
          setOpError('No editor available to apply the change')
          return false
        }
        if (!dispatchPatches(editorView, out.patches, { expectedDoc: base })) {
          setOpError('Document changed, try again')
          return false
        }
        if (out.selection) {
          const ids = out.selection.states
          setSel({ ...EMPTY, states: ids })
          if (opts?.autoEdit && ids.length === 1) pendingAutoEdit.current = ids[0]
        }
        return true
      } finally {
        busyRef.current = false
      }
    },
    [editorView, lockReason, text]
  )

  const select = useCallback((next: Sel) => {
    setOpenMenu(null)
    setSel(next)
  }, [])

  // ---- Inline editor ------------------------------------------------------------------------------
  const readFont = useCallback(
    (
      el: Element | null,
      fallbackBox: Box | null
    ): Pick<InlineEdit, 'fontSize' | 'fontFamily' | 'fontWeight' | 'color'> => {
      const src = el?.querySelector('span, p, text, .nodeLabel') ?? el
      const cs = src ? getComputedStyle(src) : null
      const scale = safeScale(panzoomTransform.scale)
      const px = cs ? Number.parseFloat(cs.fontSize) : 14
      void fallbackBox
      return {
        fontSize: (Number.isFinite(px) ? px : 14) * scale,
        fontFamily: cs?.fontFamily || 'inherit',
        fontWeight: cs?.fontWeight || '400',
        color: cs?.color || 'inherit'
      }
    },
    [panzoomTransform.scale]
  )

  const openStateEdit = useCallback(
    (id: string) => {
      const info = model.states.get(id)
      const loc = location?.states.get(id)
      if (!info || !loc) return
      inlineCancelled.current = false
      setOpenMenu(null)
      const labelEl = loc.el.querySelector('.cluster-label, .label, foreignObject') ?? loc.el
      setInline({
        kind: 'state',
        key: id,
        initial: labelToPlain(info.label),
        ...readFont(labelEl, null)
      })
    },
    [location, model, readFont]
  )

  const openTransitionEdit = useCallback(
    (index: number) => {
      const t = model.transitions[index]
      const loc = location?.transitions.get(index)
      if (!t || !loc) return
      inlineCancelled.current = false
      setOpenMenu(null)
      setInline({
        kind: 'transition',
        key: index,
        initial: labelToPlain(t.label),
        ...readFont(loc.label ?? loc.path, null)
      })
    },
    [location, model, readFont]
  )

  const openNoteEdit = useCallback(
    (index: number) => {
      const n = model.notes[index]
      const el = location?.notes.get(index)
      if (!n || !el) return
      inlineCancelled.current = false
      setOpenMenu(null)
      setInline({ kind: 'note', key: index, initial: labelToPlain(n.text), ...readFont(el, null) })
    },
    [location, model, readFont]
  )

  const inlineKey = inline ? `${inline.kind}:${inline.key}` : null
  useEffect(() => {
    if (!inlineKey || !inline) return
    const el = inlineRef.current
    if (!el) return
    el.innerText = inline.initial
    el.focus()
    const range = document.createRange()
    range.selectNodeContents(el)
    const s = window.getSelection()
    s?.removeAllRanges()
    s?.addRange(range)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlineKey])

  // Hide the rendered label while the editor covers it.
  useEffect(() => {
    if (!inline || !location) return
    let elements: Element[] = []
    if (inline.kind === 'state') {
      const r = location.states.get(String(inline.key))?.el
      if (r)
        elements = Array.from(r.querySelectorAll('.cluster-label, .label, foreignObject, text'))
    } else if (inline.kind === 'transition') {
      const label = location.transitions.get(Number(inline.key))?.label
      if (label) elements = [label]
    } else {
      const note = location.notes.get(Number(inline.key))
      if (note) elements = Array.from(note.querySelectorAll('.label, text'))
    }
    const hidden = elements.filter(
      (el): el is SVGElement | HTMLElement => el instanceof SVGElement || el instanceof HTMLElement
    )
    const previous = hidden.map((el) => el.style.visibility)
    hidden.forEach((el) => {
      el.style.visibility = 'hidden'
    })
    return () => {
      hidden.forEach((el, index) => {
        el.style.visibility = previous[index]
      })
    }
  }, [inline, location])

  const commitInline = useCallback(async () => {
    if (!inline || inlineBusy.current) return
    if (inlineCancelled.current) {
      setInline(null)
      return
    }
    inlineBusy.current = true
    try {
      const draft = (inlineRef.current?.innerText ?? inline.initial)
        .replace(/\u00a0/g, ' ')
        .replace(/\n+$/, '')
      if (draft === inline.initial) {
        setInline(null)
        return
      }
      let ok = true
      if (inline.kind === 'state') {
        ok = await run(stateOps.renameState, { id: String(inline.key), label: draft })
      } else if (inline.kind === 'transition') {
        ok = await run(stateOps.setTransitionLabel, {
          index: Number(inline.key),
          label: draft.trim() === '' ? null : draft
        })
      } else if (draft.trim() === '') {
        ok = true
      } else {
        ok = await run(stateOps.setNoteText, { index: Number(inline.key), text: draft })
      }
      if (ok) setInline(null)
      else inlineRef.current?.focus()
    } finally {
      inlineBusy.current = false
    }
  }, [inline, run])

  const commitRef = useRef(commitInline)
  useEffect(() => {
    commitRef.current = commitInline
  }, [commitInline])

  const isInline = inline !== null
  useEffect(() => {
    if (!isInline) return
    const onDown = (e: PointerEvent): void => {
      const t = e.target as Element | null
      if (t && inlineRef.current?.contains(t)) return
      if (t?.closest?.('.canvas-floating-toolbar, [role="menu"]')) return
      void commitRef.current()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [isInline])

  // Auto-open the editor on a state that was just added.
  useEffect(() => {
    const id = pendingAutoEdit.current
    if (!id || !interactive) return
    if (!location?.states.has(id) || sel.states[0] !== id) return
    pendingAutoEdit.current = null
    const timer = window.setTimeout(() => openStateEdit(id), 0)
    return () => window.clearTimeout(timer)
  }, [interactive, location, sel.states, openStateEdit])

  // ---- Derived selection info -----------------------------------------------------------------
  const compositeIds = useMemo(
    () => [...model.states.values()].filter((s) => s.openStmt !== undefined).map((s) => s.id),
    [model]
  )

  const rangesFor = useCallback(
    (s: Sel): { from: number; to: number }[] => {
      const out: { from: number; to: number }[] = []
      const add = (idx: number | undefined): void => {
        if (idx === undefined) return
        const st = model.stmts[idx]
        if (st) out.push({ from: st.from, to: Math.max(st.to, st.from) })
      }
      for (const id of s.states) {
        const info = model.states.get(id)
        if (!info) continue
        if (info.openStmt !== undefined) {
          const open = model.stmts[info.openStmt]
          const close = open.scopeKey ? model.scopes.get(open.scopeKey)?.closeStmt : null
          out.push({ from: open.from, to: close != null ? model.stmts[close].to : open.to })
        } else add(info.anchorStmt)
      }
      for (const i of s.transitions) add(model.transitions[i]?.stmt)
      for (const m of s.markers) {
        for (const i of location?.markers.get(m)?.transitions ?? []) add(model.transitions[i]?.stmt)
      }
      for (const i of s.notes) add(model.notes[i]?.stmt)
      return out
    },
    [location, model]
  )

  const revealInCode = useCallback(() => {
    const ranges = rangesFor(sel)
    if (ranges.length > 0) onRevealInCode?.(ranges)
  }, [onRevealInCode, rangesFor, sel])

  // Mirror the selection into the code editor (decoration only, no undo entry).
  const highlighted = useRef(false)
  useEffect(() => {
    if (!editorView) return
    const ranges = interactive ? rangesFor(sel) : []
    if (ranges.length === 0 && !highlighted.current) return
    highlighted.current = ranges.length > 0
    try {
      dispatchCanvasHighlight(editorView, ranges)
    } catch {
      // Editor was torn down.
    }
  }, [editorView, interactive, rangesFor, sel])

  // ---- Actions --------------------------------------------------------------------------------
  const addConnected = useCallback(
    (id: string) => {
      void run(stateOps.addState, { after: id }, { autoEdit: true })
    },
    [run]
  )

  const deleteSelected = useCallback(async () => {
    let ok = false
    if (sel.states.length > 0) ok = await run(stateOps.deleteStates, { ids: sel.states })
    else if (sel.transitions.length > 0)
      ok = await run(stateOps.deleteTransitions, { indexes: sel.transitions })
    else if (sel.markers.length > 0) {
      const idx = sel.markers.flatMap((m) => location?.markers.get(m)?.transitions ?? [])
      ok = await run(stateOps.deleteTransitions, { indexes: idx })
    } else if (sel.notes.length > 0) ok = await run(stateOps.deleteNote, { index: sel.notes[0] })
    if (ok) setSel(EMPTY)
  }, [location, run, sel])

  const startEdit = useCallback(() => {
    if (sel.states.length === 1) openStateEdit(sel.states[0])
    else if (sel.transitions.length === 1) openTransitionEdit(sel.transitions[0])
    else if (sel.notes.length === 1) openNoteEdit(sel.notes[0])
  }, [openNoteEdit, openStateEdit, openTransitionEdit, sel])

  const finishConnect = useCallback(
    (from: string, to: string) => {
      void run(stateOps.connect, { from, to })
    },
    [run]
  )

  const groupSelected = useCallback(() => {
    void run(stateOps.groupIntoComposite, { ids: sel.states }, { autoEdit: true })
  }, [run, sel.states])

  // ---- Keyboard -------------------------------------------------------------------------------
  useEffect(() => {
    if (!interactive) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return
      if (isEditableTarget(e.target)) return
      const active = document.activeElement
      const inCanvas =
        !active ||
        active === document.body ||
        active === document.documentElement ||
        Boolean(containerEl?.contains(active)) ||
        Boolean(overlayRef.current?.contains(active))
      if (!inCanvas) return
      if (document.querySelector('[role="dialog"], [data-testid="layout-picker-panel"]')) return
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()

      if (e.key === 'Escape') {
        if (openMenu) setOpenMenu(null)
        else if (connectFrom) setConnectFrom(null)
        else if (!isEmptySel(sel)) setSel(EMPTY)
        return
      }
      if (isEmptySel(sel)) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        void deleteSelected()
        return
      }
      if (mod && e.key === 'Enter') {
        e.preventDefault()
        revealInCode()
        return
      }
      if (mod && key === 'g' && !e.shiftKey && sel.states.length > 0) {
        e.preventDefault()
        groupSelected()
        return
      }
      if (e.key === 'F2' || (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey)) {
        if (e.key === 'Enter') {
          const tag = (document.activeElement as HTMLElement | null)?.tagName
          if (tag === 'BUTTON' || tag === 'SELECT') return
        }
        e.preventDefault()
        startEdit()
        return
      }
      if (e.key === 'Tab' && !mod && !e.shiftKey && !e.altKey && sel.states.length === 1) {
        e.preventDefault()
        addConnected(sel.states[0])
        return
      }
      if (key === 'c' && !mod && !e.shiftKey && !e.altKey && sel.states.length === 1) {
        e.preventDefault()
        setConnectFrom((p) => (p ? null : sel.states[0]))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    addConnected,
    connectFrom,
    containerEl,
    deleteSelected,
    groupSelected,
    interactive,
    openMenu,
    revealInCode,
    sel,
    startEdit
  ])

  // Clicking empty canvas deselects (a pan drag does not).
  useEffect(() => {
    if (!interactive || !containerEl) return
    let down: { x: number; y: number } | null = null
    const onDown = (e: PointerEvent): void => {
      down = { x: e.clientX, y: e.clientY }
    }
    const onClick = (e: MouseEvent): void => {
      const t = e.target as Element | null
      if (!t || t.closest('.panzoom-exclude')) return
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return
      setSel(EMPTY)
      setOpenMenu(null)
      setConnectFrom(null)
    }
    containerEl.addEventListener('pointerdown', onDown)
    containerEl.addEventListener('click', onClick)
    return () => {
      containerEl.removeEventListener('pointerdown', onDown)
      containerEl.removeEventListener('click', onClick)
    }
  }, [interactive, containerEl])

  // Clicking outside commits and blurs the inline editor even when panzoom prevents default focus shift.
  const commitInlineRef = useRef(commitInline)
  useEffect(() => {
    commitInlineRef.current = commitInline
  }, [commitInline])
  const isInlineEditing = inline !== null
  useEffect(() => {
    if (!isInlineEditing) return
    const onDown = (e: PointerEvent): void => {
      const target = e.target as Element | null
      if (target && inlineRef.current?.contains(target)) return
      if (target?.closest?.('.canvas-floating-toolbar, [role="toolbar"], [role="menu"]')) return
      inlineRef.current?.blur()
      void commitInlineRef.current()
    }
    const onWindowBlur = (): void => {
      void commitInlineRef.current()
    }
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('blur', onWindowBlur)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [isInlineEditing])

  // ---- Drag-to-connect ------------------------------------------------------------------------
  const startHandleDrag = (id: string, side: HandleSide, box: Box, e: ReactPointerEvent): void => {
    e.stopPropagation()
    e.preventDefault()
    const start = handleCoords(box, side)
    setOpenMenu(null)
    setDragConnect({
      fromId: id,
      startX: start.x,
      startY: start.y,
      currentX: start.x,
      currentY: start.y,
      targetId: null
    })
  }

  const dragging = dragConnect !== null
  useEffect(() => {
    if (!dragging || !containerEl || !geo) return
    const toLocal = (e: PointerEvent): { x: number; y: number } => {
      const r = containerEl.getBoundingClientRect()
      return {
        x: e.clientX - r.left + containerEl.scrollLeft,
        y: e.clientY - r.top + containerEl.scrollTop
      }
    }
    const hit = (x: number, y: number, from: string): string | null => {
      let best: { id: string; area: number } | null = null
      const consider = (id: string, b: Box): void => {
        if (id === from) return
        if (x < b.x || x > b.x + b.width || y < b.y || y > b.y + b.height) return
        const area = b.width * b.height
        if (!best || area < best.area) best = { id, area }
      }
      for (const [id, b] of geo.states) {
        if (!geo.outer.has(id)) consider(id, b)
      }
      for (const [id, b] of geo.outer) consider(id, b)
      return (best as { id: string } | null)?.id ?? null
    }
    const onMove = (e: PointerEvent): void => {
      const p = toLocal(e)
      setDragConnect((cur) =>
        cur ? { ...cur, currentX: p.x, currentY: p.y, targetId: hit(p.x, p.y, cur.fromId) } : cur
      )
    }
    const onUp = (): void => {
      suppressClick.current = true
      window.setTimeout(() => (suppressClick.current = false), 0)
      setDragConnect((cur) => {
        if (cur?.targetId) finishConnect(cur.fromId, cur.targetId)
        return null
      })
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp, { once: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [dragging, containerEl, geo, finishConnect])

  // ---- Render helpers -------------------------------------------------------------------------
  const singleState =
    sel.states.length === 1 && sel.transitions.length + sel.markers.length + sel.notes.length === 0
      ? sel.states[0]
      : null
  const singleInfo = singleState ? model.states.get(singleState) : undefined
  const singleIsComposite = singleInfo?.openStmt !== undefined
  const singleBox =
    singleState && geo ? (geo.outer.get(singleState) ?? geo.states.get(singleState) ?? null) : null
  const flow = flowSide(
    singleInfo
      ? (scopeDirection(model, singleInfo.parentScope) ?? model.direction)
      : model.direction
  )

  const anchorBox = useMemo(() => {
    if (!geo) return null
    const boxes: Box[] = []
    for (const id of sel.states) {
      const b = geo.outer.get(id) ?? geo.states.get(id)
      if (b) boxes.push(b)
    }
    for (const i of sel.transitions) {
      const g = geo.edges.get(i)
      if (g)
        boxes.push(
          g.labelBox ?? {
            x: g.mid.x - 24,
            y: g.mid.y - 12,
            width: 48,
            height: 24,
            cx: g.mid.x,
            cy: g.mid.y
          }
        )
    }
    for (const m of sel.markers) {
      const b = geo.markers.get(m)
      if (b) boxes.push(b)
    }
    for (const i of sel.notes) {
      const b = geo.notes.get(i)
      if (b) boxes.push(b)
    }
    return unionBoxes(boxes)
  }, [geo, sel])

  const toolbarPos = useMemo(() => {
    if (!anchorBox) return null
    const single = singleState !== null && !singleIsComposite
    const clearTop = single && flow === 'top' ? 34 : 0
    const clearBottom = single && flow === 'bottom' ? 34 : 0
    const below = anchorBox.y < 72 + clearTop
    const top = below
      ? Math.min(containerSize.height - 56, anchorBox.y + anchorBox.height + 10 + clearBottom)
      : Math.max(8, anchorBox.y - 56 - clearTop)
    const half = 215
    const left = Math.min(Math.max(anchorBox.cx, half), Math.max(half, containerSize.width - half))
    return { left, top }
  }, [anchorBox, containerSize, flow, singleIsComposite, singleState])

  const toolbarKind: 'state' | 'composite' | 'transition' | 'marker' | 'note' | null =
    sel.states.length > 0
      ? sel.states.some((id) => model.states.get(id)?.openStmt !== undefined)
        ? 'composite'
        : 'state'
      : sel.transitions.length > 0
        ? 'transition'
        : sel.markers.length > 0
          ? 'marker'
          : sel.notes.length > 0
            ? 'note'
            : null
  const selectedCount =
    sel.states.length + sel.transitions.length + sel.markers.length + sel.notes.length

  const primaryType: StateType | undefined =
    singleInfo?.type ?? (sel.states[0] ? model.states.get(sel.states[0])?.type : undefined)
  const canMoveOut = sel.states.some(
    (id) =>
      (model.states.get(id)?.parentScope ?? '') !== '' &&
      model.states.get(id)?.openStmt === undefined
  )
  const moveTargets = compositeIds
    .filter((id) => !sel.states.includes(id))
    .map((id) => ({ id, title: model.states.get(id)?.label ?? id }))
  const hasNote = singleState ? model.notes.some((n) => n.target === singleState) : false

  const direction = model.direction === 'TD' ? 'TB' : (model.direction ?? 'TB')
  const inlineBox: Box | null = (() => {
    if (!inline || !geo) return null
    if (inline.kind === 'state') return geo.states.get(String(inline.key)) ?? null
    if (inline.kind === 'note') return geo.notes.get(Number(inline.key)) ?? null
    const g = geo.edges.get(Number(inline.key))
    if (!g) return null
    if (g.labelBox) return g.labelBox
    return { x: g.mid.x - 40, y: g.mid.y - 12, width: 80, height: 24, cx: g.mid.x, cy: g.mid.y }
  })()

  const cursorEnd = dragConnect
    ? dragConnect.targetId && geo
      ? (() => {
          const b = geo.outer.get(dragConnect.targetId) ?? geo.states.get(dragConnect.targetId)
          return b ? { x: b.cx, y: b.cy } : { x: dragConnect.currentX, y: dragConnect.currentY }
        })()
      : { x: dragConnect.currentX, y: dragConnect.currentY }
    : null

  return (
    <div
      ref={overlayRef}
      className={`canvas-overlay state-overlay ${editMode ? 'is-edit-mode' : ''} ${spacePanning ? 'is-space-pan' : ''} ${connectFrom ? 'is-connect-mode' : ''}`}
      data-testid="state-overlay"
      aria-label="State diagram visual editor overlay"
    >
      <ToolbarTooltips />
      <div className="canvas-mode-bar panzoom-exclude">
        {leadingControls}
        <button
          type="button"
          className={`canvas-mode-pill ${editMode ? 'is-active' : ''}`}
          aria-pressed={editMode}
          aria-label={editMode ? 'Exit edit mode' : 'Enter edit mode'}
          data-tip={
            lockReason ?? (editMode ? 'Switch to read-only preview' : 'Edit diagram visually')
          }
          disabled={Boolean(lockReason)}
          onClick={() => onEditModeChange(!editMode)}
        >
          <span className="canvas-mode-dot" aria-hidden="true" />
          {lockReason ? 'Read-only' : editMode ? 'Edit Mode' : 'Edit'}
        </button>
        {interactive && (
          <select
            className="canvas-direction-select"
            aria-label="State diagram direction"
            value={direction}
            onChange={(e) =>
              void run(stateOps.setDirection, { direction: e.target.value as StateDirection })
            }
          >
            {DIRECTIONS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.id} · {d.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {interactive && (
        <div
          className="state-palette panzoom-exclude"
          aria-label="State palette"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            aria-label="Add state"
            onClick={() =>
              void run(stateOps.addStandaloneState, { type: 'default' }, { autoEdit: true })
            }
          >
            <Square size={15} aria-hidden="true" />
            <span>State</span>
          </button>
          <button
            type="button"
            aria-label="Add start"
            onClick={() => {
              if (singleState) void run(stateOps.addStart, { id: singleState })
              else void run(stateOps.addStandaloneState, { withStart: true })
            }}
          >
            <CircleDot size={15} aria-hidden="true" />
            <span>Start</span>
          </button>
          <button
            type="button"
            aria-label="Add choice"
            onClick={() => void run(stateOps.addStandaloneState, { type: 'choice' })}
          >
            <Diamond size={15} aria-hidden="true" />
            <span>Choice</span>
          </button>
          <button
            type="button"
            aria-label="Add fork"
            onClick={() => void run(stateOps.addStandaloneState, { type: 'fork' })}
          >
            <GitFork size={15} aria-hidden="true" />
            <span>Fork / Join</span>
          </button>
          <button
            type="button"
            aria-label="Add composite"
            onClick={() => void run(stateOps.addComposite, {})}
          >
            <Folder size={15} aria-hidden="true" />
            <span>Composite</span>
          </button>
        </div>
      )}

      {interactive && connectFrom && (
        <div className="canvas-connect-hint panzoom-exclude" role="status">
          Click a state to connect · Esc to cancel
        </div>
      )}

      {interactive && geo && (
        <>
          <svg className="canvas-overlay-svg" aria-hidden="false">
            {[...geo.edges.entries()].map(([i, g]) => {
              const selected = sel.transitions.includes(i)
              const hovered = hover === `t${i}`
              return (
                <g key={i}>
                  {(selected || hovered) && (
                    <path
                      d={g.d}
                      className={`canvas-edge-highlight ${selected ? 'is-selected' : 'is-hovered'}`}
                    />
                  )}
                  <path
                    d={g.d}
                    className="canvas-edge-hit panzoom-exclude"
                    data-transition-index={i}
                    aria-label={`Transition ${i + 1}`}
                    onMouseEnter={() => setHover(`t${i}`)}
                    onMouseLeave={() => setHover((h) => (h === `t${i}` ? null : h))}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (e.shiftKey && sel.transitions.length > 0) {
                        select({
                          ...EMPTY,
                          transitions: sel.transitions.includes(i)
                            ? sel.transitions.filter((x) => x !== i)
                            : [...sel.transitions, i]
                        })
                      } else select({ ...EMPTY, transitions: [i] })
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      select({ ...EMPTY, transitions: [i] })
                      openTransitionEdit(i)
                    }}
                  />
                </g>
              )
            })}
            {dragConnect && cursorEnd && (
              <line
                className="canvas-connect-preview"
                x1={dragConnect.startX}
                y1={dragConnect.startY}
                x2={cursorEnd.x}
                y2={cursorEnd.y}
              />
            )}
          </svg>

          {/* Transition labels */}
          {[...geo.edges.entries()].map(([i, g]) =>
            g.labelBox ? (
              <div
                key={`l${i}`}
                role="button"
                tabIndex={0}
                aria-label={`Transition label ${i + 1}`}
                data-transition-label={i}
                className={`canvas-node-hit state-label-hit panzoom-exclude ${sel.transitions.includes(i) ? 'is-selected' : ''} ${hover === `t${i}` ? 'is-hovered' : ''}`}
                style={{
                  left: g.labelBox.x - 2,
                  top: g.labelBox.y - 2,
                  width: g.labelBox.width + 4,
                  height: g.labelBox.height + 4
                }}
                onMouseEnter={() => setHover(`t${i}`)}
                onMouseLeave={() => setHover((h) => (h === `t${i}` ? null : h))}
                onClick={(e) => {
                  e.stopPropagation()
                  select({ ...EMPTY, transitions: [i] })
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  select({ ...EMPTY, transitions: [i] })
                  openTransitionEdit(i)
                }}
              />
            ) : null
          )}

          {/* Composite outlines (non-interactive) */}
          {[...geo.outer.entries()].map(([id, b]) =>
            sel.states.includes(id) || hover === `s${id}` ? (
              <div
                key={`o${id}`}
                className={`state-cluster-outline ${sel.states.includes(id) ? 'is-selected' : 'is-hovered'}`}
                style={{ left: b.x, top: b.y, width: b.width, height: b.height }}
              />
            ) : null
          )}

          {/* State, composite title-bar, marker and note hit boxes */}
          {[...geo.states.entries()].map(([id, box]) => {
            const selected = sel.states.includes(id)
            const isComp = geo.outer.has(id)
            const hovered = hover === `s${id}` && !dragConnect
            const target = dragConnect?.targetId === id
            return (
              <div
                key={`s${id}`}
                role="button"
                tabIndex={0}
                data-state-id={id}
                aria-label={`State ${id}`}
                aria-pressed={selected}
                className={`canvas-node-hit ${isComp ? 'canvas-cluster-hit state-title-hit' : ''} panzoom-exclude ${selected ? 'is-selected' : ''} ${hovered ? 'is-hovered' : ''} ${target ? 'is-drop-target' : ''} ${inline?.kind === 'state' && inline.key === id ? 'is-editing' : ''}`}
                style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
                onMouseEnter={() => setHover(`s${id}`)}
                onMouseLeave={() => setHover((h) => (h === `s${id}` ? null : h))}
                onClick={(e) => {
                  e.stopPropagation()
                  if (suppressClick.current) return
                  if (connectFrom) {
                    const from = connectFrom
                    setConnectFrom(null)
                    if (from !== id) finishConnect(from, id)
                    return
                  }
                  if (e.shiftKey && sel.states.length > 0) {
                    select({
                      ...EMPTY,
                      states: selected ? sel.states.filter((x) => x !== id) : [...sel.states, id]
                    })
                  } else select({ ...EMPTY, states: [id] })
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  select({ ...EMPTY, states: [id] })
                  openStateEdit(id)
                }}
              />
            )
          })}
          {[...geo.markers.entries()].map(([id, box]) => (
            <div
              key={`m${id}`}
              role="button"
              tabIndex={0}
              data-marker-id={id}
              aria-label={`Marker ${id}`}
              className={`canvas-node-hit state-marker-hit panzoom-exclude ${sel.markers.includes(id) ? 'is-selected' : ''} ${hover === `m${id}` ? 'is-hovered' : ''}`}
              style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
              onMouseEnter={() => setHover(`m${id}`)}
              onMouseLeave={() => setHover((h) => (h === `m${id}` ? null : h))}
              onClick={(e) => {
                e.stopPropagation()
                select({ ...EMPTY, markers: [id] })
              }}
            />
          ))}
          {[...geo.notes.entries()].map(([i, box]) => (
            <div
              key={`n${i}`}
              role="button"
              tabIndex={0}
              data-note-index={i}
              aria-label={`Note ${i + 1}`}
              className={`canvas-node-hit panzoom-exclude ${sel.notes.includes(i) ? 'is-selected' : ''} ${hover === `n${i}` ? 'is-hovered' : ''} ${inline?.kind === 'note' && inline.key === i ? 'is-editing' : ''}`}
              style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
              onMouseEnter={() => setHover(`n${i}`)}
              onMouseLeave={() => setHover((h) => (h === `n${i}` ? null : h))}
              onClick={(e) => {
                e.stopPropagation()
                select({ ...EMPTY, notes: [i] })
              }}
              onDoubleClick={(e) => {
                e.stopPropagation()
                select({ ...EMPTY, notes: [i] })
                openNoteEdit(i)
              }}
            />
          ))}

          {/* Side handles + '+' on the single selected state */}
          {singleState && singleBox && !inline && (
            <>
              {(['top', 'right', 'bottom', 'left'] as const).map((side) => {
                const pt = handleCoords(singleBox, side)
                return (
                  <button
                    key={side}
                    type="button"
                    className="canvas-handle panzoom-exclude"
                    data-handle-side={side}
                    aria-label={`Connect from ${side} of ${singleState}`}
                    style={{ left: pt.x, top: pt.y }}
                    onPointerDown={(e) => startHandleDrag(singleState, side, singleBox, e)}
                    onClick={(e) => e.stopPropagation()}
                  />
                )
              })}
              {(() => {
                const pt = addBtnCoords(singleBox, flow)
                return (
                  <button
                    type="button"
                    className="canvas-add-btn panzoom-exclude"
                    data-add-side={flow}
                    aria-label={`Add state after ${singleState}`}
                    data-tip="Add connected state"
                    style={{ left: pt.x, top: pt.y }}
                    onClick={(e) => {
                      e.stopPropagation()
                      addConnected(singleState)
                    }}
                  >
                    +
                  </button>
                )
              })()}
            </>
          )}

          {/* Inline label editor */}
          {inline && inlineBox && (
            <div
              className="canvas-inline-editor state-inline-editor panzoom-exclude"
              style={{
                left: inlineBox.x,
                top: inlineBox.y,
                minWidth: Math.max(inlineBox.width, 56),
                minHeight: inlineBox.height,
                maxWidth: Math.max(inlineBox.width, 240) * 1.4
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div
                ref={inlineRef}
                contentEditable
                suppressContentEditableWarning
                spellCheck={false}
                role="textbox"
                aria-multiline="true"
                aria-label={
                  inline.kind === 'state'
                    ? 'Edit state label'
                    : inline.kind === 'transition'
                      ? 'Edit transition label'
                      : 'Edit note'
                }
                className="canvas-inline-content"
                style={{
                  fontFamily: inline.fontFamily,
                  fontSize: inline.fontSize,
                  fontWeight: inline.fontWeight,
                  color: inline.color
                }}
                onKeyDown={(e) => {
                  const mod = e.metaKey || e.ctrlKey
                  if (
                    mod &&
                    !e.altKey &&
                    ((!e.shiftKey && ['=', '-', '0', '9'].includes(e.key)) || e.key === '+')
                  )
                    return
                  e.stopPropagation()
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    inlineCancelled.current = true
                    setInline(null)
                  } else if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void commitInline()
                  } else if (e.key === 'Enter' && e.shiftKey) {
                    e.preventDefault()
                    document.execCommand('insertLineBreak')
                  }
                }}
                onPaste={(e) => {
                  e.preventDefault()
                  document.execCommand('insertText', false, e.clipboardData.getData('text/plain'))
                }}
                onBlur={() => void commitInline()}
              />
            </div>
          )}

          {/* Contextual toolbar */}
          {toolbarPos && toolbarKind && !dragConnect && (
            <div
              className="canvas-floating-toolbar panzoom-exclude"
              role="toolbar"
              aria-label="Selection actions"
              style={{ left: toolbarPos.left, top: toolbarPos.top }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <StateToolbar
                kind={toolbarKind}
                count={selectedCount}
                openMenu={openMenu}
                onToggleMenu={(m) => setOpenMenu((p) => (p === m ? null : m))}
                onCloseMenu={() => setOpenMenu(null)}
                onEdit={toolbarKind === 'marker' ? undefined : startEdit}
                onShowInCode={revealInCode}
                onDelete={() => void deleteSelected()}
                currentType={primaryType}
                onSetType={(t) => {
                  for (const id of sel.states) void run(stateOps.setStateType, { id, type: t })
                }}
                connectActive={connectFrom !== null}
                onToggleConnect={() => {
                  setOpenMenu(null)
                  setConnectFrom((p) => (p ? null : (sel.states[0] ?? null)))
                }}
                onAddStart={() => singleState && void run(stateOps.addStart, { id: singleState })}
                onAddEnd={() => singleState && void run(stateOps.addEnd, { id: singleState })}
                onAddNote={() => singleState && void run(stateOps.addNote, { id: singleState })}
                canAddNote={!hasNote}
                onGroup={groupSelected}
                onMoveOut={() =>
                  void run(stateOps.moveOutOfComposite, {
                    ids: sel.states.filter((id) => model.states.get(id)?.openStmt === undefined)
                  })
                }
                canMoveOut={canMoveOut}
                composites={moveTargets}
                onMoveInto={(composite) =>
                  void run(stateOps.moveToComposite, { ids: sel.states, composite })
                }
                onReverse={() =>
                  sel.transitions[0] !== undefined &&
                  void run(stateOps.reverseTransition, { index: sel.transitions[0] })
                }
              />
            </div>
          )}
        </>
      )}

      {opError && (
        <div className="canvas-error-toast panzoom-exclude" role="alert">
          <span>{opError}</span>
          <button
            type="button"
            className="canvas-error-dismiss"
            aria-label="Dismiss canvas error"
            onClick={() => setOpError(null)}
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}
