import type { EdgeKind } from '../../../core/ops/types'
import type { QuickAddSide } from './quickAdd'

const arrowPaths: Record<QuickAddSide, string> = {
  top: 'M6 9.5V2.5M3 5.5L6 2.5L9 5.5',
  right: 'M2.5 6H9.5M6.5 3L9.5 6L6.5 9',
  bottom: 'M6 2.5V9.5M3 6.5L6 9.5L9 6.5',
  left: 'M9.5 6H2.5M5.5 3L2.5 6L5.5 9'
}

export function QuickAddArrow({ side }: { side: QuickAddSide }): React.JSX.Element {
  return (
    <svg
      className="canvas-quick-add-arrow"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={arrowPaths[side]} />
    </svg>
  )
}

export function EdgeKindIcon({ kind }: { kind: EdgeKind }): React.JSX.Element {
  const isDotted = kind === 'dotted' || kind === 'dotted-arrow'
  const isThick = kind === 'thick' || kind === 'thick-arrow'
  const isInvisible = kind === 'invisible'
  const dash = isDotted ? '2.4 2' : isInvisible ? '1.5 2.5' : undefined
  const strokeWidth = isThick ? 2.2 : 1.4

  return (
    <svg
      width="24"
      height="14"
      viewBox="0 0 24 14"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line
        x1="2"
        y1="7"
        x2={kind === 'circle' ? '17' : '20'}
        y2="7"
        strokeDasharray={dash}
        opacity={isInvisible ? 0.45 : 1}
      />
      {(kind === 'arrow' ||
        kind === 'dotted-arrow' ||
        kind === 'thick-arrow' ||
        kind === 'bidirectional') && (
        <polyline points="16.5,3.5 21,7 16.5,10.5" strokeWidth={1.5} />
      )}
      {kind === 'bidirectional' && <polyline points="6.5,3.5 2,7 6.5,10.5" strokeWidth={1.5} />}
      {kind === 'circle' && (
        <circle cx="19.5" cy="7" r="2.2" fill="var(--bg-surface)" strokeWidth={1.4} />
      )}
      {kind === 'cross' && (
        <>
          <line x1="17.5" y1="4.5" x2="21.5" y2="9.5" strokeWidth={1.5} />
          <line x1="21.5" y1="4.5" x2="17.5" y2="9.5" strokeWidth={1.5} />
        </>
      )}
    </svg>
  )
}
