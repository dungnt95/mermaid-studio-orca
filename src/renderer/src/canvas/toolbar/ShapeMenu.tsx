import { useMemo, useRef, useState } from 'react'
import { shapeAliases } from '../../../../core/flow/shapes'
import { SHAPE_CATALOG, SHAPE_CATEGORIES, type ShapeCatalogEntry } from '../shapeCatalog'
import { ToolbarPopover } from './ToolbarPopover'
import './shape-menu.css'

const ICON_SOURCES = import.meta.glob('../shape-icons-v2/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default'
}) as Record<string, string>

/** Figma exports white fills / black strokes; route them through CSS vars so dark mode works. */
const ICON_MARKUP = new Map<string, string>(
  Object.entries(ICON_SOURCES).map(([path, svg]) => {
    const name = path.slice(path.lastIndexOf('/') + 1, -'.svg'.length)
    const markup = name.startsWith('ui-')
      ? svg.replace(/fill="black"/g, 'fill="currentColor"')
      : svg
          .replace(/fill="white"/g, 'fill="var(--shp-icon-fill)"')
          .replace(/fill="black"/g, 'fill="var(--shp-icon-stroke)"')
          .replace(/stroke="black"/g, 'stroke="var(--shp-icon-stroke)"')
    return [name, markup]
  })
)

function Icon({ name, className }: { name: string; className: string }): React.JSX.Element {
  return (
    <span
      className={className}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICON_MARKUP.get(name) ?? '' }}
    />
  )
}

const MENU_ENTRIES = SHAPE_CATALOG.filter((entry) => !entry.hidden)

function matches(entry: ShapeCatalogEntry, query: string): boolean {
  if (!query) return true
  const haystack = [entry.label, entry.key, entry.shape, ...shapeAliases(entry.shape)]
  return haystack.some((text) => text.toLowerCase().includes(query))
}

export interface ShapeMenuProps {
  /** Mermaid short name of the selected node's current shape. */
  current: string
  onSelect: (shape: string) => void
  onClose: () => void
  /** When set, tiles are draggable and call this on drag start (add-toolbar flyout). */
  onTileDragStart?: (e: React.DragEvent, entry: ShapeCatalogEntry) => void
}

/** "Shapes" panel (Figma 7:83): search, collapsible Basic / Flowchart / Technical sections, 4-column tiles. */
export function ShapeMenu({
  current,
  onSelect,
  onClose,
  onTileDragStart
}: ShapeMenuProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const searchRef = useRef<HTMLInputElement>(null)
  const needle = query.trim().toLowerCase()
  const visible = useMemo(() => MENU_ENTRIES.filter((entry) => matches(entry, needle)), [needle])

  const toggle = (id: string): void =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const onPanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const target = e.target as HTMLElement
    if (target === searchRef.current || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key.length !== 1 || e.key === ' ') return
    // Canvas shortcuts (C, E, ...) listen on the window and honour defaultPrevented, so the
    // character is appended here instead of letting the keystroke reach them.
    e.preventDefault()
    setQuery((q) => q + e.key)
    searchRef.current?.focus()
  }

  return (
    <ToolbarPopover label="Shapes" className="shp-popover" onClose={onClose}>
      <div className="shp-panel" onKeyDownCapture={onPanelKeyDown}>
        <div className="shp-head">
          <h2 className="shp-title">Shapes</h2>
          <button
            type="button"
            className="shp-close"
            aria-label="Close"
            title="Close"
            onClick={onClose}
          >
            <Icon name="ui-close" className="shp-ui" />
          </button>
        </div>
        <div className="shp-search">
          <Icon name="ui-search" className="shp-ui shp-search-icon" />
          <input
            ref={searchRef}
            type="text"
            className="shp-search-input"
            placeholder="Search shapes"
            aria-label="Search shapes"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Keep caret movement local; only ArrowDown / Esc leave the field.
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                e.stopPropagation()
                e.currentTarget
                  .closest('.shp-panel')
                  ?.querySelector<HTMLElement>('[data-nav-item]')
                  ?.focus()
              } else if (e.key !== 'Escape') e.stopPropagation()
            }}
          />
        </div>
        <div className="shp-body">
          {visible.length === 0 && (
            <div className="shp-empty" role="status">
              No shapes
            </div>
          )}
          {SHAPE_CATEGORIES.map((category) => {
            const entries = visible.filter((entry) => entry.category === category.id)
            if (entries.length === 0) return null
            const open = !collapsed.has(category.id) || needle !== ''
            return (
              <section key={category.id} className="shp-section" aria-label={category.label}>
                <button
                  type="button"
                  className="shp-section-head"
                  aria-expanded={open}
                  onClick={() => toggle(category.id)}
                >
                  <span className="shp-section-title">{category.label}</span>
                  <Icon
                    name="ui-chevron"
                    className={`shp-ui shp-chevron ${open ? '' : 'is-collapsed'}`}
                  />
                </button>
                {open && (
                  <div className="shp-grid" role="group" aria-label={category.label}>
                    {entries.map((entry) => {
                      const isSelected = entry.shape === current
                      return (
                        <button
                          key={entry.key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isSelected}
                          aria-label={entry.label}
                          title={entry.label}
                          data-nav-item=""
                          data-shape-key={entry.key}
                          draggable={onTileDragStart ? true : undefined}
                          onDragStart={onTileDragStart && ((e) => onTileDragStart(e, entry))}
                          className={`shp-tile tbm-shape ${isSelected ? 'is-selected' : ''}`}
                          onClick={() => {
                            onClose()
                            onSelect(entry.shape)
                          }}
                        >
                          <Icon name={entry.icon} className="shp-tile-icon" />
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      </div>
    </ToolbarPopover>
  )
}
