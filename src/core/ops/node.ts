import {
  isKnownShape,
  shortShapeName,
  type NodeDeclarationRef,
  type NodeShapeToken,
  type Statement,
  type TextRange
} from '../flow'
import type { Patch } from '../patch'
import {
  buildDeleteStatementPatch,
  buildInsertAfterPatch,
  buildInsertBeforePatch,
  detectIndent,
  detectLineEnding,
  escapeLabelText,
  formatNodeLabel,
  getLineIndent,
  needsQuoting,
  nextNodeId,
  reindexLinkStyles
} from './shared'
import type { OpContext, OpResult } from './types'

export type FlowDirection = 'TB' | 'TD' | 'BT' | 'LR' | 'RL'

const VALID_DIRECTIONS: Record<string, true> = {
  TB: true,
  TD: true,
  BT: true,
  LR: true,
  RL: true
}

const DIRECTION_DB_MAP: Record<string, string> = {
  TB: 'TB',
  TD: 'TB',
  BT: 'BT',
  LR: 'LR',
  RL: 'RL'
}

interface ResolvedShape {
  /** Canonical Mermaid short name; what gets written to `@{ shape: ... }` and expected in the db. */
  short: string
  /** Bracket syntax when the shape has one. */
  bracket?: { open: string; close: string }
}

const BRACKET_SHAPES: Record<string, { open: string; close: string }> = {
  rect: { open: '[', close: ']' },
  rounded: { open: '(', close: ')' },
  stadium: { open: '([', close: '])' },
  'fr-rect': { open: '[[', close: ']]' },
  cyl: { open: '[(', close: ')]' },
  circle: { open: '((', close: '))' },
  'dbl-circ': { open: '(((', close: ')))' },
  diam: { open: '{', close: '}' },
  hex: { open: '{{', close: '}}' },
  'lean-r': { open: '[/', close: '/]' },
  'lean-l': { open: '[\\', close: '\\]' },
  'trap-b': { open: '[/', close: '\\]' },
  'trap-t': { open: '[\\', close: '/]' },
  odd: { open: '>', close: ']' }
}

function resolveShape(name: string): ResolvedShape | undefined {
  if (typeof name !== 'string' || !isKnownShape(name)) return undefined
  const short = shortShapeName(name)
  return { short, bracket: BRACKET_SHAPES[short] }
}

function quoteYaml(value: string): string {
  return `"${escapeLabelText(value)}"`
}

function formatMetaBlock(entries: readonly (readonly [string, string])[]): string {
  return `@{ ${entries.map(([k, v]) => `${k}: ${v}`).join(', ')} }`
}

function formatYamlLabel(label: string): string {
  if (label.length === 0) return '" "'
  const safe = escapeLabelText(label)
  const needsQuotes =
    needsQuoting(safe) ||
    safe.includes(',') ||
    /^(?:true|false|null|yes|no|on|off|~)$/i.test(safe) ||
    /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(safe)
  return needsQuotes ? `"${safe}"` : safe
}

function sortPatches(patches: Patch[]): Patch[] {
  return [...patches].sort((a, b) => a.from - b.from || a.to - b.to)
}

function findFirstMentionStmtIndex(ctx: OpContext, id: string): number {
  const node = ctx.model.nodes.get(id)
  let best = Number.POSITIVE_INFINITY
  if (node && node.declarations.length > 0) {
    best = Math.min(best, node.declarations[0].stmtIndex)
  }
  for (const st of ctx.model.styles) {
    if (st.targetId === id) best = Math.min(best, st.stmtIndex)
  }
  for (const ca of ctx.model.classAssignments) {
    if (ca.nodeIds.includes(id)) best = Math.min(best, ca.stmtIndex)
  }
  for (let i = 0; i < ctx.statements.length; i++) {
    const s = ctx.statements[i]
    if (s.kind === 'click' && s.nodeIds.includes(id)) {
      best = Math.min(best, i)
      break
    }
  }
  return Number.isFinite(best) ? best : -1
}

function findLastRelatedStmtIndex(ctx: OpContext, id: string): number {
  const node = ctx.model.nodes.get(id)
  if (node && node.declarations.length > 0) {
    return node.declarations[node.declarations.length - 1].stmtIndex
  }
  let last = -1
  for (const st of ctx.model.styles) {
    if (st.targetId === id) last = Math.max(last, st.stmtIndex)
  }
  for (const ca of ctx.model.classAssignments) {
    if (ca.nodeIds.includes(id)) last = Math.max(last, ca.stmtIndex)
  }
  for (let i = 0; i < ctx.statements.length; i++) {
    const s = ctx.statements[i]
    if (s.kind === 'click' && s.nodeIds.includes(id)) {
      last = Math.max(last, i)
    }
  }
  return last
}

function findTrailingClassDefIndex(statements: readonly Statement[]): number {
  let lastGraphIdx = -1
  for (let i = 0; i < statements.length; i++) {
    const k = statements[i].kind
    if (
      k === 'nodeDecl' ||
      k === 'edgeChain' ||
      k === 'subgraphStart' ||
      k === 'subgraphEnd' ||
      k === 'direction'
    ) {
      lastGraphIdx = i
    }
  }
  for (let i = lastGraphIdx + 1; i < statements.length; i++) {
    if (statements[i].kind === 'classDef') return i
  }
  return -1
}

function buildMetadataEntryInsertPatch(
  text: string,
  metadataRange: TextRange,
  entries: readonly (readonly [key: string, formattedValue: string])[],
  eol: string
): Patch | null {
  const rawBlock = text.slice(metadataRange.start, metadataRange.end)
  if (!rawBlock.startsWith('@{') || !rawBlock.endsWith('}')) return null
  const inner = rawBlock.slice(2, -1)
  const trimmedEndLen = inner.replace(/[ \t\r\n]+$/, '').length
  const insertPos = metadataRange.start + 2 + trimmedEndLen

  if (trimmedEndLen === 0) {
    return {
      from: insertPos,
      to: insertPos,
      insert: ` ${entries.map(([k, v]) => `${k}: ${v}`).join(', ')} `
    }
  }

  const isMultiline = inner.includes('\n') || inner.includes('\r')
  const hasComma = inner.includes(',')
  if (isMultiline && !hasComma) {
    const lineIndent = getLineIndent(text, insertPos)
    return {
      from: insertPos,
      to: insertPos,
      insert: entries.map(([k, v]) => `${eol}${lineIndent}${k}: ${v}`).join('')
    }
  }

  return {
    from: insertPos,
    to: insertPos,
    insert: entries.map(([k, v]) => `, ${k}: ${v}`).join('')
  }
}

function buildMetadataLabelPatch(text: string, labelRange: TextRange, label: string): Patch {
  const formatted = formatYamlLabel(label)
  const prevChar = labelRange.start > 0 ? text[labelRange.start - 1] : ''
  const nextChar = labelRange.end < text.length ? text[labelRange.end] : ''
  if ((prevChar === '"' && nextChar === '"') || (prevChar === "'" && nextChar === "'")) {
    return {
      from: labelRange.start - 1,
      to: labelRange.end + 1,
      insert: formatted
    }
  }
  let lineBack = labelRange.start
  while (lineBack > 0 && text[lineBack - 1] !== ':' && text[lineBack - 1] !== '{') {
    lineBack--
  }
  const between = text.slice(lineBack, labelRange.start)
  if (/^[ \t]*[|>][ \t]*(?:\r?\n)/.test(between)) {
    return {
      from: lineBack,
      to: labelRange.end,
      insert: ` ${formatted}`
    }
  }
  return {
    from: labelRange.start,
    to: labelRange.end,
    insert: formatted
  }
}

/**
 * Rename the effective label of an existing node while preserving its shape, `:::cls`, and `@{}`.
 * If the node has no label declaration, appends `id[label]` right after the first statement
 * mentioning it (or inserts `label:` into its `@{}` block if it has metadata without label).
 */
export function renameLabel(ctx: OpContext, args: { id: string; label: string }): OpResult {
  const { id, label } = args
  const node = ctx.model.nodes.get(id)
  if (!node) {
    return { ok: false, reason: `Node "${id}" not found` }
  }
  if (label.trim().length === 0) {
    return { ok: false, reason: 'Label must not be empty' }
  }
  const expectedDbLabel = escapeLabelText(label)

  let effectiveDecl: NodeDeclarationRef | undefined
  for (let i = node.declarations.length - 1; i >= 0; i--) {
    const d = node.declarations[i]
    if (d.token.metadata?.label !== undefined || d.token.label !== undefined) {
      effectiveDecl = d
      break
    }
  }

  if (effectiveDecl) {
    if (node.label === expectedDbLabel) {
      return { ok: true, patches: [], expectation: {}, selection: { nodes: [id] } }
    }

    const md = effectiveDecl.token.metadata
    if (md?.labelRange !== undefined) {
      const patch = buildMetadataLabelPatch(ctx.text, md.labelRange, label)
      return {
        ok: true,
        patches: [patch],
        expectation: { labelChanges: { [id]: expectedDbLabel } },
        selection: { nodes: [id] }
      }
    }

    const targetRange = effectiveDecl.token.rawLabelRange ?? effectiveDecl.labelRange
    if (targetRange) {
      return {
        ok: true,
        patches: [
          {
            from: targetRange.start,
            to: targetRange.end,
            insert: formatNodeLabel(label)
          }
        ],
        expectation: { labelChanges: { [id]: expectedDbLabel } },
        selection: { nodes: [id] }
      }
    }
  }

  let metadataDecl: NodeDeclarationRef | undefined
  for (let i = node.declarations.length - 1; i >= 0; i--) {
    if (node.declarations[i].metadataRange) {
      metadataDecl = node.declarations[i]
      break
    }
  }
  const eol = detectLineEnding(ctx.text)
  if (metadataDecl?.metadataRange) {
    const patch = buildMetadataEntryInsertPatch(
      ctx.text,
      metadataDecl.metadataRange,
      [['label', formatYamlLabel(label)]],
      eol
    )
    if (patch) {
      return {
        ok: true,
        patches: [patch],
        expectation: { labelChanges: { [id]: expectedDbLabel } },
        selection: { nodes: [id] }
      }
    }
  }

  const firstStmtIdx = findFirstMentionStmtIndex(ctx, id)
  if (firstStmtIdx < 0) {
    return { ok: false, reason: `Cannot find statement mentioning "${id}"` }
  }
  const indent = detectIndent(ctx, firstStmtIdx)
  const declText = `${id}[${formatNodeLabel(label)}]`
  const patch = buildInsertAfterPatch(ctx, firstStmtIdx, declText, indent)

  const expectation =
    node.shape === 'default'
      ? { labelChanges: { [id]: expectedDbLabel }, shapeChanges: { [id]: 'rect' } }
      : { labelChanges: { [id]: expectedDbLabel } }

  return {
    ok: true,
    patches: [patch],
    expectation,
    selection: { nodes: [id] }
  }
}

/**
 * Add a new node with auto-generated id `N1..`, defaulting to shape `rect` and label `'New node'`.
 * When `after` is given, inserts right after `after`'s last related statement and also adds
 * `after --> N#` in the same insertion (reindexing `linkStyle` statements).
 * Without `after`, inserts before the trailing `classDef` block or at the end.
 */
export function addNode(
  ctx: OpContext,
  args: { after?: string; shape?: string; label?: string } = {}
): OpResult {
  if (ctx.model.headerStmtIndex === undefined) {
    return { ok: false, reason: 'No flowchart header found' }
  }

  const target = resolveShape(args.shape ?? 'rect')
  if (!target) {
    return { ok: false, reason: `Unknown shape "${String(args.shape)}"` }
  }

  const label = args.label ?? 'New node'
  if (label.trim().length === 0) {
    return { ok: false, reason: 'Label must not be empty' }
  }
  const expectedDbLabel = escapeLabelText(label)

  if (args.after !== undefined && !ctx.model.nodes.has(args.after)) {
    return { ok: false, reason: `Node "${args.after}" not found` }
  }

  const newId = nextNodeId(ctx)
  const nodeDeclLine = target.bracket
    ? `${newId}${target.bracket.open}${formatNodeLabel(label)}${target.bracket.close}`
    : `${newId}${formatMetaBlock([
        ['shape', target.short],
        ['label', quoteYaml(label)]
      ])}`
  const eol = detectLineEnding(ctx.text)

  if (args.after !== undefined) {
    const afterId = args.after
    const anchorStmtIdx = findLastRelatedStmtIndex(ctx, afterId)
    if (anchorStmtIdx < 0) {
      return { ok: false, reason: `Cannot find statement for "${afterId}"` }
    }
    const indent = detectIndent(ctx, anchorStmtIdx)
    const combinedBody = `${nodeDeclLine}${eol}${indent}${afterId} --> ${newId}`
    const insertPatch = buildInsertAfterPatch(ctx, anchorStmtIdx, combinedBody, indent)

    let insertedEdgeIndex = 0
    for (const edge of ctx.model.edges) {
      if (edge.stmtIndex <= anchorStmtIdx) {
        insertedEdgeIndex++
      }
    }
    const oldToNew = new Map<number, number | null>()
    for (let i = 0; i < ctx.model.edges.length; i++) {
      oldToNew.set(i, i >= insertedEdgeIndex ? i + 1 : i)
    }
    const { patches: lsPatches, linkStyleMapping } = reindexLinkStyles(ctx, oldToNew)

    return {
      ok: true,
      patches: sortPatches([insertPatch, ...lsPatches]),
      expectation: {
        addedNodes: [newId],
        addedEdges: [{ from: afterId, to: newId, type: 'arrow_point', stroke: 'normal' }],
        labelChanges: { [newId]: expectedDbLabel },
        shapeChanges: { [newId]: target.short },
        linkStyleMapping
      },
      selection: { nodes: [newId] }
    }
  }

  const classDefIdx = findTrailingClassDefIndex(ctx.statements)
  let insertPatch: Patch
  if (classDefIdx !== -1) {
    let prevIdx = classDefIdx - 1
    while (prevIdx >= 0 && ctx.statements[prevIdx].kind === 'blank') {
      prevIdx--
    }
    if (prevIdx >= 0) {
      const indent = detectIndent(ctx, prevIdx)
      insertPatch = buildInsertAfterPatch(ctx, prevIdx, nodeDeclLine, indent)
    } else {
      const indent = detectIndent(ctx, classDefIdx)
      insertPatch = buildInsertBeforePatch(ctx, classDefIdx, nodeDeclLine, indent)
    }
  } else {
    let lastIdx = ctx.statements.length - 1
    while (lastIdx > 0 && ctx.statements[lastIdx].kind === 'blank') {
      lastIdx--
    }
    const indent = detectIndent(ctx, lastIdx)
    insertPatch = buildInsertAfterPatch(ctx, lastIdx, nodeDeclLine, indent)
  }

  return {
    ok: true,
    patches: [insertPatch],
    expectation: {
      addedNodes: [newId],
      labelChanges: { [newId]: expectedDbLabel },
      shapeChanges: { [newId]: target.short }
    },
    selection: { nodes: [newId] }
  }
}

/**
 * Change a node's shape to any Mermaid 12 shape (short name or alias):
 * 1. Bracket declaration -> bracket shapes swap brackets (keeping label, `:::cls`, `@{}`); other
 *    shapes move the label into `@{ shape: x, label: "..." }`;
 * 2. `@{ shape: x }` -> edit the shape value; a metadata block that only holds shape/label is
 *    folded back into bracket syntax when the new shape has one;
 * 3. Bare id -> add a declaration after the first statement mentioning it.
 * Repeated declarations edit the effective (last) shape declaration.
 */
export function setShape(ctx: OpContext, args: { id: string; shape: string }): OpResult {
  const { id } = args
  const node = ctx.model.nodes.get(id)
  if (!node) {
    return { ok: false, reason: `Node "${id}" not found` }
  }
  const target = resolveShape(args.shape)
  if (!target) {
    return { ok: false, reason: `Unknown shape "${String(args.shape)}"` }
  }
  const { short, bracket } = target
  const expectation = { shapeChanges: { [id]: short } }

  let effectiveDecl: NodeDeclarationRef | undefined
  let effectiveShapeToken: NodeShapeToken | undefined
  for (let i = node.declarations.length - 1; i >= 0; i--) {
    const st = node.declarations[i].shapeToken
    if (st) {
      effectiveDecl = node.declarations[i]
      effectiveShapeToken = st
      break
    }
  }

  if (node.shape !== 'default' && shortShapeName(node.shape) === short) {
    return { ok: true, patches: [], expectation: {}, selection: { nodes: [id] } }
  }

  const eol = detectLineEnding(ctx.text)

  if (effectiveDecl && effectiveShapeToken) {
    const token = effectiveDecl.token
    if (effectiveShapeToken.source === 'metadata') {
      const metadata = token.metadata
      const foldsIntoBracket =
        bracket !== undefined &&
        metadata !== undefined &&
        token.openBracketRange === undefined &&
        token.metadataRange !== undefined &&
        Object.keys(metadata.entries).every((k) => k === 'shape' || k === 'label')
      if (bracket && foldsIntoBracket && token.metadataRange) {
        const bracketText = `${bracket.open}${formatNodeLabel(token.label ?? node.label)}${bracket.close}`
        const metaRange = token.metadataRange
        const patches: Patch[] =
          token.idRange.end === metaRange.start
            ? [{ from: metaRange.start, to: metaRange.end, insert: bracketText }]
            : [
                { from: token.idRange.end, to: token.idRange.end, insert: bracketText },
                { from: metaRange.start, to: metaRange.end, insert: '' }
              ]
        return { ok: true, patches, expectation, selection: { nodes: [id] } }
      }
      const shapeRange = metadata?.shapeRange ?? effectiveShapeToken.range
      return {
        ok: true,
        patches: [{ from: shapeRange.start, to: shapeRange.end, insert: short }],
        expectation,
        selection: { nodes: [id] }
      }
    }

    const openRange = effectiveShapeToken.openBracketRange
    const closeRange = effectiveShapeToken.closeBracketRange
    if (openRange && closeRange) {
      if (!bracket) {
        // bracket -> @{ shape, label }: drop the bracket form, put shape/label into metadata
        const label = token.label ?? node.label
        const entries: [string, string][] = [['shape', short]]
        if (token.metadata?.label === undefined) entries.push(['label', quoteYaml(label)])
        const range = effectiveShapeToken.range
        if (token.metadataRange) {
          const insert = buildMetadataEntryInsertPatch(ctx.text, token.metadataRange, entries, eol)
          if (insert) {
            return {
              ok: true,
              patches: sortPatches([{ from: range.start, to: range.end, insert: '' }, insert]),
              expectation,
              selection: { nodes: [id] }
            }
          }
        } else {
          const block = formatMetaBlock(entries)
          const patches: Patch[] =
            range.end === token.range.end
              ? [{ from: range.start, to: range.end, insert: block }]
              : [
                  { from: range.start, to: range.end, insert: '' },
                  { from: token.range.end, to: token.range.end, insert: block }
                ]
          return { ok: true, patches, expectation, selection: { nodes: [id] } }
        }
      } else {
        const rawLabelRange = token.rawLabelRange
        const rawLabelText = rawLabelRange
          ? ctx.text.slice(rawLabelRange.start, rawLabelRange.end)
          : undefined
        const isAlreadyQuoted =
          rawLabelText !== undefined &&
          ((rawLabelText.trim().startsWith('"') && rawLabelText.trim().endsWith('"')) ||
            (rawLabelText.trim().startsWith('"`') && rawLabelText.trim().endsWith('`"')))

        if (
          rawLabelRange &&
          !isAlreadyQuoted &&
          token.label !== undefined &&
          needsQuoting(token.label)
        ) {
          return {
            ok: true,
            patches: [
              {
                from: effectiveShapeToken.range.start,
                to: effectiveShapeToken.range.end,
                insert: `${bracket.open}${formatNodeLabel(token.label)}${bracket.close}`
              }
            ],
            expectation,
            selection: { nodes: [id] }
          }
        }

        return {
          ok: true,
          patches: sortPatches([
            { from: openRange.start, to: openRange.end, insert: bracket.open },
            { from: closeRange.start, to: closeRange.end, insert: bracket.close }
          ]),
          expectation,
          selection: { nodes: [id] }
        }
      }
    }
  }

  let metadataDecl: NodeDeclarationRef | undefined
  for (let i = node.declarations.length - 1; i >= 0; i--) {
    if (node.declarations[i].metadataRange) {
      metadataDecl = node.declarations[i]
      break
    }
  }
  if (metadataDecl?.metadataRange) {
    const patch = buildMetadataEntryInsertPatch(
      ctx.text,
      metadataDecl.metadataRange,
      [['shape', short]],
      eol
    )
    if (patch) {
      return { ok: true, patches: [patch], expectation, selection: { nodes: [id] } }
    }
  }

  const firstStmtIdx = findFirstMentionStmtIndex(ctx, id)
  if (firstStmtIdx < 0) {
    return { ok: false, reason: `Cannot find statement mentioning "${id}"` }
  }
  const indent = detectIndent(ctx, firstStmtIdx)
  const labelEntries: [string, string][] =
    node.label !== id ? [['label', quoteYaml(node.label)]] : []
  const declLine = bracket
    ? `${id}${bracket.open}${formatNodeLabel(node.label)}${bracket.close}`
    : `${id}${formatMetaBlock([['shape', short], ...labelEntries])}`
  const patch = buildInsertAfterPatch(ctx, firstStmtIdx, declLine, indent)

  return { ok: true, patches: [patch], expectation, selection: { nodes: [id] } }
}

/**
 * Change the flowchart direction token in the header (or insert it if the header omitted it).
 */
export function setDirection(ctx: OpContext, args: { direction: FlowDirection }): OpResult {
  const { direction } = args
  if (!Object.hasOwn(VALID_DIRECTIONS, direction)) {
    return { ok: false, reason: `Invalid direction "${String(direction)}"` }
  }
  if (ctx.model.headerStmtIndex === undefined) {
    return { ok: false, reason: 'No flowchart header found' }
  }
  const headerStmt = ctx.statements[ctx.model.headerStmtIndex]
  if (headerStmt.kind !== 'header') {
    return { ok: false, reason: 'Invalid flowchart header statement' }
  }

  const expectedDbDir = DIRECTION_DB_MAP[direction]
  if (headerStmt.directionRange) {
    if (headerStmt.directionToken === direction) {
      return { ok: true, patches: [], expectation: {} }
    }
    return {
      ok: true,
      patches: [
        {
          from: headerStmt.directionRange.start,
          to: headerStmt.directionRange.end,
          insert: direction
        }
      ],
      expectation: { direction: expectedDbDir }
    }
  }

  const insertPos = headerStmt.bodyStart + headerStmt.diagramKeyword.length
  return {
    ok: true,
    patches: [
      {
        from: insertPos,
        to: insertPos,
        insert: ` ${direction}`
      }
    ],
    expectation: { direction: expectedDbDir }
  }
}

/**
 * Assign or clear a CSS class on one or more nodes:
 * - Non-null `className`:
 *   - On declaration with `:::x`: replace `:::x` with `:::c`;
 *   - On declaration without `:::x`: append `:::c` (before `@{}` if present);
 *   - On node with no declaration: add `class id c` after last `class` statement or before `classDef` block.
 * - `className === null`:
 *   - Remove `:::` shorthand from all declarations of `id`, and remove `id` from `class ...` statements
 *     (deleting the `class` statement if no node ids remain).
 */
export function assignClass(
  ctx: OpContext,
  args: { ids: string[]; className: string | null }
): OpResult {
  const uniqueIds = [...new Set(args.ids)]
  if (uniqueIds.length === 0) {
    return { ok: false, reason: 'No node ids provided' }
  }
  for (const id of uniqueIds) {
    if (!ctx.model.nodes.has(id)) {
      return { ok: false, reason: `Node "${id}" not found` }
    }
  }

  const { className } = args
  if (className !== null) {
    if (className.length === 0 || /[\s;,]/.test(className)) {
      return { ok: false, reason: `Invalid class name "${className}"` }
    }
  }

  const patches: Patch[] = []
  const classChanges: Record<string, { exact: string[] }> = {}

  if (className === null) {
    const removeSet = new Set(uniqueIds)

    const removedCountPerNode = new Map<string, Map<string, number>>()
    const addRemoved = (id: string, cls: string): void => {
      let map = removedCountPerNode.get(id)
      if (!map) {
        map = new Map()
        removedCountPerNode.set(id, map)
      }
      map.set(cls, (map.get(cls) ?? 0) + 1)
    }

    for (const id of uniqueIds) {
      const node = ctx.model.nodes.get(id)!
      for (const decl of node.declarations) {
        if (decl.classRange && decl.token.className) {
          patches.push({
            from: decl.classRange.start,
            to: decl.classRange.end,
            insert: ''
          })
          addRemoved(id, decl.token.className)
        }
      }
    }

    for (const ca of ctx.model.classAssignments) {
      if (!ca.nodeIds.some((nid) => removeSet.has(nid))) continue

      const survivingIds: string[] = []
      for (const nid of ca.nodeIds) {
        if (removeSet.has(nid)) {
          addRemoved(nid, ca.className)
        } else {
          survivingIds.push(nid)
        }
      }

      if (survivingIds.length === 0) {
        patches.push(buildDeleteStatementPatch(ctx, ca.stmtIndex))
      } else if (ca.nodeIdRanges.length > 0) {
        patches.push({
          from: ca.nodeIdRanges[0].start,
          to: ca.nodeIdRanges[ca.nodeIdRanges.length - 1].end,
          insert: survivingIds.join(',')
        })
      }
    }

    for (const id of uniqueIds) {
      const node = ctx.model.nodes.get(id)!
      const remMap = removedCountPerNode.get(id)
      if (!remMap || remMap.size === 0) continue
      const remaining: string[] = []
      const counts = new Map(remMap)
      for (const cls of node.classes) {
        const c = counts.get(cls) ?? 0
        if (c > 0) {
          counts.set(cls, c - 1)
        } else {
          remaining.push(cls)
        }
      }
      classChanges[id] = { exact: remaining }
    }

    return {
      ok: true,
      patches: sortPatches(patches),
      expectation: Object.keys(classChanges).length > 0 ? { classChanges } : {},
      selection: { nodes: uniqueIds }
    }
  }

  const noDeclIds: string[] = []

  for (const id of uniqueIds) {
    const node = ctx.model.nodes.get(id)!
    if (node.declarations.length === 0) {
      noDeclIds.push(id)
      continue
    }

    let declWithClass: NodeDeclarationRef | undefined
    for (let i = node.declarations.length - 1; i >= 0; i--) {
      if (node.declarations[i].classRange) {
        declWithClass = node.declarations[i]
        break
      }
    }

    if (declWithClass?.classRange) {
      const oldCls = declWithClass.token.className
      if (oldCls === className) {
        continue
      }
      patches.push({
        from: declWithClass.classRange.start,
        to: declWithClass.classRange.end,
        insert: `:::${className}`
      })
      const nextClasses = [...node.classes]
      if (oldCls !== undefined) {
        const idx = nextClasses.lastIndexOf(oldCls)
        if (idx !== -1) nextClasses.splice(idx, 1, className)
        else nextClasses.push(className)
      } else {
        nextClasses.push(className)
      }
      classChanges[id] = { exact: nextClasses }
      continue
    }

    let targetDecl = node.declarations[0]
    for (let i = node.declarations.length - 1; i >= 0; i--) {
      const d = node.declarations[i]
      if (d.labelRange || d.shapeToken || d.metadataRange) {
        targetDecl = d
        break
      }
    }

    const insertPos = targetDecl.token.shapeRange
      ? targetDecl.token.shapeRange.end
      : targetDecl.idRange.end
    patches.push({
      from: insertPos,
      to: insertPos,
      insert: `:::${className}`
    })
    classChanges[id] = { exact: [...node.classes, className] }
  }

  if (noDeclIds.length > 0) {
    let minMentionStmtIdx = 0
    for (const id of noDeclIds) {
      minMentionStmtIdx = Math.max(minMentionStmtIdx, findFirstMentionStmtIndex(ctx, id))
      const node = ctx.model.nodes.get(id)!
      classChanges[id] = { exact: [...node.classes, className] }
    }

    const classLine = `class ${noDeclIds.join(',')} ${className}`
    const lastClassIdx =
      ctx.model.classAssignments.length > 0
        ? ctx.model.classAssignments[ctx.model.classAssignments.length - 1].stmtIndex
        : -1

    if (lastClassIdx >= minMentionStmtIdx) {
      const indent = detectIndent(ctx, lastClassIdx)
      patches.push(buildInsertAfterPatch(ctx, lastClassIdx, classLine, indent))
    } else {
      const classDefIdx = findTrailingClassDefIndex(ctx.statements)
      if (classDefIdx > minMentionStmtIdx) {
        let prevIdx = classDefIdx - 1
        while (prevIdx > minMentionStmtIdx && ctx.statements[prevIdx].kind === 'blank') {
          prevIdx--
        }
        const indent = detectIndent(ctx, prevIdx)
        patches.push(buildInsertAfterPatch(ctx, prevIdx, classLine, indent))
      } else {
        let lastIdx = ctx.statements.length - 1
        while (lastIdx > minMentionStmtIdx && ctx.statements[lastIdx].kind === 'blank') {
          lastIdx--
        }
        const indent = detectIndent(ctx, lastIdx)
        patches.push(buildInsertAfterPatch(ctx, lastIdx, classLine, indent))
      }
    }
  }

  return {
    ok: true,
    patches: sortPatches(patches),
    expectation: Object.keys(classChanges).length > 0 ? { classChanges } : {},
    selection: { nodes: uniqueIds }
  }
}
