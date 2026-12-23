import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type PointerEvent as ReactPointerEvent
} from 'react'
import {
  buildSeqModel,
  decodeLabel,
  isAutonumberOn,
  moveSlot,
  participantFootprint,
  runSeqOp,
  slotForY,
  verifySeqModel,
  withEstimates,
  addMessage,
  addNote,
  addParticipant,
  deleteParticipant,
  deleteStatement,
  moveStatement,
  renameParticipant,
  setArrow,
  setMessageText,
  swapDirection,
  toggleAutonumber,
  type NotePlacement,
  type RunSeqOutcome,
  type SeqModel,
  type SeqOpResult,
  type SeqSelection,
  type Slot
} from '../../../../core/sequence'
import { ArrowRight, SquareUserRound, StickyNote, User } from 'lucide-react'
import { shortcutKeys } from '../../shortcuts'
import type { DiagramOverlayProps } from '../diagramEditors'
import type { Box } from '../adapter'
import { dispatchPatches } from '../opRunner'
import { AutonumberIcon } from './SequenceIcons'
import { locateSequence, rowYs, type SeqGeometry } from './geometry'
import { MessageToolbar, NoteToolbar, ParticipantToolbar, type SeqMenu } from './SequenceToolbar'
import { ToolbarTooltips } from '../toolbar/Tooltip'
import { tipLabel } from '../toolbar/tipLabel'
import '../canvas.css'
import './sequence.css'

type Sel = SeqSelection

interface InlineEdit {
  target: Sel
  initial: string
  left: number
  top: number
  width: number
  height: number
  fontFamily: string
  fontSize: number
  fontWeight: string
  color: string
  textEl?: SVGElement
}

type Drag =
  | {
      kind: 'connect'
      fromId: string
      startX: number
      startY: number
      x: number
      y: number
      moved: boolean
    }
  | {
      kind: 'move'
      index: number
      startX: number
      startY: number
      x: number
      y: number
      moved: boolean
    }

const DRAG_THRESHOLD = 5
const LIFELINE_SNAP = 64

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  const el = target as HTMLElement
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    Boolean(el.isContentEditable) ||
    Boolean(target.closest('.cm-editor'))
  )
}

function selKey(s: Sel): string {
  return s.kind === 'participant' ? `p:${s.id}` : `${s.kind[0]}:${s.index}`
}

function skipGlued(model: SeqModel, b: number): number {
  let i = b
  while (i < model.stmts.length) {
    const st = model.stmts[i]
    if ((st.kind === 'activate' || st.kind === 'deactivate') && st.solo) i++
    else break
  }
  return i
}

/** Selection still pointing at the same kind of statement/participant in `model`. */
function validSelection(model: SeqModel, sel: Sel | null): Sel | null {
  if (!sel) return null
  if (sel.kind === 'participant') return model.actors.some((a) => a.id === sel.id) ? sel : null
  const st = model.stmts[sel.index]
  return st && st.kind === sel.kind ? sel : null
}

interface EditGeometry {
  box: { x: number; y: number; width: number; height: number }
  initial: string
  textEl?: SVGElement
}

/** Where the inline editor of `target` sits, its starting text and the SVG text it replaces. */
function editTargetGeometry(
  m: SeqModel,
  g: SeqGeometry,
  target: Sel,
  scale: number
): EditGeometry | null {
  if (target.kind === 'participant') {
    const a = m.actors.find((x) => x.id === target.id)
    const p = g.participants.get(target.id)
    if (!a || !p?.top) return null
    return { box: p.top, initial: decodeLabel(a.label), textEl: p.topText }
  }
  const st = m.stmts[target.index]
  const row = g.rows.get(target.index)
  if (!st || !row || (st.kind !== 'message' && st.kind !== 'note')) return null
  const initial = decodeLabel(st.text)
  if (st.kind === 'note') return { box: row.box, initial, textEl: row.textEl }
  const tb = row.textBox ?? { x: row.box.cx - 60, y: row.y - 24, width: 120, height: 20 }
  const width = Math.max(tb.width + 24, 140 * Math.min(scale, 1.5))
  return {
    box: { x: tb.x + tb.width / 2 - width / 2, y: tb.y - 2, width, height: tb.height + 4 },
    initial,
    textEl: row.textEl
  }
}

/** Participant whose lifeline is nearest to `x` (within the snap distance). */
function nearestLifeline(geo: SeqGeometry | null, x: number): string | null {
  if (!geo) return null
  let best: string | null = null
  let bestD = LIFELINE_SNAP
  for (const [id, p] of geo.participants) {
    if (!p.lifeline) continue
    const d = Math.abs(p.lifeline.x - x)
    if (d <= bestD) {
      best = id
      bestD = d
    }
  }
  return best
}

/** y (container px) where a statement dropped into `slot` would be drawn. */
function slotLineY(model: SeqModel, geo: SeqGeometry, slot: Slot, skip: number): number {
  const all = withEstimates(model, rowYs(geo), skip)
  let before: number | undefined
  let after: number | undefined
  for (const [i, y] of all) {
    if (i < slot.boundary) before = before === undefined ? y : Math.max(before, y)
    else after = after === undefined ? y : Math.min(after, y)
  }
  if (before !== undefined && after !== undefined) return (before + after) / 2
  if (before !== undefined) return before + 28
  if (after !== undefined) return after - 28
  return 120
}

export function SequenceOverlay(props: DiagramOverlayProps): JSX.Element | null {
  const {
    text,
    svgRoot,
    containerEl,
    panzoomTransform,
    editorView,
    editMode: editModeProp,
    onEditModeChange,
    readOnlyReason,
    spacePanning,
    onRevealInCode,
    leadingControls
  } = props

  const model = useMemo(() => buildSeqModel(text), [text])
  const [modelProblem, setModelProblem] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    void verifySeqModel(text).then((r) => {
      if (!cancelled) setModelProblem(r.ok ? null : (r.detail ?? 'unsupported syntax'))
    })
    return () => {
      cancelled = true
    }
  }, [text])
  const lockReason =
    readOnlyReason ?? (modelProblem ? `Visual editing is unavailable: ${modelProblem}` : null)
  const editMode = Boolean(editModeProp) && !lockReason

  // ---------------------------------------------------------------- geometry
  const [resizeTick, setResizeTick] = useState(0)
  useEffect(() => {
    if (!containerEl || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setResizeTick((n) => n + 1))
    ro.observe(containerEl)
    return () => ro.disconnect()
  }, [containerEl])
  // Measured from the live SVG (already carrying the panzoom transform) on every render input.
  const geo = useMemo<SeqGeometry | null>(() => {
    void resizeTick
    void panzoomTransform
    return svgRoot && containerEl ? locateSequence(model, svgRoot, containerEl) : null
  }, [svgRoot, containerEl, model, panzoomTransform, resizeTick])

  // ---------------------------------------------------------------- state
  const [sel, setSelState] = useState<Sel | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [lifelineDot, setLifelineDot] = useState<{ id: string; y: number } | null>(null)
  const [openMenu, setOpenMenu] = useState<SeqMenu>(null)
  const [inline, setInlineState] = useState<InlineEdit | null>(null)
  const [drag, setDragState] = useState<Drag | null>(null)
  const [opError, setOpError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const selection = editMode ? validSelection(model, sel) : null
  const inlineRef = useRef<InlineEdit | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const busyRef = useRef(false)
  const pendingRef = useRef<{ selection?: Sel; edit: boolean } | null>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const editorElRef = useRef<HTMLDivElement>(null)
  const latest = useRef({ model, geo, selection, editMode })
  useLayoutEffect(() => {
    latest.current = { model, geo, selection, editMode }
  })

  const setSel = useCallback((next: Sel | null) => {
    setSelState(next)
    setOpenMenu(null)
  }, [])
  const setInline = useCallback((next: InlineEdit | null) => {
    inlineRef.current = next
    setInlineState(next)
  }, [])
  const setDrag = useCallback((next: Drag | null) => {
    dragRef.current = next
    setDragState(next)
  }, [])

  // Leaving edit mode drops all transient UI.
  const changeEditMode = useCallback(
    (next: boolean) => {
      if (!next) {
        inlineRef.current = null
        setInlineState(null)
        dragRef.current = null
        setDragState(null)
        setSelState(null)
        setOpenMenu(null)
        setHover(null)
        setLifelineDot(null)
      }
      onEditModeChange(next)
    },
    [onEditModeChange]
  )

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(null), 4500)
    return () => window.clearTimeout(t)
  }, [notice])

  // ---------------------------------------------------------------- op execution
  const exec = useCallback(
    async <A,>(
      op: (m: SeqModel, a: A) => SeqOpResult,
      args: A,
      options?: { edit?: boolean; notice?: string }
    ): Promise<boolean> => {
      if (busyRef.current || !editorView || lockReason) return false
      busyRef.current = true
      try {
        const base = editorView.state.doc.toString()
        const out: RunSeqOutcome = await runSeqOp(base, op, args)
        if (!out.ok) {
          setOpError(out.error)
          return false
        }
        setOpError(null)
        if (out.patches.length === 0) {
          if (out.selection) setSel(out.selection)
          return true
        }
        pendingRef.current = { selection: out.selection, edit: options?.edit ?? false }
        if (!dispatchPatches(editorView, out.patches, { expectedDoc: base })) {
          pendingRef.current = null
          setOpError('The document changed while editing; try again.')
          return false
        }
        if (options?.notice) setNotice(options.notice)
        return true
      } finally {
        busyRef.current = false
      }
    },
    [editorView, lockReason, setSel]
  )

  // Apply the selection an op asked for once its text reached the preview.
  useEffect(() => {
    const p = pendingRef.current
    if (!p) return
    if (p.selection) setSelState(p.selection)
    else setSelState(null)
    setOpenMenu(null)
    if (!p.edit) pendingRef.current = null
  }, [text])

  const openInlineEdit = useCallback(
    (target: Sel): boolean => {
      const { model: m, geo: g } = latest.current
      if (!g || !containerEl) return false
      const scale = panzoomTransform.scale || 1
      const resolved = editTargetGeometry(m, g, target, scale)
      if (!resolved) return false
      const { box, initial, textEl } = resolved
      const style = textEl ? getComputedStyle(textEl) : null
      const fontSize = style ? parseFloat(style.fontSize) || 16 : 16
      setInline({
        target,
        initial,
        left: box.x,
        top: box.y,
        width: box.width,
        height: box.height,
        fontFamily: style?.fontFamily ?? 'inherit',
        fontSize: fontSize * scale,
        fontWeight: style?.fontWeight ?? '400',
        color: style && style.fill && style.fill !== 'none' ? style.fill : 'var(--text-primary)',
        textEl
      })
      setOpenMenu(null)
      return true
    },
    [containerEl, panzoomTransform.scale, setInline]
  )

  // Open the editor for a freshly added element as soon as its geometry exists.
  useEffect(() => {
    const p = pendingRef.current
    if (!p?.edit || !p.selection || !geo) return
    const s = validSelection(model, p.selection)
    if (!s) return
    if (openInlineEdit(s)) {
      pendingRef.current = null
      setSelState(s)
    }
  }, [geo, model, openInlineEdit])

  // Hide the SVG text underneath the editor.
  useEffect(() => {
    const el = inline?.textEl
    if (!el) return
    el.style.setProperty('visibility', 'hidden')
    return () => {
      el.style.removeProperty('visibility')
    }
  }, [inline])

  useEffect(() => {
    if (!inline || !editorElRef.current) return
    const el = editorElRef.current
    el.textContent = inline.initial
    el.focus({ preventScroll: true })
    const range = document.createRange()
    range.selectNodeContents(el)
    const s = window.getSelection()
    s?.removeAllRanges()
    s?.addRange(range)
    // Only when a new edit session opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inline?.target && selKey(inline.target)])

  const commitInline = useCallback(async () => {
    const ie = inlineRef.current
    if (!ie) return
    const value = (editorElRef.current?.innerText ?? ie.initial).replace(/\u00a0/g, ' ').trim()
    setInline(null)
    if (value === '' || value === ie.initial.trim()) return
    const t = ie.target
    if (t.kind === 'participant') {
      await exec(renameParticipant, { id: t.id, label: value })
    } else {
      await exec(setMessageText, { index: t.index, text: value })
    }
  }, [exec, setInline])

  const cancelInline = useCallback(() => setInline(null), [setInline])

  // Click outside commits the inline editor.
  const isEditing = inline !== null
  useEffect(() => {
    if (!isEditing) return
    const onDown = (e: PointerEvent): void => {
      const target = e.target as Element | null
      if (target && overlayRef.current?.querySelector('.canvas-inline-editor')?.contains(target))
        return
      void commitInline()
    }
    const onBlur = (): void => void commitInline()
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [isEditing, commitInline])

  // ---------------------------------------------------------------- actions
  const reveal = useCallback(
    (s: Sel | null) => {
      if (!s || !onRevealInCode) return
      const { model: m } = latest.current
      let st = s.kind === 'participant' ? undefined : m.stmts[s.index]
      if (s.kind === 'participant') {
        const actor = m.actors.find((a) => a.id === s.id)
        st = actor ? m.stmts[actor.declIndex >= 0 ? actor.declIndex : actor.createdBy] : undefined
      }
      if (st) onRevealInCode([{ from: st.from, to: st.to }])
    },
    [onRevealInCode]
  )

  const addParticipantNow = useCallback(() => {
    void exec(addParticipant, {}, { edit: true })
  }, [exec])

  const addActorNow = useCallback(() => {
    void exec(addParticipant, { kind: 'actor' }, { edit: true })
  }, [exec])

  const addMessageNow = useCallback(() => {
    const { model: m, selection: s } = latest.current
    if (m.actors.length === 0) return
    const fromIdx = s?.kind === 'participant' ? m.actors.findIndex((a) => a.id === s.id) : 0
    const idx = fromIdx >= 0 ? fromIdx : 0
    const from = m.actors[idx].id
    const to = m.actors.length >= 2 ? m.actors[(idx + 1) % m.actors.length].id : from
    void exec(addMessage, { from, to, boundary: m.stmts.length, bias: 'after' }, { edit: true })
  }, [exec])

  const addNoteNow = useCallback(() => {
    const { model: m, selection: s } = latest.current
    if (m.actors.length === 0) return
    const actor = s?.kind === 'participant' ? s.id : m.actors[0].id
    void exec(addNote, { actor, placement: 'right of' }, { edit: true })
  }, [exec])

  const deleteSelection = useCallback(async () => {
    const s = latest.current.selection
    if (!s) return
    if (s.kind === 'participant') {
      const m = latest.current.model
      const gone = participantFootprint(m, s.id)
      let messages = 0
      let notes = 0
      for (const i of gone) {
        const k = m.stmts[i].kind
        if (k === 'message') messages++
        else if (k === 'note') notes++
      }
      const parts = [
        messages && `${messages} message${messages === 1 ? '' : 's'}`,
        notes && `${notes} note${notes === 1 ? '' : 's'}`
      ].filter(Boolean)
      const label = m.actors.find((a) => a.id === s.id)?.label ?? s.id
      await exec(
        deleteParticipant,
        { id: s.id },
        {
          notice: `Deleted ${decodeLabel(label)}${parts.length ? ` with ${parts.join(' and ')}` : ''}. Undo restores it.`
        }
      )
    } else {
      await exec(deleteStatement, { index: s.index })
    }
  }, [exec])

  const moveByKeyboard = useCallback(
    (dir: 'up' | 'down') => {
      const { model: m, selection: s } = latest.current
      if (!s || s.kind === 'participant') return
      const st = m.stmts[s.index]
      let boundary: number | null = null
      if (dir === 'up') {
        for (let j = st.index - 1; j >= 0; j--) {
          const o = m.stmts[j]
          if (o.parent !== st.parent) continue
          if (o.kind === 'end') boundary = o.owner
          else if (
            o.kind === 'message' ||
            o.kind === 'note' ||
            o.kind === 'block' ||
            o.kind === 'branch'
          )
            boundary = j
          if (boundary !== null) break
        }
      } else {
        for (let j = st.index + 1; j < m.stmts.length; j++) {
          const o = m.stmts[j]
          if (o.parent !== st.parent) continue
          if (o.kind === 'block') boundary = (o.endIndex >= 0 ? o.endIndex : j) + 1
          else if (o.kind === 'message' || o.kind === 'note' || o.kind === 'branch')
            boundary = skipGlued(m, j + 1)
          if (boundary !== null) break
        }
      }
      if (boundary === null) return
      void exec(moveStatement, { index: st.index, boundary })
    },
    [exec]
  )

  // ---------------------------------------------------------------- pointer helpers
  const localPoint = useCallback(
    (e: { clientX: number; clientY: number }): { x: number; y: number } => {
      const rect = containerEl?.getBoundingClientRect()
      return {
        x: e.clientX - (rect?.left ?? 0) + (containerEl?.scrollLeft ?? 0),
        y: e.clientY - (rect?.top ?? 0) + (containerEl?.scrollTop ?? 0)
      }
    },
    [containerEl]
  )

  const startDrag = useCallback(
    (e: ReactPointerEvent, make: (x: number, y: number) => Drag) => {
      if (e.button !== 0 || spacePanning) return
      const p = localPoint(e)
      setDrag(make(p.x, p.y))
    },
    [localPoint, setDrag, spacePanning]
  )

  const isDragging = drag !== null
  useEffect(() => {
    if (!isDragging) return
    const onMove = (e: PointerEvent): void => {
      const d = dragRef.current
      if (!d) return
      const p = localPoint(e)
      const moved = d.moved || Math.hypot(p.x - d.startX, p.y - d.startY) > DRAG_THRESHOLD
      setDrag({ ...d, x: p.x, y: p.y, moved })
    }
    const onUp = (e: PointerEvent): void => {
      const d = dragRef.current
      setDrag(null)
      if (!d) return
      const p = localPoint(e)
      const { model: m, geo: g } = latest.current
      if (d.kind === 'connect') {
        if (!d.moved) {
          setSel({ kind: 'participant', id: d.fromId })
          return
        }
        const to = nearestLifeline(g, p.x)
        if (!to || !g) return
        const slot = slotForY(m, rowYs(g), p.y)
        void exec(
          addMessage,
          { from: d.fromId, to, boundary: slot.boundary, bias: slot.bias },
          { edit: true }
        )
        return
      }
      if (!d.moved || !g) return
      const slot = moveSlot(m, rowYs(g), p.y, d.index)
      void exec(moveStatement, { index: d.index, boundary: slot.boundary })
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setDrag(null)
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [isDragging, localPoint, exec, setDrag, setSel])

  // Empty background click deselects.
  useEffect(() => {
    if (!editMode || !containerEl) return
    let downPos: { x: number; y: number } | null = null
    const onDown = (e: PointerEvent): void => {
      const t = e.target as HTMLElement | null
      downPos =
        t?.closest('.panzoom-exclude') || t?.closest('.canvas-mode-bar')
          ? null
          : { x: e.clientX, y: e.clientY }
    }
    const onClick = (e: MouseEvent): void => {
      const t = e.target as HTMLElement | null
      if (t?.closest('.panzoom-exclude') || t?.closest('.canvas-mode-bar')) return
      if (downPos && Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 4) return
      setOpenMenu(null)
      setSelState(null)
    }
    containerEl.addEventListener('pointerdown', onDown)
    containerEl.addEventListener('click', onClick)
    return () => {
      containerEl.removeEventListener('pointerdown', onDown)
      containerEl.removeEventListener('click', onClick)
    }
  }, [containerEl, editMode])

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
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
      if (document.querySelector('[role="dialog"], .layout-picker-panel')) return
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      if (key === 'e' && !mod && !e.shiftKey && !e.altKey) {
        if (!lockReason) {
          e.preventDefault()
          changeEditMode(!editModeProp)
        }
        return
      }
      if (!editMode) return
      const s = latest.current.selection
      if (e.key === 'Escape') {
        if (inlineRef.current) {
          e.preventDefault()
          cancelInline()
        } else if (openMenu) {
          e.preventDefault()
          setOpenMenu(null)
        } else if (s) {
          e.preventDefault()
          setSel(null)
        }
        return
      }
      if (mod && e.key === 'Enter') {
        if (s) {
          e.preventDefault()
          reveal(s)
        }
        return
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (s) {
          e.preventDefault()
          void deleteSelection()
        }
        return
      }
      if (e.key === 'F2' || (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey)) {
        if (e.key === 'Enter') {
          const tag = (document.activeElement as HTMLElement | null)?.tagName
          if (tag === 'BUTTON' || tag === 'SELECT') return
        }
        if (s) {
          e.preventDefault()
          openInlineEdit(s)
        }
        return
      }
      if (e.key === 'Tab' && !mod && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        if (s?.kind === 'message') {
          const { model: m } = latest.current
          const st = m.stmts[s.index]
          if (st.kind === 'message') {
            void exec(
              addMessage,
              {
                from: st.to_,
                to: st.from_,
                boundary: skipGlued(m, st.index + 1),
                bias: 'after' as const,
                arrow: '-->>',
                text: 'Reply'
              },
              { edit: true }
            )
          }
        } else addParticipantNow()
        return
      }
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (s && s.kind !== 'participant') {
          e.preventDefault()
          moveByKeyboard(e.key === 'ArrowUp' ? 'up' : 'down')
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    containerEl,
    editMode,
    editModeProp,
    lockReason,
    changeEditMode,
    openMenu,
    cancelInline,
    setSel,
    reveal,
    deleteSelection,
    openInlineEdit,
    exec,
    addParticipantNow,
    moveByKeyboard
  ])

  // ---------------------------------------------------------------- render
  if (!containerEl) return null

  const autonumber = isAutonumberOn(model)
  const showModeToggle = true

  // Toolbar anchor.
  let anchor: { x: number; y: number; w: number; h: number } | null = null
  if (editMode && geo && selection && !inline && !drag?.moved) {
    if (selection.kind === 'participant') {
      const b = geo.participants.get(selection.id)?.top
      if (b) anchor = { x: b.cx, y: b.y, w: b.width, h: b.height }
    } else {
      const r = geo.rows.get(selection.index)
      if (r) anchor = { x: r.box.cx, y: r.box.y, w: r.box.width, h: r.box.height }
    }
  }
  const containerWidth = containerEl.clientWidth
  const toolbarLeft = anchor
    ? Math.min(Math.max(anchor.x, 150), Math.max(150, containerWidth - 150))
    : 0
  const toolbarTop = anchor ? (anchor.y - 48 < 6 ? anchor.y + anchor.h + 12 : anchor.y - 48) : 0

  const lastTop = (() => {
    if (!geo) return null
    let best: { x: number; y: number; width: number; height: number; cy: number } | null = null
    let minY = Infinity
    for (const p of geo.participants.values()) if (p.top) minY = Math.min(minY, p.top.y)
    for (const p of geo.participants.values()) {
      if (!p.top || p.top.y > minY + 4) continue
      if (!best || p.top.x > best.x) best = p.top
    }
    return best
  })()

  const participantBoxes: { a: SeqModel['actors'][number]; which: 'top' | 'bottom'; box: Box }[] =
    []
  if (geo) {
    for (const a of model.actors) {
      const p = geo.participants.get(a.id)
      if (p?.top) participantBoxes.push({ a, which: 'top', box: p.top })
      if (p?.bottom) participantBoxes.push({ a, which: 'bottom', box: p.bottom })
    }
  }

  const ys = geo ? rowYs(geo) : null
  let dropY: number | null = null
  let connectTo: string | null = null
  if (drag?.moved && geo && ys) {
    if (drag.kind === 'connect') {
      connectTo = nearestLifeline(geo, drag.x)
      dropY = slotLineY(model, geo, slotForY(model, ys, drag.y), -1)
    } else {
      dropY = slotLineY(model, geo, moveSlot(model, ys, drag.y, drag.index), drag.index)
    }
  }

  const selectedStmt =
    selection && selection.kind !== 'participant' ? model.stmts[selection.index] : null

  return (
    <div
      ref={overlayRef}
      className={`canvas-overlay ${editMode ? 'is-edit-mode' : ''} ${spacePanning ? 'is-space-pan' : ''}`}
      data-testid="canvas-overlay"
      aria-label="Diagram visual editor overlay"
    >
      <ToolbarTooltips />
      {(showModeToggle || leadingControls) && (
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
            onClick={() => changeEditMode(!editModeProp)}
          >
            <span className="canvas-mode-dot" aria-hidden="true" />
            {lockReason ? 'Read-only' : editMode ? 'Edit Mode' : 'Edit'}
          </button>
          {editMode && (
            <button
              type="button"
              className={`canvas-mode-pill ${autonumber ? 'is-active' : ''}`}
              aria-pressed={autonumber}
              aria-label="Toggle autonumber"
              data-tip="Number the messages"
              onClick={() => void exec(toggleAutonumber, undefined as never)}
            >
              <span className="seq-pill-icon">
                <AutonumberIcon />
              </span>
              Autonumber
            </button>
          )}
        </div>
      )}

      {editMode && (
        <div
          className="sequence-palette panzoom-exclude"
          aria-label="Sequence palette"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            aria-label="Add participant"
            data-tip={tipLabel('Add participant', 'Tab')}
            onClick={addParticipantNow}
          >
            <SquareUserRound size={15} aria-hidden="true" />
            Participant
          </button>
          <button type="button" aria-label="Add actor" data-tip="Add actor" onClick={addActorNow}>
            <User size={15} aria-hidden="true" />
            Actor
          </button>
          <button
            type="button"
            aria-label="Add message"
            data-tip={model.actors.length === 0 ? 'Add a participant first' : 'Add message'}
            disabled={model.actors.length === 0}
            onClick={addMessageNow}
          >
            <ArrowRight size={15} aria-hidden="true" />
            Message
          </button>
          <button
            type="button"
            aria-label="Add note"
            data-tip={model.actors.length === 0 ? 'Add a participant first' : 'Add note'}
            disabled={model.actors.length === 0}
            onClick={addNoteNow}
          >
            <StickyNote size={15} aria-hidden="true" />
            Note
          </button>
        </div>
      )}

      {editMode && geo && (
        <>
          {/* Lifelines: drag to another lifeline to add a message */}
          {model.actors.map((a) => {
            const p = geo.participants.get(a.id)
            if (!p?.lifeline) return null
            const key = `p:${a.id}`
            const isSelected = selection?.kind === 'participant' && selection.id === a.id
            return (
              <div
                key={`life-${a.id}`}
                className={`seq-lifeline-hit panzoom-exclude ${hover === key ? 'is-hovered' : ''} ${isSelected ? 'is-selected' : ''}`}
                data-testid={`seq-lifeline-${a.id}`}
                style={{
                  left: p.lifeline.x,
                  top: p.lifeline.y1,
                  height: Math.max(0, p.lifeline.y2 - p.lifeline.y1)
                }}
                onPointerEnter={() => setHover(key)}
                onPointerLeave={() => {
                  setHover((h) => (h === key ? null : h))
                  setLifelineDot(null)
                }}
                onPointerMove={(e) => {
                  if (!dragRef.current) setLifelineDot({ id: a.id, y: localPoint(e).y })
                }}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  startDrag(e, (x, y) => ({
                    kind: 'connect',
                    fromId: a.id,
                    startX: x,
                    startY: y,
                    x,
                    y,
                    moved: false
                  }))
                }}
                onClick={(e) => e.stopPropagation()}
              />
            )
          })}
          {lifelineDot && !drag && geo.participants.get(lifelineDot.id)?.lifeline && (
            <div
              className="seq-lifeline-dot"
              style={{
                left: geo.participants.get(lifelineDot.id)!.lifeline!.x,
                top: lifelineDot.y
              }}
            />
          )}

          {/* Participant boxes (top and bottom) */}
          {participantBoxes.map(({ a, which, box }) => {
            const key = `p:${a.id}`
            const isSelected = selection?.kind === 'participant' && selection.id === a.id
            const editing =
              inline?.target.kind === 'participant' && inline.target.id === a.id && which === 'top'
            const connectTarget = connectTo === a.id && drag?.kind === 'connect'
            return (
              <div
                key={`${which}-${a.id}`}
                className={`canvas-node-hit panzoom-exclude ${isSelected ? 'is-selected' : ''} ${hover === key ? 'is-hovered' : ''} ${connectTarget ? 'is-drop-target' : ''} ${editing ? 'is-editing' : ''}`}
                data-testid={`seq-participant-${which}-${a.id}`}
                style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
                onPointerEnter={() => setHover(key)}
                onPointerLeave={() => setHover((h) => (h === key ? null : h))}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  if (e.button === 0 && !spacePanning) setSel({ kind: 'participant', id: a.id })
                }}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  openInlineEdit({ kind: 'participant', id: a.id })
                }}
              />
            )
          })}

          {/* Messages and notes */}
          {model.stmts.map((st) => {
            if (st.kind !== 'message' && st.kind !== 'note') return null
            const row = geo.rows.get(st.index)
            if (!row) return null
            const key = `${st.kind[0]}:${st.index}`
            const isSelected = selection?.kind === st.kind && selection.index === st.index
            const dragging = drag?.kind === 'move' && drag.index === st.index && drag.moved
            const editTarget = inline?.target
            const editing =
              editTarget !== undefined &&
              editTarget.kind === st.kind &&
              editTarget.index === st.index
            const pad = st.kind === 'message' ? 5 : 0
            const height = Math.max(row.box.height + pad * 2, 22)
            const top = row.box.y + row.box.height / 2 - height / 2
            return (
              <div
                key={`row-${st.index}`}
                className={`canvas-node-hit seq-row-hit panzoom-exclude ${isSelected ? 'is-selected' : ''} ${hover === key ? 'is-hovered' : ''} ${st.solo ? 'is-movable' : ''} ${dragging ? 'is-dragging' : ''} ${editing ? 'is-editing' : ''}`}
                data-testid={`seq-${st.kind}-${st.index}`}
                style={{ left: row.box.x - pad, top, width: row.box.width + pad * 2, height }}
                onPointerEnter={() => setHover(key)}
                onPointerLeave={() => setHover((h) => (h === key ? null : h))}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  if (e.button !== 0 || spacePanning) return
                  setSel({ kind: st.kind, index: st.index })
                  if (st.solo) {
                    startDrag(e, (x, y) => ({
                      kind: 'move',
                      index: st.index,
                      startX: x,
                      startY: y,
                      x,
                      y,
                      moved: false
                    }))
                  }
                }}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  openInlineEdit({ kind: st.kind, index: st.index })
                }}
              />
            )
          })}

          {/* + button right of the last participant */}
          {lastTop && !inline && (
            <button
              type="button"
              className="canvas-add-btn panzoom-exclude"
              aria-label="Add participant"
              data-tip={tipLabel('Add participant', 'Tab')}
              style={{ left: lastTop.x + lastTop.width + 26, top: lastTop.cy }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                addParticipantNow()
              }}
            >
              +
            </button>
          )}

          {/* Drag previews */}
          {drag?.moved && dropY !== null && (
            <svg className="canvas-overlay-svg" aria-hidden="true">
              {drag.kind === 'connect'
                ? (() => {
                    const from = geo.participants.get(drag.fromId)?.lifeline
                    const to = connectTo ? geo.participants.get(connectTo)?.lifeline : undefined
                    if (!from) return null
                    const x2 = to ? to.x : drag.x
                    const self = connectTo === drag.fromId
                    return (
                      <g>
                        {self ? (
                          <path
                            className="seq-drop-line"
                            d={`M ${from.x} ${dropY} h 40 v 20 h -40`}
                          />
                        ) : (
                          <>
                            <line
                              className={`seq-drop-line ${to ? '' : 'is-dashed'}`}
                              x1={from.x}
                              y1={dropY}
                              x2={x2}
                              y2={dropY}
                            />
                            <polygon
                              className="seq-drop-head"
                              points={`${x2},${dropY} ${x2 + (x2 >= from.x ? -10 : 10)},${dropY - 5} ${x2 + (x2 >= from.x ? -10 : 10)},${dropY + 5}`}
                            />
                          </>
                        )}
                      </g>
                    )
                  })()
                : (() => {
                    const r = geo.rows.get(drag.index)
                    const x1 = r ? r.box.x : 0
                    const x2 = r ? r.box.x + r.box.width : 200
                    return (
                      <line
                        className="seq-drop-line"
                        x1={x1 - 10}
                        y1={dropY}
                        x2={x2 + 10}
                        y2={dropY}
                      />
                    )
                  })()}
            </svg>
          )}
        </>
      )}

      {/* Inline editor */}
      {editMode && inline && (
        <div
          className={`canvas-inline-editor panzoom-exclude ${inline.target.kind === 'message' ? 'is-edge-edit' : ''}`}
          style={{
            left: inline.left,
            top: inline.top,
            width: inline.width,
            minHeight: inline.height
          }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            ref={editorElRef}
            contentEditable
            suppressContentEditableWarning
            spellCheck={false}
            role="textbox"
            aria-multiline="true"
            aria-label={
              inline.target.kind === 'participant'
                ? 'Edit participant name'
                : inline.target.kind === 'note'
                  ? 'Edit note text'
                  : 'Edit message text'
            }
            className="canvas-inline-content"
            style={{
              fontFamily: inline.fontFamily,
              fontSize: `${inline.fontSize}px`,
              fontWeight: inline.fontWeight,
              color: inline.color
            }}
            onPaste={(e) => {
              e.preventDefault()
              const plain = e.clipboardData.getData('text/plain')
              if (plain) document.execCommand('insertText', false, plain)
            }}
            onKeyDown={(e) => {
              const mod = e.metaKey || e.ctrlKey
              if (
                mod &&
                !e.altKey &&
                (e.key === '=' || e.key === '-' || e.key === '0' || e.key === '+')
              )
                return
              e.stopPropagation()
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Escape') {
                e.preventDefault()
                cancelInline()
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void commitInline()
              } else if (e.key === 'Enter' && e.shiftKey) {
                e.preventDefault()
                document.execCommand('insertLineBreak')
              }
            }}
            onBlur={() => void commitInline()}
          />
        </div>
      )}

      {/* Floating toolbar */}
      {anchor && selection && (
        <div
          className="canvas-floating-toolbar panzoom-exclude"
          role="toolbar"
          aria-label="Selection actions"
          style={{ left: toolbarLeft, top: toolbarTop }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {selection.kind === 'participant' ? (
            <ParticipantToolbar
              openMenu={openMenu}
              onToggleMenu={(m) => setOpenMenu((prev) => (prev === m ? null : m))}
              onCloseMenu={() => setOpenMenu(null)}
              onEditText={() => openInlineEdit(selection)}
              onShowInCode={() => reveal(selection)}
              onDelete={() => void deleteSelection()}
              onAddParticipant={addParticipantNow}
              onAddNote={(placement: NotePlacement) =>
                void exec(addNote, { actor: selection.id, placement }, { edit: true })
              }
            />
          ) : selection.kind === 'message' && selectedStmt?.kind === 'message' ? (
            <MessageToolbar
              openMenu={openMenu}
              onToggleMenu={(m) => setOpenMenu((prev) => (prev === m ? null : m))}
              onCloseMenu={() => setOpenMenu(null)}
              onEditText={() => openInlineEdit(selection)}
              onShowInCode={() => reveal(selection)}
              onDelete={() => void deleteSelection()}
              arrow={selectedStmt.arrow}
              canSwap={selectedStmt.from_ !== selectedStmt.to_}
              onSetArrow={(arrow) => void exec(setArrow, { index: selectedStmt.index, arrow })}
              onSwap={() => void exec(swapDirection, { index: selectedStmt.index })}
            />
          ) : (
            <NoteToolbar
              openMenu={openMenu}
              onToggleMenu={() => undefined}
              onCloseMenu={() => setOpenMenu(null)}
              onEditText={() => openInlineEdit(selection)}
              onShowInCode={() => reveal(selection)}
              onDelete={() => void deleteSelection()}
            />
          )}
        </div>
      )}

      {editMode && geo === null && svgRoot && (
        <div className="canvas-connect-hint panzoom-exclude" role="status">
          Updating…
        </div>
      )}

      {editMode && !opError && notice && (
        <div className="seq-toast panzoom-exclude" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="canvas-error-dismiss"
            aria-label="Dismiss"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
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
      <span hidden>{shortcutKeys('rename')}</span>
    </div>
  )
}
