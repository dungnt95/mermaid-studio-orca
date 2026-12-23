/**
 * Verification gate for mindmap ops: Mermaid's own parser/db is the oracle. An op is applied
 * only when the patched text parses AND Mermaid's resulting node tree equals the tree the op
 * declared it would produce (structure, shapes, ids, text, icons, classes).
 * Parse-only: never calls `mermaid.initialize` (renders own that, see mermaidRender.ts).
 */
import { prepareMermaid } from '../mermaidPrepare'
import { MINDMAP_TYPE, type MindmapModel, type MindmapShape } from './model'

export interface MindmapTree {
  nodeId: string
  descr: string
  type: number
  icon?: string
  class?: string
  children: MindmapTree[]
}

interface ParsedNode {
  id: string
  label: string
  shape: string
  icon?: { text: string }
  classes: string[]
  children: number[]
}

/** Mermaid's mindmap node tree for `text`, or `null` for a valid empty mindmap. */
export async function extractMindmapTreeOptional(text: string): Promise<MindmapTree | null> {
  const parsed = await prepareMermaid(text)
  const model = parsed.parse.model as unknown as { nodes?: ParsedNode[] }
  const nodes = model.nodes
  if (!nodes?.length) return null
  const shapes: Record<string, MindmapShape> = {
    default: 'default',
    rect: 'square',
    rounded: 'rounded',
    circle: 'circle',
    cloud: 'cloud',
    bang: 'bang',
    hexagon: 'hexagon'
  }
  const toTree = (index: number): MindmapTree => {
    const n = nodes[index]
    const shape = shapes[n.shape]
    if (!shape) throw new Error(`Unsupported mindmap shape: ${n.shape}`)
    const tree: MindmapTree = {
      nodeId: n.id,
      descr: n.label,
      type: MINDMAP_TYPE[shape],
      children: n.children.map(toTree)
    }
    if (n.icon) tree.icon = n.icon.text
    if (n.classes.length) tree.class = n.classes.join(' ')
    return tree
  }
  return toTree(0)
}

/** Mermaid's mindmap node tree for `text` (throws Mermaid's own error when it does not parse). */
export async function extractMindmapTree(text: string): Promise<MindmapTree> {
  const tree = await extractMindmapTreeOptional(text)
  if (!tree) throw new Error('Mermaid produced an empty mindmap.')
  return tree
}

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** Text is compared loosely: Mermaid sanitizes (HTML/entities) and collapses whitespace. */
function sameText(a: string, b: string): boolean {
  if (norm(a) === norm(b)) return true
  return /[<>&]/.test(a) || /[<>&]/.test(b)
}

export function diffTrees(expected: MindmapTree, actual: MindmapTree, path = 'root'): string[] {
  const out: string[] = []
  if (!sameText(expected.descr, actual.descr)) {
    out.push(`${path}: text "${norm(actual.descr)}" (expected "${norm(expected.descr)}")`)
  }
  if (!sameText(expected.nodeId, actual.nodeId)) {
    out.push(`${path}: id "${norm(actual.nodeId)}" (expected "${norm(expected.nodeId)}")`)
  }
  if (expected.type !== actual.type)
    out.push(`${path}: shape ${actual.type} (expected ${expected.type})`)
  if ((expected.icon ?? '') !== (actual.icon ?? '')) out.push(`${path}: icon changed`)
  if ((expected.class ?? '').trim() !== (actual.class ?? '').trim())
    out.push(`${path}: class changed`)
  if (expected.children.length !== actual.children.length) {
    out.push(`${path}: ${actual.children.length} children (expected ${expected.children.length})`)
    return out
  }
  expected.children.forEach((c, i) => out.push(...diffTrees(c, actual.children[i], `${path}/${i}`)))
  return out
}

export type GateResult = { ok: true } | { ok: false; error: string }

/**
 * `expect(beforeTree)` is the tree the op promises. Resolves `{ok:false}` with a short message
 * when the new text does not parse or Mermaid's tree differs from the promise.
 */
export async function verifyMindmapOp(
  before: string | MindmapTree | null,
  after: string,
  expect: (before: MindmapTree | null) => MindmapTree
): Promise<GateResult> {
  let beforeTree: MindmapTree | null
  try {
    beforeTree = typeof before === 'string' ? await extractMindmapTreeOptional(before) : before
  } catch (err) {
    return { ok: false, error: `Current diagram does not parse: ${firstLine(err)}` }
  }
  let afterTree: MindmapTree
  try {
    afterTree = await extractMindmapTree(after)
  } catch (err) {
    return { ok: false, error: `Mermaid rejected the edit: ${firstLine(err)}` }
  }
  let expected: MindmapTree
  try {
    expected = expect(beforeTree)
  } catch (err) {
    return {
      ok: false,
      error: `The edit would change the diagram unexpectedly (${firstLine(err)}).`
    }
  }
  const diffs = diffTrees(expected, afterTree)
  if (diffs.length > 0) {
    return { ok: false, error: `The edit would change the diagram unexpectedly (${diffs[0]}).` }
  }
  return { ok: true }
}

/** Checks that our lossless model agrees with Mermaid's tree (gate for enabling the editor). */
export function compareModelToTree(model: MindmapModel, tree: MindmapTree): string[] {
  const out: string[] = []
  let i = 0
  const walk = (t: MindmapTree, parentIdx: number): void => {
    const n = model.nodes[i]
    if (!n) {
      out.push('Mermaid has more nodes than the editor model.')
      return
    }
    i++
    const path = `node ${n.index}`
    if (n.parent !== parentIdx) out.push(`${path}: parent mismatch`)
    if (MINDMAP_TYPE[n.shape] !== t.type) out.push(`${path}: shape mismatch`)
    if (!sameText(n.text, t.descr)) out.push(`${path}: text mismatch`)
    if (n.children.length !== t.children.length) out.push(`${path}: child count mismatch`)
    const icon = n.decos.findLast((d) => d.kind === 'icon')?.value
    const cls = n.decos.findLast((d) => d.kind === 'class')?.value
    if ((icon ?? '') !== (t.icon ?? '')) out.push(`${path}: icon mismatch`)
    if ((cls ?? '').trim() !== (t.class ?? '').trim()) out.push(`${path}: class mismatch`)
    const idx = n.index
    for (const c of t.children) walk(c, idx)
  }
  walk(tree, -1)
  if (i !== model.nodes.length) out.push('The editor model has more nodes than Mermaid.')
  return out
}

export function shapeOfType(type: number): MindmapShape | undefined {
  return (Object.keys(MINDMAP_TYPE) as MindmapShape[]).find((k) => MINDMAP_TYPE[k] === type)
}

function firstLine(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.split('\n')[0]
}
