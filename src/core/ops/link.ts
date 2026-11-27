import type { ClassChangeSpec, ClickStatement, Statement } from '../flow'
import type { Patch } from '../patch'
import {
  buildDeleteStatementPatch,
  buildInsertAfterPatch,
  buildReplaceStatementLinesPatch,
  getStatementIndent
} from './shared'
import type { OpContext, OpResult } from './types'

export const LINK_TARGETS = ['_blank', '_self', '_parent', '_top'] as const
export type LinkTarget = (typeof LINK_TARGETS)[number]

export interface NodeLinkInfo {
  url: string
  tooltip?: string
  target?: LinkTarget
}

export type UrlCheck = { ok: true; url: string } | { ok: false; reason: string }

/** Accepts `http(s)://host…` and `mailto:addr`; rejects anything the click grammar cannot quote. */
export function validateLinkUrl(raw: string): UrlCheck {
  const url = raw.trim()
  if (url.length === 0) return { ok: false, reason: 'Enter a URL' }
  if (/\s/.test(url)) return { ok: false, reason: 'URL must not contain spaces' }
  if (url.includes('"')) return { ok: false, reason: 'URL must not contain double quotes' }
  if (/^https?:\/\/[^\s/?#]+/i.test(url)) return { ok: true, url }
  if (/^mailto:[^\s]+$/i.test(url)) return { ok: true, url }
  return { ok: false, reason: 'Use an http(s):// or mailto: URL' }
}

/** Link statement body: `click <ids> [href] "url" ["tooltip"] [_target]`. */
const LINK_BODY =
  /^click[ \t]+(\S+)[ \t]+(href[ \t]+)?"([^"]*)"(?:[ \t]+"([^"]*)")?(?:[ \t]+(_self|_blank|_parent|_top))?[ \t]*;?[ \t]*$/

interface ParsedLink {
  stmtIndex: number
  hasHref: boolean
  info: NodeLinkInfo
  multi: boolean
}

function parseLinkStatement(ctx: OpContext, stmtIndex: number): ParsedLink | null {
  const stmt = ctx.statements[stmtIndex] as ClickStatement
  const m = LINK_BODY.exec(ctx.text.slice(stmt.bodyStart, stmt.bodyEnd))
  if (!m) return null
  return {
    stmtIndex,
    hasHref: m[2] !== undefined,
    multi: stmt.nodeIds.length > 1,
    info: {
      url: m[3],
      ...(m[4] !== undefined ? { tooltip: m[4] } : {}),
      ...(m[5] !== undefined ? { target: m[5] as LinkTarget } : {})
    }
  }
}

interface NodeClicks {
  links: ParsedLink[]
  /** Click statements for the node that are not plain link statements (callbacks etc.). */
  others: number[]
}

function collectClicks(ctx: OpContext, id: string): NodeClicks {
  const links: ParsedLink[] = []
  const others: number[] = []
  ctx.statements.forEach((s, i) => {
    if (s.kind !== 'click' || !s.nodeIds.includes(id)) return
    const parsed = parseLinkStatement(ctx, i)
    if (parsed) links.push(parsed)
    else others.push(i)
  })
  return { links, others }
}

/** Current hyperlink of a node (last `click … "url"` wins, like mermaid), or null. */
export function getNodeLink(ctx: OpContext, id: string): NodeLinkInfo | null {
  const { links } = collectClicks(ctx, id)
  return links.length > 0 ? links[links.length - 1].info : null
}

/** Why the link of `id` cannot be edited by the canvas, or null when it can. */
export function nodeLinkBlockReason(ctx: OpContext, id: string): string | null {
  const { links, others } = collectClicks(ctx, id)
  if (others.length > 0) {
    return `Node "${id}" has a click callback; edit it in the code`
  }
  if (links.some((l) => l.multi)) {
    return `The link of "${id}" is shared with other nodes in one click statement; edit it in the code`
  }
  return null
}

function statementMentionsNode(stmt: Statement, id: string): boolean {
  switch (stmt.kind) {
    case 'nodeDecl':
      return stmt.nodes.some((n) => n.id === id)
    case 'edgeChain':
      return stmt.groups.some((g) => g.some((n) => n.id === id))
    case 'class':
      return stmt.nodeIds.includes(id)
    case 'style':
      return stmt.targetId === id
    case 'click':
      return stmt.nodeIds.includes(id)
    default:
      return false
  }
}

function hasExplicitClickable(ctx: OpContext, id: string): boolean {
  const node = ctx.model.nodes.get(id)
  return (
    (node?.declarations.some((d) => d.token.className === 'clickable') ?? false) ||
    ctx.model.classAssignments.some((ca) => ca.className === 'clickable' && ca.nodeIds.includes(id))
  )
}

function cleanTooltip(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined
  const t = raw
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .replace(/"/g, "'")
    .trim()
  return t.length > 0 ? t : undefined
}

function formatClick(
  id: string,
  hasHref: boolean,
  url: string,
  tooltip: string | undefined,
  target: LinkTarget | undefined
): string {
  const parts = [`click ${id}`]
  if (hasHref) parts.push('href')
  parts.push(`"${url}"`)
  if (tooltip !== undefined) parts.push(`"${tooltip}"`)
  if (target !== undefined) parts.push(target)
  return parts.join(' ')
}

/**
 * Set (add or update) the hyperlink of a node as ONE `click <id> href "url" ["tooltip"] [_target]`
 * statement. A new statement is inserted after the node's last related statement; an existing plain
 * link statement (`click A "url"`, `click A href "url" "tip" _blank`) is rewritten in place keeping
 * its `href` keyword and any older duplicates are removed. Callback clicks are never touched: the op
 * refuses when the node has one.
 */
export function setNodeLink(
  ctx: OpContext,
  args: { id: string; url: string; tooltip?: string | null; target?: LinkTarget | null }
): OpResult {
  const { id } = args
  if (!ctx.model.nodes.has(id)) return { ok: false, reason: `Node "${id}" not found` }

  const check = validateLinkUrl(args.url)
  if (!check.ok) return { ok: false, reason: check.reason }
  const target = args.target ?? undefined
  if (target !== undefined && !LINK_TARGETS.includes(target)) {
    return { ok: false, reason: `Unsupported link target "${target}"` }
  }
  const tooltip = cleanTooltip(args.tooltip ?? undefined)

  const blocked = nodeLinkBlockReason(ctx, id)
  if (blocked) return { ok: false, reason: blocked }

  const { links } = collectClicks(ctx, id)
  const patches: Patch[] = []
  let classChanges: Record<string, ClassChangeSpec> | undefined

  if (links.length > 0) {
    const last = links[links.length - 1]
    const line = formatClick(id, last.hasHref, check.url, tooltip, target)
    for (const earlier of links.slice(0, -1)) {
      patches.push(buildDeleteStatementPatch(ctx, earlier.stmtIndex))
    }
    patches.push(buildReplaceStatementLinesPatch(ctx, last.stmtIndex, [line]))
    // Each click statement adds one `clickable` entry to the db class list; the survivors keep it once.
    if (links.length > 1) classChanges = { [id]: { exact: ['clickable'] } }
  } else {
    let anchor = -1
    for (let i = 0; i < ctx.statements.length; i++) {
      if (statementMentionsNode(ctx.statements[i], id)) anchor = i
    }
    if (anchor === -1) return { ok: false, reason: `Node "${id}" has no statement to anchor to` }
    const indent = getStatementIndent(ctx, anchor)
    patches.push(
      buildInsertAfterPatch(ctx, anchor, formatClick(id, true, check.url, tooltip, target), indent)
    )
    // mermaid marks every clicked node with the `clickable` class.
    if (!(ctx.model.nodes.get(id)?.classes ?? []).includes('clickable')) {
      classChanges = { [id]: { added: ['clickable'] } }
    }
  }
  patches.sort((a, b) => a.from - b.from)

  return {
    ok: true,
    patches,
    expectation: {
      linkChanges: {
        [id]: { link: check.url, target: target ?? null, tooltip: tooltip ?? null }
      },
      ...(classChanges ? { classChanges } : {})
    },
    selection: { nodes: [id] }
  }
}

/** Remove every plain `click <id> … "url"` statement of the node. Callback clicks are never touched. */
export function removeNodeLink(ctx: OpContext, args: { id: string }): OpResult {
  const { id } = args
  if (!ctx.model.nodes.has(id)) return { ok: false, reason: `Node "${id}" not found` }
  const blocked = nodeLinkBlockReason(ctx, id)
  if (blocked) return { ok: false, reason: blocked }
  const { links } = collectClicks(ctx, id)
  if (links.length === 0) return { ok: false, reason: `Node "${id}" has no link` }

  const patches = links.map((l) => buildDeleteStatementPatch(ctx, l.stmtIndex))
  patches.sort((a, b) => a.from - b.from)

  return {
    ok: true,
    patches,
    expectation: {
      linkChanges: { [id]: { link: null, target: null, tooltip: null } },
      ...(hasExplicitClickable(ctx, id)
        ? {}
        : { classChanges: { [id]: { removed: ['clickable'] } } })
    },
    selection: { nodes: [id] }
  }
}
