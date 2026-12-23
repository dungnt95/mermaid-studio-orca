import type { ExtensionPlugin } from 'mermaid'

/** Default (unstyled) node colours of the current diagram theme, as `#rrggbb`. */
export interface NodeThemeDefaults {
  fill: string | undefined
  stroke: string | undefined
  color: string | undefined
}

/** `rgb()/rgba()` computed colour -> `#rrggbb`; undefined for transparent / unparsable values. */
export function cssColorToHex(value: string): string | undefined {
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(value.trim())
  if (!m) return undefined
  if (m[4] !== undefined && Number.parseFloat(m[4]) === 0) return undefined
  return `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
}

const defaultsBySvg = new WeakMap<SVGSVGElement, NodeThemeDefaults>()

/** Capture the resolved v13 palette before individual class/style overrides are painted. */
export const nodePalette: ExtensionPlugin = {
  id: 'studio-node-palette',
  postParse(ast, { diagram, theme, state }) {
    if (diagram === 'flowchart') {
      state.palette = {
        fill: theme.value('mainBkg'),
        stroke: theme.value('nodeBorder'),
        color: theme.value('nodeTextColor')
      } satisfies NodeThemeDefaults
    }
    return ast
  },
  afterMount(host, _result, state) {
    const svg = host.querySelector('svg')
    if (svg && state.palette) defaultsBySvg.set(svg, state.palette as NodeThemeDefaults)
  }
}

export function readNodeThemeDefaults(svgRoot: SVGSVGElement | null): NodeThemeDefaults | null {
  return svgRoot ? (defaultsBySvg.get(svgRoot) ?? null) : null
}

const SHAPE_SELECTOR = 'rect, path, polygon, circle, ellipse'

function parseRgba(value: string): { hex: string; alpha: number } | undefined {
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(value.trim())
  if (!m) return undefined
  let alpha = 1
  if (m[4] !== undefined) {
    alpha = m[4].endsWith('%') ? Number.parseFloat(m[4]) / 100 : Number.parseFloat(m[4])
  }
  const hex = `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
  return { hex, alpha }
}

/** Effective (rendered) node style, expressed as the same declarations `parseStyleProps` yields. */
export interface EffectiveNodeStyle {
  /** `#rrggbb`, `#rrggbbaa` when translucent, or `none`. */
  fill: string | undefined
  stroke: string | undefined
  'stroke-width': string | undefined
  'stroke-dasharray': string | undefined
  color: string | undefined
}

function hexWithAlpha(hex: string, alpha: number): string {
  return alpha < 1
    ? `${hex}${Math.round(alpha * 255)
        .toString(16)
        .padStart(2, '0')}`
    : hex
}

/** Mermaid's `handDrawn` look renders nodes through rough.js instead of a CSS-styled rect. */
function isRoughNode(nodeEl: Element): boolean {
  if (nodeEl.classList.contains('rough-node') || nodeEl.getAttribute('data-look') === 'handDrawn') {
    return true
  }
  // v13's sketch plugin emits a nested group of paths without a rough-node class.
  const paths = nodeEl.querySelectorAll('g > path')
  return (
    paths.length >= 2 &&
    paths[0].getAttribute('fill') === 'none' &&
    paths[0].getAttribute('stroke-width') === '1.5' &&
    paths[0].hasAttribute('stroke')
  )
}

/**
 * rough.js emits the fill as hachure *strokes* (`fill="none"`, `stroke` = the fill colour, width
 * 1.5) followed by the border path (`stroke` = border colour, dash on this path only). A node
 * without a border has just the fill path; `fillStyle: solid` paints the first path's `fill`.
 */
function readRoughShape(
  nodeEl: Element
): { fill: string; stroke: string; strokeWidth: string; dash: string } | null {
  if (!isRoughNode(nodeEl)) return null
  const paths = Array.from(nodeEl.querySelectorAll('path')).filter(
    (el) => el.closest('.label, foreignObject, .nodeLabel, marker') === null
  )
  if (paths.length === 0) return null
  const first = getComputedStyle(paths[0])
  let fill = 'none'
  const solid = parseRgba(first.fill)
  if (first.fill.trim().toLowerCase() !== 'none' && solid && solid.alpha > 0) {
    fill = hexWithAlpha(solid.hex, solid.alpha)
  } else {
    const hachure = parseRgba(first.stroke)
    if (hachure && hachure.alpha > 0) fill = hexWithAlpha(hachure.hex, hachure.alpha)
  }
  if (paths.length < 2) {
    return { fill, stroke: 'none', strokeWidth: '0', dash: 'none' }
  }
  const border = getComputedStyle(paths[paths.length - 1])
  const strokeParsed = parseRgba(border.stroke)
  const dash = border.strokeDasharray
  return {
    fill,
    stroke: strokeParsed && strokeParsed.alpha > 0 ? strokeParsed.hex : 'none',
    strokeWidth: border.strokeWidth,
    // rough.js always writes `stroke-dasharray="0 0"` for solid borders.
    dash: /^[\s0,.px]*$/.test(dash) ? 'none' : dash
  }
}

function shapeOf(nodeEl: Element): Element | null {
  const inLabel = (el: Element): boolean => el.closest('.label, foreignObject, .nodeLabel') !== null
  const all = Array.from(nodeEl.querySelectorAll(SHAPE_SELECTOR)).filter((el) => !inLabel(el))
  return all.find((el) => el.classList.contains('label-container')) ?? all[0] ?? null
}

/**
 * Reads the style Mermaid actually rendered for a node (after classDef / `style` / themeVariables):
 * computed fill, fill-opacity, stroke, stroke-width, stroke-dasharray of the node's shape element
 * and the colour of its label.
 */
export function readEffectiveNodeStyle(
  nodeEl: Element | null | undefined
): EffectiveNodeStyle | null {
  if (!nodeEl) return null
  const rough = readRoughShape(nodeEl)
  const shape = rough ? null : shapeOf(nodeEl)
  if (!rough && !shape) return null
  let fill: string
  let stroke: string
  let strokeWidth: string
  let dash: string
  if (rough) {
    ;({ fill, stroke, strokeWidth, dash } = rough)
  } else {
    const cs = getComputedStyle(shape as Element)
    const fillRaw = cs.fill.trim().toLowerCase()
    const fillParsed = parseRgba(fillRaw)
    if (!fillParsed || fillRaw === 'none') {
      fill = 'none'
    } else {
      const opacity = Number.parseFloat(cs.fillOpacity || '1')
      const alpha = Math.min(
        1,
        Math.max(0, fillParsed.alpha * (Number.isNaN(opacity) ? 1 : opacity))
      )
      fill = alpha === 0 ? 'none' : hexWithAlpha(fillParsed.hex, alpha)
    }
    const strokeParsed = parseRgba(cs.stroke)
    stroke = strokeParsed && strokeParsed.alpha > 0 ? strokeParsed.hex : 'none'
    strokeWidth = cs.strokeWidth
    dash = cs.strokeDasharray
  }
  const label = nodeEl.querySelector('.nodeLabel, .label')
  let color: string | undefined
  if (label) color = cssColorToHex(getComputedStyle(label).color)
  if (!color) {
    const text = nodeEl.querySelector('text, tspan')
    if (text) color = cssColorToHex(getComputedStyle(text).fill)
  }
  return {
    fill,
    stroke,
    'stroke-width': strokeWidth,
    'stroke-dasharray': dash,
    color
  }
}
