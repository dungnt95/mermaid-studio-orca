import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CircleDot, CornerDownRight, Plus } from 'lucide-react'
import {
  compareModelToTree,
  extractMindmapTreeOptional,
  inSubtree,
  mindmapOps,
  nodeRange,
  parseMindmap,
  runMindmapOp,
  type MindmapModel,
  type MindmapOpResult,
  type MindmapShape,
  type MindmapTree
} from '../../../../core/mindmap'
import { bbox, type Box } from '../adapter'
import '../canvas.css'
import type { DiagramOverlayProps } from '../diagramEditors'
import { dispatchPatches } from '../opRunner'
import { MindmapToolbar } from './MindmapToolbar'
import { ToolbarTooltips } from '../toolbar/Tooltip'
import './mindmap.css'

type Op = (model: MindmapModel) => MindmapOpResult

interface InlineEdit {
  index: number
  initial: string
  multiline: boolean
  fontFamily: string
  /** Font size in SVG units (scaled by the current zoom when rendered). */
  fontSizeSvg: number
  fontWeight: string
  color: string
}

interface DragState {
  index: number
  x: number
  y: number
  target: number | null
}

interface Pending {
  nextText: string
  index: number
  edit: boolean
}

const NODE_ID = /(?:^|[-_])node_(\d+)$/

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    Boolean((target as HTMLElement).isContentEditable) ||
    Boolean(target.closest('.cm-editor'))
  )
}

/** SVG node groups of Mermaid's mindmap, keyed by Mermaid node id (== document order). */
function collectNodeElements(svg: SVGSVGElement | null): Map<number, Element> {
  const out = new Map<number, Element>()
  if (!svg) return out
  const groups = svg.querySelectorAll('g.mindmap-node, g.node')
  groups.forEach((el, order) => {
    const m = NODE_ID.exec(el.id)
    out.set(m ? Number(m[1]) : order, el)
  })
  return out
}

function InlineEditor({
  box,
  edit,
  scale,
  onCommit,
  onCancel
}: {
  box: Box
  edit: InlineEdit
  scale: number
  onCommit: (value: string) => void
  onCancel: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const done = useRef(false)

  const finish = useCallback(
    (commit: boolean) => {
      if (done.current) return
      done.current = true
      const el = ref.current
      const raw = el ? (el.innerText ?? el.textContent ?? '') : ''
      if (commit) onCommit(raw.replace(/\u00a0/g, ' '))
      else onCancel()
    },
    [onCancel, onCommit]
  )

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.textContent = edit.initial
    el.focus()
    const sel = window.getSelection()
    if (sel) {
      const range = document.createRange()
      range.selectNodeContents(el)
      sel.removeAllRanges()
      sel.addRange(range)
    }
    // Mount-only: the editor is keyed by the edited node.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A pointerdown outside (capture, so panzoom/canvas handlers cannot swallow it) commits.
  useEffect(() => {
    const onDown = (e: PointerEvent): void => {
      const target = e.target as Element | null
      if (target && ref.current?.contains(target)) return
      if (target?.closest?.('.canvas-floating-toolbar, [role="toolbar"], [role="menu"]')) return
      finish(true)
    }
    const onWindowBlur = (): void => finish(true)
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('blur', onWindowBlur)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [finish])

  return (
    <div
      className="mm-inline-editor panzoom-exclude"
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        role="textbox"
        aria-label="Edit node text"
        className="canvas-inline-content"
        style={{
          fontFamily: edit.fontFamily,
          fontSize: `${edit.fontSizeSvg * scale}px`,
          fontWeight: edit.fontWeight,
          color: edit.color
        }}
        onPaste={(e) => {
          e.preventDefault()
          const plain = e.clipboardData.getData('text/plain')
          if (plain)
            document.execCommand(
              'insertText',
              false,
              edit.multiline ? plain : plain.replace(/\n/g, ' ')
            )
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Escape') {
            e.preventDefault()
            finish(false)
          } else if (e.key === 'Enter' && e.shiftKey && edit.multiline) {
            e.preventDefault()
            document.execCommand('insertLineBreak')
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault()
            finish(true)
          }
        }}
        onBlur={() => finish(true)}
      />
    </div>
  )
}

export function MindmapOverlay({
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
}: DiagramOverlayProps): React.JSX.Element {
  const parsed = useMemo(() => parseMindmap(text), [text])
  const model = parsed.ok ? parsed.model : null

  // Gate for enabling the editor: our lossless model must agree with Mermaid's own tree.
  const treeRef = useRef<{ text: string; tree: MindmapTree | null } | null>(null)
  const [verified, setVerified] = useState<{ text: string; reason: string | null } | null>(null)
  useEffect(() => {
    if (!parsed.ok) return
    let cancelled = false
    // Mermaid requires a trailing newline to parse a bare `mindmap` with zero nodes.
    const checkText = parsed.model.nodes.length === 0 && !text.endsWith('\n') ? `${text}\n` : text
    extractMindmapTreeOptional(checkText)
      .then((tree) => {
        if (cancelled) return
        treeRef.current = { text, tree }
        if (tree === null) {
          setVerified({
            text,
            reason: parsed.model.nodes.length === 0 ? null : 'Mermaid produced an empty mindmap.'
          })
          return
        }
        const diffs = compareModelToTree(parsed.model, tree)
        setVerified({
          text,
          reason: diffs.length
            ? 'This mindmap uses syntax the visual editor cannot edit safely. Edit it in code.'
            : null
        })
      })
      .catch(() => {
        if (!cancelled) setVerified({ text, reason: 'Mermaid cannot parse this mindmap.' })
      })
    return () => {
      cancelled = true
    }
  }, [parsed, text])

  const modelReason = !parsed.ok
    ? `${parsed.reason} Edit it in code.`
    : verified?.text === text
      ? verified.reason
      : null
  const lockReason = readOnlyReason ?? modelReason
  const editMode = lockReason ? false : editModeProp

  const [selected, setSelected] = useState<number | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const [inline, setInline] = useState<InlineEdit | null>(null)
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false)
  const [opError, setOpError] = useState<string | null>(null)
  const [dragCandidate, setDragCandidate] = useState<{
    index: number
    sx: number
    sy: number
  } | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [resizeTick, setResizeTick] = useState(0)

  const overlayRef = useRef<HTMLDivElement>(null)
  const busyRef = useRef(false)
  const pendingRef = useRef<Pending | null>(null)
  const suppressClickUntil = useRef(0)

  const selectedIndex =
    editMode && model && selected !== null && selected < model.nodes.length ? selected : null
  const selectedNode = model && selectedIndex !== null ? model.nodes[selectedIndex] : null

  useEffect(() => {
    if (!containerEl || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setResizeTick((n) => n + 1))
    ro.observe(containerEl)
    return () => ro.disconnect()
  }, [containerEl])

  const nodeEls = useMemo(() => collectNodeElements(svgRoot), [svgRoot])
  const { boxes, containerSize } = useMemo(() => {
    void resizeTick
    void panzoomTransform
    const out = new Map<number, Box>()
    if (!editMode || !containerEl || !model || nodeEls.size !== model.nodes.length) {
      return { boxes: out, containerSize: { width: 800, height: 600 } }
    }
    for (const [idx, el] of nodeEls) out.set(idx, bbox(el, containerEl))
    const r = containerEl.getBoundingClientRect()
    return {
      boxes: out,
      containerSize: {
        width: r.width > 0 ? r.width : containerEl.clientWidth || 800,
        height: r.height > 0 ? r.height : containerEl.clientHeight || 600
      }
    }
  }, [containerEl, editMode, model, nodeEls, panzoomTransform, resizeTick])
  const boxesRef = useRef(boxes)
  useEffect(() => {
    boxesRef.current = boxes
  }, [boxes])

  const executeOp = useCallback(
    async (op: Op, opts?: { edit?: boolean }): Promise<boolean> => {
      if (busyRef.current || !editorView || lockReason || !parsed.ok) return false
      if (editorView.state.doc.toString() !== text) return false
      busyRef.current = true
      try {
        const cached = treeRef.current?.text === text ? treeRef.current.tree : undefined
        const out = await runMindmapOp(text, op, cached)
        if (!out.ok) {
          if (!out.noop) setOpError(out.error)
          return false
        }
        if (editorView.state.doc.toString() !== text) return false
        if (!dispatchPatches(editorView, out.patches, { expectedDoc: text })) return false
        setOpError(null)
        if (out.select !== undefined) {
          pendingRef.current = {
            nextText: out.nextText,
            index: out.select,
            edit: Boolean(opts?.edit)
          }
          setSelected(out.select)
        }
        return true
      } finally {
        busyRef.current = false
      }
    },
    [editorView, lockReason, parsed.ok, text]
  )

  const openEditor = useCallback(
    (index: number) => {
      const node = model?.nodes[index]
      const el = nodeEls.get(index)
      if (!node) return
      const label =
        el?.querySelector('.mindmap-node-label, .nodeLabel') ??
        el?.querySelector('foreignObject div') ??
        el?.querySelector('text')
      const cs = label ? getComputedStyle(label) : null
      setShapeMenuOpen(false)
      setInline({
        index,
        initial: node.text,
        multiline: node.quote === 'markdown',
        fontFamily: cs?.fontFamily || 'inherit',
        fontSizeSvg: Number.parseFloat(cs?.fontSize ?? '') || 16,
        fontWeight: cs?.fontWeight || '400',
        color: cs?.color || 'inherit'
      })
    },
    [model, nodeEls]
  )

  // Select / edit the node an add-op created once the re-rendered SVG matches the new text.
  useEffect(() => {
    const p = pendingRef.current
    if (!p || text !== p.nextText || !model || nodeEls.size !== model.nodes.length) return
    if (!boxes.has(p.index)) return
    pendingRef.current = null
    setSelected(p.index)
    if (p.edit) openEditor(p.index)
  }, [text, model, nodeEls, boxes, openEditor])

  const toggleEditMode = useCallback(
    (next: boolean) => {
      setSelected(null)
      setInline(null)
      setShapeMenuOpen(false)
      onEditModeChange(next)
    },
    [onEditModeChange]
  )

  const commitInline = useCallback(
    (value: string) => {
      const edit = inline
      setInline(null)
      const node = edit && model?.nodes[edit.index]
      if (!edit || !node) return
      if (value.trim() === node.text.trim()) return
      void executeOp((m) => mindmapOps.setText(m, { index: edit.index, text: value }))
    },
    [executeOp, inline, model]
  )

  const cancelInline = useCallback(() => setInline(null), [])

  const revealInCode = useCallback(() => {
    if (!selectedNode || !onRevealInCode) return
    onRevealInCode([nodeRange(selectedNode)])
  }, [onRevealInCode, selectedNode])

  const runDelete = useCallback(() => {
    if (selectedIndex === null) return
    void executeOp((m) => mindmapOps.deleteNode(m, { index: selectedIndex }))
  }, [executeOp, selectedIndex])
  const runAddRoot = useCallback(() => {
    void executeOp((m) => mindmapOps.addRoot(m, {}), { edit: true })
  }, [executeOp])
  const runAddChild = useCallback(() => {
    if (selectedIndex === null) return
    void executeOp((m) => mindmapOps.addChild(m, { index: selectedIndex }), { edit: true })
  }, [executeOp, selectedIndex])
  const runAddChildFromPalette = useCallback(() => {
    if (!model || model.nodes.length === 0) return
    void executeOp((m) => mindmapOps.addChild(m, { index: selectedIndex ?? 0 }), { edit: true })
  }, [executeOp, model, selectedIndex])
  const runAddSibling = useCallback(() => {
    if (selectedIndex === null) return
    void executeOp((m) => mindmapOps.addSibling(m, { index: selectedIndex }), { edit: true })
  }, [executeOp, selectedIndex])
  const runMove = useCallback(
    (dir: -1 | 1) => {
      if (selectedIndex === null) return
      void executeOp((m) => mindmapOps.moveSibling(m, { index: selectedIndex, dir }))
    },
    [executeOp, selectedIndex]
  )
  const runShape = useCallback(
    (shape: MindmapShape) => {
      if (selectedIndex === null) return
      void executeOp((m) => mindmapOps.setShape(m, { index: selectedIndex, shape }))
    },
    [executeOp, selectedIndex]
  )

  // Keyboard (same scope rules as the flowchart canvas).
  useEffect(() => {
    if (!editMode) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || spacePanning) return
      if (isEditableTarget(e.target) || inline) return
      const active = document.activeElement
      const inCanvas =
        !active ||
        active === document.body ||
        active === document.documentElement ||
        Boolean(containerEl?.contains(active)) ||
        Boolean(overlayRef.current?.contains(active))
      if (!inCanvas) return
      if (document.querySelector('[role="dialog"], .layout-picker-panel')) return
      const target = e.target as Element | null
      const onControl = Boolean(target?.closest?.('[role="toolbar"], [role="menu"]'))
      const mod = e.metaKey || e.ctrlKey

      if (e.key === 'Escape') {
        if (shapeMenuOpen) setShapeMenuOpen(false)
        else if (selected !== null) setSelected(null)
        return
      }
      if (selectedIndex === null) return
      if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        runMove(e.key === 'ArrowUp' ? -1 : 1)
      } else if (mod && e.key === 'Enter') {
        e.preventDefault()
        revealInCode()
      } else if (!mod && !e.altKey && e.key === 'Tab' && !e.shiftKey && !onControl) {
        e.preventDefault()
        runAddChild()
      } else if (!mod && !e.altKey && e.key === 'Enter' && !onControl) {
        e.preventDefault()
        runAddSibling()
      } else if (!mod && !e.altKey && e.key === 'F2') {
        e.preventDefault()
        openEditor(selectedIndex)
      } else if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && !onControl) {
        e.preventDefault()
        runDelete()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    containerEl,
    editMode,
    inline,
    openEditor,
    revealInCode,
    runAddChild,
    runAddSibling,
    runDelete,
    runMove,
    selected,
    selectedIndex,
    shapeMenuOpen,
    spacePanning
  ])

  // Empty-background click deselects (ignores drags and clicks that ended a node drag).
  useEffect(() => {
    if (!editMode || !containerEl) return
    let down: { x: number; y: number } | null = null
    const ignore = (t: EventTarget | null): boolean =>
      Boolean((t as HTMLElement | null)?.closest?.('.panzoom-exclude, .canvas-mode-bar'))
    const onDown = (e: PointerEvent): void => {
      down = ignore(e.target) ? null : { x: e.clientX, y: e.clientY }
    }
    const onClick = (e: MouseEvent): void => {
      if (ignore(e.target)) {
        down = null
        return
      }
      if (Date.now() < suppressClickUntil.current) return
      if (down) {
        const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y)
        down = null
        if (dist > 4) return
      }
      setShapeMenuOpen(false)
      setSelected(null)
    }
    containerEl.addEventListener('pointerdown', onDown)
    containerEl.addEventListener('click', onClick)
    return () => {
      containerEl.removeEventListener('pointerdown', onDown)
      containerEl.removeEventListener('click', onClick)
    }
  }, [containerEl, editMode])

  // Drag a node onto another node to reparent it (subtree included).
  useEffect(() => {
    if (!dragCandidate || !containerEl || !model) return
    let active = false
    const hit = (x: number, y: number): number | null => {
      const moving = model.nodes[dragCandidate.index]
      let best: number | null = null
      let bestArea = Infinity
      for (const [idx, b] of boxesRef.current) {
        if (inSubtree(moving, idx)) continue
        if (x < b.x || x > b.x + b.width || y < b.y || y > b.y + b.height) continue
        if (b.width * b.height < bestArea) {
          best = idx
          bestArea = b.width * b.height
        }
      }
      return best
    }
    const local = (e: PointerEvent): { x: number; y: number } => {
      const r = containerEl.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const onMove = (e: PointerEvent): void => {
      if (!active && Math.hypot(e.clientX - dragCandidate.sx, e.clientY - dragCandidate.sy) <= 4)
        return
      active = true
      const p = local(e)
      setDrag({ index: dragCandidate.index, x: p.x, y: p.y, target: hit(p.x, p.y) })
    }
    const finish = (e: PointerEvent | null): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
      setDragCandidate(null)
      setDrag(null)
      if (!active) return
      suppressClickUntil.current = Date.now() + 80
      if (!e) return
      const p = local(e)
      const target = hit(p.x, p.y)
      if (target !== null) {
        void executeOp((m) =>
          mindmapOps.moveNode(m, { index: dragCandidate.index, newParent: target })
        )
      }
    }
    const cancel = (): void => finish(null)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
    }
  }, [containerEl, dragCandidate, executeOp, model])

  const selectedBox = selectedIndex !== null ? boxes.get(selectedIndex) : undefined
  const toolbarPos = useMemo(() => {
    if (!selectedBox) return null
    const below = selectedBox.y < 72
    const top = below
      ? Math.min(containerSize.height - 56, selectedBox.y + selectedBox.height + 10)
      : Math.max(8, selectedBox.y - 56)
    const half = 170
    const left = Math.min(
      Math.max(selectedBox.cx, half),
      Math.max(half, containerSize.width - half)
    )
    return { left, top }
  }, [containerSize.height, containerSize.width, selectedBox])

  const siblings =
    model && selectedNode && selectedNode.parent >= 0
      ? model.nodes[selectedNode.parent].children
      : []
  const sibPos = selectedNode ? siblings.indexOf(selectedNode.index) : -1

  const inlineBox = inline ? (boxes.get(inline.index) ?? null) : null
  const scale = panzoomTransform.scale > 0 ? panzoomTransform.scale : 1

  return (
    <div
      ref={overlayRef}
      className={`canvas-overlay ${editMode ? 'is-edit-mode' : ''} ${spacePanning ? 'is-space-pan' : ''}`}
      data-testid="canvas-overlay"
      data-diagram="mindmap"
      aria-label="Mindmap visual editor overlay"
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
          onClick={() => toggleEditMode(!editMode)}
        >
          <span className="canvas-mode-dot" aria-hidden="true" />
          {lockReason ? 'Read-only' : editMode ? 'Edit Mode' : 'Edit'}
        </button>
      </div>

      {editMode && model && (
        <>
          <div
            className="mindmap-palette panzoom-exclude"
            aria-label="Mindmap palette"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {model.nodes.length === 0 ? (
              <button type="button" aria-label="Add root topic" onClick={runAddRoot}>
                <CircleDot size={15} aria-hidden="true" />
                <span>Root topic</span>
              </button>
            ) : (
              <>
                <button type="button" aria-label="Add child topic" onClick={runAddChildFromPalette}>
                  <CornerDownRight size={15} aria-hidden="true" />
                  <span>Child</span>
                </button>
                <button
                  type="button"
                  aria-label="Add sibling topic"
                  disabled={!selectedNode || selectedNode.parent < 0}
                  data-tip={
                    !selectedNode || selectedNode.parent < 0
                      ? 'Select a branch node first'
                      : undefined
                  }
                  onClick={runAddSibling}
                >
                  <Plus size={15} aria-hidden="true" />
                  <span>Sibling</span>
                </button>
              </>
            )}
          </div>

          {Array.from(boxes.entries()).map(([idx, b]) => {
            const node = model.nodes[idx]
            if (!node) return null
            const isSelected = idx === selectedIndex
            const isHovered = idx === hovered && !drag
            const isTarget = drag?.target === idx
            return (
              <div
                key={idx}
                role="button"
                tabIndex={-1}
                data-mindmap-index={idx}
                aria-label={`Node ${node.text}`}
                aria-pressed={isSelected}
                className={`canvas-node-hit panzoom-exclude ${node.parent >= 0 ? 'is-draggable' : ''} ${
                  isSelected ? 'is-selected' : ''
                } ${isHovered ? 'is-hovered' : ''} ${isTarget ? 'is-drop-target' : ''} ${
                  drag?.index === idx ? 'is-dragging' : ''
                }`}
                style={{ left: b.x - 3, top: b.y - 3, width: b.width + 6, height: b.height + 6 }}
                onMouseEnter={() => setHovered(idx)}
                onMouseLeave={() => setHovered((prev) => (prev === idx ? null : prev))}
                onPointerDown={(e) => {
                  if (e.button !== 0 || spacePanning || inline) return
                  if (node.parent >= 0)
                    setDragCandidate({ index: idx, sx: e.clientX, sy: e.clientY })
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  if (Date.now() < suppressClickUntil.current) return
                  setShapeMenuOpen(false)
                  setSelected(idx)
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  setSelected(idx)
                  openEditor(idx)
                }}
              />
            )
          })}

          {drag && model.nodes[drag.index] && (
            <div className="mm-drag-ghost" style={{ left: drag.x, top: drag.y }}>
              {model.nodes[drag.index].text}
            </div>
          )}

          {inline && inlineBox && (
            <InlineEditor
              key={inline.index}
              box={inlineBox}
              edit={inline}
              scale={scale}
              onCommit={commitInline}
              onCancel={cancelInline}
            />
          )}

          {toolbarPos && selectedNode && !inline && !drag && (
            <div
              className="canvas-floating-toolbar panzoom-exclude"
              role="toolbar"
              aria-label="Selection actions"
              style={{ left: toolbarPos.left, top: toolbarPos.top }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <MindmapToolbar
                shape={selectedNode.shape}
                isRoot={selectedNode.parent < 0}
                canMoveUp={sibPos > 0}
                canMoveDown={sibPos >= 0 && sibPos < siblings.length - 1}
                shapeMenuOpen={shapeMenuOpen}
                onToggleShapeMenu={() => setShapeMenuOpen((v) => !v)}
                onCloseShapeMenu={() => setShapeMenuOpen(false)}
                onSelectShape={runShape}
                onAddChild={runAddChild}
                onAddSibling={runAddSibling}
                onMoveUp={() => runMove(-1)}
                onMoveDown={() => runMove(1)}
                onEdit={() => openEditor(selectedNode.index)}
                onShowInCode={revealInCode}
                onDelete={runDelete}
              />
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
        </>
      )}
    </div>
  )
}
