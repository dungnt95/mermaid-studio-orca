import mermaid, { type MermaidConfig, type RenderResult } from 'mermaid'

let tail: Promise<unknown> = Promise.resolve()

/**
 * The only place that calls `mermaid.initialize` + `mermaid.render` for the app's diagrams.
 * Mermaid's config is global, so calls are queued: each one initializes with its own `config`
 * and renders before the next starts, and a config can never leak into another render.
 */
export function renderMermaid(
  id: string,
  text: string,
  config: MermaidConfig
): Promise<RenderResult> {
  const run = tail.then(() => {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', ...config })
    return mermaid.render(id, text)
  })
  tail = run.catch(() => undefined)
  return run
}
