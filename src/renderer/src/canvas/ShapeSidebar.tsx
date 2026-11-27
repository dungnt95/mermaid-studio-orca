import { useEffect, useRef, useState } from 'react'
import { SHAPE_CATALOG, type ShapeCatalogEntry } from './shapeCatalog'
import { ShapeMenu } from './toolbar/ShapeMenu'
import './shapeSidebar.css'

export const SHAPE_DRAG_MIME = 'application/x-mermaid-studio-shape'

/** Catalogue keys of the shapes pinned to the toolbar. */
const pinned = (keys: readonly string[]): ShapeCatalogEntry[] =>
  keys.flatMap((key) => SHAPE_CATALOG.filter((entry) => entry.key === key))
const QUICK_SHAPES = pinned(['rect', 'rounded', 'diam', 'circle'])
const TEXT_SHAPES = pinned(['text'])
/** Figma node 4:22 icon file (toolbar-icons/<name>.svg) for each pinned catalogue key. */
const TOOLBAR_ICON: Record<string, string> = {
  rect: 'add-rect',
  rounded: 'add-rounded',
  diam: 'add-diamond',
  circle: 'add-circle',
  text: 'add-text'
}

export interface ShapeSidebarProps {
  onAddShape: (entry: ShapeCatalogEntry) => void
  /** Number of selected nodes; the subgraph button wraps them and is disabled at 0. */
  selectedNodeCount: number
  onAddSubgraph: () => void
}

function startShapeDrag(e: React.DragEvent, entry: ShapeCatalogEntry): void {
  e.dataTransfer.setData(SHAPE_DRAG_MIME, entry.key)
  e.dataTransfer.setData('text/plain', entry.label)
  e.dataTransfer.effectAllowed = 'copy'
}

/** Compact floating vertical toolbar (left of the canvas) for adding shapes and subgraphs. */
export function ShapeSidebar({
  onAddShape,
  selectedNodeCount,
  onAddSubgraph
}: ShapeSidebarProps): React.JSX.Element {
  const [flyoutOpen, setFlyoutOpen] = useState(false)
  const rootRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!flyoutOpen) return
    const onPointerDown = (e: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setFlyoutOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [flyoutOpen])

  const renderShapeButton = (entry: ShapeCatalogEntry): React.JSX.Element => (
    <button
      key={entry.key}
      type="button"
      className="shape-toolbar-btn"
      data-shape-key={entry.key}
      data-tip={entry.label}
      draggable
      aria-label={`Add ${entry.label}`}
      onClick={() => onAddShape(entry)}
      onDragStart={(e) => startShapeDrag(e, entry)}
    >
      <span className="shape-toolbar-icon" data-icon={TOOLBAR_ICON[entry.key]} aria-hidden="true" />
    </button>
  )

  return (
    <aside
      ref={rootRef}
      className="shape-toolbar panzoom-exclude"
      data-testid="shape-sidebar"
      aria-label="Add to diagram"
    >
      {QUICK_SHAPES.map(renderShapeButton)}

      <div className="shape-toolbar-flyout-wrap">
        <button
          type="button"
          className={`shape-toolbar-btn ${flyoutOpen ? 'is-open' : ''}`}
          data-testid="shape-more"
          data-tip={flyoutOpen ? undefined : 'More shapes'}
          aria-label="More shapes"
          aria-haspopup="menu"
          aria-expanded={flyoutOpen}
          onClick={() => setFlyoutOpen((v) => !v)}
        >
          <span className="shape-toolbar-icon" data-icon="more-shapes" aria-hidden="true" />
        </button>
        {flyoutOpen && (
          <div className="shape-toolbar-flyout" data-testid="shape-flyout">
            <ShapeMenu
              current=""
              onClose={() => setFlyoutOpen(false)}
              onTileDragStart={startShapeDrag}
              onSelect={(shape) => {
                const entry = SHAPE_CATALOG.find((s) => s.shape === shape)
                if (entry) onAddShape(entry)
              }}
            />
          </div>
        )}
      </div>

      <span className="shape-toolbar-sep" role="separator" />

      {TEXT_SHAPES.map(renderShapeButton)}

      <span className="shape-toolbar-sep" role="separator" />

      <button
        type="button"
        className="shape-toolbar-btn"
        data-testid="shape-add-subgraph"
        data-tip={selectedNodeCount > 0 ? 'Group selected nodes' : 'Select nodes to group'}
        aria-label="Add subgraph"
        disabled={selectedNodeCount === 0}
        onClick={onAddSubgraph}
      >
        <span className="shape-toolbar-icon" data-icon="add-subgraph" aria-hidden="true" />
      </button>
    </aside>
  )
}
