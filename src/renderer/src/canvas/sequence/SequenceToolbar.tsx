import { ARROWS, type NotePlacement } from '../../../../core/sequence'
import { shortcutKeys } from '../../shortcuts'
import { tipLabel } from '../toolbar/tipLabel'
import { handleGridKeyDown } from '../toolbar/menuNav'
import {
  ArrowTypeIcon,
  EditLabelIcon,
  ShowInCodeIcon,
  TrashOutlineIcon
} from '../toolbar/ToolbarIcons'
import { ToolbarPopover } from '../toolbar/ToolbarPopover'
import { ARROW_LABELS } from './arrowLabels'
import { AddNoteIcon, AddParticipantIcon, ArrowPreview, SwapDirectionIcon } from './SequenceIcons'

export type SeqMenu = 'arrow' | 'note' | null

const NOTE_OPTIONS: readonly { id: NotePlacement; label: string }[] = [
  { id: 'right of', label: 'Note right of' },
  { id: 'left of', label: 'Note left of' },
  { id: 'over', label: 'Note over' }
]

interface CommonProps {
  openMenu: SeqMenu
  onToggleMenu: (menu: Exclude<SeqMenu, null>) => void
  onCloseMenu: () => void
  onEditText: () => void
  onShowInCode: () => void
  onDelete: () => void
}

export interface ParticipantToolbarProps extends CommonProps {
  onAddParticipant: () => void
  onAddNote: (placement: NotePlacement) => void
}

export interface MessageToolbarProps extends CommonProps {
  arrow: string
  canSwap: boolean
  onSetArrow: (arrow: string) => void
  onSwap: () => void
}

function Tail({
  onShowInCode,
  onDelete,
  deleteLabel
}: Pick<CommonProps, 'onShowInCode' | 'onDelete'> & { deleteLabel: string }): React.JSX.Element {
  return (
    <>
      <span className="canvas-tb-divider" aria-hidden="true" />
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Show in code"
        data-tip={tipLabel('Show in code', shortcutKeys('showInCode'))}
        onClick={onShowInCode}
      >
        <ShowInCodeIcon />
      </button>
      <button
        type="button"
        className="canvas-tb-btn is-danger"
        aria-label={deleteLabel}
        data-tip={tipLabel(deleteLabel, shortcutKeys('delete'))}
        onClick={onDelete}
      >
        <TrashOutlineIcon />
      </button>
    </>
  )
}

function EditButton({ label, onClick }: { label: string; onClick: () => void }): React.JSX.Element {
  return (
    <button
      type="button"
      className="canvas-tb-btn"
      aria-label={label}
      data-tip={tipLabel(label, shortcutKeys('rename'))}
      onClick={onClick}
    >
      <EditLabelIcon />
    </button>
  )
}

export function ParticipantToolbar(props: ParticipantToolbarProps): React.JSX.Element {
  const { openMenu, onToggleMenu, onCloseMenu } = props
  return (
    <>
      <EditButton label="Edit participant name" onClick={props.onEditText} />
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Add participant"
        data-tip={tipLabel('Add participant', 'Tab')}
        onClick={props.onAddParticipant}
      >
        <AddParticipantIcon />
      </button>
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'note' ? 'is-open' : ''}`}
          aria-label="Add note"
          data-tip="Add note"
          aria-haspopup="menu"
          aria-expanded={openMenu === 'note'}
          onClick={() => onToggleMenu('note')}
        >
          <AddNoteIcon />
        </button>
        {openMenu === 'note' && (
          <ToolbarPopover label="Add note" className="seq-menu" onClose={onCloseMenu}>
            {NOTE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="menuitem"
                data-nav-item
                className="canvas-menu-item"
                onClick={() => {
                  onCloseMenu()
                  props.onAddNote(opt.id)
                }}
              >
                {opt.label}
              </button>
            ))}
          </ToolbarPopover>
        )}
      </div>
      <Tail
        onShowInCode={props.onShowInCode}
        onDelete={props.onDelete}
        deleteLabel="Delete participant"
      />
    </>
  )
}

export function MessageToolbar(props: MessageToolbarProps): React.JSX.Element {
  const { openMenu, onToggleMenu, onCloseMenu } = props
  return (
    <>
      <EditButton label="Edit message text" onClick={props.onEditText} />
      <span className="canvas-tb-divider" aria-hidden="true" />
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'arrow' ? 'is-open' : ''}`}
          aria-label="Change arrow type"
          data-tip="Arrow type"
          aria-haspopup="menu"
          aria-expanded={openMenu === 'arrow'}
          onClick={() => onToggleMenu('arrow')}
        >
          <ArrowTypeIcon />
        </button>
        {openMenu === 'arrow' && (
          <ToolbarPopover label="Arrow types" className="seq-menu" onClose={onCloseMenu}>
            <div onKeyDown={(e) => handleGridKeyDown(e, onCloseMenu)}>
              {ARROWS.map((arrow) => {
                const selected = props.arrow === arrow
                return (
                  <button
                    key={arrow}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    aria-label={`Arrow: ${ARROW_LABELS[arrow]}`}
                    data-nav-item
                    className={`canvas-menu-item ${selected ? 'is-selected' : ''}`}
                    onClick={() => {
                      onCloseMenu()
                      props.onSetArrow(arrow)
                    }}
                  >
                    <span className="canvas-menu-check" aria-hidden="true">
                      {selected ? '✓' : ''}
                    </span>
                    <ArrowPreview arrow={arrow} />
                    <span>{ARROW_LABELS[arrow]}</span>
                    <span className="canvas-menu-syntax">{arrow}</span>
                  </button>
                )
              })}
            </div>
          </ToolbarPopover>
        )}
      </div>
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Swap direction"
        data-tip={props.canSwap ? 'Swap direction' : 'A message to itself has no direction'}
        disabled={!props.canSwap}
        onClick={props.onSwap}
      >
        <SwapDirectionIcon />
      </button>
      <Tail
        onShowInCode={props.onShowInCode}
        onDelete={props.onDelete}
        deleteLabel="Delete message"
      />
    </>
  )
}

export function NoteToolbar(props: CommonProps): React.JSX.Element {
  return (
    <>
      <EditButton label="Edit note text" onClick={props.onEditText} />
      <Tail onShowInCode={props.onShowInCode} onDelete={props.onDelete} deleteLabel="Delete note" />
    </>
  )
}
