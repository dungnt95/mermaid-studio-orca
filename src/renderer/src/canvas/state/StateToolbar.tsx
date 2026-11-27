import type { StateType } from '../../../../core/state/model'
import { shortcutKeys } from '../../shortcuts'
import { tipLabel } from '../toolbar/tipLabel'
import { handleMenuKeyDown } from '../toolbar/menuNav'
import {
  EditLabelIcon,
  LinkAddIcon,
  ShowInCodeIcon,
  SubgraphFrameIcon,
  TrashFilledIcon
} from '../toolbar/ToolbarIcons'

export type StateMenuKind = 'type' | 'group' | null

function Svg({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {children}
    </svg>
  )
}

export function ReverseIcon(): React.JSX.Element {
  return (
    <Svg>
      <path d="M6.99 11 3 15l3.99 4v-3H14v-2H6.99zM21 9l-3.99-4v3H10v2h7.01v3z" />
    </Svg>
  )
}

export function StateTypeIcon(): React.JSX.Element {
  return (
    <Svg>
      <path d="M12 2 22 12 12 22 2 12zm0 3.4L5.4 12 12 18.6 18.6 12z" />
    </Svg>
  )
}

export function StartMarkerIcon(): React.JSX.Element {
  return (
    <Svg>
      <circle cx="5.5" cy="12" r="3.5" />
      <path d="M11 11h7.2l-2.6-2.6L17 7l5 5-5 5-1.4-1.4 2.6-2.6H11z" />
    </Svg>
  )
}

export function EndMarkerIcon(): React.JSX.Element {
  return (
    <Svg>
      <path d="M2 11h7.2L6.6 8.4 8 7l5 5-5 5-1.4-1.4L9.2 13H2z" />
      <circle cx="18" cy="12" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="18" cy="12" r="2" />
    </Svg>
  )
}

export function NoteIcon(): React.JSX.Element {
  return (
    <Svg>
      <path d="M5 3h14a2 2 0 0 1 2 2v9l-7 7H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm0 2v14h8v-5a1 1 0 0 1 1-1h5V5z" />
    </Svg>
  )
}

interface BtnProps {
  label: string
  title?: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
  pressed?: boolean
  children: React.ReactNode
}

function Btn({
  label,
  title,
  onClick,
  disabled,
  danger,
  pressed,
  children
}: BtnProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={`canvas-tb-btn ${danger ? 'is-danger' : ''} ${pressed ? 'is-open' : ''}`}
      aria-label={label}
      data-tip={title ?? label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

const Divider = (): React.JSX.Element => <span className="canvas-tb-divider" aria-hidden="true" />

const TYPE_ITEMS: readonly { id: StateType; label: string }[] = [
  { id: 'default', label: 'Normal state' },
  { id: 'choice', label: 'Choice' },
  { id: 'fork', label: 'Fork' },
  { id: 'join', label: 'Join' }
]

export interface CompositeTarget {
  id: string
  title: string
}

export interface StateToolbarProps {
  kind: 'state' | 'composite' | 'transition' | 'marker' | 'note'
  count: number
  openMenu: StateMenuKind
  onToggleMenu: (m: Exclude<StateMenuKind, null>) => void
  onCloseMenu: () => void
  onEdit?: () => void
  onShowInCode: () => void
  onDelete: () => void
  // state
  currentType?: StateType
  onSetType?: (t: StateType) => void
  connectActive?: boolean
  onToggleConnect?: () => void
  onAddStart?: () => void
  onAddEnd?: () => void
  onAddNote?: () => void
  canAddNote?: boolean
  onGroup?: () => void
  onMoveOut?: () => void
  canMoveOut?: boolean
  composites?: readonly CompositeTarget[]
  onMoveInto?: (id: string) => void
  // transition
  onReverse?: () => void
}

export function StateToolbar(p: StateToolbarProps): React.JSX.Element {
  const single = p.count === 1
  const isState = p.kind === 'state'
  const isComposite = p.kind === 'composite'
  const typeMenu = p.openMenu === 'type'
  const groupMenu = p.openMenu === 'group'
  return (
    <>
      {p.onEdit && (
        <Btn
          label={
            p.kind === 'note'
              ? 'Edit note'
              : p.kind === 'transition'
                ? 'Edit transition label'
                : 'Edit state label'
          }
          title={tipLabel('Edit', shortcutKeys('rename'))}
          onClick={p.onEdit}
          disabled={!single}
        >
          <EditLabelIcon />
        </Btn>
      )}

      {p.kind === 'transition' && (
        <Btn
          label="Reverse transition"
          title="Reverse direction"
          onClick={() => p.onReverse?.()}
          disabled={!single}
        >
          <ReverseIcon />
        </Btn>
      )}

      {isState && (
        <div className="canvas-popover-wrap">
          <Btn
            label="State type"
            title="State type"
            pressed={typeMenu}
            onClick={() => p.onToggleMenu('type')}
          >
            <StateTypeIcon />
          </Btn>
          {typeMenu && (
            <div
              className="canvas-popover-menu"
              role="menu"
              aria-label="State type"
              onKeyDown={(e) => handleMenuKeyDown(e, p.onCloseMenu)}
            >
              {TYPE_ITEMS.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={p.currentType === it.id}
                  className={`canvas-menu-item ${p.currentType === it.id ? 'is-selected' : ''}`}
                  onClick={() => {
                    p.onCloseMenu()
                    p.onSetType?.(it.id)
                  }}
                >
                  <span className="canvas-menu-check" aria-hidden="true">
                    {p.currentType === it.id ? '✓' : ''}
                  </span>
                  {it.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {(isState || isComposite) && (
        <>
          {isState || isComposite ? <Divider /> : null}
          <Btn
            label="Add connection"
            title={tipLabel('Connect', shortcutKeys('connect'))}
            pressed={p.connectActive}
            onClick={() => p.onToggleConnect?.()}
            disabled={!single}
          >
            <LinkAddIcon />
          </Btn>
          <Btn
            label="Add start marker"
            title="Add start [*] → state"
            onClick={() => p.onAddStart?.()}
            disabled={!single}
          >
            <StartMarkerIcon />
          </Btn>
          <Btn
            label="Add end marker"
            title="Add state → end [*]"
            onClick={() => p.onAddEnd?.()}
            disabled={!single}
          >
            <EndMarkerIcon />
          </Btn>
          <Btn
            label="Add note"
            title={p.canAddNote ? 'Add note' : 'This state already has a note'}
            onClick={() => p.onAddNote?.()}
            disabled={!single || !p.canAddNote}
          >
            <NoteIcon />
          </Btn>
        </>
      )}

      {(isState || isComposite) && (
        <div className="canvas-popover-wrap">
          <Btn
            label="Group into composite state"
            title={tipLabel('Composite state', shortcutKeys('group'))}
            pressed={groupMenu}
            onClick={() => p.onToggleMenu('group')}
          >
            <SubgraphFrameIcon />
          </Btn>
          {groupMenu && (
            <div
              className="canvas-popover-menu"
              role="menu"
              aria-label="Composite state actions"
              onKeyDown={(e) => handleMenuKeyDown(e, p.onCloseMenu)}
            >
              <button
                type="button"
                role="menuitem"
                className="canvas-menu-item"
                disabled={isComposite}
                onClick={() => {
                  p.onCloseMenu()
                  p.onGroup?.()
                }}
              >
                Group into composite
              </button>
              <button
                type="button"
                role="menuitem"
                className="canvas-menu-item"
                disabled={!p.canMoveOut}
                onClick={() => {
                  p.onCloseMenu()
                  p.onMoveOut?.()
                }}
              >
                Move out of composite
              </button>
              {(p.composites?.length ?? 0) > 0 && (
                <div className="canvas-menu-sep" role="separator" />
              )}
              {p.composites?.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitem"
                  className="canvas-menu-item"
                  aria-label={`Move into composite ${c.id}`}
                  onClick={() => {
                    p.onCloseMenu()
                    p.onMoveInto?.(c.id)
                  }}
                >
                  Move into {c.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <Divider />
      <Btn
        label="Show in code"
        title={tipLabel('Show in code', shortcutKeys('showInCode'))}
        onClick={p.onShowInCode}
      >
        <ShowInCodeIcon />
      </Btn>
      <Btn
        label="Delete"
        title={tipLabel('Delete', shortcutKeys('delete'))}
        danger
        onClick={p.onDelete}
      >
        <TrashFilledIcon />
      </Btn>
    </>
  )
}
