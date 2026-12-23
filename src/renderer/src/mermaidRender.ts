import { CORE_DEFAULTS } from '@mermaid-js/core/config'
import { elkLayouts } from '@mermaid-js/layout-elk'
import { handDrawn } from '@mermaid-js/plugin-hand-drawn'
import { icons } from '@mermaid-js/plugin-icons'
import { interactions } from '@mermaid-js/plugin-interactions'
import { math } from '@mermaid-js/plugin-math'
import mermaid, { type MermaidConfig, type RenderResult } from 'mermaid'
import { studioFixedLoader, withLayoutPositions, type LayoutPositionsInput } from './layout'
import { wrapArchitectureElkLayouts } from './layout/architectureElk'
import { nodePalette } from './canvas/toolbar/themeDefaults'
import { registerStudioIcons } from './canvas/architecture/iconCatalog'

// Export uses the mounted SVG, so resolve colours before mounting, including for PNG.
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  output: { dataAst: true, cssVariables: false },
  flowchart: { curve: 'rounded' }
})
const ready = mermaid
  .registerPlugins([
    ...wrapArchitectureElkLayouts(elkLayouts),
    handDrawn,
    math,
    icons,
    interactions,
    nodePalette,
    studioFixedLoader
  ])
  .then(registerStudioIcons)
let tail: Promise<unknown> = Promise.resolve()

/** v13's synchronous layout callback has no render id. Scope its positions to one queued draw. */
export function renderMermaid(
  id: string,
  text: string,
  { look, ...config }: MermaidConfig,
  manual?: LayoutPositionsInput
): Promise<RenderResult> {
  const run = tail.then(async () => {
    await ready
    const options = {
      ...config,
      ...(look === 'handDrawn' ? { handDrawn: true } : {}),
      ...(look === 'neo'
        ? { theme: config.theme === 'dark' ? ('neo-dark' as const) : ('neo' as const) }
        : {}),
      // A file's engine must not defeat the temporary manual layout override.
      ...(manual ? { secure: [...(CORE_DEFAULTS.secure ?? []), 'layout'] } : {})
    }
    const draw = (): Promise<RenderResult> => mermaid.render(id, text, { config: options })
    return manual ? withLayoutPositions(manual, draw) : draw()
  })
  tail = run.catch(() => undefined)
  return run
}
