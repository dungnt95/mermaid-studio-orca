import type { NodeStyleProps, StyleProps } from '../../../../core/ops'

/** Palette of the Figma Fill/Stroke popovers (node 7:1681): 2 rows x 10 swatches + one special. */
export interface PaletteColor {
  name: string
  hex: string
}

export const PALETTE_ROW_1: readonly PaletteColor[] = [
  { name: 'Grey', hex: '#757575' },
  { name: 'Red', hex: '#f24822' },
  { name: 'Orange', hex: '#ff9e42' },
  { name: 'Yellow', hex: '#ffc943' },
  { name: 'Green', hex: '#66d575' },
  { name: 'Teal', hex: '#5ad8cc' },
  { name: 'Blue', hex: '#3dadff' },
  { name: 'Purple', hex: '#874fff' },
  { name: 'Pink', hex: '#f849c1' },
  { name: 'White', hex: '#ffffff' }
]

export const PALETTE_ROW_2: readonly PaletteColor[] = [
  { name: 'Silver', hex: '#b3b3b3' },
  { name: 'Light grey', hex: '#d9d9d9' },
  { name: 'Light red', hex: '#ffc7c2' },
  { name: 'Light orange', hex: '#ffe0c2' },
  { name: 'Light yellow', hex: '#ffecbd' },
  { name: 'Light green', hex: '#cdf4d3' },
  { name: 'Light teal', hex: '#c6faf6' },
  { name: 'Light blue', hex: '#c2e5ff' },
  { name: 'Light purple', hex: '#dcccff' },
  { name: 'Light pink', hex: '#ffc2ec' }
]

/** Alpha (20%) written by the Fill "Transparent" tab: `fill:#RRGGBB33`. */
export const TRANSPARENT_ALPHA = '33'
/** Colour used when a tab is chosen before any colour exists on the node. */
export const FALLBACK_COLOR = '#3dadff'
/** Dash pattern written by the Border "Dashed" tab. */
export const DASH_PATTERN = '5 5'
const DEFAULT_STROKE_WIDTH = '2px'

/** Lower-case `#rrggbb` (alpha dropped) for 3/4/6/8-digit hex; other values lower-cased as-is. */
export function normalizeColor(value: string | undefined): string {
  const v = (value ?? '').trim().toLowerCase()
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])?$/.exec(v)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
  const long = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(v)
  return long ? `#${long[1]}` : v
}

export function isHexColor(value: string | undefined): boolean {
  return /^#[0-9a-f]{6}$/.test(value ?? '')
}

export function alphaOf(value: string): number {
  const v = value.trim().toLowerCase()
  const long = /^#[0-9a-f]{6}([0-9a-f]{2})$/.exec(v)
  if (long) return Number.parseInt(long[1], 16)
  const short = /^#[0-9a-f]{3}([0-9a-f])$/.exec(v)
  return short ? Number.parseInt(short[1] + short[1], 16) : 255
}

export type FillMode = 'fill' | 'transparent' | 'none'

export interface ParsedFill {
  mode: FillMode
  /** Normalised `#rrggbb`, or other colour syntax lower-cased; undefined when no colour. */
  color: string | undefined
}

/** Tab + selected colour that the Fill menu shows for a node's current `fill`. */
export function parseFill(fill: string | undefined): ParsedFill {
  const v = (fill ?? '').trim().toLowerCase()
  if (v === '') return { mode: 'fill', color: undefined }
  if (v === 'none' || v === 'transparent') return { mode: 'none', color: undefined }
  const color = normalizeColor(v)
  return { mode: alphaOf(v) < 255 ? 'transparent' : 'fill', color }
}

/** Style declarations for a Fill tab / swatch. `color` must be a `#rrggbb` value. */
export function fillProps(mode: FillMode, color: string | undefined): NodeStyleProps {
  const base = isHexColor(color) ? (color as string) : FALLBACK_COLOR
  if (mode === 'none') return { fill: 'none' }
  return { fill: mode === 'transparent' ? `${base}${TRANSPARENT_ALPHA}` : base }
}

export type StrokeMode = 'solid' | 'dashed' | 'none'

export interface ParsedStroke {
  mode: StrokeMode
  color: string | undefined
}

/** Tab + selected colour that the Border menu shows for a node's current stroke styles. */
export function parseStroke(style: StyleProps): ParsedStroke {
  const stroke = (style.stroke ?? '').trim().toLowerCase()
  const width = Number.parseFloat(style['stroke-width'] ?? '')
  if (stroke === 'none' || stroke === 'transparent' || width === 0) {
    return { mode: 'none', color: undefined }
  }
  const color = stroke === '' ? undefined : normalizeColor(stroke)
  const dash = (style['stroke-dasharray'] ?? '').trim()
  const dashed = dash !== '' && dash !== '0' && dash.toLowerCase() !== 'none'
  return { mode: dashed ? 'dashed' : 'solid', color }
}

/** Style declarations for a Border tab / swatch. Width is kept unless it was 0 (then default). */
export function strokeProps(
  mode: StrokeMode,
  color: string | undefined,
  style: StyleProps
): NodeStyleProps {
  if (mode === 'none') return { stroke: 'none', 'stroke-dasharray': null }
  const props: NodeStyleProps = {
    stroke: isHexColor(color) ? (color as string) : FALLBACK_COLOR,
    'stroke-dasharray': mode === 'dashed' ? DASH_PATTERN : null
  }
  if (Number.parseFloat(style['stroke-width'] ?? '') === 0) {
    props['stroke-width'] = DEFAULT_STROKE_WIDTH
  }
  return props
}

function hexToHsl(hex: string): [number, number, number] {
  const r = Number.parseInt(hex.slice(1, 3), 16) / 255
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1))
  let h: number
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return [(h * 60 + 360) % 360, s, l]
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x]
  return `#${[r, g, b]
    .map((v) =>
      Math.round((v + m) * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`
}

/** Border colour that goes with a fill: lightness -25 points (>= 10%); very dark fills are lightened. */
export function deriveStroke(color: string): string {
  const hex = normalizeColor(color)
  if (!isHexColor(hex)) return hex
  const [h, s, l] = hexToHsl(hex)
  return hslToHex(h, s, l < 0.2 ? Math.min(l + 0.25, 0.9) : Math.max(l - 0.25, 0.1))
}

export interface FillStrokeContext {
  /** The node's own `style` declarations. */
  declared: StyleProps
  /** Rendered (effective) style, null when not measurable. */
  effective: StyleProps | null
  /** Theme default node colours. */
  defaultFill: string | undefined
  defaultStroke: string | undefined
}

/**
 * When a fill change is written, also derive the border from it unless the node has a border of
 * its own (own `stroke` or classDef stroke). A border that equals the one derived from the current
 * fill counts as auto-derived, so it follows the fill (or is removed with it on reset).
 */
export function withDerivedStroke(props: NodeStyleProps, ctx: FillStrokeContext): NodeStyleProps {
  if (!('fill' in props) || 'stroke' in props) return props
  if (props.fill === 'none') return props
  const { declared, effective, defaultFill, defaultStroke } = ctx
  const currentFill = effective?.fill ?? declared.fill ?? defaultFill
  const currentStroke = effective?.stroke ?? declared.stroke
  const fillColor = parseFill(currentFill).color
  const autoDerived =
    declared.stroke !== undefined &&
    fillColor !== undefined &&
    normalizeColor(currentStroke) === deriveStroke(fillColor)
  const unset =
    declared.stroke === undefined &&
    (effective === null ||
      defaultStroke === undefined ||
      normalizeColor(effective.stroke) === normalizeColor(defaultStroke))
  if (!autoDerived && !unset) return props
  if (props.fill === null) return autoDerived ? { ...props, stroke: null } : props
  const color = parseFill(props.fill).color
  return isHexColor(color) ? { ...props, stroke: deriveStroke(color as string) } : props
}
