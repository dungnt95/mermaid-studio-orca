/** Small inline icons for the sequence canvas (the shared set lives in toolbar/ToolbarIcons). */

const base = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true
} as const

export function PlusIcon(): React.JSX.Element {
  return (
    <svg {...base}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

export function AddParticipantIcon(): React.JSX.Element {
  return (
    <svg {...base}>
      <rect x="3.5" y="4" width="11" height="6" rx="1.5" />
      <path d="M9 10v9" />
      <path d="M18.5 13v6M15.5 16h6" />
    </svg>
  )
}

export function AddNoteIcon(): React.JSX.Element {
  return (
    <svg {...base}>
      <path d="M5 4h10l4 4v12H5z" />
      <path d="M15 4v4h4M8.5 12.5h7M8.5 16h5" />
    </svg>
  )
}

export function SwapDirectionIcon(): React.JSX.Element {
  return (
    <svg {...base}>
      <path d="M4 8h15M15.5 4.5 19 8l-3.5 3.5" />
      <path d="M20 16H5M8.5 12.5 5 16l3.5 3.5" />
    </svg>
  )
}

export function AutonumberIcon(): React.JSX.Element {
  return (
    <svg {...base}>
      <path d="M5 6.5 7 5v6M5 11h4" />
      <path d="M5.2 15.2c.4-.8 1.3-1.2 2.1-.9.9.3 1.2 1.3.7 2.1L5 19.5h4" />
      <path d="M13 7h7M13 12h7M13 17h7" />
    </svg>
  )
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
