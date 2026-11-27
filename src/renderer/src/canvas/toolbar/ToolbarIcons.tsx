import { useId } from 'react'
import type { StyleProps } from '../../../../core/ops'
import { alphaOf, isHexColor, parseFill, parseStroke } from './menuStyle'

export function EditLabelIcon(): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M5.5 1C5.806 1 6.07 1.216 6.13 1.517C6.306 2.394 6.649 3.145 7.176 3.713C7.698 4.274 8.433 4.694 9.463 4.866C9.773 4.918 10 5.186 10 5.5C10 5.814 9.773 6.082 9.463 6.134C8.433 6.306 7.698 6.726 7.176 7.287C6.649 7.855 6.306 8.606 6.13 9.483C6.07 9.784 5.806 10 5.5 10C5.194 10 4.93 9.784 4.87 9.483C4.694 8.606 4.351 7.855 3.824 7.287C3.302 6.726 2.567 6.306 1.537 6.134C1.227 6.082 1 5.814 1 5.5C1 5.186 1.227 4.918 1.537 4.866C2.567 4.694 3.302 4.274 3.824 3.713C4.351 3.145 4.694 2.394 4.87 1.517C4.93 1.216 5.194 1 5.5 1Z" />
      <path d="M6 20H7.425L17.2 10.225L15.775 8.8L6 18.575V20ZM5 22C4.717 22 4.479 21.904 4.287 21.712C4.096 21.521 4 21.283 4 21V18.575C4 18.308 4.05 18.054 4.15 17.813C4.25 17.571 4.392 17.358 4.575 17.175L17.2 4.575C17.4 4.392 17.621 4.25 17.863 4.15C18.104 4.05 18.358 4 18.625 4C18.892 4 19.15 4.05 19.4 4.15C19.65 4.25 19.867 4.4 20.05 4.6L21.425 6C21.625 6.183 21.771 6.4 21.863 6.65C21.954 6.9 22 7.15 22 7.4C22 7.667 21.954 7.921 21.863 8.162C21.771 8.404 21.625 8.625 21.425 8.825L8.825 21.425C8.642 21.608 8.429 21.75 8.188 21.85C7.946 21.95 7.692 22 7.425 22H5ZM16.475 9.525L15.775 8.8L17.2 10.225L16.475 9.525Z" />
    </svg>
  )
}

export function ShapesIcon(): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7.425 9.475L11.15 3.4q.15-.25.375-.363T12 2.925t.475.113t.375.362l3.725 6.075q.15.25.15.525t-.125.5t-.35.363t-.525.137h-7.45q-.3 0-.525-.137T7.4 10.5t-.125-.5t.15-.525M17.5 22q-1.875 0-3.187-1.312T13 17.5t1.313-3.187T17.5 13t3.188 1.313T22 17.5t-1.312 3.188T17.5 22M3 20.5v-6q0-.425.288-.712T4 13.5h6q.425 0 .713.288T11 14.5v6q0 .425-.288.713T10 21.5H4q-.425 0-.712-.288T3 20.5m14.5-.5q1.05 0 1.775-.725T20 17.5t-.725-1.775T17.5 15t-1.775.725T15 17.5t.725 1.775T17.5 20M5 19.5h4v-4H5zM10.05 9h3.9L12 5.85zm7.45 8.5" />
    </svg>
  )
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
            <circle cx="12" cy="12" r="10" />
          </clipPath>
          <g clipPath={`url(#${clipId})`} data-checker="">
            <rect x="2" y="2" width="20" height="20" fill="var(--bg-surface, #fff)" />
            <path
              d="M2 2h5v5H2zM12 2h5v5h-5zM7 7h5v5H7zM17 7h5v5h-5zM2 12h5v5H2zM12 12h5v5h-5zM7 17h5v5H7zM17 17h5v5h-5z"
              fill="var(--border-subtle, #d9d9d9)"
            />
          </g>
        </>
      )}
      <circle
        cx="12"
        cy="12"
        r="10"
        fill={mode === 'none' ? 'none' : shown}
        fillOpacity={mode === 'transparent' ? alpha : undefined}
        stroke={ICON_OUTLINE}
        strokeWidth="1.5"
      />
      {mode === 'none' && (
        <path d="M5 19L19 5" stroke={ICON_OUTLINE} strokeWidth="1.8" strokeLinecap="round" />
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
            r="9.5"
            fill="none"
            stroke={ICON_OUTLINE}
            strokeWidth="1.2"
            strokeDasharray="2 2.4"
          />
          <path d="M5 19L19 5" stroke={ICON_OUTLINE} strokeWidth="1.8" strokeLinecap="round" />
        </>
      ) : (
        <>
          {isVeryLight(shown) && (
            <circle
              cx="12"
              cy="12"
              r="9.5"
              fill="none"
              stroke={ICON_OUTLINE}
              strokeWidth="3.4"
              strokeDasharray={dash}
            />
          )}
          <circle
            cx="12"
            cy="12"
            r="9.5"
            fill="none"
            stroke={shown}
            strokeWidth="2.2"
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
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M7.125 17C6.742 17 6.437 16.837 6.212 16.512C5.987 16.188 5.942 15.842 6.075 15.475L10.475 3.75C10.558 3.517 10.7 3.333 10.9 3.2C11.1 3.067 11.317 3 11.55 3H12.45C12.7 3 12.921 3.067 13.112 3.2C13.304 3.333 13.442 3.517 13.525 3.75L17.95 15.5C18.083 15.867 18.037 16.208 17.812 16.525C17.587 16.842 17.283 17 16.9 17C16.667 17 16.45 16.933 16.25 16.8C16.05 16.667 15.908 16.483 15.825 16.25L14.85 13.4H9.2L8.175 16.275C8.092 16.508 7.954 16.688 7.762 16.813C7.571 16.938 7.358 17 7.125 17ZM9.9 11.4H14.1L12.05 5.6H11.95L9.9 11.4Z"
      />
      <path
        fill={shown}
        stroke={isVeryLight(shown) ? ICON_OUTLINE : undefined}
        strokeWidth={isVeryLight(shown) ? 1 : undefined}
        d="M2.587 23.413C2.979 23.804 3.45 24 4 24H20C20.55 24 21.021 23.804 21.413 23.413C21.804 23.021 22 22.55 22 22C22 21.45 21.804 20.979 21.413 20.587C21.021 20.196 20.55 20 20 20H4C3.45 20 2.979 20.196 2.587 20.587C2.196 20.979 2 21.45 2 22C2 22.55 2.196 23.021 2.587 23.413Z"
      />
    </svg>
  )
}

export function LinkAddIcon(): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17 17h-2.025q-.425 0-.7-.288T14 16t.288-.712T15 15h2v-2q0-.425.288-.712T18 12t.713.288T19 13v2h2q.425 0 .713.288T22 16t-.288.713T21 17h-2v2q0 .425-.288.713T18 20t-.712-.288T17 19zm-7 0H7q-2.075 0-3.537-1.463T2 12t1.463-3.537T7 7h3q.425 0 .713.288T11 8t-.288.713T10 9H7q-1.25 0-2.125.875T4 12t.875 2.125T7 15h3q.425 0 .713.288T11 16t-.288.713T10 17m-1-4q-.425 0-.712-.288T8 12t.288-.712T9 11h6q.425 0 .713.288T16 12t-.288.713T15 13zm13-1h-2q0-1.25-.875-2.125T17 9h-3.025q-.425 0-.7-.288T13 8t.288-.712T14 7h3q2.075 0 3.538 1.463T22 12" />
    </svg>
  )
}

/** Two nodes joined by an arrow (connect to another node). */
export function ConnectIcon(): React.JSX.Element {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="14.5" y="13.5" width="7" height="7" rx="1.8" />
      <path d="M6 10.5V15a2 2 0 0 0 2 2h4.5" />
      <path d="m10.5 14.5 2.5 2.5-2.5 2.5" />
    </svg>
  )
}

export function SubgraphFrameIcon(): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M4 20q-.825 0-1.412-.587T2 18V6q0-.825.588-1.412T4 4h16q.825 0 1.413.588T22 6v12q0 .825-.587 1.413T20 20zm0-2h16V6H4zm5-3h6q.425 0 .713-.288T16 14v-4q0-.425-.288-.712T15 9H9q-.425 0-.712.288T8 10v4q0 .425.288.713T9 15m-5 3V6z" />
    </svg>
  )
}

export function DuplicateIcon(): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M9 18q-.825 0-1.412-.587T7 16V4q0-.825.588-1.412T9 2h9q.825 0 1.413.588T20 4v12q0 .825-.587 1.413T18 18zm0-2h9V4H9zm-4 6q-.825 0-1.412-.587T3 20V7q0-.425.288-.712T4 6t.713.288T5 7v13h10q.425 0 .713.288T16 21t-.288.713T15 22zm4-6V4z" />
    </svg>
  )
}

export function ResetSizeIcon(): React.JSX.Element {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="6" width="16" height="12" rx="2" strokeDasharray="3 3" />
      <path d="M9 9l6 6M15 10v5h-5" />
    </svg>
  )
}

export function ShowInCodeIcon(): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3 21c-.55 0-1.02-.196-1.413-.587A1.926 1.926 0 0 1 1 19V5c0-.55.196-1.02.587-1.413A1.926 1.926 0 0 1 3 3h18c.55 0 1.02.196 1.413.587.39.393.587.863.587 1.413v14c0 .55-.196 1.02-.587 1.413A1.926 1.926 0 0 1 21 21H3Zm0-2h18V7H3v12Zm13.675-6-1.9-1.9a.916.916 0 0 1-.287-.7c.008-.267.112-.5.312-.7.2-.183.433-.28.7-.287.267-.009.5.087.7.287l2.6 2.6c.2.2.3.433.3.7 0 .267-.1.5-.3.7l-2.6 2.6a.977.977 0 0 1-.688.287.93.93 0 0 1-.712-.287.948.948 0 0 1-.275-.7.95.95 0 0 1 .275-.7l1.875-1.9ZM6 14a.967.967 0 0 1-.713-.287A.968.968 0 0 1 5 13c0-.283.096-.52.287-.713A.967.967 0 0 1 6 12h2c.283 0 .52.096.713.287.191.192.287.43.287.713s-.096.52-.287.713A.967.967 0 0 1 8 14H6Z" />
      <path d="M11 14a.968.968 0 0 1-.713-.287A.968.968 0 0 1 10 13c0-.283.096-.52.287-.713A.968.968 0 0 1 11 12h2c.283 0 .52.096.713.287.191.192.287.43.287.713s-.096.52-.287.713A.968.968 0 0 1 13 14h-2Z" />
    </svg>
  )
}

export function TrashFilledIcon(): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 21q-.825 0-1.412-.587T5 19V6q-.425 0-.712-.288T4 5t.288-.712T5 4h4q0-.425.288-.712T10 3h4q.425 0 .713.288T15 4h4q.425 0 .713.288T20 5t-.288.713T19 6v13q0 .825-.587 1.413T17 21zM17 6H7v13h10zm-6.287 10.713Q11 16.425 11 16V9q0-.425-.288-.712T10 8t-.712.288T9 9v7q0 .425.288.713T10 17t.713-.288m4 0Q15 16.426 15 16V9q0-.425-.288-.712T14 8t-.712.288T13 9v7q0 .425.288.713T14 17t.713-.288M7 6v13z" />
    </svg>
  )
}

export function ArrowTypeIcon(): React.JSX.Element {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
    </svg>
  )
}

export function LineStyleIcon(): React.JSX.Element {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3.75 9h16.5m-16.5 6.75h16.5" />
    </svg>
  )
}

export function EdgeColorIcon({ color }: { color?: string }): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="10"
        fill={color || 'var(--tb-icon)'}
        stroke="var(--border-strong)"
        strokeWidth="1.5"
      />
    </svg>
  )
}

export function PlayCircleIcon(): React.JSX.Element {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0" />
      <path d="M15.91 11.672a.375.375 0 0 1 0 .656l-5.603 3.113a.375.375 0 0 1-.557-.328V8.887c0-.286.307-.466.557-.327z" />
    </svg>
  )
}

export function CurveStyleIcon(): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M19 22q-1.25 0-2.125-.875T16 19q0-.35.075-.675t.225-.625l-10-10q-.3.15-.625.225T5 8q-1.25 0-2.125-.875T2 5t.875-2.125T5 2t2.125.875T8 5q0 .35-.075.675T7.7 6.3l10 10q.3-.15.625-.225T19 16q1.25 0 2.125.875T22 19t-.875 2.125T19 22" />
    </svg>
  )
}

export function TrashOutlineIcon(): React.JSX.Element {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21q.512.078 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48 48 0 0 0-3.478-.397m-12 .562q.51-.088 1.022-.165m0 0a48 48 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a52 52 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a49 49 0 0 0-7.5 0" />
    </svg>
  )
}
