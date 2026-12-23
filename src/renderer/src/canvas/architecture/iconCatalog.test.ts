// @vitest-environment jsdom
import { icons } from '@mermaid-js/plugin-icons'
import mermaid from 'mermaid'
import { describe, expect, it } from 'vitest'
import { registerStudioIcons, studioIcons } from './iconCatalog'

describe('offline architecture icons', () => {
  it('provides five built-ins and a curated set of actual SVG icons', () => {
    for (const name of ['cloud', 'database', 'disk', 'internet', 'server']) {
      expect(studioIcons.find((icon) => icon.value === name)?.image.body).toContain('<path')
    }
    expect(studioIcons.length).toBeGreaterThanOrEqual(85)
    expect(studioIcons.find((icon) => icon.value === 'studio:aws-lambda')?.label).toBe('AWS Lambda')
  })

  it('renders a registered icon in an actual Mermaid architecture diagram', async () => {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
    await mermaid.registerPlugins([icons])
    registerStudioIcons()
    const result = await mermaid.render(
      'offline-icon-test',
      'architecture-beta\n  service A(studio:aws-lambda)[Lambda]'
    )
    expect(result.svg).not.toContain('ICON_NOT_RENDERED')
    const doc = new DOMParser().parseFromString(result.svg, 'image/svg+xml')
    const source = studioIcons.find((icon) => icon.value === 'studio:aws-lambda')!
    const sourceSvg = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg">${source.image.body}</svg>`,
      'image/svg+xml'
    )
    const pathData = sourceSvg.querySelector('path')?.getAttribute('d')
    expect(pathData).toBeTruthy()
    const background = Array.from(doc.querySelectorAll('path')).find(
      (path) => path.getAttribute('d') === pathData
    )
    // A dropped gradient becomes currentColor, making the white glyph disappear in dark mode.
    const fill = sourceSvg.querySelector('path')?.getAttribute('fill')
    expect(fill).toMatch(/^#[a-f0-9]{6}$/i)
    expect(background?.getAttribute('fill')).toBe(fill)
    expect(result.warnings?.some((warning) => warning.code === 'ICON_NOT_RENDERED')).toBeFalsy()
  })
})
