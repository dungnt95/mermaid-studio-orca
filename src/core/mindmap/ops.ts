/**
 * Pure mindmap ops: (model, args) -> byte-offset patches (+ the tree change Mermaid's own db
 * must show afterwards, checked by the gate). Untouched bytes stay identical.
 */
import { applyPatches, type Patch } from '../patch'
import {
  childIndent,
  inSubtree,
  MINDMAP_TYPE,
  parseMindmap,
  SHAPE_DELIMS,
  type MindmapModel,
  type MindmapNode,
  type MindmapShape
} from './model'
import type { MindmapTree } from './gate'

export type TreeExpectation = (before: MindmapTree | null) => MindmapTree

export type MindmapOpResult =
  | {
      ok: true
      patches: Patch[]
      /** Index (in the NEW text) of the node to select afterwards. */
      select?: number
      expect: TreeExpectation
    }
  | { ok: false; reason: string; noop?: true }

const fail = (reason: string): MindmapOpResult => ({ ok: false, reason })
const noop = (reason: string): MindmapOpResult => ({ ok: false, reason, noop: true })

export const DEFAULT_NODE_TEXT = 'New node'
export const DEFAULT_ROOT_TEXT = 'Central Topic'

/* ----------------------------------------------------------------------------- text encoding */

type Encoded =
  | { ok: true; insert: string; quote: 'none' | 'string' | 'markdown' }
  | { ok: false; reason: string }

/** Text that cannot be written bare inside a shape's delimiters (needs `"..."`). */
const NEEDS_QUOTES = /[)\](}]|^"|\n/

/** Encodes `raw` as node text for a node of `shape` whose existing quoting is `quote`. */
export function encodeText(
  shape: MindmapShape,
  quote: 'none' | 'string' | 'markdown',
  rawInput: string,
  eol: string
): Encoded {
  const raw = rawInput.replace(/\r\n?/g, '\n').trim()
  if (!raw) return { ok: false, reason: 'Text cannot be empty.' }
  if (shape === 'default') {
    if (/[()[\]{}\n]/.test(raw)) {
      return {
        ok: false,
        reason: 'Brackets and line breaks need a shape; pick a shape first, then edit the text.'
      }
    }
    if (/^(:::|%%|::icon\(|-\)|\(-)/.test(raw) || /^mindmap\b/i.test(raw)) {
      return { ok: false, reason: 'That text would be read as Mermaid syntax.' }
    }
    return { ok: true, insert: raw, quote: 'none' }
  }
  if (quote === 'markdown') {
    if (/[`"]/.test(raw)) return { ok: false, reason: 'Markdown strings cannot contain ` or ".' }
    return { ok: true, insert: raw.replace(/\n/g, eol), quote }
  }
  if (quote === 'string') {
    if (raw.includes('"') || raw.includes('\n')) {
      return { ok: false, reason: 'Quoted text cannot contain " or line breaks.' }
    }
    return { ok: true, insert: raw, quote }
  }
  if (NEEDS_QUOTES.test(raw)) {
    if (raw.includes('"') || raw.includes('\n')) {
      return { ok: false, reason: 'Text with brackets cannot also contain " or line breaks.' }
    }
    return { ok: true, insert: `"${raw}"`, quote: 'string' }
  }
  return { ok: true, insert: raw, quote }
}

/* ----------------------------------------------------------------------------------- helpers */

function nodeAt(model: MindmapModel, index: number): MindmapNode | null {
  return model.nodes[index] ?? null
}

/** Nodes in the subtree of `node`, inclusive. */
export function subtreeSize(node: MindmapNode): number {
  return node.lastIndex - node.index + 1
}

function eolOf(s: string): string {
  return s.endsWith('\r\n') ? '\r\n' : s.endsWith('\n') ? '\n' : ''
}

/** Source of a node's subtree with every owned statement line re-indented to `newIndent`. */
function renderBlock(model: MindmapModel, node: MindmapNode, newIndent: string): string {
  const { text } = model
  const oldLen = node.indent.length
  const ranges: { from: number; to: number }[] = []
  for (let i = node.index; i <= node.lastIndex; i++) ranges.push(...model.nodes[i].indentRanges)
  ranges.sort((a, b) => a.from - b.from)
  let out = ''
  let cursor = node.lineStart
  for (const r of ranges) {
    out += text.slice(cursor, r.from)
    const old = text.slice(r.from, r.to)
    out += newIndent + (old.length > oldLen ? old.slice(oldLen) : '')
    cursor = r.to
  }
  return out + text.slice(cursor, node.subtreeEnd)
}

/** Insertion of whole lines at `at` (a line start, or EOF with/without a trailing EOL). */
function insertLines(
  model: MindmapModel,
  at: number,
  body: string
): { patch: Patch; start: number } {
  const { text, eol } = model
  const atEofNoEol = at === text.length && at > 0 && !text.endsWith('\n')
  return atEofNoEol
    ? { patch: { from: at, to: at, insert: eol + body }, start: at + eol.length }
    : { patch: { from: at, to: at, insert: body + eol }, start: at }
}

/* A tree expectation helper set. */
const clone = (t: MindmapTree): MindmapTree => structuredClone(t)

function requireBefore(before: MindmapTree | null): MindmapTree {
  if (!before) throw new Error('Expected a non-empty mindmap before this op.')
  return before
}

function preorder(t: MindmapTree, out: MindmapTree[] = []): MindmapTree[] {
  out.push(t)
  for (const c of t.children) preorder(c, out)
  return out
}

function newTreeNode(text: string, shape: MindmapShape = 'default'): MindmapTree {
  return { nodeId: text, descr: text, type: MINDMAP_TYPE[shape], children: [] }
}

/** Index of the node starting at `lineStart` in `text`, or undefined. */
function indexAtLineStart(text: string, lineStart: number): number | undefined {
  const parsed = parseMindmap(text)
  if (!parsed.ok) return undefined
  return parsed.model.nodes.find((n) => n.lineStart === lineStart)?.index
}

/* ------------------------------------------------------------------------------------- ops */

export function addRoot(
  model: MindmapModel,
  args?: { text?: string; shape?: MindmapShape }
): MindmapOpResult {
  if (model.nodes.length > 0) return fail('Mindmap already has a root node.')
  const shape = args?.shape ?? 'default'
  const value = args?.text ?? DEFAULT_ROOT_TEXT
  const enc = encodeText(shape, 'none', value, model.eol)
  if (!enc.ok) return fail(enc.reason)
  const delim = SHAPE_DELIMS[shape]
  const encoded = shape === 'default' ? enc.insert : delim.open + enc.insert + delim.close
  const { patch } = insertLines(model, model.headerEnd, model.unit + encoded)
  const plain = enc.insert.replace(/^"|"$/g, '')
  return {
    ok: true,
    patches: [patch],
    select: 0,
    expect: () => newTreeNode(plain, shape)
  }
}

export function setText(
  model: MindmapModel,
  args: { index: number; text: string }
): MindmapOpResult {
  const node = nodeAt(model, args.index)
  if (!node) return fail('Node not found.')
  const enc = encodeText(node.shape, node.quote, args.text, model.eol)
  if (!enc.ok) return fail(enc.reason)
  const from = node.shape === 'default' ? node.headFrom : node.textFrom
  if (model.text.slice(from, node.textTo) === enc.insert) return noop('Text unchanged.')
  const plain = enc.insert.replace(/^"|"$/g, '')
  const value = enc.quote === 'markdown' ? enc.insert.replace(/\r\n/g, '\n') : plain
  const idless = node.shape === 'default' || node.id.trim() === ''
  return {
    ok: true,
    patches: [{ from, to: node.textTo, insert: enc.insert }],
    select: node.index,
    expect: (before) => {
      const t = clone(requireBefore(before))
      const n = preorder(t)[node.index]
      n.descr = value
      if (idless) n.nodeId = value
      return t
    }
  }
}

export function addChild(
  model: MindmapModel,
  args: { index: number; text?: string }
): MindmapOpResult {
  const node = nodeAt(model, args.index)
  if (!node) return fail('Node not found.')
  const value = args.text ?? DEFAULT_NODE_TEXT
  const enc = encodeText('default', 'none', value, model.eol)
  if (!enc.ok) return fail(enc.reason)
  const { patch } = insertLines(model, node.subtreeEnd, childIndent(model, node) + enc.insert)
  return {
    ok: true,
    patches: [patch],
    select: node.lastIndex + 1,
    expect: (before) => {
      const t = clone(requireBefore(before))
      preorder(t)[node.index].children.push(newTreeNode(enc.insert))
      return t
    }
  }
}

export function addSibling(
  model: MindmapModel,
  args: { index: number; text?: string }
): MindmapOpResult {
  const node = nodeAt(model, args.index)
  if (!node) return fail('Node not found.')
  if (node.parent < 0) return addChild(model, args)
  const value = args.text ?? DEFAULT_NODE_TEXT
  const enc = encodeText('default', 'none', value, model.eol)
  if (!enc.ok) return fail(enc.reason)
  const { patch } = insertLines(model, node.subtreeEnd, node.indent + enc.insert)
  return {
    ok: true,
    patches: [patch],
    select: node.lastIndex + 1,
    expect: (before) => {
      const t = clone(requireBefore(before))
      const all = preorder(t)
      const parent = all[node.parent]
      const pos = parent.children.indexOf(all[node.index])
      parent.children.splice(pos + 1, 0, newTreeNode(enc.insert))
      return t
    }
  }
}

export function deleteNode(model: MindmapModel, args: { index: number }): MindmapOpResult {
  const node = nodeAt(model, args.index)
  if (!node) return fail('Node not found.')
  if (node.parent < 0) return fail('The root node cannot be deleted.')
  let from = node.lineStart
  const to = node.subtreeEnd
  if (to === model.text.length && !model.text.endsWith('\n') && from > 0) {
    from -= model.text.slice(0, from).endsWith('\r\n') ? 2 : 1
  }
  return {
    ok: true,
    patches: [{ from, to, insert: '' }],
    select: node.parent,
    expect: (before) => {
      const t = clone(requireBefore(before))
      const all = preorder(t)
      const parent = all[node.parent]
      parent.children.splice(parent.children.indexOf(all[node.index]), 1)
      return t
    }
  }
}

/** Moves `index` (with its subtree) to be the LAST child of `newParent`. */
export function moveNode(
  model: MindmapModel,
  args: { index: number; newParent: number }
): MindmapOpResult {
  const node = nodeAt(model, args.index)
  const target = nodeAt(model, args.newParent)
  if (!node || !target) return fail('Node not found.')
  if (node.parent < 0) return fail('The root node cannot be moved.')
  if (inSubtree(node, target.index)) return fail('A node cannot be moved into its own subtree.')
  if (node.parent === target.index && target.lastIndex === node.lastIndex) {
    return noop('Already the last child of that node.')
  }
  const newIndent = childIndent(model, target)
  const block = renderBlock(model, node, newIndent)
  const body = block.slice(0, block.length - eolOf(block).length)
  const at = target.subtreeEnd
  const { patch, start } = insertLines(model, at, body)
  const remove: Patch = { from: node.lineStart, to: node.subtreeEnd, insert: '' }
  // Removal always lies fully before or fully after the insertion point (target is outside it).
  const newStart = remove.to <= at ? start - (remove.to - remove.from) : start
  const patches = [patch, remove].sort((a, b) => a.from - b.from || a.to - b.to)
  return {
    ok: true,
    patches,
    expect: (before) => {
      const t = clone(requireBefore(before))
      const all = preorder(t)
      const moving = all[node.index]
      const oldParent = all[node.parent]
      oldParent.children.splice(oldParent.children.indexOf(moving), 1)
      all[target.index].children.push(moving)
      return t
    },
    ...selectLater(model, patches, newStart)
  }
}

/** Resolves `select` lazily from the patched text (the index depends on the final order). */
function selectLater(model: MindmapModel, patches: Patch[], newStart: number): { select?: number } {
  const next = applyPatches(model.text, patches)
  const idx = indexAtLineStart(next, newStart)
  return idx === undefined ? {} : { select: idx }
}

/** Swaps the node (with its subtree) with its previous (-1) or next (+1) sibling. */
export function moveSibling(
  model: MindmapModel,
  args: { index: number; dir: -1 | 1 }
): MindmapOpResult {
  const node = nodeAt(model, args.index)
  if (!node) return fail('Node not found.')
  if (node.parent < 0) return noop('The root has no siblings.')
  const siblings = model.nodes[node.parent].children
  const pos = siblings.indexOf(node.index)
  const otherIdx = siblings[pos + args.dir]
  if (otherIdx === undefined) return noop(args.dir < 0 ? 'Already first.' : 'Already last.')
  const first = model.nodes[Math.min(node.index, otherIdx)]
  const second = model.nodes[Math.max(node.index, otherIdx)]
  const blockFirst = renderBlock(model, first, second.indent)
  const blockSecond = renderBlock(model, second, first.indent)
  const eolFirst = eolOf(blockFirst)
  const eolSecond = eolOf(blockSecond)
  const gap = model.text.slice(first.subtreeEnd, second.lineStart)
  const insert =
    blockSecond.slice(0, blockSecond.length - eolSecond.length) +
    eolFirst +
    gap +
    blockFirst.slice(0, blockFirst.length - eolFirst.length) +
    eolSecond
  return {
    ok: true,
    patches: [{ from: first.lineStart, to: second.subtreeEnd, insert }],
    select: args.dir < 0 ? first.index : first.index + subtreeSize(second),
    expect: (before) => {
      const t = clone(requireBefore(before))
      const all = preorder(t)
      const parent = all[node.parent]
      const a = parent.children.indexOf(all[node.index])
      const b = a + args.dir
      ;[parent.children[a], parent.children[b]] = [parent.children[b], parent.children[a]]
      return t
    }
  }
}

export function setShape(
  model: MindmapModel,
  args: { index: number; shape: MindmapShape }
): MindmapOpResult {
  const node = nodeAt(model, args.index)
  if (!node) return fail('Node not found.')
  if (node.shape === args.shape) return noop('Shape unchanged.')
  const delim = SHAPE_DELIMS[args.shape]
  const { text } = model
  let patch: Patch
  let idless: boolean
  if (args.shape === 'default') {
    if (node.quote === 'markdown')
      return fail('Markdown text needs a shape; it cannot be unshaped.')
    const enc = encodeText('default', 'none', node.text, model.eol)
    if (!enc.ok) return fail(enc.reason)
    patch = { from: node.headFrom, to: node.closeTo, insert: enc.insert }
    idless = true
  } else if (node.shape === 'default') {
    const enc = encodeText(args.shape, 'none', node.text, model.eol)
    if (!enc.ok) return fail(enc.reason)
    patch = {
      from: node.headFrom,
      to: node.textTo,
      insert: delim.open + enc.insert + delim.close
    }
    idless = true
  } else {
    const inner = text.slice(node.openFrom + openLen(node), node.closeTo - closeLen(node))
    patch = {
      from: node.openFrom,
      to: node.closeTo,
      insert: delim.open + inner + delim.close
    }
    idless = node.id.trim() === ''
  }
  const type = MINDMAP_TYPE[args.shape]
  const descr = node.quote === 'markdown' ? node.text.replace(/\r\n/g, '\n') : node.text
  return {
    ok: true,
    patches: [patch],
    select: node.index,
    expect: (before) => {
      const t = clone(requireBefore(before))
      const n = preorder(t)[node.index]
      n.type = type
      if (idless || args.shape === 'default') n.nodeId = descr
      return t
    }
  }
}

/** Width of the opening delimiter of an already-shaped node (text between is `inner`). */
function openLen(node: MindmapNode): number {
  const textStart =
    node.quote === 'markdown'
      ? node.textFrom - 2
      : node.quote === 'string'
        ? node.textFrom - 1
        : node.textFrom
  return textStart - node.openFrom
}

function closeLen(node: MindmapNode): number {
  const textEnd =
    node.quote === 'markdown'
      ? node.textTo + 2
      : node.quote === 'string'
        ? node.textTo + 1
        : node.textTo
  return node.closeTo - textEnd
}

export const mindmapOps = {
  addRoot,
  setText,
  addChild,
  addSibling,
  deleteNode,
  moveNode,
  moveSibling,
  setShape
}

export type MindmapOps = typeof mindmapOps
