import { afterEach, describe, expect, it, vi } from 'vitest'
import { cssColorToHex, readEffectiveNodeStyle } from './themeDefaults'

describe('cssColorToHex', () => {
  it('converts computed rgb colours', () => {
    expect(cssColorToHex('rgb(236, 236, 255)')).toBe('#ececff')
    expect(cssColorToHex('rgba(147, 112, 219, 1)')).toBe('#9370db')
  })
  it('ignores transparent / unsupported values', () => {
    expect(cssColorToHex('rgba(0, 0, 0, 0)')).toBeUndefined()
    expect(cssColorToHex('none')).toBeUndefined()
  })
})

// Minimal DOM stand-ins (vitest runs in the node environment): a Mermaid `look: handDrawn` node is
// `g.rough-node > g.label-container > path*` where rough.js draws the fill as hachure strokes.
interface FakePath {
  stroke: string
  fill?: string
  width?: string
  dash?: string
}
function roughNode(paths: FakePath[], labelColor = 'rgb(51, 51, 51)', v13 = false): Element {
  const els = paths.map((p) => ({
    ...p,
    closest: () => null,
    getAttribute: (name: string) =>
      name === 'fill' ? 'none' : name === 'stroke-width' ? '1.5' : null,
    hasAttribute: (name: string) => name === 'stroke'
  }))
  const label = { color: labelColor }
  return {
    classList: { contains: (c: string) => !v13 && c === 'rough-node' },
    getAttribute: (n: string) => (!v13 && n === 'data-look' ? 'handDrawn' : null),
    querySelectorAll: (sel: string) => (sel === 'path' || sel === 'g > path' ? els : []),
    querySelector: (sel: string) => (sel.includes('nodeLabel') ? label : null),
    __label: label
  } as unknown as Element
}
function stubComputed(): void {
  vi.stubGlobal('getComputedStyle', (el: Record<string, string | undefined>) => {
    if ('color' in el && !('stroke' in el)) return { color: el.color }
    return {
      fill: el.fill ?? 'none',
      stroke: el.stroke,
      strokeWidth: el.width ?? '1.5px',
      strokeDasharray: el.dash ?? '0 0',
      fillOpacity: '1',
      color: ''
    }
  })
}

describe('readEffectiveNodeStyle (handDrawn / rough.js nodes)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads fill from the hachure path and border from the last path', () => {
    stubComputed()
    const el = roughNode([
      { stroke: 'rgb(255, 0, 0)', width: '1.5px' },
      { stroke: 'rgb(0, 0, 255)', width: '4px', dash: '5px, 5px' }
    ])
    expect(readEffectiveNodeStyle(el)).toEqual({
      fill: '#ff0000',
      stroke: '#0000ff',
      'stroke-width': '4px',
      'stroke-dasharray': '5px, 5px',
      color: '#333333'
    })
  })

  it('reads v13 sketch paths without a rough-node class', () => {
    stubComputed()
    const style = readEffectiveNodeStyle(
      roughNode(
        [{ stroke: 'rgb(255, 0, 0)' }, { stroke: 'rgb(0, 0, 255)', width: '2px' }],
        undefined,
        true
      )
    )
    expect(style?.fill).toBe('#ff0000')
    expect(style?.stroke).toBe('#0000ff')
  })

  it('treats rough.js "0 0" dash as solid and keeps translucent fills', () => {
    stubComputed()
    const el = roughNode([
      { stroke: 'rgba(255, 0, 0, 0.2)' },
      { stroke: 'rgb(51, 51, 51)', width: '1.3px', dash: '0 0' }
    ])
    const s = readEffectiveNodeStyle(el)
    expect(s?.fill).toBe('#ff000033')
    expect(s?.['stroke-dasharray']).toBe('none')
  })

  it('fill none / no border cases', () => {
    stubComputed()
    expect(
      readEffectiveNodeStyle(
        roughNode([{ stroke: 'rgba(0, 0, 0, 0)' }, { stroke: 'rgb(1, 2, 3)' }])
      )?.fill
    ).toBe('none')
    const noBorder = readEffectiveNodeStyle(roughNode([{ stroke: 'rgb(255, 0, 0)' }]))
    expect(noBorder?.fill).toBe('#ff0000')
    expect(noBorder?.stroke).toBe('none')
  })
})
