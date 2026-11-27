import { useRef, useState } from 'react'

const SYSTEM_SWATCHES = [
  '#ffffff',
  '#e5e7eb',
  '#fee2e2',
  '#ff3b30',
  '#ff9500',
  '#fef3c7',
  '#34c759',
  '#dcfce7',
  '#30b0c7',
  '#dbeafe',
  '#007aff',
  '#af52de',
  '#ff2d55',
  '#111827'
] as const

export interface ColorPopoverProps {
  title: string
  color?: string
  colorAriaLabel: string
  hexAriaLabel: string
  clearAriaLabel: string
  onSelectColor: (color: string) => void
  onClear: () => void
  /** Optional stroke width control (1px–4px). */
  strokeWidth?: string
  strokeWidthAriaLabel?: string
  onSelectStrokeWidth?: (width: string) => void
  /** Optional dashed stroke toggle. */
  dashed?: boolean
  dashedAriaLabel?: string
  onToggleDashed?: (dashed: boolean) => void
}

export function ColorPopover({
  title,
  color,
  colorAriaLabel,
  hexAriaLabel,
  clearAriaLabel,
  onSelectColor,
  onClear,
  strokeWidth,
  strokeWidthAriaLabel,
  onSelectStrokeWidth,
  dashed,
  dashedAriaLabel,
  onToggleDashed
}: ColorPopoverProps): React.JSX.Element {
  const [hexDraft, setHexDraft] = useState(color ?? '')
  const [prevColor, setPrevColor] = useState(color)
  const nativeColorRef = useRef<HTMLInputElement>(null)

  if (color !== prevColor) {
    setPrevColor(color)
    setHexDraft(color ?? '')
  }

  return (
    <div className="canvas-popover-menu canvas-style-menu" role="menu" aria-label={title}>
      <div className="canvas-popover-title">{title}</div>
      <div className="canvas-style-swatches" role="group" aria-label={`${title} palette`}>
        {SYSTEM_SWATCHES.map((swatch) => (
          <button
            key={swatch}
            type="button"
            className={`canvas-style-swatch ${color?.toLowerCase() === swatch ? 'is-selected' : ''}`}
            aria-label={`${colorAriaLabel} ${swatch}`}
            title={swatch}
            style={{ backgroundColor: swatch }}
            onClick={() => {
              setHexDraft(swatch)
              onSelectColor(swatch)
            }}
          />
        ))}
      </div>

      <div className="canvas-style-row">
        <input
          type="text"
          className="canvas-hex-input"
          aria-label={hexAriaLabel}
          value={hexDraft}
          placeholder="#…"
          onChange={(e) => setHexDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hexDraft.trim()) {
              e.preventDefault()
              onSelectColor(hexDraft.trim())
            }
          }}
        />
        <button
          type="button"
          className="canvas-custom-color-btn"
          aria-label={`Custom ${title}`}
          onClick={() => nativeColorRef.current?.click()}
        >
          Custom…
        </button>
        <input
          ref={nativeColorRef}
          type="color"
          className="canvas-native-color-input"
          aria-label={`${title} color panel`}
          value={/^#[0-9a-fA-F]{6}$/.test(hexDraft) ? hexDraft : '#007aff'}
          onChange={(e) => {
            setHexDraft(e.target.value)
            onSelectColor(e.target.value)
          }}
        />
      </div>

      {onSelectStrokeWidth && (
        <div className="canvas-style-row">
          <span>Width</span>
          <div className="canvas-segmented" role="group" aria-label={strokeWidthAriaLabel}>
            {(['1px', '2px', '3px', '4px'] as const).map((w) => (
              <button
                key={w}
                type="button"
                className={`canvas-seg-btn ${(strokeWidth ?? '1px') === w ? 'is-selected' : ''}`}
                aria-label={`${strokeWidthAriaLabel ?? 'Width'} ${w}`}
                aria-pressed={(strokeWidth ?? '1px') === w}
                onClick={() => onSelectStrokeWidth(w)}
              >
                {w.replace('px', '')}
              </button>
            ))}
          </div>
        </div>
      )}

      {onToggleDashed && (
        <label className="canvas-style-row">
          <span>Dashed</span>
          <input
            type="checkbox"
            aria-label={dashedAriaLabel}
            checked={Boolean(dashed)}
            onChange={(e) => onToggleDashed(e.target.checked)}
          />
        </label>
      )}

      <div className="canvas-menu-sep" role="separator" />
      <button
        type="button"
        className="canvas-menu-item canvas-menu-clear"
        aria-label={clearAriaLabel}
        onClick={onClear}
      >
        Clear
      </button>
    </div>
  )
}
