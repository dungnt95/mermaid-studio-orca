import { layoutLabel, tableMeasurer } from '@mermaid-js/core/text'
import type { PositionMap } from './layout'

/** Mermaid 13 grows outlines to a layout box but never shrinks them or rewraps a measured
 * label. Only touch resized nodes, and leave rich labels (math, nested spans) intact. */
export function resizeLabels(svg: SVGSVGElement, positions: PositionMap): PositionMap | undefined {
  let taller: PositionMap | undefined
  for (const node of svg.querySelectorAll<SVGGElement>('g.node[data-id]')) {
    const id = node.dataset.id!
    const pos = positions[id]
    if (!pos?.w || !pos.h) continue
    const { w, h } = pos
    const outline = node.querySelector<SVGGraphicsElement>(
      ':scope > :is(rect, polygon, path, ellipse, circle, g)'
    )
    if (outline) {
      const bounds = outline.getBBox()
      const scaleX = bounds.width > w + 2 ? w / bounds.width : 1
      const scaleY = bounds.height > h + 2 ? h / bounds.height : 1
      if (scaleX < 1 || scaleY < 1) {
        const transform = outline.getAttribute('transform') ?? ''
        outline.setAttribute('transform', `scale(${scaleX} ${scaleY}) ${transform}`)
      }
    }
    const text = node.querySelector<SVGTextElement>(':scope > text')
    if (!text || text.querySelector(':not(tspan), tspan > *, tspan:not([y])')) continue
    const label = text.children.length
      ? Array.from(text.children, (span) => span.textContent).join(' ')
      : text.textContent
    if (!label) continue
    const style = getComputedStyle(text)
    const font = {
      family: style.fontFamily,
      size: parseFloat(style.fontSize),
      weight: Number(style.fontWeight)
    }
    const box = layoutLabel(label, font, Math.max(1, w - 24), tableMeasurer)
    if (box.lines.length === 1 && !text.children.length) continue
    const minHeight = Math.ceil(box.height + 16)
    if (h < minHeight) {
      taller ??= { ...positions }
      taller[id] = { ...pos, h: minHeight }
    }
    const x = text.getAttribute('x') ?? text.firstElementChild?.getAttribute('x') ?? '0'
    text.removeAttribute('y')
    text.replaceChildren(
      ...box.lines.map((line, i) => {
        const span = document.createElementNS('http://www.w3.org/2000/svg', 'tspan')
        span.setAttribute('x', x)
        span.setAttribute('y', String(box.baseline - box.height / 2 + i * box.lineHeight))
        span.textContent = line.map((run) => run.text).join('')
        return span
      })
    )
  }
  return taller
}
