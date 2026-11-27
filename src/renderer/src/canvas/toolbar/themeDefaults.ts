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
