import type { FlowDirection } from '../../../../core/ops'
import { shortcutKeys } from '../../shortcuts'
import { EditLabelIcon, TrashOutlineIcon } from './ToolbarIcons'

export interface ClusterToolbarProps {
  direction?: FlowDirection
  onRename: () => void
  onChangeDirection: (direction: FlowDirection | null) => void
  onUngroup: () => void
}

export function ClusterToolbar({
  direction,
  onRename,
  onChangeDirection,
  onUngroup
}: ClusterToolbarProps): React.JSX.Element {
  return (
    <>
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Rename subgraph"
        title={`Rename subgraph (${shortcutKeys('rename')})`}
        onClick={onRename}
      >
        <EditLabelIcon />
      </button>

      <span className="canvas-tb-divider" aria-hidden="true" />

      <label className="canvas-toolbar-select">
        <span>Dir</span>
        <select
          aria-label="Subgraph direction"
          value={direction ?? ''}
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

      <span className="canvas-tb-divider" aria-hidden="true" />

      <button
        type="button"
        className="canvas-tb-btn is-danger"
        aria-label="Ungroup subgraph"
        title={`Ungroup subgraph (${shortcutKeys('ungroup')})`}
        onClick={onUngroup}
      >
        <TrashOutlineIcon />
      </button>
    </>
  )
}
