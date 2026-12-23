import { describe, expect, it } from 'vitest'
import { renderMermaid } from '../mermaidRender'
import { ARCH_ELK_MIN_STUB } from './architectureElk'

function parseSvgPoints(d: string): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = []
  for (const m of d.matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/g)) {
    pts.push({ x: Number(m[1]), y: Number(m[2]) })
  }
  return pts
}

function edgePaths(svg: string): string[] {
  return [...svg.matchAll(/<path[^>]*class="[^"]*\bedge\b[^"]*"[^>]*>/g)]
    .map((m) => m[0].match(/\sd="([^"]+)"/)?.[1])
    .filter((d): d is string => Boolean(d))
}

describe('Architecture ELK layout clearance', () => {
  it('lays out horizontal R --> L architecture diagrams cleanly without a cramped 10px elbow', async () => {
    const src = [
      'architecture-beta',
      '  service api(server)[API]',
      '  service db(database)[Database]',
      '  api:R --> L:db',
      ''
    ].join('\n')
    const res = await renderMermaid('arch-elk-2node', src, { layout: 'elk' })
    const paths = edgePaths(res.svg)
    expect(paths).toHaveLength(1)
    const pts = parseSvgPoints(paths[0])
    expect(pts).toHaveLength(2)
    expect(Math.abs(pts[1].y - pts[0].y)).toBeLessThan(1)
    expect(Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)).toBeGreaterThanOrEqual(
      ARCH_ELK_MIN_STUB
    )
  })

  it('keeps at least 24px end-stub clearance on multi-branch fan-outs and mixed R-->L + B-->T diagrams', async () => {
    const mixed = [
      'architecture-beta',
      '  service api(server)[API]',
      '  service db(database)[Database]',
      '  service cache(disk)[Cache]',
      '  api:R --> L:db',
      '  api:B --> T:cache',
      ''
    ].join('\n')
    const res = await renderMermaid('arch-elk-mixed', mixed, { layout: 'elk' })
    const paths = edgePaths(res.svg)
    expect(paths).toHaveLength(2)
    for (const d of paths) {
      const pts = parseSvgPoints(d)
      expect(pts.length).toBeGreaterThanOrEqual(2)
      const lastLen = Math.hypot(
        pts[pts.length - 1].x - pts[pts.length - 2].x,
        pts[pts.length - 1].y - pts[pts.length - 2].y
      )
      expect(lastLen).toBeGreaterThanOrEqual(ARCH_ELK_MIN_STUB - 0.5)
    }
  })

  it('clears vertical end stubs beneath an invisible junction box in LR ELK layouts', async () => {
    const src = [
      'architecture-beta',
      '  service api(server)[API]',
      '  service db(database)[Database]',
      '  junction j1',
      '  service s1(server)[56456546]',
      '  service svc(server)[Service]',
      '  api:R --> L:db',
      '  api:R --> L:j1',
      '  j1:R --> L:s1',
      '  api:B --> T:svc',
      ''
    ].join('\n')
    const res = await renderMermaid('arch-elk-junction-below', src, { layout: 'elk' })
    const paths = edgePaths(res.svg)
    expect(paths).toHaveLength(4)
    for (const d of paths) {
      const pts = parseSvgPoints(d)
      const lastLen = Math.hypot(
        pts[pts.length - 1].x - pts[pts.length - 2].x,
        pts[pts.length - 1].y - pts[pts.length - 2].y
      )
      expect(lastLen).toBeGreaterThanOrEqual(ARCH_ELK_MIN_STUB - 0.5)
    }
  })
})
