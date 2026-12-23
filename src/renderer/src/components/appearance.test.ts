import { describe, expect, it } from 'vitest'
import { resolveCanvasSurface, resolveDiagramTheme } from './appearance'

describe('appearance resolution', () => {
  it('resolves diagram theme auto to effective appearance', () => {
    expect(resolveDiagramTheme('auto', 'light')).toBe('default')
    expect(resolveDiagramTheme('auto', 'dark')).toBe('dark')
    expect(resolveDiagramTheme('forest', 'dark')).toBe('forest')
    expect(resolveDiagramTheme('dark', 'light')).toBe('dark')
  })

  it('contrasts canvas surface with effective diagram theme even if app appearance differs', () => {
    expect(resolveCanvasSurface(resolveDiagramTheme('dark', 'light'))).toBe('dark')
    expect(resolveCanvasSurface(resolveDiagramTheme('default', 'dark'))).toBe('light')
    expect(resolveCanvasSurface(resolveDiagramTheme('forest', 'dark'))).toBe('light')
    expect(resolveCanvasSurface(resolveDiagramTheme('classic-dark', 'light'))).toBe('dark')
    expect(resolveCanvasSurface(resolveDiagramTheme('neo-dark', 'light'))).toBe('dark')
    expect(resolveCanvasSurface(resolveDiagramTheme('redux-dark-color', 'light'))).toBe('dark')
    expect(resolveCanvasSurface(resolveDiagramTheme('redux-color', 'dark'))).toBe('light')
    expect(resolveCanvasSurface(resolveDiagramTheme('auto', 'dark'))).toBe('dark')
    expect(resolveCanvasSurface(resolveDiagramTheme('auto', 'light'))).toBe('light')
  })
})
