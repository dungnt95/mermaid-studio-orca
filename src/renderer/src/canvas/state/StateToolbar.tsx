import { Diamond } from 'lucide-react'
import type { StateType } from '../../../../core/state/model'
import { shortcutKeys } from '../../shortcuts'
import { tipLabel } from '../toolbar/tipLabel'
import { handleMenuKeyDown } from '../toolbar/menuNav'
import { CUSTOM_ICON_PROPS, LUCIDE_ICON_PROPS } from '../toolbar/iconProps'
import {
  ConnectIcon,
  EditLabelIcon,
  NoteIcon,
  ShowInCodeIcon,
  SubgraphFrameIcon,
  SwapDirectionIcon,
  TrashIcon
} from '../toolbar/ToolbarIcons'

export type StateMenuKind = 'type' | 'group' | null

export function ReverseIcon(): React.JSX.Element {
  return <SwapDirectionIcon />
}

export function StateTypeIcon(): React.JSX.Element {
  return <Diamond {...LUCIDE_ICON_PROPS} />
}

export function StartMarkerIcon(): React.JSX.Element {
  return (
    <svg {...CUSTOM_ICON_PROPS}>
      <circle cx="5.5" cy="12" r="2.75" fill="currentColor" stroke="none" />
      <path d="M11 12h9.5" />
      <path d="m17 8.5 3.5 3.5L17 15.5" />
    </svg>
  )
}

export function EndMarkerIcon(): React.JSX.Element {
  return (
    <svg {...CUSTOM_ICON_PROPS}>
      <path d="M3 12h8.5" />
      <path d="m8 8.5 3.5 3.5L8 15.5" />
      <circle cx="17.5" cy="12" r="3.75" />
      <circle cx="17.5" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
}

export { NoteIcon }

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
            <ConnectIcon />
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
        <TrashIcon />
      </Btn>
    </>
  )
}
