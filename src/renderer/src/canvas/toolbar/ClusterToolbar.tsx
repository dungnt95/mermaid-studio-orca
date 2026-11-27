import type { FlowDirection } from '../../../../core/ops'
import { tipLabel } from './tipLabel'
import { ToolbarTooltips } from './Tooltip'
import { shortcutKeys } from '../../shortcuts'
import { EditLabelIcon, TrashOutlineIcon } from './ToolbarIcons'

export interface ClusterToolbarProps {
  direction?: FlowDirection
  /** True when Mermaid ignores `direction` because a node inside links outside the subgraph. */
  directionIgnored?: boolean
  onRename: () => void
  onChangeDirection: (direction: FlowDirection | null) => void
  onUngroup: () => void
}

export function ClusterToolbar({
  direction,
  directionIgnored = false,
  onRename,
  onChangeDirection,
  onUngroup
}: ClusterToolbarProps): React.JSX.Element {
  return (
    <>
      <ToolbarTooltips />
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Rename subgraph"
        data-tip={tipLabel('Rename subgraph', shortcutKeys('rename'))}
        onClick={onRename}
      >
        <EditLabelIcon />
      </button>

      <span className="canvas-tb-divider" aria-hidden="true" />

      <label className="canvas-toolbar-select">
        <span>Dir</span>
        <select
          data-tip="Subgraph direction"
          aria-label="Subgraph direction"
          value={direction === 'TD' ? 'TB' : (direction ?? '')}
          onChange={(e) => {
            const val = e.target.value || null
            onChangeDirection(val as FlowDirection | null)
          }}
        >
          <option value="">Auto</option>
          {(['TB', 'LR', 'BT', 'RL'] as const).map((dir) => (
            <option key={dir} value={dir}>
              {dir}
            </option>
          ))}
        </select>
      </label>
      {direction && directionIgnored && (
        <span
          className="canvas-toolbar-hint"
          role="status"
          data-testid="subgraph-direction-ignored-hint"
        >
          Mermaid ignores subgraph direction while nodes inside link outside the subgraph
        </span>
      )}

      <span className="canvas-tb-divider" aria-hidden="true" />

      <button
        type="button"
        className="canvas-tb-btn is-danger"
        aria-label="Ungroup subgraph"
        data-tip={tipLabel('Ungroup subgraph', shortcutKeys('ungroup'))}
        onClick={onUngroup}
      >
        <TrashOutlineIcon />
      </button>
    </>
  )
}
