import mermaid, { type MermaidConfig } from 'mermaid'
import { renderMermaid } from '../mermaidRender'
import type { PositionMap } from '../layout'
import { seedPositionsFromSvg, type DiagramDbLike } from '../layout'
import { readConfigLayoutFrontmatter } from '../components/frontmatter'
import { positionsEqual, snapToGrid } from './manualLayout'

export type EngineChoice = 'dagre' | 'elk'

const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
const LAYOUT_LINE_RE = /^(\s+layout:\s*['"]?)(dagre|elk)(['"]?\s*(?:#.*)?)$/

/**
 * Rewrites an existing `config.layout` frontmatter value to `engine`. Texts without such a value
 * are returned unchanged (the engine then comes from the app setting, not the file).
 */
export function withFrontmatterLayout(text: string, engine: EngineChoice): string {
  const current = readConfigLayoutFrontmatter(text)
  if (current === null || current === engine) return text
  const match = FRONTMATTER_RE.exec(text)
  if (!match) return text
  const bodyStart = match[0].indexOf(match[1])
  const lines = match[1].split(/(\r?\n)/) // keeps EOF separators at odd indexes
  let configSeen = false
  let offset = bodyStart
  for (let i = 0; i < lines.length; i += 2) {
    const line = lines[i]
    if (/^config:/.test(line)) configSeen = true
    else if (configSeen) {
      const m = LAYOUT_LINE_RE.exec(line)
      if (m) {
        const from = offset + m[1].length
        return text.slice(0, from) + engine + text.slice(from + m[2].length)
      }
    }
    offset += line.length + (lines[i + 1]?.length ?? 0)
  }
  return text
}

/** Smallest single replacement turning `current` into `next`; null when equal. */
export function minimalChange(
  current: string,
  next: string
): { from: number; to: number; insert: string } | null {
  if (current === next) return null
  let from = 0
  const maxPrefix = Math.min(current.length, next.length)
  while (from < maxPrefix && current.charCodeAt(from) === next.charCodeAt(from)) from++
  let tail = 0
  const maxTail = maxPrefix - from
  while (
    tail < maxTail &&
    current.charCodeAt(current.length - 1 - tail) === next.charCodeAt(next.length - 1 - tail)
  ) {
    tail++
  }
  return { from, to: current.length - tail, insert: next.slice(from, next.length - tail) }
}

export interface EngineLayoutOptions {
  look: MermaidConfig['look']
  theme: MermaidConfig['theme']
}

/**
 * Renders `text` with the given auto-layout engine (ignoring any manual positions) in a detached
 * host and returns every node's centre, snapped to the manual grid.
 */
export async function computeEngineLayout(
  text: string,
  engine: EngineChoice,
  options: EngineLayoutOptions
): Promise<PositionMap> {
  const source = withFrontmatterLayout(text, engine)
  const renderId = `ms-engine-${Date.now()}`
  const { svg } = await renderMermaid(renderId, source, {
    look: options.look,
    theme: options.theme,
    flowchart: {},
    layout: engine
  })
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none'
  host.innerHTML = svg
  document.body.appendChild(host)
  try {
    const svgEl = host.querySelector('svg')
    if (!svgEl) return {}
    const diagram = await mermaid.mermaidAPI.getDiagramFromText(source)
    const raw = seedPositionsFromSvg(svgEl, diagram.db as unknown as DiagramDbLike)
    const out: PositionMap = {}
    for (const [id, pos] of Object.entries(raw)) {
      out[id] = { x: snapToGrid(pos.x), y: snapToGrid(pos.y) }
    }
    return out
  } finally {
    host.remove()
  }
}

/** Which engine produced a given set of positions (recorded when an engine layout is applied). */
export interface EngineSnapshot {
  positions: PositionMap
  engine: EngineChoice
}

export const MAX_ENGINE_SNAPSHOTS = 40

/** Appends `entries` (positions are kept by reference; pass clones) and bounds the list. */
export function pushEngineSnapshots(list: EngineSnapshot[], ...entries: EngineSnapshot[]): void {
  list.push(...entries)
  if (list.length > MAX_ENGINE_SNAPSHOTS) list.splice(0, list.length - MAX_ENGINE_SNAPSHOTS)
}

/** Newest snapshot whose positions equal `positions`, so undo/redo can restore the engine. */
export function findEngineSnapshot(
  list: readonly EngineSnapshot[],
  positions: PositionMap
): EngineSnapshot | undefined {
  for (let i = list.length - 1; i >= 0; i--) {
    if (positionsEqual(list[i].positions, positions)) return list[i]
  }
  return undefined
}
