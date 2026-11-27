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

/**
 * Resolves the theme's default node fill / stroke / text colour by computing the style of a
 * throw-away unstyled `.node` inside the rendered SVG (so frontmatter themes and auto light/dark
 * are honoured exactly as Mermaid's scoped CSS applies them).
 */
export function readNodeThemeDefaults(svgRoot: SVGSVGElement | null): NodeThemeDefaults | null {
  const host = svgRoot?.querySelector('g')
  if (!svgRoot || !host) return null
  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  probe.setAttribute('class', 'node default')
  probe.setAttribute('visibility', 'hidden')
  probe.innerHTML =
    '<rect class="basic label-container"></rect><g class="label"><foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><span class="nodeLabel"></span></div></foreignObject></g>'
  host.appendChild(probe)
  try {
    const shape = getComputedStyle(probe.querySelector('rect') as Element)
    const label = probe.querySelector('.nodeLabel')
    return {
      fill: cssColorToHex(shape.fill),
      stroke: cssColorToHex(shape.stroke),
      color: label ? cssColorToHex(getComputedStyle(label).color) : undefined
    }
  } finally {
    probe.remove()
  }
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
  const shape = shapeOf(nodeEl)
  if (!shape) return null
  const cs = getComputedStyle(shape)
  const fillRaw = cs.fill.trim().toLowerCase()
  let fill: string
  const fillParsed = parseRgba(fillRaw)
  if (!fillParsed || fillRaw === 'none') {
    fill = 'none'
  } else {
    const opacity = Number.parseFloat(cs.fillOpacity || '1')
    const alpha = Math.min(1, Math.max(0, fillParsed.alpha * (Number.isNaN(opacity) ? 1 : opacity)))
    if (alpha === 0) fill = 'none'
    else if (alpha < 1)
      fill = `${fillParsed.hex}${Math.round(alpha * 255)
        .toString(16)
        .padStart(2, '0')}`
    else fill = fillParsed.hex
  }
  const strokeParsed = parseRgba(cs.stroke)
  const stroke = strokeParsed && strokeParsed.alpha > 0 ? strokeParsed.hex : 'none'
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
    'stroke-width': cs.strokeWidth,
    'stroke-dasharray': cs.strokeDasharray,
    color
  }
}
