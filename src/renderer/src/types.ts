export type PreviewThemeSetting = 'auto' | 'default' | 'dark' | 'forest' | 'neutral' | 'base'
export type PreviewLookSetting = 'classic' | 'neo' | 'handDrawn'
export type PreviewLayoutSetting = 'dagre' | 'elk'

export interface PreviewSettings {
  theme: PreviewThemeSetting
  look: PreviewLookSetting
  layout: PreviewLayoutSetting
}

export interface ViewportState {
  scale: number
  x: number
  y: number
}

export interface LintErrorSummary {
  message: string
  from: number
  to: number
  line: number
  column: number
}
