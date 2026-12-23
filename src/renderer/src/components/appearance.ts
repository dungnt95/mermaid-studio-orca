import type { PreviewThemeSetting } from '../types'

export type EffectiveAppearance = 'light' | 'dark'
export type EffectiveDiagramTheme = Exclude<PreviewThemeSetting, 'auto'>

export function resolveDiagramTheme(
  themeSetting: PreviewThemeSetting,
  effectiveAppearance: EffectiveAppearance
): EffectiveDiagramTheme {
  if (themeSetting === 'auto') {
    return effectiveAppearance === 'dark' ? 'dark' : 'default'
  }
  return themeSetting
}

export function resolveCanvasSurface(
  effectiveDiagramTheme: EffectiveDiagramTheme
): EffectiveAppearance {
  return effectiveDiagramTheme === 'dark' || effectiveDiagramTheme.includes('-dark')
    ? 'dark'
    : 'light'
}
