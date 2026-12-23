import { findBlocks, hashContent, replaceBlock } from '../core/fence'
import { buildModel, splitStatements } from '../core/flow'
import { matchBlocks, type LayoutBlock, type NodePosition } from '../core/layout/sidecar'
import { detectDiagramKind } from '../core/lint'
import { splitLegacyFrontmatter } from './legacyFrontmatter'
import {
  appendLayoutComment,
  decodeLayout,
  encodeLayout,
  hasStoredLayout,
  stripLayoutComment
} from './layoutComment'
import type { DocValue, FileKind } from './types'

function isFlowchart(diagram: string): boolean {
  const kind = detectDiagramKind(diagram)
  return kind === 'flowchart' || kind === 'flowchart-v2' || kind === 'graph'
}

/** A diagram text's flowchart node ids; null for kinds that have no manual layout. */
function flowNodeIds(diagram: string): string[] | null {
  if (!isFlowchart(diagram)) return null
  return Array.from(buildModel(splitStatements(diagram)).nodes.keys())
}

function toBlock(payload: string, index: number, strippedText: string): LayoutBlock | null {
  const stored = decodeLayout(payload)
  if (!stored) return null
  const nodes: Record<string, NodePosition> = stored.nodes
  return {
    key: { index, hash: hashContent(strippedText) },
    mode: stored.mode,
    ...(stored.engine ? { engine: stored.engine } : {}),
    nodes,
    orphans: {}
  }
}

/**
 * Separates the stored layout from the file text. Each diagram carries its layout as a
 * `%% studio-layout:` comment on its last line (see layoutComment.ts); that line is removed from
 * `text` and returned as a LayoutSidecar block keyed by the diagram's position and hash. A
 * pre-0.3 `mermaid-studio-layout:` frontmatter line is read too (and dropped from `text`); it is
 * only gone from the file at the next write. An undecodable comment stays in the text.
 */
export function splitEmbeddedLayout(fileText: string, fileKind: FileKind): DocValue {
  if (fileKind === 'json' || fileKind === 'yaml') return { text: fileText, layout: null }
  const legacy = splitLegacyFrontmatter(fileText)
  let text = legacy.text
  const blocks: LayoutBlock[] = []

  if (fileKind === 'mermaid') {
    const r = stripLayoutComment(text)
    const block = r.payload === null ? null : toBlock(r.payload, 0, r.text)
    if (block) {
      blocks.push(block)
      text = r.text
    }
  } else {
    const found = findBlocks(text)
    for (let i = found.length - 1; i >= 0; i--) {
      const r = stripLayoutComment(found[i].content)
      const block = r.payload === null ? null : toBlock(r.payload, found[i].index, r.text)
      if (!block) continue
      blocks.unshift(block)
      text = replaceBlock(text, found[i], r.text)
    }
  }

  const fromLegacy = (legacy.layout?.blocks ?? []).filter(
    (lb) => !blocks.some((b) => b.key.index === lb.key.index || b.key.hash === lb.key.hash)
  )
  const all = [...blocks, ...fromLegacy]
  return { text, layout: all.length > 0 ? { version: 1, blocks: all } : null }
}

/** Inverse of {@link splitEmbeddedLayout}; never writes the legacy frontmatter line. */
export function joinEmbeddedLayout(value: DocValue, fileKind: FileKind): string {
  const { text, layout } = value
  if (fileKind === 'json' || fileKind === 'yaml' || !layout || layout.blocks.length === 0)
    return text

  if (fileKind === 'mermaid') {
    if (!isFlowchart(text)) return text
    const matched = matchBlocks(layout, [
      {
        index: 0,
        hash: hashContent(text),
        nodeIds: () => flowNodeIds(text) ?? []
      }
    ])[0]
    return matched && hasStoredLayout(matched)
      ? appendLayoutComment(text, encodeLayout(matched))
      : text
  }

  const found = findBlocks(text)
  const flowEntries: { block: (typeof found)[number]; hash: string }[] = []
  for (const block of found) {
    if (!isFlowchart(block.content)) continue
    flowEntries.push({ block, hash: block.hash })
  }
  if (flowEntries.length === 0) return text

  const matches = matchBlocks(
    layout,
    flowEntries.map((e) => ({
      index: e.block.index,
      hash: e.hash,
      nodeIds: () => flowNodeIds(e.block.content) ?? []
    }))
  )

  let out = text
  for (let i = flowEntries.length - 1; i >= 0; i--) {
    const matched = matches[i]
    if (!matched || !hasStoredLayout(matched)) continue
    const { block } = flowEntries[i]
    out = replaceBlock(out, block, appendLayoutComment(block.content, encodeLayout(matched)))
  }
  return out
}
