import {
  ArrowLeftRight,
  CirclePlay,
  Copy,
  Group,
  Link2,
  MoveRight,
  Pencil,
  Shapes,
  Spline,
  SquareCode,
  StickyNote,
  Trash2,
  Ungroup
} from 'lucide-react'
import { useId } from 'react'
import type { StyleProps } from '../../../../core/ops'
import { CUSTOM_ICON_PROPS, LUCIDE_ICON_PROPS } from './iconProps'
import { alphaOf, isHexColor, parseFill, parseStroke } from './menuStyle'

export function EditLabelIcon(): React.JSX.Element {
  return <Pencil {...LUCIDE_ICON_PROPS} />
}

export function ShapesIcon(): React.JSX.Element {
  return <Shapes {...LUCIDE_ICON_PROPS} />
}

const ICON_OUTLINE = 'var(--border-strong)'

/** True for colours light enough to vanish on a light/white toolbar (hex only; others -> false). */
function isVeryLight(color: string | undefined): boolean {
  if (!isHexColor(color)) return false
  const n = Number.parseInt((color as string).slice(1), 16)
  const lin = (c: number): number => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const lum = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return lum > 0.8
}

export interface FillColorIconProps {
  /** The node's `fill` declaration (undefined = not declared). */
  fill?: string
  /** Theme default node fill, used when `fill` is undeclared. */
  defaultColor?: string
}

export function FillColorIcon({ fill, defaultColor }: FillColorIconProps): React.JSX.Element {
  const clipId = useId()
  const { mode, color } = parseFill(fill)
  const shown = color || defaultColor || 'var(--bg-surface)'
  const alpha = mode === 'transparent' ? alphaOf(fill ?? '') / 255 : 1
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" data-fill-mode={mode}>
      {mode === 'transparent' && (
        <>
          <clipPath id={clipId}>
            <circle cx="12" cy="12" r="9" />
          </clipPath>
          <g clipPath={`url(#${clipId})`} data-checker="">
            <rect x="3" y="3" width="18" height="18" fill="var(--bg-surface, #fff)" />
            <path
              d="M3 3h4.5v4.5H3zM12 3h4.5v4.5H12zM7.5 7.5H12V12H7.5zM16.5 7.5H21V12h-4.5zM3 12h4.5v4.5H3zM12 12h4.5v4.5H12zM7.5 16.5H12V21H7.5zM16.5 16.5H21V21h-4.5z"
              fill="var(--border-subtle, #d9d9d9)"
            />
          </g>
        </>
      )}
      <circle
        cx="12"
        cy="12"
        r="9"
        fill={mode === 'none' ? 'none' : shown}
        fillOpacity={mode === 'transparent' ? alpha : undefined}
        stroke={ICON_OUTLINE}
        strokeWidth="1.75"
      />
      {mode === 'none' && (
        <path
          d="M5.6 18.4 18.4 5.6"
          stroke={ICON_OUTLINE}
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      )}
    </svg>
  )
}

export interface BorderColorIconProps {
  style: StyleProps
  /** Theme default node stroke, used when `stroke` is undeclared. */
  defaultColor?: string
}

export function BorderColorIcon({ style, defaultColor }: BorderColorIconProps): React.JSX.Element {
  const { mode, color } = parseStroke(style)
  const shown = color || defaultColor || 'var(--tb-icon)'
  const dash = mode === 'dashed' ? '3.6 2.8' : undefined
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" data-stroke-mode={mode}>
      {mode === 'none' ? (
        <>
          <circle
            cx="12"
            cy="12"
            r="9"
            fill="none"
            stroke={ICON_OUTLINE}
            strokeWidth="1.5"
            strokeDasharray="2 2.4"
          />
          <path
            d="M5.6 18.4 18.4 5.6"
            stroke={ICON_OUTLINE}
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          {isVeryLight(shown) && (
            <circle
              cx="12"
              cy="12"
              r="9"
              fill="none"
              stroke={ICON_OUTLINE}
              strokeWidth="3.4"
              strokeDasharray={dash}
            />
          )}
          <circle
            cx="12"
            cy="12"
            r="9"
            fill="none"
            stroke={shown}
            strokeWidth="2"
            strokeDasharray={dash}
          />
        </>
      )}
    </svg>
  )
}

export function TextColorIcon({
  color,
  defaultColor
}: {
  color?: string
  defaultColor?: string
}): React.JSX.Element {
  const shown = color || defaultColor || 'var(--tb-icon)'
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="m6 16 6-12 6 12"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8 12h8"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {isVeryLight(shown) && (
        <path d="M4 20h16" stroke={ICON_OUTLINE} strokeWidth="4.2" strokeLinecap="round" />
      )}
      <path d="M4 20h16" stroke={shown} strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  )
}

export function LinkAddIcon(): React.JSX.Element {
  return <Link2 {...LUCIDE_ICON_PROPS} />
}

/** Two nodes joined by an arrow (connect to another node). */
export function ConnectIcon(): React.JSX.Element {
  return (
    <svg {...CUSTOM_ICON_PROPS}>
      <rect x="3" y="3" width="6" height="6" rx="1.5" />
      <rect x="15" y="15" width="6" height="6" rx="1.5" />
      <path d="M6 9v7a2 2 0 0 0 2 2h5.5" />
      <path d="m11 15.5 2.5 2.5-2.5 2.5" />
    </svg>
  )
}

export function SubgraphFrameIcon(): React.JSX.Element {
  return <Group {...LUCIDE_ICON_PROPS} />
}

export function UngroupIcon(): React.JSX.Element {
  return <Ungroup {...LUCIDE_ICON_PROPS} />
}

export function DuplicateIcon(): React.JSX.Element {
  return <Copy {...LUCIDE_ICON_PROPS} />
}

export function ResetSizeIcon(): React.JSX.Element {
  return (
    <svg {...CUSTOM_ICON_PROPS}>
      <rect x="3" y="5" width="18" height="14" rx="2" strokeDasharray="3 3" />
      <path d="M9 9.5 14.5 15" />
      <path d="M14.5 10.5V15H10" />
    </svg>
  )
}

export function ShowInCodeIcon(): React.JSX.Element {
  return <SquareCode {...LUCIDE_ICON_PROPS} />
}

export function TrashIcon(): React.JSX.Element {
  return <Trash2 {...LUCIDE_ICON_PROPS} />
}

export function ArrowTypeIcon(): React.JSX.Element {
  return <MoveRight {...LUCIDE_ICON_PROPS} />
}

export function SwapDirectionIcon(): React.JSX.Element {
  return <ArrowLeftRight {...LUCIDE_ICON_PROPS} />
}

export function NoteIcon(): React.JSX.Element {
  return <StickyNote {...LUCIDE_ICON_PROPS} />
}

export function LineStyleIcon(): React.JSX.Element {
  return (
    <svg {...CUSTOM_ICON_PROPS}>
      <path d="M4 6h16" />
      <path d="M4 12h3.5M10.25 12h3.5M16.5 12H20" />
      <path d="M4 18h16" strokeWidth="2.75" />
    </svg>
  )
}

export function EdgeColorIcon({ color }: { color?: string }): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="9"
        fill={color || 'var(--tb-icon)'}
        stroke={ICON_OUTLINE}
        strokeWidth="1.75"
      />
    </svg>
  )
}

export function PlayCircleIcon(): React.JSX.Element {
  return <CirclePlay {...LUCIDE_ICON_PROPS} />
}

export function CurveStyleIcon(): React.JSX.Element {
  return <Spline {...LUCIDE_ICON_PROPS} />
}
