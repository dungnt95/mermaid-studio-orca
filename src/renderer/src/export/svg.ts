const SVG_NS = 'http://www.w3.org/2000/svg'
const XLINK_NS = 'http://www.w3.org/1999/xlink'
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/'

export interface SvgDimensions {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Extracts logical dimensions from an SVG element's `viewBox`, falling back to
 * non-percentage `width`/`height` attributes and finally `getBoundingClientRect()`.
 */
export function getSvgDimensions(svgEl: SVGSVGElement): SvgDimensions {
  const vbAttr = svgEl.getAttribute('viewBox')
  if (vbAttr) {
    const parts = vbAttr
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    if (
      parts.length === 4 &&
      parts.every((n) => Number.isFinite(n)) &&
      parts[2] > 0 &&
      parts[3] > 0
    ) {
      return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] }
    }
  }

  const attrWidth = parsePositiveLength(svgEl.getAttribute('width'))
  const attrHeight = parsePositiveLength(svgEl.getAttribute('height'))
  if (attrWidth !== null && attrHeight !== null) {
    return { x: 0, y: 0, width: attrWidth, height: attrHeight }
  }

  const rect = svgEl.getBoundingClientRect()
  return {
    x: 0,
    y: 0,
    width: Math.max(1, Math.ceil(rect.width)),
    height: Math.max(1, Math.ceil(rect.height))
  }
}

function parsePositiveLength(raw: string | null): number | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.endsWith('%')) return null
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(?:px)?$/i.exec(trimmed)
  if (!match) return null
  const value = Number(match[1])
  return Number.isFinite(value) && value > 0 ? value : null
}

/**
 * Clones a mounted Mermaid SVG element, sets explicit `width`/`height` from `viewBox`,
 * removes responsive `max-width` / percentage sizing while keeping inline `<style>` and
 * element `style` attributes intact, and serializes as strict XML/XHTML via `XMLSerializer`
 * (fixing unclosed HTML5 `<br>` tags inside `<foreignObject>`).
 */
export function normalizeSvg(svgEl: SVGSVGElement): string {
  const dims = getSvgDimensions(svgEl)
  const clone = svgEl.cloneNode(true) as SVGSVGElement
  clone.querySelector('.data-overlay-selected')?.classList.remove('data-overlay-selected')

  for (const el of [clone, ...Array.from(clone.querySelectorAll('*'))]) {
    const xmlnsAttr = el.getAttributeNode('xmlns')
    if (xmlnsAttr && xmlnsAttr.namespaceURI === null) {
      const val = xmlnsAttr.value
      el.removeAttributeNode(xmlnsAttr)
      if (val) {
        el.setAttributeNS(XMLNS_NS, 'xmlns', val)
      }
    }
  }
  clone.setAttributeNS(XMLNS_NS, 'xmlns', SVG_NS)
  clone.setAttributeNS(XMLNS_NS, 'xmlns:xlink', XLINK_NS)
  if (!clone.getAttribute('viewBox')) {
    clone.setAttribute('viewBox', `${dims.x} ${dims.y} ${dims.width} ${dims.height}`)
  }
  clone.setAttribute('width', String(dims.width))
  clone.setAttribute('height', String(dims.height))

  clone.style.removeProperty('max-width')
  if (clone.style.width.trim().endsWith('%')) {
    clone.style.removeProperty('width')
  }
  if (clone.style.height.trim().endsWith('%')) {
    clone.style.removeProperty('height')
  }

  const remainingStyle = clone.getAttribute('style')
  if (remainingStyle !== null && remainingStyle.trim() === '') {
    clone.removeAttribute('style')
  }

  return new XMLSerializer().serializeToString(clone)
}

/**
 * Exports a mounted SVG element as a standalone XML-valid SVG string.
 */
export function exportSvg(svgEl: SVGSVGElement): string {
  return normalizeSvg(svgEl)
}
