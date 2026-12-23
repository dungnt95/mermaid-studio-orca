import { useState } from 'react'
import type { ArchArrow, ArchEdge, ArchItem, ArchSide } from '../../../../core/architecture'
import { IconPicker } from './IconPicker'

interface Props {
  item?: ArchItem
  edge?: ArchEdge
  groups: ArchItem[]
  fromParent?: string
  toParent?: string
  onIcon: (icon: string) => void
  onMove: (groupId: string | null) => void
  onRename: () => void
  onSwitchKind: (kind: 'service' | 'junction') => void
  onDuplicate: () => void
  onAddInside: () => void
  onUngroup: () => void
  onDelete: () => void
  onArrow: (arrow: ArchArrow) => void
  onSides: (fromSide: ArchSide, toSide: ArchSide) => void
  onGroups: (fromGroup: boolean, toGroup: boolean) => void
}
const sides: ArchSide[] = ['L', 'R', 'T', 'B']
const arrows: ArchArrow[] = ['--', '-->', '<--', '<-->']

export function ArchitectureToolbar(p: Props): React.JSX.Element {
  const [iconsOpen, setIconsOpen] = useState(false)
  return (
    <div
      className="architecture-toolbar"
      role="toolbar"
      aria-label="Selection actions"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {p.item && (
        <>
          {p.item.kind !== 'junction' && (
            <>
              <button type="button" onClick={() => setIconsOpen(!iconsOpen)}>
                Icon
              </button>
              {iconsOpen && (
                <IconPicker
                  value={p.item.icon}
                  onClose={() => setIconsOpen(false)}
                  onSelect={(icon) => {
                    p.onIcon(icon)
                    setIconsOpen(false)
                  }}
                />
              )}
              <button type="button" onClick={p.onRename}>
                Rename
              </button>
            </>
          )}
          <label>
            Group{' '}
            <select
              aria-label="Group"
              value={p.item.parent ?? ''}
              onChange={(e) => p.onMove(e.target.value || null)}
            >
              <option value="">None</option>
              {p.groups
                .filter(
                  (g) => p.item!.kind !== 'group' || g.stmtRange.from < p.item!.stmtRange.from
                )
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title || g.id}
                  </option>
                ))}
            </select>
          </label>
          {p.item.kind === 'service' && (
            <>
              <button type="button" onClick={() => p.onSwitchKind('junction')}>
                To junction
              </button>
              <button type="button" onClick={p.onDuplicate}>
                Duplicate
              </button>
            </>
          )}
          {p.item.kind === 'junction' && (
            <button type="button" onClick={() => p.onSwitchKind('service')}>
              To service
            </button>
          )}
          {p.item.kind === 'group' && (
            <>
              <button type="button" onClick={p.onAddInside}>
                Add service inside
              </button>
              <button type="button" onClick={p.onUngroup}>
                Ungroup
              </button>
            </>
          )}
        </>
      )}
      {p.edge && (
        <>
          <label>
            Arrow{' '}
            <select
              aria-label="Arrow"
              value={p.edge.arrow}
              onChange={(e) => p.onArrow(e.target.value as ArchArrow)}
            >
              {arrows.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label>
            From side{' '}
            <select
              aria-label="From side"
              value={p.edge.fromSide}
              onChange={(e) => p.onSides(e.target.value as ArchSide, p.edge!.toSide)}
            >
              {sides.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            To side{' '}
            <select
              aria-label="To side"
              value={p.edge.toSide}
              onChange={(e) => p.onSides(p.edge!.fromSide, e.target.value as ArchSide)}
            >
              {sides.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              aria-label="From group"
              checked={Boolean(p.edge.fromGroup)}
              disabled={!p.edge.fromGroup && (!p.fromParent || p.fromParent === p.toParent)}
              onChange={(e) => p.onGroups(e.target.checked, Boolean(p.edge!.toGroup))}
            />{' '}
            From group
          </label>
          <label>
            <input
              type="checkbox"
              aria-label="To group"
              checked={Boolean(p.edge.toGroup)}
              disabled={!p.edge.toGroup && (!p.toParent || p.fromParent === p.toParent)}
              onChange={(e) => p.onGroups(Boolean(p.edge!.fromGroup), e.target.checked)}
            />{' '}
            To group
          </label>
        </>
      )}
      <button type="button" onClick={p.onDelete}>
        Delete
      </button>
    </div>
  )
}
