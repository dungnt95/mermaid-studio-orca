// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { exportPng, exportSvg, getSvgDimensions, normalizeSvg } from './index'

function mountSvg(rawSvg: string): SVGSVGElement {
  const host = document.createElement('div')
  host.innerHTML = rawSvg
  const svg = host.querySelector('svg')
  if (!svg) {
    throw new Error('Test fixture did not produce an <svg> element')
  }
  return svg
}

describe('normalizeSvg & exportSvg', () => {
  it('serializes unclosed <br> inside foreignObject into valid XML', () => {
    const svg = mountSvg(`
      <svg id="m-1" width="100%" style="max-width: 640px; background-color: transparent;" viewBox="0 0 640 320">
        <style>#m-1 .node rect { fill: #eef; }</style>
        <g class="node">
          <rect width="120" height="60" style="fill:#cde498;stroke:#123;" />
          <foreignObject width="120" height="60">
            <div xmlns="http://www.w3.org/1999/xhtml">
              <span><b>Outcome</b><br><i>Line 2</i></span>
            </div>
          </foreignObject>
        </g>
      </svg>
    `)

    const out = normalizeSvg(svg)

    // Strict XML parser must accept the serialized SVG without parsererror
    const parsed = new DOMParser().parseFromString(out, 'image/svg+xml')
    expect(parsed.querySelector('parsererror')).toBeNull()
    expect(out).toMatch(/<br\s*\/>/)
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(out).toContain('<style>#m-1 .node rect { fill: #eef; }</style>')
    expect(out).toContain('fill:#cde498;stroke:#123;')
  })

  it('sets explicit width/height from viewBox, removes max-width/100% sizing, and does not mutate original', () => {
    const svg = mountSvg(`
      <svg width="100%" height="100%" style="max-width: 1116px; width: 100%; height: 100%; font-family: sans-serif;" viewBox="0 0 1116 3320">
        <rect x="0" y="0" width="10" height="10" />
      </svg>
    `)

    const out = exportSvg(svg)
    const doc = new DOMParser().parseFromString(out, 'image/svg+xml')
    const root = doc.documentElement

    expect(root.getAttribute('width')).toBe('1116')
    expect(root.getAttribute('height')).toBe('3320')
    expect(root.getAttribute('viewBox')).toBe('0 0 1116 3320')

    const styleAttr = root.getAttribute('style') ?? ''
    expect(styleAttr).not.toContain('max-width')
    expect(styleAttr).not.toContain('100%')
    expect(styleAttr).toContain('font-family: sans-serif')

    // Original mounted SVG stays responsive for preview pan/zoom
    expect(svg.getAttribute('width')).toBe('100%')
    expect(svg.style.maxWidth).toBe('1116px')
  })

  it('removes empty style attribute when max-width was the only inline style', () => {
    const svg = mountSvg(`
      <svg width="100%" style="max-width: 352px;" viewBox="0 0 352 660">
        <circle cx="20" cy="20" r="10" />
      </svg>
    `)

    const out = normalizeSvg(svg)
    const doc = new DOMParser().parseFromString(out, 'image/svg+xml')
    expect(doc.documentElement.getAttribute('style')).toBeNull()
  })

  it('falls back to numeric width/height attributes when viewBox is absent', () => {
    const svg = mountSvg('<svg width="420px" height="210px"><rect width="10" height="10" /></svg>')
    expect(getSvgDimensions(svg)).toEqual({ x: 0, y: 0, width: 420, height: 210 })

    const out = normalizeSvg(svg)
    const doc = new DOMParser().parseFromString(out, 'image/svg+xml')
    expect(doc.documentElement.getAttribute('width')).toBe('420')
    expect(doc.documentElement.getAttribute('height')).toBe('210')
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 420 210')
  })
})

describe('exportPng', () => {
  const OriginalImage = globalThis.Image

  afterEach(() => {
    vi.restoreAllMocks()
    globalThis.Image = OriginalImage
  })

  it('uses data:image/svg+xml URL (never blob URL), scales canvas, and supports transparent and solid backgrounds', async () => {
    const capturedSrcs: string[] = []
    class MockImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      private _src = ''
      get src(): string {
        return this._src
      }
      set src(val: string) {
        this._src = val
        capturedSrcs.push(val)
        queueMicrotask(() => this.onload?.())
      }
    }
    globalThis.Image = MockImage as unknown as typeof Image

    const clearRect = vi.fn()
    const fillRect = vi.fn()
    const drawImage = vi.fn()
    const ctxMock = {
      clearRect,
      fillRect,
      drawImage,
      fillStyle: ''
    }

    const fakeBlob = new Blob(['png-bytes'], { type: 'image/png' })
    const origCreateElement = document.createElement.bind(document)
    let createdCanvas: HTMLCanvasElement | null = null

    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName)
      if (tagName.toLowerCase() === 'canvas') {
        createdCanvas = el as HTMLCanvasElement
        vi.spyOn(createdCanvas, 'getContext').mockReturnValue(
          ctxMock as unknown as CanvasRenderingContext2D
        )
        vi.spyOn(createdCanvas, 'toBlob').mockImplementation((cb, type) => {
          expect(type).toBe('image/png')
          cb(fakeBlob)
        })
      }
      return el
    })

    const svg = mountSvg(`
      <svg width="100%" style="max-width: 200px;" viewBox="0 0 200 100">
        <foreignObject width="100" height="40"><div>A<br>B</div></foreignObject>
      </svg>
    `)

    const blob2x = await exportPng(svg, { scale: 2, background: 'transparent' })
    expect(blob2x).toBe(fakeBlob)
    expect(capturedSrcs[0]).toMatch(/^data:image\/svg\+xml;charset=utf-8,/)
    expect(capturedSrcs[0]).not.toMatch(/^blob:/)
    expect(decodeURIComponent(capturedSrcs[0])).toMatch(/<br\s*\/>/)
    expect(createdCanvas!.width).toBe(400)
    expect(createdCanvas!.height).toBe(200)
    expect(clearRect).toHaveBeenCalledWith(0, 0, 400, 200)
    expect(fillRect).not.toHaveBeenCalled()
    expect(drawImage).toHaveBeenCalledTimes(1)

    const blob4x = await exportPng(svg, { scale: 4, background: '#ffffff' })
    expect(blob4x).toBe(fakeBlob)
    expect(createdCanvas!.width).toBe(800)
    expect(createdCanvas!.height).toBe(400)
    expect(ctxMock.fillStyle).toBe('#ffffff')
    expect(fillRect).toHaveBeenCalledWith(0, 0, 800, 400)
  })

  it('rejects diagrams exceeding Chromium canvas limits', async () => {
    const svg = mountSvg('<svg viewBox="0 0 5000 5000"></svg>')
    await expect(exportPng(svg, { scale: 4 })).rejects.toThrow(/exceeds Chromium canvas limits/)
  })
})
