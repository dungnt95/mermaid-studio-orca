import {
  PALETTE_ROW_1,
  PALETTE_ROW_2,
  type PaletteColor,
  isHexColor,
  normalizeColor
} from './menuStyle'
import { ToolbarPopover } from './ToolbarPopover'

export interface StyleTab<T extends string> {
  id: T
  label: string
  /** Modifier of `.tbc-ico` that selects the local SVG in `menu-icons/`. */
  icon: string
}

export interface StyleTabsProps<T extends string> {
  tabs: readonly StyleTab<T>[]
  value: T
  /** `fill` tabs carry 24px icons, `stroke` tabs 16px icons (as in the design). */
  variant: 'fill' | 'stroke'
  /** Divider above the palette; omitted when the palette is hidden. */
  divider: boolean
  onChange: (tab: T) => void
}

/** Segmented tab row at the top of the Fill/Border popovers; the selected tab is an accent pill. */
export function StyleTabs<T extends string>({
  tabs,
  value,
  variant,
  divider,
  onChange
}: StyleTabsProps<T>): React.JSX.Element {
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>): void => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button'))
    const i = buttons.indexOf(document.activeElement as HTMLElement)
    if (i < 0) return
    e.preventDefault()
    e.stopPropagation() // arrows in the tab row never leak into the swatch grid navigation
    const next = (i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }
  return (
    <>
      <div
        className={`tbc-tabs is-${variant}`}
        role="group"
        aria-label="Style"
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`tbc-tab ${tab.id === value ? 'is-selected' : ''}`}
            aria-pressed={tab.id === value}
            onClick={() => onChange(tab.id)}
          >
            <span className="tbc-tab-icon" aria-hidden="true">
              <span className={`tbc-ico ${tab.icon}`} />
            </span>
            <span className="tbc-tab-label">{tab.label}</span>
          </button>
        ))}
      </div>
      {divider && <div className="tbc-divider" aria-hidden="true" />}
    </>
  )
}

export interface ColorGridProps {
  /** Currently applied colour (any CSS syntax); undefined = not set / no colour. */
  color: string | undefined
  /** `#rrggbb` chosen from a swatch or the custom picker. */
  onPick: (hex: string) => void
  colorLabel: string
  /** First slot of row 1: "Default" cell that removes the property. */
  reset: { label: string; color: string | undefined; selected: boolean; onReset: () => void }
}

function Swatch({
  entry,
  selected,
  colorLabel,
  tabbable,
  onPick
}: {
  entry: PaletteColor
  selected: boolean
  colorLabel: string
  tabbable: boolean
  onPick: (hex: string) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      aria-label={`${colorLabel} ${entry.name}`}
      title={`${entry.name} ${entry.hex}`}
      data-nav-item=""
      tabIndex={tabbable ? 0 : -1}
      className={`tbc-cell ${selected ? 'is-selected' : ''}`}
      onClick={() => onPick(entry.hex)}
    >
      <span className="tbc-swatch" style={{ backgroundColor: entry.hex }} />
    </button>
  )
}

/** 2 x 11 grid of round swatches: [empty slot + 10 colours] / [10 tints + special swatch]. */
export function ColorGrid({ color, onPick, colorLabel, reset }: ColorGridProps): React.JSX.Element {
  const current = normalizeColor(color)
  const entries = [...PALETTE_ROW_1, ...PALETTE_ROW_2]
  const selectedHex = entries.find((p) => p.hex === current)?.hex
  const isCustom = isHexColor(current) && selectedHex === undefined && !reset.selected
  const firstTabbable = selectedHex ?? PALETTE_ROW_1[0].hex
  const swatch = (entry: PaletteColor): React.JSX.Element => (
    <Swatch
      key={entry.hex}
      entry={entry}
      selected={entry.hex === selectedHex}
      colorLabel={colorLabel}
      tabbable={entry.hex === firstTabbable && !reset.selected}
      onPick={onPick}
    />
  )

  return (
    <div className="tbc-grid" role="group" aria-label={`${colorLabel} palette`}>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={reset.selected}
        aria-label={reset.label}
        title="Default"
        data-nav-item=""
        tabIndex={reset.selected ? 0 : -1}
        className={`tbc-cell ${reset.selected ? 'is-selected' : ''}`}
        onClick={reset.onReset}
      >
        <span className="tbc-swatch" style={{ backgroundColor: reset.color }} />
      </button>
      {PALETTE_ROW_1.map(swatch)}
      {PALETTE_ROW_2.map(swatch)}
      <label
        className={`tbc-cell tbc-custom ${isCustom ? 'is-selected' : ''}`}
        title="Custom color"
      >
        <span
          className="tbc-swatch tbc-swatch-custom"
          style={isCustom ? { backgroundColor: current, backgroundImage: 'none' } : undefined}
          aria-hidden="true"
        />
        {/* Real input covering the cell: a direct click opens the native picker. */}
        <input
          type="color"
          data-nav-item=""
          tabIndex={-1}
          className="tbc-color-input"
          aria-label={`Custom ${colorLabel.toLowerCase()}`}
          value={isHexColor(current) ? current : '#3dadff'}
          onChange={(e) => onPick(e.target.value)}
        />
      </label>
    </div>
  )
}

export interface SwatchMenuProps {
  label: string
  color: string | undefined
  /** Theme default text colour (`#rrggbb`) shown on the Default swatch. */
  defaultColor: string | undefined
  resetLabel: string
  /** True when the effective colour is the theme default (defaults to `color === undefined`). */
  isDefault?: boolean
  /** `null` = reset to the default colour (remove the declaration). */
  onSelect: (color: string | null) => void
  onClose: () => void
}

/** Text colour popover: the Fill/Border chrome and palette without tabs. */
export function SwatchMenu({
  label,
  color,
  defaultColor,
  resetLabel,
  isDefault,
  onSelect,
  onClose
}: SwatchMenuProps): React.JSX.Element {
  return (
    <ToolbarPopover label={label} className="tbc-popover" onClose={onClose}>
      <ColorGrid
        color={color}
        colorLabel={label}
        onPick={onSelect}
        reset={{
          label: defaultColor ? `${resetLabel} (${defaultColor})` : resetLabel,
          color: defaultColor,
          selected: isDefault ?? color === undefined,
          onReset: () => onSelect(null)
        }}
      />
    </ToolbarPopover>
  )
}
