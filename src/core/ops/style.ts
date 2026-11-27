import type { ClassDefStatement, LinkStyleStatement, StyleModel, StyleStatement } from '../flow'
import type { Patch } from '../patch'
import {
  buildDeleteStatementPatch,
  buildInsertAfterPatch,
  buildInsertBeforePatch,
  computeSubgraphScopes,
  detectIndent,
  getStatementIndent
} from './shared'
import type { OpContext, OpResult } from './types'

export interface StyleProps {
  fill?: string
  stroke?: string
  color?: string
  'stroke-width'?: string
  'stroke-dasharray'?: string
}

/** Node style props where `null` removes that declaration from the node's `style` statement. */
export type NodeStyleProps = { [K in KnownStyleKey]?: string | null }

export const KNOWN_STYLE_KEYS = [
  'fill',
  'stroke',
  'color',
  'stroke-width',
  'stroke-dasharray'
] as const

type KnownStyleKey = (typeof KNOWN_STYLE_KEYS)[number]

interface ParsedDecl {
  sepBefore: string
  rawKey: string
  colonPart: string
  key: string
  value: string
  rawEntry: string
}

function sortPatches(patches: Patch[]): Patch[] {
  return [...patches].sort((a, b) => a.from - b.from || a.to - b.to)
}

function validateStyleProps(props: StyleProps): string | null {
  for (const key of KNOWN_STYLE_KEYS) {
    const val = props[key]
    if (val === undefined) continue
    if (typeof val !== 'string') {
      return `Invalid value for style property "${key}"`
    }
    const trimmed = val.trim()
    if (trimmed.length === 0) {
      return `Style property "${key}" must not be empty`
    }
    if (/[,;\r\n]/.test(trimmed)) {
      return `Style property "${key}" contains forbidden characters`
    }
  }
  return null
}

export function parseStyleDeclarations(raw: string): { entries: ParsedDecl[]; defaultSep: string } {
  const entries: ParsedDecl[] = []
  let i = 0
  let sepBefore = ''
  let sawSpaceAfterComma = false
  let sawComma = false

  while (i < raw.length) {
    const commaIdx = raw.indexOf(',', i)
    const segEnd = commaIdx === -1 ? raw.length : commaIdx
    const segment = raw.slice(i, segEnd)
    const leadingMatch = segment.match(/^[ \t]*/)
    const leadingWs = leadingMatch ? leadingMatch[0] : ''
    const trailingMatch = segment.match(/[ \t]*$/)
    const trailingWs = trailingMatch ? trailingMatch[0] : ''
    const trimmed = segment.slice(leadingWs.length, segment.length - trailingWs.length)

    if (entries.length > 0) {
      sawComma = true
      if (leadingWs.length > 0) sawSpaceAfterComma = true
    }

    if (trimmed.length > 0) {
      const colonIdx = trimmed.indexOf(':')
      if (colonIdx !== -1) {
        const rawKey = trimmed.slice(0, colonIdx)
        const afterColon = trimmed.slice(colonIdx + 1)
        const colonWsMatch = afterColon.match(/^[ \t]*/)
        const colonWs = colonWsMatch ? colonWsMatch[0] : ''
        const value = afterColon.slice(colonWs.length)
        entries.push({
          sepBefore: entries.length === 0 ? '' : sepBefore,
          rawKey,
          colonPart: `:${colonWs}`,
          key: rawKey.trim(),
          value,
          rawEntry: trimmed
        })
      } else {
        entries.push({
          sepBefore: entries.length === 0 ? '' : sepBefore,
          rawKey: '',
          colonPart: '',
          key: '',
          value: trimmed,
          rawEntry: trimmed
        })
      }
    }

    if (commaIdx === -1) break
    // Look ahead for separator style on next entry
    let wsAfter = ''
    let k = commaIdx + 1
    while (k < raw.length && (raw[k] === ' ' || raw[k] === '\t')) {
      wsAfter += raw[k]
      k++
    }
    sepBefore = `,${wsAfter}`
    i = commaIdx + 1
  }

  return {
    entries,
    defaultSep: sawComma && sawSpaceAfterComma ? ', ' : ','
  }
}

function serializeEntries(entries: readonly ParsedDecl[]): string {
  if (entries.length === 0) return ''
  let out = entries[0].rawEntry
  for (let i = 1; i < entries.length; i++) {
    const sep = entries[i].sepBefore || ','
    out += `${sep}${entries[i].rawEntry}`
  }
  return out
}

function mergeStyleProps(existingStyles: string, props: StyleProps): string {
  const { entries, defaultSep } = parseStyleDeclarations(existingStyles)
  const updated = new Map<string, string>()

  for (const key of KNOWN_STYLE_KEYS) {
    const val = props[key]
    if (val !== undefined) {
      updated.set(key, val.trim())
    }
  }

  const seenKeys = new Set<string>()
  const nextEntries: ParsedDecl[] = []

  for (const entry of entries) {
    if (entry.key && updated.has(entry.key)) {
      if (seenKeys.has(entry.key)) {
        // Deduplicate repeated entries for an updated key
        continue
      }
      seenKeys.add(entry.key)
      const nextVal = updated.get(entry.key)!
      nextEntries.push({
        ...entry,
        value: nextVal,
        rawEntry: `${entry.rawKey}${entry.colonPart}${nextVal}`
      })
    } else {
      nextEntries.push(entry)
    }
  }

  for (const key of KNOWN_STYLE_KEYS) {
    const val = updated.get(key)
    if (val !== undefined && !seenKeys.has(key)) {
      nextEntries.push({
        sepBefore: nextEntries.length === 0 ? '' : defaultSep,
        rawKey: key,
        colonPart: ':',
        key,
        value: val,
        rawEntry: `${key}:${val}`
      })
    }
  }

  return serializeEntries(nextEntries)
}

export function removeStyleKeys(existingStyles: string, keys: readonly string[]): string {
  const { entries } = parseStyleDeclarations(existingStyles)
  const drop = new Set(keys)
  const remaining = entries.filter((entry) => !drop.has(entry.key))
  return remaining.length === entries.length ? existingStyles : serializeEntries(remaining)
}

function removeKnownStyleProps(existingStyles: string): string {
  return removeStyleKeys(existingStyles, KNOWN_STYLE_KEYS)
}

export function toNormalizedDeclList(styles: string): string[] {
  const { entries } = parseStyleDeclarations(styles)
  return entries.map((e) => (e.key ? `${e.key}:${e.value.trim()}` : e.rawEntry))
}

function findLastStatementIndex(ctx: OpContext, predicate: (idx: number) => boolean): number {
  for (let i = ctx.statements.length - 1; i >= 0; i--) {
    if (predicate(i)) return i
  }
  return -1
}

function findLastNonBlankIndex(ctx: OpContext, beforeIndex = ctx.statements.length): number {
  for (let i = beforeIndex - 1; i >= 0; i--) {
    if (ctx.statements[i].kind !== 'blank') return i
  }
  return -1
}

function findTrailingClassDefStart(ctx: OpContext): number {
  let lastGraphIdx = -1
  for (let i = 0; i < ctx.statements.length; i++) {
    const k = ctx.statements[i].kind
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
  for (let i = lastGraphIdx + 1; i < ctx.statements.length; i++) {
    if (ctx.statements[i].kind === 'classDef') return i
  }
  return -1
}

/**
 * Create or update a `classDef` statement.
 * - Existing `classDef`: edits known props in place while keeping unknown props and declaration order;
 *   if shared (`classDef a,b ...`), splits `name` out into its own statement.
 * - New `classDef`: inserts after the last `classDef` statement or at the end of the diagram.
 */
export function upsertClassDef(
  ctx: OpContext,
  args: { name: string; props: StyleProps }
): OpResult {
  if (ctx.model.headerStmtIndex === undefined) {
    return { ok: false, reason: 'No flowchart header found' }
  }

  const name = args.name
  if (!name || /[\s,;]/.test(name)) {
    return { ok: false, reason: `Invalid classDef name "${name}"` }
  }

  const propErr = validateStyleProps(args.props)
  if (propErr) {
    return { ok: false, reason: propErr }
  }

  const existing = ctx.model.classDefs.get(name)
  if (existing) {
    const stmt = ctx.statements[existing.stmtIndex] as ClassDefStatement | undefined
    const nextStyles = mergeStyleProps(existing.styles, args.props)
    if (nextStyles === existing.styles) {
      return { ok: true, patches: [], expectation: {} }
    }

    if (stmt && stmt.kind === 'classDef' && stmt.names.length > 1 && stmt.nameRanges.length > 0) {
      const remainingNames = stmt.names.filter((n) => n !== name)
      if (remainingNames.length > 0) {
        const indent = getStatementIndent(ctx, existing.stmtIndex)
        const patches: Patch[] = [
          {
            from: stmt.nameRanges[0].start,
            to: stmt.nameRanges[stmt.nameRanges.length - 1].end,
            insert: remainingNames.join(',')
          },
          buildInsertAfterPatch(ctx, existing.stmtIndex, `classDef ${name} ${nextStyles}`, indent)
        ]
        return {
          ok: true,
          patches: sortPatches(patches),
          expectation: {}
        }
      }
    }

    if (existing.stylesRange.start === existing.stylesRange.end && stmt) {
      return {
        ok: true,
        patches: [
          {
            from: stmt.bodyStart,
            to: stmt.bodyEnd,
            insert: `classDef ${name} ${nextStyles}`
          }
        ],
        expectation: {}
      }
    }

    return {
      ok: true,
      patches: [
        {
          from: existing.stylesRange.start,
          to: existing.stylesRange.end,
          insert: nextStyles
        }
      ],
      expectation: {}
    }
  }

  const nextStyles = mergeStyleProps('', args.props)
  if (nextStyles.length === 0) {
    return { ok: false, reason: 'At least one style property is required to create classDef' }
  }

  const line = `classDef ${name} ${nextStyles}`
  const lastClassDefIdx = findLastStatementIndex(ctx, (i) => ctx.statements[i].kind === 'classDef')
  const insertPatch =
    lastClassDefIdx !== -1
      ? buildInsertAfterPatch(ctx, lastClassDefIdx, line, getStatementIndent(ctx, lastClassDefIdx))
      : (() => {
          const lastIdx = findLastNonBlankIndex(ctx)
          const targetIdx = lastIdx >= 0 ? lastIdx : ctx.statements.length - 1
          return buildInsertAfterPatch(ctx, targetIdx, line, detectIndent(ctx, targetIdx))
        })()

  return {
    ok: true,
    patches: [insertPatch],
    expectation: {}
  }
}

/**
 * Delete a `classDef` definition and remove all `:::name` shorthands and `class ... name` references.
 */
export function deleteClassDef(ctx: OpContext, args: { name: string }): OpResult {
  const { name } = args
  if (!name || !ctx.model.classDefs.has(name)) {
    return { ok: false, reason: `classDef "${name}" not found` }
  }

  const patches: Patch[] = []
  const removedCountPerNode = new Map<string, number>()
  const addRemoved = (nodeId: string): void => {
    removedCountPerNode.set(nodeId, (removedCountPerNode.get(nodeId) ?? 0) + 1)
  }

  // 1. Delete or edit matching classDef statements
  for (let i = 0; i < ctx.statements.length; i++) {
    const stmt = ctx.statements[i]
    if (stmt.kind !== 'classDef' || !stmt.names.includes(name)) continue
    const remainingNames = stmt.names.filter((n) => n !== name)
    if (remainingNames.length === 0 || stmt.nameRanges.length === 0) {
      patches.push(buildDeleteStatementPatch(ctx, i))
    } else {
      patches.push({
        from: stmt.nameRanges[0].start,
        to: stmt.nameRanges[stmt.nameRanges.length - 1].end,
        insert: remainingNames.join(',')
      })
    }
  }

  // 2. Remove :::name from node declarations
  for (const node of ctx.model.nodes.values()) {
    for (const decl of node.declarations) {
      if (decl.token.className === name && decl.classRange) {
        patches.push({
          from: decl.classRange.start,
          to: decl.classRange.end,
          insert: ''
        })
        addRemoved(node.id)
      }
    }
  }

  // 3. Remove matching `class` statements (or class name from comma-separated className)
  for (const ca of ctx.model.classAssignments) {
    const clsList = ca.className
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
    if (!clsList.includes(name)) continue

    for (const nid of ca.nodeIds) {
      if (ctx.model.nodes.has(nid)) {
        addRemoved(nid)
      }
    }

    const remainingClasses = clsList.filter((c) => c !== name)
    if (remainingClasses.length === 0) {
      patches.push(buildDeleteStatementPatch(ctx, ca.stmtIndex))
    } else {
      patches.push({
        from: ca.classNameRange.start,
        to: ca.classNameRange.end,
        insert: remainingClasses.join(',')
      })
    }
  }

  const classChanges: Record<string, { exact: string[] }> = {}
  for (const [nodeId, count] of removedCountPerNode) {
    const node = ctx.model.nodes.get(nodeId)
    if (!node) continue
    let remainingToRemove = count
    const remaining: string[] = []
    for (const cls of node.classes) {
      if (cls === name && remainingToRemove > 0) {
        remainingToRemove--
      } else {
        remaining.push(cls)
      }
    }
    classChanges[nodeId] = { exact: remaining }
  }

  return {
    ok: true,
    patches: sortPatches(patches),
    expectation: Object.keys(classChanges).length > 0 ? { classChanges } : {}
  }
}

/**
 * Set or clear inline `style id ...` properties on a node.
 * - `props !== null`: merges into existing `style id ...` keeping unknown props & order,
 *   or creates a new `style` statement placed with other `style` statements or before the `classDef` block.
 * - `props === null`: removes known props (`fill`, `stroke`, `color`, `stroke-width`, `stroke-dasharray`),
 *   deleting the `style` statement if no properties remain.
 */
export function setNodeStyle(
  ctx: OpContext,
  args: { id: string; props: NodeStyleProps | null }
): OpResult {
  const { id, props } = args
  if (!ctx.model.nodes.has(id) && !ctx.model.subgraphs.some((sg) => sg.id === id)) {
    return { ok: false, reason: `Node "${id}" not found` }
  }

  const existingStyles = ctx.model.styles.filter((s) => s.targetId === id)

  if (props === null) {
    if (existingStyles.length === 0) {
      return { ok: true, patches: [], expectation: {}, selection: { nodes: [id] } }
    }

    const patches: Patch[] = []
    const expectedDecls: string[] = []
    for (const st of existingStyles) {
      const remaining = removeKnownStyleProps(st.styles)
      if (remaining.length === 0) {
        patches.push(buildDeleteStatementPatch(ctx, st.stmtIndex))
      } else if (remaining !== st.styles) {
        patches.push({
          from: st.stylesRange.start,
          to: st.stylesRange.end,
          insert: remaining
        })
        expectedDecls.push(...toNormalizedDeclList(remaining))
      } else {
        expectedDecls.push(...toNormalizedDeclList(st.styles))
      }
    }

    return {
      ok: true,
      patches: sortPatches(patches),
      expectation: ctx.model.nodes.has(id) ? { styleChanges: { [id]: expectedDecls } } : {},
      selection: { nodes: [id] }
    }
  }

  const setProps: StyleProps = {}
  const removeKeys: KnownStyleKey[] = []
  for (const key of KNOWN_STYLE_KEYS) {
    const val = props[key]
    if (val === null) removeKeys.push(key)
    else if (val !== undefined) setProps[key] = val
  }

  const propErr = validateStyleProps(setProps)
  if (propErr) {
    return { ok: false, reason: propErr }
  }

  if (removeKeys.length > 0 && existingStyles.length === 0 && Object.keys(setProps).length === 0) {
    return { ok: true, patches: [], expectation: {}, selection: { nodes: [id] } }
  }

  if (removeKeys.length > 0 && existingStyles.length > 0) {
    // Remove the keys from every `style id` statement; merge setProps into the last one.
    const patches: Patch[] = []
    const expectedDecls: string[] = []
    let changed = false
    existingStyles.forEach((st, i) => {
      const isLast = i === existingStyles.length - 1
      let next = isLast ? mergeStyleProps(st.styles, setProps) : st.styles
      next = removeStyleKeys(next, removeKeys)
      if (next === st.styles) {
        expectedDecls.push(...toNormalizedDeclList(st.styles))
        return
      }
      changed = true
      if (next.length === 0) {
        patches.push(buildDeleteStatementPatch(ctx, st.stmtIndex))
      } else {
        patches.push({ from: st.stylesRange.start, to: st.stylesRange.end, insert: next })
        expectedDecls.push(...toNormalizedDeclList(next))
      }
    })
    if (!changed) {
      return { ok: true, patches: [], expectation: {}, selection: { nodes: [id] } }
    }
    return {
      ok: true,
      patches: sortPatches(patches),
      expectation: ctx.model.nodes.has(id) ? { styleChanges: { [id]: expectedDecls } } : {},
      selection: { nodes: [id] }
    }
  }
  return applyNodeStyleProps(ctx, id, setProps, existingStyles)
}

function applyNodeStyleProps(
  ctx: OpContext,
  id: string,
  props: StyleProps,
  existingStyles: readonly StyleModel[]
): OpResult {
  if (existingStyles.length > 0) {
    const target = existingStyles[existingStyles.length - 1]
    const nextStyles = mergeStyleProps(target.styles, props)
    if (nextStyles === target.styles) {
      return { ok: true, patches: [], expectation: {}, selection: { nodes: [id] } }
    }
    const expectedDecls: string[] = []
    for (let i = 0; i < existingStyles.length; i++) {
      const s = i === existingStyles.length - 1 ? nextStyles : existingStyles[i].styles
      expectedDecls.push(...toNormalizedDeclList(s))
    }
    const expectation = ctx.model.nodes.has(id) ? { styleChanges: { [id]: expectedDecls } } : {}
    const stmt = ctx.statements[target.stmtIndex] as StyleStatement | undefined
    if (target.stylesRange.start === target.stylesRange.end && stmt) {
      return {
        ok: true,
        patches: [
          {
            from: stmt.bodyStart,
            to: stmt.bodyEnd,
            insert: `style ${id} ${nextStyles}`
          }
        ],
        expectation,
        selection: { nodes: [id] }
      }
    }
    return {
      ok: true,
      patches: [
        {
          from: target.stylesRange.start,
          to: target.stylesRange.end,
          insert: nextStyles
        }
      ],
      expectation,
      selection: { nodes: [id] }
    }
  }

  const nextStyles = mergeStyleProps('', props)
  if (nextStyles.length === 0) {
    return { ok: false, reason: 'At least one style property is required to create style' }
  }

  const line = `style ${id} ${nextStyles}`
  const scopes = computeSubgraphScopes(ctx.statements)

  let insertPatch: Patch
  if (ctx.model.styles.length > 0) {
    let anchorStyleIdx = ctx.model.styles[ctx.model.styles.length - 1].stmtIndex
    for (let i = ctx.model.styles.length - 1; i >= 0; i--) {
      const idx = ctx.model.styles[i].stmtIndex
      if ((scopes[idx] ?? []).length === 0) {
        anchorStyleIdx = idx
        break
      }
    }
    insertPatch = buildInsertAfterPatch(
      ctx,
      anchorStyleIdx,
      line,
      getStatementIndent(ctx, anchorStyleIdx)
    )
  } else {
    const classDefStart = findTrailingClassDefStart(ctx)
    if (classDefStart !== -1) {
      const prevIdx = findLastNonBlankIndex(ctx, classDefStart)
      if (prevIdx >= 0) {
        insertPatch = buildInsertAfterPatch(ctx, prevIdx, line, detectIndent(ctx, prevIdx))
      } else {
        insertPatch = buildInsertBeforePatch(
          ctx,
          classDefStart,
          line,
          detectIndent(ctx, classDefStart)
        )
      }
    } else {
      const lastIdx = findLastNonBlankIndex(ctx)
      const targetIdx = lastIdx >= 0 ? lastIdx : ctx.statements.length - 1
      insertPatch = buildInsertAfterPatch(ctx, targetIdx, line, detectIndent(ctx, targetIdx))
    }
  }

  return {
    ok: true,
    patches: [insertPatch],
    expectation: ctx.model.nodes.has(id)
      ? { styleChanges: { [id]: toNormalizedDeclList(nextStyles) } }
      : {},
    selection: { nodes: [id] }
  }
}

function buildFullIndexMap(edgeCount: number): Record<number, number | null> {
  const indexMap: Record<number, number | null> = {}
  for (let i = 0; i < edgeCount; i++) {
    indexMap[i] = i
  }
  return indexMap
}

function buildLinkStyleLine(
  index: number,
  interpolate: string | undefined,
  styles: string
): string {
  const interpPart = interpolate ? ` interpolate ${interpolate}` : ''
  const stylePart = styles.length > 0 ? ` ${styles}` : ''
  return `linkStyle ${index}${interpPart}${stylePart}`
}

/**
 * Set or clear `linkStyle <index>` properties on an edge.
 * - Splits shared multi-index `linkStyle` statements when editing one index.
 * - Leaves `linkStyle default` untouched.
 */
export function setEdgeStyle(
  ctx: OpContext,
  args: { index: number; props: StyleProps | null }
): OpResult {
  const { index, props } = args
  if (!Number.isInteger(index) || index < 0 || index >= ctx.model.edges.length) {
    return { ok: false, reason: `Edge index ${index} out of bounds` }
  }

  const matching = ctx.model.linkStyles.filter((ls) => !ls.isDefault && ls.indices.includes(index))
  const edgeCount = ctx.model.edges.length

  if (props === null) {
    if (matching.length === 0) {
      return { ok: true, patches: [], expectation: {}, selection: { edges: [index] } }
    }

    const patches: Patch[] = []
    for (const ls of matching) {
      const remainingIndices = ls.indices.filter((i) => i !== index)
      const remainingStyles = removeKnownStyleProps(ls.styles ?? '')

      if (remainingIndices.length > 0) {
        patches.push({
          from: ls.targetRange.start,
          to: ls.targetRange.end,
          insert: remainingIndices.join(',')
        })
        if (remainingStyles.length > 0 || ls.interpolate) {
          patches.push(
            buildInsertAfterPatch(
              ctx,
              ls.stmtIndex,
              buildLinkStyleLine(index, ls.interpolate, remainingStyles),
              getStatementIndent(ctx, ls.stmtIndex)
            )
          )
        }
      } else if (remainingStyles.length === 0) {
        if (ls.interpolate && ls.interpolateRange && ls.stylesRange) {
          patches.push({
            from: ls.interpolateRange.end,
            to: ls.stylesRange.end,
            insert: ''
          })
        } else if (!ls.interpolate) {
          patches.push(buildDeleteStatementPatch(ctx, ls.stmtIndex))
        }
      } else if (ls.stylesRange && remainingStyles !== ls.styles) {
        patches.push({
          from: ls.stylesRange.start,
          to: ls.stylesRange.end,
          insert: remainingStyles
        })
      }
    }

    const lastTarget = matching[matching.length - 1]
    const finalRemaining = removeKnownStyleProps(lastTarget.styles ?? '')
    const expectedDecls = finalRemaining.length > 0 ? toNormalizedDeclList(finalRemaining) : []

    return {
      ok: true,
      patches: sortPatches(patches),
      expectation: {
        linkStyleMapping: {
          indexMap: buildFullIndexMap(edgeCount),
          expectedStyles: { [index]: expectedDecls }
        }
      },
      selection: { edges: [index] }
    }
  }

  const propErr = validateStyleProps(props)
  if (propErr) {
    return { ok: false, reason: propErr }
  }

  if (matching.length > 0) {
    const ls = matching[matching.length - 1]
    const nextStyles = mergeStyleProps(ls.styles ?? '', props)
    if (nextStyles === (ls.styles ?? '')) {
      return { ok: true, patches: [], expectation: {}, selection: { edges: [index] } }
    }

    const remainingIndices = ls.indices.filter((i) => i !== index)
    const patches: Patch[] = []

    if (remainingIndices.length > 0) {
      patches.push({
        from: ls.targetRange.start,
        to: ls.targetRange.end,
        insert: remainingIndices.join(',')
      })
      patches.push(
        buildInsertAfterPatch(
          ctx,
          ls.stmtIndex,
          buildLinkStyleLine(index, ls.interpolate, nextStyles),
          getStatementIndent(ctx, ls.stmtIndex)
        )
      )
    } else if (ls.stylesRange) {
      patches.push({
        from: ls.stylesRange.start,
        to: ls.stylesRange.end,
        insert: nextStyles
      })
    } else {
      const stmt = ctx.statements[ls.stmtIndex] as LinkStyleStatement
      patches.push({
        from: stmt.bodyEnd,
        to: stmt.bodyEnd,
        insert: ` ${nextStyles}`
      })
    }

    return {
      ok: true,
      patches: sortPatches(patches),
      expectation: {
        linkStyleMapping: {
          indexMap: buildFullIndexMap(edgeCount),
          expectedStyles: { [index]: toNormalizedDeclList(nextStyles) }
        }
      },
      selection: { edges: [index] }
    }
  }

  const nextStyles = mergeStyleProps('', props)
  if (nextStyles.length === 0) {
    return { ok: false, reason: 'At least one style property is required to create linkStyle' }
  }

  const line = `linkStyle ${index} ${nextStyles}`
  let anchorIdx = findLastStatementIndex(
    ctx,
    (i) =>
      ctx.statements[i].kind === 'linkStyle' && !(ctx.statements[i] as LinkStyleStatement).isDefault
  )
  if (anchorIdx === -1) {
    anchorIdx = findLastStatementIndex(ctx, (i) => ctx.statements[i].kind === 'linkStyle')
  }
  if (anchorIdx === -1) {
    const lastIdx = findLastNonBlankIndex(ctx)
    anchorIdx = lastIdx >= 0 ? lastIdx : ctx.statements.length - 1
  }

  const indent = anchorIdx >= 0 ? detectIndent(ctx, anchorIdx) : detectIndent(ctx)
  const insertPatch = buildInsertAfterPatch(ctx, anchorIdx, line, indent)

  return {
    ok: true,
    patches: [insertPatch],
    expectation: {
      linkStyleMapping: {
        indexMap: buildFullIndexMap(edgeCount),
        expectedStyles: { [index]: toNormalizedDeclList(nextStyles) }
      }
    },
    selection: { edges: [index] }
  }
}

export type { KnownStyleKey }
