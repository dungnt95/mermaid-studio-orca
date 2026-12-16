/** Small inline icons for the sequence canvas (the shared set lives in toolbar/ToolbarIcons). */

import { ListOrdered, Plus } from 'lucide-react'
import { CUSTOM_ICON_PROPS, LUCIDE_ICON_PROPS } from '../toolbar/iconProps'
import { NoteIcon, SwapDirectionIcon } from '../toolbar/ToolbarIcons'

export { SwapDirectionIcon }

export function PlusIcon(): React.JSX.Element {
  return <Plus {...LUCIDE_ICON_PROPS} />
}

export function AddParticipantIcon(): React.JSX.Element {
  return (
    <svg {...CUSTOM_ICON_PROPS}>
      <rect x="3" y="3.5" width="12" height="6.5" rx="1.75" />
      <path d="M9 10v10.5" />
      <path d="M18 14v6M15 17h6" />
    </svg>
  )
}

export function AddNoteIcon(): React.JSX.Element {
  return <NoteIcon />
}

export function AutonumberIcon(): React.JSX.Element {
  return <ListOrdered {...LUCIDE_ICON_PROPS} />
}

/** Preview of a message arrow token inside the arrow-type menu. */
export function ArrowPreview({ arrow }: { arrow: string }): React.JSX.Element {
  const dotted = arrow.startsWith('--') || arrow.startsWith('<<--')
  const both = arrow.startsWith('<<')
  const head = arrow.endsWith('>>')
    ? 'filled'
    : arrow.endsWith('x')
      ? 'cross'
      : arrow.endsWith(')')
        ? 'async'
        : 'open'
  const x1 = both ? 5 : 2
  const x2 = head === 'cross' ? 17 : 19
  return (
    <svg
      width="22"
      height="12"
      viewBox="0 0 22 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1={x1} y1="6" x2={x2} y2="6" strokeDasharray={dotted ? '2.5 2.5' : undefined} />
      {head === 'filled' && <polygon points="15,2.8 20.5,6 15,9.2" fill="currentColor" />}
      {head === 'async' && <polyline points="16,2.5 20,6 16,9.5" />}
      {head === 'cross' && (
        <>
          <line x1="17" y1="3.5" x2="21" y2="8.5" />
          <line x1="21" y1="3.5" x2="17" y2="8.5" />
        </>
      )}
      {both && <polygon points="7,2.8 1.5,6 7,9.2" fill="currentColor" />}
    </svg>
  )
}
