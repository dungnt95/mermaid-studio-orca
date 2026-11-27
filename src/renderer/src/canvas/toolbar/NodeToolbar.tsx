import type { SubgraphModel } from '../../../../core/flow'
import type { NodeStyleProps, StyleProps } from '../../../../core/ops'
import { shortcutKeys } from '../../shortcuts'
import { BorderMenu } from './BorderMenu'
import { FillMenu } from './FillMenu'
import { handleMenuKeyDown } from './menuNav'
import { ShapeMenu } from './ShapeMenu'
import { SwatchMenu } from './SwatchMenu'
import type { NodeThemeDefaults } from './themeDefaults'
import {
  BorderColorIcon,
  DuplicateIcon,
  FillColorIcon,
  LinkAddIcon,
  ShapesIcon,
  ShowInCodeIcon,
  SubgraphFrameIcon,
  TextColorIcon,
  TrashFilledIcon
} from './ToolbarIcons'

export type NodeMenuKind = 'shape' | 'fill' | 'border' | 'textColor' | 'subgraph' | null

export interface NodeToolbarProps {
  selectedNodeIds: readonly string[]
  /** Mermaid short name of the primary node's shape (see `normalizeNodeShape`). */
  currentNodeShape: string
  primaryNodeStyle: StyleProps
  /** Theme default node colours (for the "Default" swatch of the colour menus). */
  themeDefaults: NodeThemeDefaults | null
  subgraphs: readonly SubgraphModel[]
  openMenu: NodeMenuKind
  connectModeActive: boolean
  onToggleMenu: (menu: Exclude<NodeMenuKind, null>) => void
  onCloseMenu: () => void
  onSelectShape: (shape: string) => void
  /** `null` value = remove that style declaration; `null` props = remove all. */
  onApplyStyle: (props: NodeStyleProps | null) => void
  onToggleConnectMode: () => void
  onCreateSubgraph: () => void
  onMoveToSubgraph: (subgraphId: string | null) => void
  onDuplicate: () => void
  onShowInCode: () => void
  onDelete: () => void
}

export function NodeToolbar({
  selectedNodeIds,
  currentNodeShape,
  primaryNodeStyle,
  themeDefaults,
  subgraphs,
  openMenu,
  connectModeActive,
  onToggleMenu,
  onCloseMenu,
  onSelectShape,
  onApplyStyle,
  onToggleConnectMode,
  onCreateSubgraph,
  onMoveToSubgraph,
  onDuplicate,
  onShowInCode,
  onDelete
}: NodeToolbarProps): React.JSX.Element {
  const isSingle = selectedNodeIds.length === 1

  return (
    <>
      {/* Shape picker */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'shape' ? 'is-open' : ''}`}
          aria-label="Change node shape"
          title="Shape"
          aria-expanded={openMenu === 'shape'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('shape')}
        >
          <ShapesIcon />
        </button>
        {openMenu === 'shape' && (
          <ShapeMenu current={currentNodeShape} onSelect={onSelectShape} onClose={onCloseMenu} />
        )}
      </div>

      <span className="canvas-tb-divider" aria-hidden="true" />

      {/* Fill color */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'fill' ? 'is-open' : ''}`}
          aria-label="Fill color"
          title="Fill color"
          aria-expanded={openMenu === 'fill'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('fill')}
        >
          <FillColorIcon fill={primaryNodeStyle.fill} defaultColor={themeDefaults?.fill} />
        </button>
        {openMenu === 'fill' && (
          <FillMenu
            fill={primaryNodeStyle.fill}
            defaultColor={themeDefaults?.fill}
            onApplyStyle={onApplyStyle}
            onClose={onCloseMenu}
          />
        )}
      </div>

      {/* Border */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'border' ? 'is-open' : ''}`}
          aria-label="Border style"
          title="Border"
          aria-expanded={openMenu === 'border'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('border')}
        >
          <BorderColorIcon style={primaryNodeStyle} defaultColor={themeDefaults?.stroke} />
        </button>
        {openMenu === 'border' && (
          <BorderMenu
            style={primaryNodeStyle}
            defaultColor={themeDefaults?.stroke}
            onApplyStyle={onApplyStyle}
            onClose={onCloseMenu}
          />
        )}
      </div>

      {/* Text color */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'textColor' ? 'is-open' : ''}`}
          aria-label="Text color"
          title="Text color"
          aria-expanded={openMenu === 'textColor'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('textColor')}
        >
          <TextColorIcon color={primaryNodeStyle.color} defaultColor={themeDefaults?.color} />
        </button>
        {openMenu === 'textColor' && (
          <SwatchMenu
            label="Text color"
            color={primaryNodeStyle.color}
            defaultColor={themeDefaults?.color}
            resetLabel="Default text color"
            onSelect={(color) => onApplyStyle({ color })}
            onClose={onCloseMenu}
          />
        )}
      </div>

      <span className="canvas-tb-divider" aria-hidden="true" />

      {/* Add connection */}
      <button
        type="button"
        className={`canvas-tb-btn ${connectModeActive ? 'is-open' : ''}`}
        aria-label="Add connection"
        title={`Connect (${shortcutKeys('connect')})`}
        aria-pressed={connectModeActive}
        disabled={!isSingle}
        onClick={onToggleConnectMode}
      >
        <LinkAddIcon />
      </button>

      {/* Subgraph */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'subgraph' ? 'is-open' : ''}`}
          aria-label="Move selected nodes to subgraph"
          title={`Subgraph (${shortcutKeys('group')})`}
          aria-expanded={openMenu === 'subgraph'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('subgraph')}
        >
          <SubgraphFrameIcon />
        </button>

        {openMenu === 'subgraph' && (
          <div
            className="canvas-popover-menu"
            role="menu"
            aria-label="Subgraph actions"
            onKeyDown={(e) => handleMenuKeyDown(e, onCloseMenu)}
          >
            <button
              type="button"
              role="menuitem"
              className="canvas-menu-item"
              aria-label="Group into Subgraph"
              onClick={() => {
                onCloseMenu()
                onCreateSubgraph()
              }}
            >
              Group into Subgraph
            </button>
            <button
              type="button"
              role="menuitem"
              className="canvas-menu-item"
              aria-label="Move to top level"
              onClick={() => {
                onCloseMenu()
                onMoveToSubgraph(null)
              }}
            >
              Move to top level
            </button>
            {subgraphs.length > 0 && <div className="canvas-menu-sep" role="separator" />}
            {subgraphs.map((subgraph) => (
              <button
                key={subgraph.id}
                type="button"
                role="menuitem"
                className="canvas-menu-item"
                aria-label={`Move to subgraph ${subgraph.id}`}
                onClick={() => {
                  onCloseMenu()
                  onMoveToSubgraph(subgraph.id)
                }}
              >
                {subgraph.title}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Duplicate */}
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Duplicate node"
        title={`Duplicate (${shortcutKeys('duplicate')})`}
        disabled={!isSingle}
        onClick={onDuplicate}
      >
        <DuplicateIcon />
      </button>

      <span className="canvas-tb-divider" aria-hidden="true" />

      {/* Show in code */}
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Show in code"
        title={`Show in code (${shortcutKeys('showInCode')})`}
        onClick={onShowInCode}
      >
        <ShowInCodeIcon />
      </button>

      <span className="canvas-tb-divider" aria-hidden="true" />

      {/* Delete */}
      <button
        type="button"
        className="canvas-tb-btn is-danger"
        aria-label="Delete selected nodes"
        title={`Delete (${shortcutKeys('delete')})`}
        onClick={onDelete}
      >
        <TrashFilledIcon />
      </button>
    </>
  )
}
