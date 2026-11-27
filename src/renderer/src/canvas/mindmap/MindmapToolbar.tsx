import { MINDMAP_SHAPES, SHAPE_DELIMS, type MindmapShape } from '../../../../core/mindmap'
import { ToolbarPopover } from '../toolbar/ToolbarPopover'
import { EditLabelIcon, ShapesIcon, ShowInCodeIcon, TrashFilledIcon } from '../toolbar/ToolbarIcons'
import { tipLabel } from '../toolbar/tipLabel'
import { shortcutKeys } from '../../shortcuts'
import '../toolbar/shape-menu.css'

/* Shape glyphs: the shared shape-icons-v2 set (same 0.85 stroke / white fill language). */
const ICON_SOURCES = import.meta.glob(
  '../shape-icons-v2/{rect,rounded,circle,bang,cloud,hex}.svg',
  {
    eager: true,
    query: '?raw',
    import: 'default'
  }
) as Record<string, string>

/** Border-less "text only" glyph, drawn like the others (rounded caps, 0.85 stroke). */
const DEFAULT_GLYPH =
  '<svg width="22" height="20" viewBox="0 0 22 20" fill="none" xmlns="http://www.w3.org/2000/svg">' +
  '<path d="M4.5 4.5H17.5M11 4.5V13.5" stroke="black" stroke-opacity="0.8082" stroke-width="0.85" stroke-linecap="round" stroke-linejoin="round"/>' +
  '<path d="M3 17.2H19" stroke="black" stroke-opacity="0.8082" stroke-width="0.85" stroke-linecap="round" stroke-dasharray="1.6 2.2"/>' +
  '</svg>'

function themed(svg: string): string {
  const ink = svg.includes('fill="white"') ? '--shp-icon-stroke' : '--shp-icon-line'
  return svg
    .replace(/fill="white"/g, 'fill="var(--shp-icon-fill)"')
    .replace(/fill="black"/g, `fill="var(${ink})"`)
    .replace(/stroke="black"/g, `stroke="var(${ink})"`)
}

const GLYPH_FILE: Record<Exclude<MindmapShape, 'default'>, string> = {
  square: 'rect',
  rounded: 'rounded',
  circle: 'circle',
  bang: 'bang',
  cloud: 'cloud',
  hexagon: 'hex'
}

const GLYPHS = new Map<MindmapShape, string>(
  MINDMAP_SHAPES.map((shape) => {
    if (shape === 'default') return [shape, themed(DEFAULT_GLYPH)]
    const entry = Object.entries(ICON_SOURCES).find(([path]) =>
      path.endsWith(`/${GLYPH_FILE[shape]}.svg`)
    )
    return [shape, themed(entry?.[1] ?? '')]
  })
)

export function MindmapShapeMenu({
  current,
  onSelect,
  onClose
}: {
  current: MindmapShape
  onSelect: (shape: MindmapShape) => void
  onClose: () => void
}): React.JSX.Element {
  return (
    <ToolbarPopover label="Node shape" className="shp-popover mm-shape-popover" onClose={onClose}>
      <div className="shp-panel">
        <div className="shp-head">
          <h2 className="shp-title">Shape</h2>
        </div>
        <div className="shp-grid mm-shape-grid" role="group" aria-label="Node shapes">
          {MINDMAP_SHAPES.map((shape) => {
            const selected = shape === current
            return (
              <button
                key={shape}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                aria-label={SHAPE_DELIMS[shape].label}
                data-tip={SHAPE_DELIMS[shape].label}
                data-nav-item=""
                data-mindmap-shape={shape}
                className={`shp-tile tbm-shape ${selected ? 'is-selected' : ''}`}
                onClick={() => {
                  onClose()
                  onSelect(shape)
                }}
              >
                <span
                  className="shp-tile-icon"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: GLYPHS.get(shape) ?? '' }}
                />
              </button>
            )
          })}
        </div>
      </div>
    </ToolbarPopover>
  )
}

function Svg({ d }: { d: string }): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

const AddChildIcon = (): React.JSX.Element => (
  <Svg d="M19 15l-6 6-1.42-1.42L15.17 16H4V4h2v10h9.17l-3.59-3.58L13 9l6 6z" />
)
const AddSiblingIcon = (): React.JSX.Element => <Svg d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" />
const MoveUpIcon = (): React.JSX.Element => (
  <Svg d="M11 20V7.8l-5.6 5.6L4 12l8-8 8 8-1.4 1.4L13 7.8V20z" />
)
const MoveDownIcon = (): React.JSX.Element => (
  <Svg d="M13 4v12.2l5.6-5.6L20 12l-8 8-8-8 1.4-1.4L11 16.2V4z" />
)

export interface MindmapToolbarProps {
  shape: MindmapShape
  isRoot: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  shapeMenuOpen: boolean
  onToggleShapeMenu: () => void
  onCloseShapeMenu: () => void
  onSelectShape: (shape: MindmapShape) => void
  onAddChild: () => void
  onAddSibling: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  onEdit: () => void
  onShowInCode: () => void
  onDelete: () => void
}

/** Contents of the floating selection toolbar for one selected mindmap node. */
export function MindmapToolbar(p: MindmapToolbarProps): React.JSX.Element {
  return (
    <>
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${p.shapeMenuOpen ? 'is-open' : ''}`}
          aria-label="Change node shape"
          data-tip="Shape"
          aria-expanded={p.shapeMenuOpen}
          aria-haspopup="menu"
          onClick={p.onToggleShapeMenu}
        >
          <ShapesIcon />
        </button>
        {p.shapeMenuOpen && (
          <MindmapShapeMenu
            current={p.shape}
            onSelect={p.onSelectShape}
            onClose={p.onCloseShapeMenu}
          />
        )}
      </div>
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Edit text"
        data-tip={tipLabel('Edit text', 'F2')}
        onClick={p.onEdit}
      >
        <EditLabelIcon />
      </button>
      <span className="canvas-tb-divider" aria-hidden="true" />
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Add child"
        data-tip={tipLabel('Add child', 'Tab')}
        onClick={p.onAddChild}
      >
        <AddChildIcon />
      </button>
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Add sibling"
        data-tip={tipLabel('Add sibling', 'Enter')}
        onClick={p.onAddSibling}
      >
        <AddSiblingIcon />
      </button>
      <span className="canvas-tb-divider" aria-hidden="true" />
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Move up"
        data-tip={tipLabel('Move up', shortcutKeys('moveUp'))}
        disabled={!p.canMoveUp}
        onClick={p.onMoveUp}
      >
        <MoveUpIcon />
      </button>
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Move down"
        data-tip={tipLabel('Move down', shortcutKeys('moveDown'))}
        disabled={!p.canMoveDown}
        onClick={p.onMoveDown}
      >
        <MoveDownIcon />
      </button>
      <span className="canvas-tb-divider" aria-hidden="true" />
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Show in code"
        data-tip={tipLabel('Show in code', shortcutKeys('showInCode'))}
        onClick={p.onShowInCode}
      >
        <ShowInCodeIcon />
      </button>
      <button
        type="button"
        className="canvas-tb-btn is-danger"
        aria-label="Delete node"
        data-tip={
          p.isRoot ? 'The root cannot be deleted' : tipLabel('Delete node', shortcutKeys('delete'))
        }
        disabled={p.isRoot}
        onClick={p.onDelete}
      >
        <TrashFilledIcon />
      </button>
    </>
  )
}
