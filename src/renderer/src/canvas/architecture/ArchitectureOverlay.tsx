import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { CircleDot, Folder, Server } from 'lucide-react'
import {
  parseArchitecture,
  runArchOp,
  type ArchOpFn,
  type ArchSide
} from '../../../../core/architecture'
import * as archOps from '../../../../core/architecture/ops'
import { bbox, sampleEdgePathPoints, type Box } from '../adapter'
import type { DiagramOverlayProps } from '../diagramEditors'
import { dispatchPatches } from '../opRunner'
import { QuickAddArrow } from '../shapes'
import {
  QUICK_ADD_DRAG_THRESHOLD,
  buildQuickAddGhostGeometry,
  detectNearbyQuickAddSide,
  fallbackGhostBox,
  quickAddEdgeMidpoint,
  quickAddHandleCoords,
  type QuickAddSide
} from '../quickAdd'
import { locateArchitecture } from './locate'
import { ArchitectureToolbar } from './ArchitectureToolbar'
import '../canvas.css'
import './architecture.css'

type Selection = { kind: 'item'; id: string } | { kind: 'edge'; index: number } | null
type Drag = {
  id: string
  side: ArchSide
  startX: number
  startY: number
  x: number
  y: number
  target?: { id: string; side: ArchSide }
}
const PALETTE_ITEMS = [
  { kind: 'service', label: 'Service', Icon: Server },
  { kind: 'group', label: 'Group', Icon: Folder },
  { kind: 'junction', label: 'Junction', Icon: CircleDot }
] as const
const sides: ArchSide[] = ['T', 'R', 'B', 'L']
const quickSide: Record<ArchSide, QuickAddSide> = { T: 'top', R: 'right', B: 'bottom', L: 'left' }
const opposite: Record<ArchSide, ArchSide> = { T: 'B', R: 'L', B: 'T', L: 'R' }
function port(b: Box, side: ArchSide): { x: number; y: number } {
  return quickAddEdgeMidpoint(b, quickSide[side])
}
function closestSide(b: Box, x: number, y: number): ArchSide {
  return sides.reduce((best, side) => {
    const a = port(b, best),
      c = port(b, side)
    return Math.hypot(c.x - x, c.y - y) < Math.hypot(a.x - x, a.y - y) ? side : best
  })
}
function isInput(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName))
  )
}

export function ArchitectureOverlay(props: DiagramOverlayProps): React.JSX.Element {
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
    leadingControls,
    cursorOffset
  } = props
  const model = useMemo(() => parseArchitecture(text), [text])
  const [selection, setSelection] = useState<Selection>(null)
  const [inline, setInline] = useState<{ id: string; value: string } | null>(null)
  const [hover, setHover] = useState<{ id: string; side: ArchSide } | null>(null)
  const [nearby, setNearby] = useState<ArchSide | null>(null)
  const [paletteDrag, setPaletteDrag] = useState<'service' | 'group' | 'junction' | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [resizeTick, setResizeTick] = useState(0)
  const busy = useRef(false)
  const pendingEdit = useRef<string | null>(null)
  const cancelled = useRef(false)
  const dragRef = useRef<Drag | null>(null)
  const inlineInputRef = useRef<HTMLInputElement>(null)
  const inlineStateRef = useRef<{ id: string; value: string } | null>(null)
  const [skipNextCursor, setSkipNextCursor] = useState(false)
  const [seenCursor, setSeenCursor] = useState<number | undefined>(undefined)
  const setInlineState = useCallback((next: { id: string; value: string } | null) => {
    inlineStateRef.current = next
    setInline(next)
  }, [])
  const location = useMemo(
    () => (svgRoot ? locateArchitecture(svgRoot, model) : null),
    [svgRoot, model]
  )
  useEffect(() => {
    if (!containerEl || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setResizeTick((n) => n + 1))
    observer.observe(containerEl)
    return () => observer.disconnect()
  }, [containerEl])
  const geometry = useMemo(() => {
    const items = new Map<string, Box>()
    const edges = new Map<number, { d: string; x: number; y: number }>()
    if (location && containerEl) {
      for (const [id, el] of location.items) items.set(id, bbox(el, containerEl))
      for (const [index, el] of location.edges) {
        const points = sampleEdgePathPoints(el, containerEl, 24)
        if (points.length > 1) {
          const mid = points[Math.floor(points.length / 2)]
          edges.set(index, {
            d: points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' '),
            x: mid.x,
            y: mid.y
          })
        }
      }
    }
    return { items, edges }
    // DOM measurements change when the viewport resizes or the diagram is transformed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location, containerEl, panzoomTransform, resizeTick])
  const lock = readOnlyReason || model.error || null
  const interactive = editMode && !lock && !spacePanning
  const run = useCallback(
    async <A,>(op: ArchOpFn<A>, args: A, autoEdit = false, selectResult = true): Promise<void> => {
      if (lock || busy.current) return
      busy.current = true
      setError(null)
      try {
        const base = editorView ? editorView.state.doc.toString() : text
        const result = await runArchOp(base, op, args)
        if (!result.ok) {
          setError(result.error)
          return
        }
        if (!result.patches.length) return
        if (!editorView) {
          setError('No editor available to apply the change')
          return
        }
        if (!dispatchPatches(editorView, result.patches, { expectedDoc: base })) {
          setError('Document changed, try again')
          return
        }
        const id = result.selection?.ids[0]
        if (id && selectResult) {
          setSelection({ kind: 'item', id })
          if (autoEdit) pendingEdit.current = id
        }
      } finally {
        busy.current = false
      }
    },
    [editorView, lock, text]
  )
  useEffect(() => {
    const id = pendingEdit.current
    if (!id || !geometry.items.has(id)) return
    const item = model.items.get(id)
    if (!item) return
    pendingEdit.current = null
    cancelled.current = false
    setInlineState({ id, value: item.title ?? '' })
  }, [geometry, model, setInlineState])
  if (cursorOffset !== seenCursor && !inline) {
    setSeenCursor(cursorOffset)
    if (skipNextCursor) {
      setSkipNextCursor(false)
    } else if (cursorOffset !== undefined) {
      const item = [...model.items.values()].find(
        (v) => cursorOffset >= v.stmtRange.from && cursorOffset <= v.stmtRange.to
      )
      const index = model.edges.findIndex(
        (v) => cursorOffset >= v.stmtRange.from && cursorOffset <= v.stmtRange.to
      )
      if (item) setSelection({ kind: 'item', id: item.id })
      else if (index >= 0) setSelection({ kind: 'edge', index })
    }
  }
  const select = useCallback(
    (next: Selection) => {
      setSelection(next)
      const range =
        next?.kind === 'item'
          ? model.items.get(next.id)?.stmtRange
          : next?.kind === 'edge'
            ? model.edges[next.index]?.stmtRange
            : undefined
      if (range) onRevealInCode?.([range])
    },
    [model, onRevealInCode]
  )
  const startEdit = useCallback(
    (id: string) => {
      const item = model.items.get(id)
      if (item && item.kind !== 'junction') {
        cancelled.current = false
        setInlineState({ id, value: item.title ?? '' })
      }
    },
    [model, setInlineState]
  )
  const commitInline = useCallback(
    (deselect = false) => {
      const current = inlineStateRef.current
      if (!current) return
      setInlineState(null)
      if (deselect) {
        setSkipNextCursor(true)
        setSelection(null)
        setHover(null)
      }
      if (!cancelled.current) {
        void run(archOps.renameItem, { id: current.id, title: current.value }, false, !deselect)
      }
    },
    [run, setInlineState]
  )
  // Clicking outside commits and blurs the inline editor even when panzoom prevents default focus shift.
  const isInlineEditing = inline !== null
  useEffect(() => {
    if (!isInlineEditing) return
    const onDown = (e: PointerEvent): void => {
      const target = e.target as Element | null
      if (target && inlineInputRef.current?.contains(target)) return
      const onControl = Boolean(
        target?.closest('.panzoom-exclude, .canvas-mode-bar, [role="toolbar"], [role="dialog"]')
      )
      commitInline(!onControl)
      inlineInputRef.current?.blur()
    }
    const onWindowBlur = (): void => commitInline(false)
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('blur', onWindowBlur)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [isInlineEditing, commitInline])
  // Empty canvas click clears selection and hides the contextual toolbar (pan drags > 4px do not).
  useEffect(() => {
    if (!interactive || !containerEl) return
    let down: { x: number; y: number } | null = null
    const ignore = (t: EventTarget | null): boolean =>
      Boolean((t as Element | null)?.closest('.panzoom-exclude, .canvas-mode-bar'))
    const onDown = (e: PointerEvent): void => {
      down = ignore(e.target) ? null : { x: e.clientX, y: e.clientY }
    }
    const onClick = (e: MouseEvent): void => {
      if (ignore(e.target)) {
        down = null
        return
      }
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) {
        down = null
        return
      }
      down = null
      setSelection(null)
      setHover(null)
    }
    containerEl.addEventListener('pointerdown', onDown)
    containerEl.addEventListener('click', onClick)
    return () => {
      containerEl.removeEventListener('pointerdown', onDown)
      containerEl.removeEventListener('click', onClick)
    }
  }, [interactive, containerEl])
  useEffect(() => {
    if (!interactive) return
    const handle = (e: KeyboardEvent): void => {
      if (isInput(e.target)) return
      if (e.key === 'Escape') {
        setSelection(null)
        setDrag(null)
        dragRef.current = null
        return
      }
      if (
        e.key === 'Enter' &&
        selection?.kind === 'item' &&
        !(
          e.target instanceof Element &&
          e.target.closest('.architecture-toolbar, .architecture-palette')
        )
      ) {
        e.preventDefault()
        startEdit(selection.id)
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        e.preventDefault()
        if (selection.kind === 'item') void run(archOps.deleteItems, { ids: [selection.id] })
        else void run(archOps.deleteEdge, { index: selection.index })
        setSelection(null)
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [interactive, selection, run, startEdit])
  const point = useCallback(
    (x: number, y: number) => {
      const rect = containerEl?.getBoundingClientRect()
      return {
        x: x - (rect?.left ?? 0) + (containerEl?.scrollLeft ?? 0),
        y: y - (rect?.top ?? 0) + (containerEl?.scrollTop ?? 0)
      }
    },
    [containerEl]
  )
  const targetAt = useCallback(
    (x: number, y: number, exclude?: string) => {
      const candidates = [...geometry.items.entries()].filter(
        ([id, b]) =>
          id !== exclude &&
          model.items.get(id)?.kind !== 'group' &&
          x >= b.x - 18 &&
          x <= b.x + b.width + 18 &&
          y >= b.y - 18 &&
          y <= b.y + b.height + 18
      )
      candidates.sort((a, b) => a[1].width * a[1].height - b[1].width * b[1].height)
      const match = candidates[0]
      return match ? { id: match[0], side: closestSide(match[1], x, y) } : undefined
    },
    [geometry, model]
  )
  const quickAdd = useCallback(
    (id: string, side: ArchSide) => {
      const parent = model.items.get(id)?.parent
      void run(
        archOps.addService,
        {
          icon: 'server',
          title: 'Service',
          inGroup: parent,
          connectFrom: { id, fromSide: side, toSide: opposite[side], arrow: '-->' }
        },
        true
      )
    },
    [model, run]
  )
  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    const move = (e: PointerEvent): void => {
      const current = dragRef.current
      if (!current || !geometry.items.has(current.id)) return
      const p = point(e.clientX, e.clientY)
      const next = { ...current, x: p.x, y: p.y, target: targetAt(p.x, p.y, current.id) }
      dragRef.current = next
      setDrag(next)
    }
    const end = (e: PointerEvent): void => {
      const current = dragRef.current
      dragRef.current = null
      setDrag(null)
      if (!current || !model.items.has(current.id)) return
      const p = point(e.clientX, e.clientY)
      const moved =
        Math.hypot(p.x - current.startX, p.y - current.startY) >= QUICK_ADD_DRAG_THRESHOLD
      if (!moved) {
        quickAdd(current.id, current.side)
      } else {
        const target = targetAt(p.x, p.y, current.id)
        if (target)
          void run(archOps.connect, {
            from: current.id,
            fromSide: current.side,
            to: target.id,
            toSide: target.side,
            arrow: '-->'
          })
      }
    }
    const cancel = (): void => {
      dragRef.current = null
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', cancel)
    }
  }, [dragging, geometry, model, point, quickAdd, run, targetAt])
  const startDrag = (id: string, side: ArchSide, e: ReactPointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const p = point(e.clientX, e.clientY)
    const next = { id, side, startX: p.x, startY: p.y, x: p.x, y: p.y }
    dragRef.current = next
    setDrag(next)
  }
  const selectedItem = selection?.kind === 'item' ? model.items.get(selection.id) : undefined
  const selectedEdge = selection?.kind === 'edge' ? model.edges[selection.index] : undefined
  const selectedBox = selectedItem ? geometry.items.get(selectedItem.id) : undefined
  useEffect(() => {
    if (!interactive || !selectedBox) return
    const move = (event: PointerEvent): void => {
      const side = detectNearbyQuickAddSide(point(event.clientX, event.clientY), selectedBox)
      setNearby(
        side === 'top'
          ? 'T'
          : side === 'right'
            ? 'R'
            : side === 'bottom'
              ? 'B'
              : side === 'left'
                ? 'L'
                : null
      )
    }
    window.addEventListener('pointermove', move)
    return () => window.removeEventListener('pointermove', move)
  }, [interactive, selectedBox, point])
  const edgeGeo = selection?.kind === 'edge' ? geometry.edges.get(selection.index) : undefined
  // A short vertical edge has no room for a toolbar between its endpoint labels.
  const fromBox = selectedEdge && geometry.items.get(selectedEdge.from)
  const toBox = selectedEdge && geometry.items.get(selectedEdge.to)
  const anchor = selectedBox
    ? {
        x: selectedBox.cx,
        top: selectedBox.y - 32,
        bottom: selectedBox.y + selectedBox.height + 32
      }
    : edgeGeo && fromBox && toBox
      ? {
          x: edgeGeo.x,
          top: Math.min(edgeGeo.y, fromBox.y, toBox.y),
          bottom: Math.max(edgeGeo.y, fromBox.y + fromBox.height, toBox.y + toBox.height)
        }
      : null
  const groups = [...model.items.values()].filter((item) => item.kind === 'group')
  const add = (kind: 'service' | 'group' | 'junction', groupId?: string): void => {
    if (kind === 'service')
      void run(archOps.addService, { icon: 'server', title: 'Service', inGroup: groupId }, true)
    else if (kind === 'group')
      void run(archOps.addGroup, { icon: 'cloud', title: 'Group', inGroup: groupId }, true)
    else void run(archOps.addJunction, { inGroup: groupId })
  }
  const groupAt = (x: number, y: number): string | undefined => {
    const p = point(x, y)
    return groups
      .filter((g) => {
        const b = geometry.items.get(g.id)
        return b && p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
      })
      .sort((a, b) => {
        const x = geometry.items.get(a.id)!,
          y = geometry.items.get(b.id)!
        return x.width * x.height - y.width * y.height
      })[0]?.id
  }
  const ghostBox =
    hover && !drag && !inline && hover.id === selectedItem?.id ? selectedBox : undefined
  const ghost =
    ghostBox && hover
      ? fallbackGhostBox(ghostBox, quickSide[hover.side], panzoomTransform.scale)
      : null
  const ghostPath =
    ghost && ghostBox && hover
      ? buildQuickAddGhostGeometry(ghostBox, quickSide[hover.side], ghost)
      : null
  const inlineBox = inline ? geometry.items.get(inline.id) : undefined
  return (
    <div
      className={`canvas-overlay architecture-overlay ${spacePanning ? 'is-space-pan' : ''}`}
      data-testid="architecture-overlay"
      aria-label="Architecture diagram visual editor overlay"
    >
      <div className="canvas-mode-bar panzoom-exclude">
        {leadingControls}
        <button
          type="button"
          className={`canvas-mode-pill ${editMode ? 'is-active' : ''}`}
          aria-label={editMode ? 'Exit edit mode' : 'Enter edit mode'}
          aria-pressed={editMode}
          disabled={Boolean(lock)}
          title={lock ?? undefined}
          onClick={() => onEditModeChange(!editMode)}
        >
          <span className="canvas-mode-dot" />
          {lock ? 'Read-only' : editMode ? 'Edit Mode' : 'Edit'}
        </button>
      </div>
      {interactive && (
        <>
          <div className="architecture-palette panzoom-exclude" aria-label="Architecture palette">
            {PALETTE_ITEMS.map(({ kind, label, Icon }) => (
              <button
                key={kind}
                type="button"
                draggable
                aria-label={`Add ${kind}`}
                onClick={() => add(kind)}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', kind)
                  e.dataTransfer.effectAllowed = 'copy'
                  setPaletteDrag(kind)
                }}
                onDragEnd={() => setPaletteDrag(null)}
              >
                <Icon size={15} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          {paletteDrag && (
            <div
              className="architecture-drop-layer panzoom-exclude"
              onDragOver={(e) => {
                e.preventDefault()
                e.dataTransfer.dropEffect = 'copy'
              }}
              onDrop={(e) => {
                e.preventDefault()
                add(paletteDrag, groupAt(e.clientX, e.clientY))
                setPaletteDrag(null)
              }}
            />
          )}
          <svg className="canvas-overlay-svg">
            {[...geometry.edges].map(([index, g]) => (
              <g key={index}>
                {selection?.kind === 'edge' && selection.index === index && (
                  <path className="canvas-edge-highlight is-selected" d={g.d} />
                )}
                <path
                  className="canvas-edge-hit panzoom-exclude"
                  data-architecture-edge={index}
                  aria-label={`Edge ${index + 1}`}
                  tabIndex={0}
                  d={g.d}
                  onClick={(e) => {
                    e.stopPropagation()
                    select({ kind: 'edge', index })
                    e.currentTarget.focus({ preventScroll: true })
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      select({ kind: 'edge', index })
                      e.currentTarget.focus({ preventScroll: true })
                    }
                  }}
                />
              </g>
            ))}
            {drag && geometry.items.has(drag.id) && (
              <line
                className="canvas-connect-preview"
                x1={port(geometry.items.get(drag.id)!, drag.side).x}
                y1={port(geometry.items.get(drag.id)!, drag.side).y}
                x2={
                  drag.target && geometry.items.has(drag.target.id)
                    ? port(geometry.items.get(drag.target.id)!, drag.target.side).x
                    : drag.x
                }
                y2={
                  drag.target && geometry.items.has(drag.target.id)
                    ? port(geometry.items.get(drag.target.id)!, drag.target.side).y
                    : drag.y
                }
              />
            )}
            {ghost && ghostPath && (
              <g data-testid="architecture-ghost" className="architecture-ghost">
                <path d={ghostPath.shaftPath} />
                <path d={ghostPath.headPath} />
                <rect x={ghost.x} y={ghost.y} width={ghost.width} height={ghost.height} rx="8" />
              </g>
            )}
          </svg>
          {[...geometry.items].map(([id, box]) => {
            const item = model.items.get(id)!
            const group = item.kind === 'group'
            const junction = item.kind === 'junction'
            return (
              <div
                key={id}
                role="button"
                tabIndex={0}
                data-architecture-id={id}
                aria-label={`${item.kind} ${id}`}
                aria-pressed={selection?.kind === 'item' && selection.id === id}
                className={`canvas-node-hit architecture-item panzoom-exclude ${group ? 'architecture-group-hit' : ''} ${junction ? 'architecture-junction-hit' : ''} ${selection?.kind === 'item' && selection.id === id ? 'is-selected' : ''}`}
                style={{
                  left: box.x,
                  top: box.y,
                  width: box.width,
                  height: group ? Math.min(32, box.height) : box.height
                }}
                onDragOver={(e) => {
                  if (group) {
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'copy'
                  }
                }}
                onDrop={(e) => {
                  if (group) e.preventDefault()
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  select({ kind: 'item', id })
                  e.currentTarget.focus({ preventScroll: true })
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  select({ kind: 'item', id })
                  startEdit(id)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.stopPropagation()
                    select({ kind: 'item', id })
                    startEdit(id)
                  }
                }}
              />
            )
          })}
          {selectedItem &&
            selectedItem.kind !== 'group' &&
            selectedBox &&
            !inline &&
            sides.map((side) => {
              const p = quickAddHandleCoords(selectedBox, quickSide[side])
              const active = hover?.id === selectedItem.id && hover.side === side
              return (
                <button
                  key={side}
                  type="button"
                  aria-label={`Connect ${selectedItem.id} ${side}`}
                  title={`Click to add service (${quickSide[side]}) · Drag to connect`}
                  className={`canvas-quick-add architecture-port panzoom-exclude${active ? ' is-active' : nearby === side ? ' is-nearby' : ''}`}
                  style={{ left: p.x, top: p.y }}
                  onPointerEnter={() => setHover({ id: selectedItem.id, side })}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover({ id: selectedItem.id, side })}
                  onBlur={() => setHover(null)}
                  onPointerDown={(e) => startDrag(selectedItem.id, side, e)}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (e.detail === 0) quickAdd(selectedItem.id, side)
                  }}
                >
                  <span className="canvas-quick-add-dot" aria-hidden="true">
                    <QuickAddArrow side={quickSide[side]} />
                  </span>
                </button>
              )
            })}
          {drag?.target &&
            (() => {
              const b = geometry.items.get(drag.target.id)
              if (!b) return null
              const p = port(b, drag.target.side)
              return (
                <div
                  className="architecture-target-port"
                  data-testid="architecture-target-port"
                  style={{ left: p.x, top: p.y }}
                />
              )
            })()}
          {inline && inlineBox && (
            <input
              ref={inlineInputRef}
              autoFocus
              aria-label="Name"
              className="architecture-inline panzoom-exclude"
              style={{ left: inlineBox.x, top: inlineBox.y, width: Math.max(100, inlineBox.width) }}
              value={inline.value}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setInlineState({ ...inline, value: e.target.value })}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Escape') {
                  cancelled.current = true
                  setInlineState(null)
                } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  commitInline(false)
                }
              }}
              onBlur={() => commitInline(false)}
            />
          )}
          {anchor && !inline && !drag && (selectedItem || selectedEdge) && (
            <div
              className="architecture-toolbar-anchor panzoom-exclude"
              style={{
                transform: `translateX(clamp(8px, ${anchor.x}px - 50%, 100cqw - 100% - 8px))`,
                ...(anchor.top >= 90
                  ? { bottom: `calc(100% - ${anchor.top - 10}px)` }
                  : { top: `min(${anchor.bottom + 10}px, 100% - 56px)` })
              }}
            >
              <ArchitectureToolbar
                key={selection?.kind === 'item' ? selection.id : `edge:${selection?.index}`}
                item={selectedItem}
                edge={selectedEdge}
                groups={groups}
                fromParent={selectedEdge ? model.items.get(selectedEdge.from)?.parent : undefined}
                toParent={selectedEdge ? model.items.get(selectedEdge.to)?.parent : undefined}
                onIcon={(icon) =>
                  selectedItem && void run(archOps.setIcon, { id: selectedItem.id, icon })
                }
                onMove={(groupId) =>
                  selectedItem && void run(archOps.moveToGroup, { ids: [selectedItem.id], groupId })
                }
                onRename={() => selectedItem && startEdit(selectedItem.id)}
                onSwitchKind={(kind) =>
                  selectedItem && void run(archOps.setItemKind, { id: selectedItem.id, kind })
                }
                onDuplicate={() =>
                  selectedItem &&
                  void run(
                    archOps.addService,
                    {
                      title: selectedItem.title,
                      icon: selectedItem.icon,
                      inGroup: selectedItem.parent
                    },
                    true
                  )
                }
                onAddInside={() => selectedItem && add('service', selectedItem.id)}
                onUngroup={() =>
                  selectedItem && void run(archOps.deleteItems, { ids: [selectedItem.id] })
                }
                onDelete={() => {
                  if (selection?.kind === 'item')
                    void run(archOps.deleteItems, { ids: [selection.id] })
                  else if (selection?.kind === 'edge')
                    void run(archOps.deleteEdge, { index: selection.index })
                  setSelection(null)
                }}
                onArrow={(arrow) =>
                  selection?.kind === 'edge' &&
                  void run(archOps.setEdgeArrow, { index: selection.index, arrow })
                }
                onSides={(fromSide, toSide) =>
                  selection?.kind === 'edge' &&
                  void run(archOps.setEdgeSides, { index: selection.index, fromSide, toSide })
                }
                onGroups={(fromGroup, toGroup) =>
                  selection?.kind === 'edge' &&
                  void run(archOps.setEdgeGroups, { index: selection.index, fromGroup, toGroup })
                }
              />
            </div>
          )}
        </>
      )}
      {error && (
        <div className="canvas-error-toast panzoom-exclude" role="alert">
          {error}
          <button type="button" aria-label="Dismiss canvas error" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}
    </div>
  )
}
