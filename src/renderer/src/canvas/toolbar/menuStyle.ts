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
