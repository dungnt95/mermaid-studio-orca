import type { SubgraphModel } from '../../../../core/flow'
import type { NodeLinkInfo, NodeStyleProps, StyleProps } from '../../../../core/ops'
import { shortcutKeys } from '../../shortcuts'
import { BorderMenu } from './BorderMenu'
import { FillMenu } from './FillMenu'
import { LinkMenu, type LinkValue } from './LinkMenu'
import { handleMenuKeyDown } from './menuNav'
import { ShapeMenu } from './ShapeMenu'
import { SwatchMenu } from './SwatchMenu'
import { normalizeColor } from './menuStyle'
import { tipLabel } from './tipLabel'
import { ToolbarTooltips } from './Tooltip'
import type { NodeThemeDefaults } from './themeDefaults'
import {
  BorderColorIcon,
  ConnectIcon,
  DuplicateIcon,
  FillColorIcon,
  LinkAddIcon,
  ResetSizeIcon,
  ShapesIcon,
  ShowInCodeIcon,
  SubgraphFrameIcon,
  TextColorIcon,
  TrashFilledIcon
} from './ToolbarIcons'

export type NodeMenuKind = 'shape' | 'fill' | 'border' | 'textColor' | 'subgraph' | 'link' | null

export interface NodeToolbarProps {
  selectedNodeIds: readonly string[]
  /** Mermaid short name of the primary node's shape (see `normalizeNodeShape`). */
  currentNodeShape: string
  /** The node's own `style` declarations (what actions write over). */
  primaryNodeStyle: StyleProps
  /** Effective rendered style (classDef/style/theme resolved); null = not measurable. */
  effectiveStyle: StyleProps | null
  /** Theme default node colours (for the "Default" swatch of the colour menus). */
  themeDefaults: NodeThemeDefaults | null
  subgraphs: readonly SubgraphModel[]
  openMenu: NodeMenuKind
  connectModeActive: boolean
  /** Hyperlink (`click … href`) of the primary node, or null. */
  link: NodeLinkInfo | null
  /** Why the link can't be edited here (callback / shared click statement), or null. */
  linkBlockedReason: string | null
  onToggleMenu: (menu: Exclude<NodeMenuKind, null>) => void
  onCloseMenu: () => void
  onSelectShape: (shape: string) => void
  /** `null` value = remove that style declaration; `null` props = remove all. */
  onApplyStyle: (props: NodeStyleProps | null) => void
  onToggleConnectMode: () => void
  onSetLink: (value: LinkValue) => void
  onRemoveLink: () => void
  onCreateSubgraph: () => void
  onMoveToSubgraph: (subgraphId: string | null) => void
  onDuplicate: () => void
  /** Present only while the node has a custom size (set by the resize handles). */
  onResetSize?: () => void
  onShowInCode: () => void
  onDelete: () => void
}

export function NodeToolbar({
  selectedNodeIds,
  currentNodeShape,
  primaryNodeStyle,
  effectiveStyle,
  themeDefaults,
  subgraphs,
  openMenu,
  connectModeActive,
  link,
  linkBlockedReason,
  onToggleMenu,
  onCloseMenu,
  onSelectShape,
  onApplyStyle,
  onToggleConnectMode,
  onSetLink,
  onRemoveLink,
  onCreateSubgraph,
  onMoveToSubgraph,
  onDuplicate,
  onResetSize,
  onShowInCode,
  onDelete
}: NodeToolbarProps): React.JSX.Element {
  const isSingle = selectedNodeIds.length === 1
  const shown: StyleProps = effectiveStyle ?? primaryNodeStyle
  const sameColor = (a: string | undefined, b: string | undefined): boolean =>
    normalizeColor(a) === normalizeColor(b)
  // "Default" = no declaration of its own and nothing (classDef etc.) moved it off the theme default.
  const fillIsDefault =
    primaryNodeStyle.fill === undefined &&
    (!effectiveStyle || !themeDefaults?.fill || sameColor(shown.fill, themeDefaults.fill))
  const borderIsDefault =
    primaryNodeStyle.stroke === undefined &&
    primaryNodeStyle['stroke-dasharray'] === undefined &&
    (!effectiveStyle || !themeDefaults?.stroke || sameColor(shown.stroke, themeDefaults.stroke))
  const textIsDefault =
    primaryNodeStyle.color === undefined &&
    (!effectiveStyle || !themeDefaults?.color || sameColor(shown.color, themeDefaults.color))

  return (
    <>
      <ToolbarTooltips />
      {/* Shape picker */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'shape' ? 'is-open' : ''}`}
          aria-label="Change node shape"
          data-tip="Shape"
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
          data-tip="Fill color"
          aria-expanded={openMenu === 'fill'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('fill')}
        >
          <FillColorIcon fill={shown.fill} defaultColor={themeDefaults?.fill} />
        </button>
        {openMenu === 'fill' && (
          <FillMenu
            fill={shown.fill}
            isDefault={fillIsDefault}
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
          data-tip="Border"
          aria-expanded={openMenu === 'border'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('border')}
        >
          <BorderColorIcon style={shown} defaultColor={themeDefaults?.stroke} />
        </button>
        {openMenu === 'border' && (
          <BorderMenu
            style={shown}
            isDefault={borderIsDefault}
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
          data-tip="Text color"
          aria-expanded={openMenu === 'textColor'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('textColor')}
        >
          <TextColorIcon color={shown.color} defaultColor={themeDefaults?.color} />
        </button>
        {openMenu === 'textColor' && (
          <SwatchMenu
            label="Text color"
            color={shown.color}
            isDefault={textIsDefault}
            defaultColor={themeDefaults?.color}
            resetLabel="Default text color"
            onSelect={(color) => onApplyStyle({ color })}
            onClose={onCloseMenu}
          />
        )}
      </div>

      <span className="canvas-tb-divider" aria-hidden="true" />

      {/* Hyperlink */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'link' ? 'is-open' : ''}`}
          aria-label={link ? 'Edit hyperlink' : 'Add hyperlink'}
          data-tip={link ? 'Edit link' : 'Add link'}
          aria-expanded={openMenu === 'link'}
          aria-haspopup="menu"
          disabled={!isSingle}
          onClick={() => onToggleMenu('link')}
        >
          <LinkAddIcon />
        </button>
        {openMenu === 'link' && isSingle && (
          <LinkMenu
            link={link}
            blockedReason={linkBlockedReason}
            onSave={onSetLink}
            onRemove={onRemoveLink}
            onClose={onCloseMenu}
          />
        )}
      </div>

      {/* Connect to another node */}
      <button
        type="button"
        className={`canvas-tb-btn ${connectModeActive ? 'is-open' : ''}`}
        aria-label="Connect to another node"
        data-tip={tipLabel('Connect', shortcutKeys('connect'))}
        aria-pressed={connectModeActive}
        disabled={!isSingle}
        onClick={onToggleConnectMode}
      >
        <ConnectIcon />
      </button>

      {/* Subgraph */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'subgraph' ? 'is-open' : ''}`}
          aria-label="Move selected nodes to subgraph"
          data-tip={tipLabel('Subgraph', shortcutKeys('group'))}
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
        data-tip={tipLabel('Duplicate', shortcutKeys('duplicate'))}
        disabled={!isSingle}
        onClick={onDuplicate}
      >
        <DuplicateIcon />
      </button>

      {onResetSize && isSingle && (
        <button
          type="button"
          className="canvas-tb-btn"
          aria-label="Reset size"
          data-tip="Reset size"
          onClick={onResetSize}
        >
          <ResetSizeIcon />
        </button>
      )}

      <span className="canvas-tb-divider" aria-hidden="true" />

      {/* Show in code */}
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Show in code"
        data-tip={tipLabel('Show in code', shortcutKeys('showInCode'))}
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
        data-tip={tipLabel('Delete', shortcutKeys('delete'))}
        onClick={onDelete}
      >
        <TrashFilledIcon />
      </button>
    </>
  )
}
