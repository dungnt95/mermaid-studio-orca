import type { Patch } from '../patch'
import type { ArchExpectation, ArchSnapshot } from './gate'
import type { ArchArrow, ArchEdge, ArchItem, ArchModel, ArchSide, TextRange } from './model'

export type ArchOpResult =
  | { ok: true; patches: Patch[]; expect: ArchExpectation; selection?: { ids: string[] } }
  | { ok: false; reason: string }
const fail = (reason: string): ArchOpResult => ({ ok: false, reason })
const done = (patches: Patch[], expect: ArchExpectation, ids?: string[]): ArchOpResult => ({
  ok: true,
  patches,
  expect,
  selection: ids ? { ids } : undefined
})
const replace = (r: TextRange, insert: string): Patch => ({ ...r, insert })
const insert = (at: number, text: string): Patch => ({ from: at, to: at, insert: text })
const validTitle = (s: string): boolean =>
  !/[[\]\r\n]/.test(s) && s.trim() === s && !/^['"]|['"]$/.test(s)
const validIcon = (s: string): boolean => /^[\w:-]+$/.test(s)
const validSide = (s: string): s is ArchSide => ['L', 'R', 'T', 'B'].includes(s)
const validArrow = (s: string): s is ArchArrow => ['--', '-->', '<--', '<-->'].includes(s)
const nextId = (m: ArchModel, prefix: string): string => {
  let n = 1
  while (m.items.has(`${prefix}${n}`)) n++
  return `${prefix}${n}`
}
function append(m: ArchModel, lines: string[]): Patch {
  const nl = m.text.includes('\r\n') ? '\r\n' : '\n'
  const indent = m.text.match(/(?:^|\n)([ \t]+)(?:service|group|junction)\b/)?.[1] ?? '    '
  const prefix = m.text.endsWith('\n') || !m.text ? '' : nl
  return insert(m.text.length, prefix + lines.map((s) => indent + s).join(nl) + nl)
}
function groupError(m: ArchModel, group?: string | null): string | undefined {
  return group && m.items.get(group)?.kind !== 'group' ? `Unknown group "${group}"` : undefined
}
function parentPatch(m: ArchModel, item: ArchItem, parent: string | null): Patch {
  if (item.parentRange) {
    if (parent) return replace(item.parentRange, parent)
    const before = m.text.slice(item.idRange.to, item.parentRange.from)
    const match = /\s+in\s+$/.exec(before)
    return {
      from: item.idRange.to + (match?.index ?? before.length),
      to: item.parentRange.to,
      insert: ''
    }
  }
  return insert(item.stmtRange.to, ` in ${parent}`)
}
type Connection = { id: string; fromSide: ArchSide; toSide: ArchSide; arrow?: ArchArrow }
type AddArgs = { title?: string; icon?: string; inGroup?: string; connectFrom?: Connection }
function add(m: ArchModel, kind: ArchItem['kind'], args: AddArgs): ArchOpResult {
  const error = groupError(m, args.inGroup)
  if (error) return fail(error)
  if (args.title !== undefined && !validTitle(args.title)) return fail('Invalid title')
  if (args.icon !== undefined && !validIcon(args.icon)) return fail('Invalid icon')
  const c = args.connectFrom
  if (
    c &&
    (!m.items.has(c.id) ||
      !validSide(c.fromSide) ||
      !validSide(c.toSide) ||
      !validArrow(c.arrow ?? '-->'))
  )
    return fail('Invalid connection')
  const id = nextId(m, kind === 'service' ? 'S' : kind === 'group' ? 'G' : 'J')
  let line = `${kind} ${id}`
  if (args.icon) line += `(${args.icon})`
  if (args.title) line += `[${args.title}]`
  if (args.inGroup) line += ` in ${args.inGroup}`
  const lines = [line]
  if (c) lines.push(`${c.id}:${c.fromSide} ${c.arrow ?? '-->'} ${c.toSide}:${id}`)
  return done(
    [append(m, lines)],
    (s) => {
      s.items.push({
        id,
        kind,
        title: args.title || undefined,
        icon: args.icon || undefined,
        parent: args.inGroup || undefined
      })
      if (c)
        s.edges.push({
          from: c.id,
          to: id,
          fromSide: c.fromSide,
          toSide: c.toSide,
          arrow: c.arrow ?? '-->',
          fromGroup: false,
          toGroup: false
        })
    },
    [id]
  )
}
export function addService(m: ArchModel, args: AddArgs): ArchOpResult {
  return add(m, 'service', args)
}
export function addGroup(m: ArchModel, args: Omit<AddArgs, 'connectFrom'>): ArchOpResult {
  return add(m, 'group', args)
}
export function addJunction(
  m: ArchModel,
  args: Pick<AddArgs, 'inGroup' | 'connectFrom'>
): ArchOpResult {
  return add(m, 'junction', args)
}

export function renameItem(m: ArchModel, args: { id: string; title: string }): ArchOpResult {
  const item = m.items.get(args.id)
  if (!item || item.kind === 'junction') return fail('Unknown service or group')
  if (!validTitle(args.title)) return fail('Invalid title')
  const value = args.title ? `[${args.title}]` : ''
  const patch = item.titleRange
    ? replace(item.titleRange, value)
    : insert(item.iconRange?.to ?? item.idRange.to, value)
  return done(
    [patch],
    (s) => {
      s.items.find((i) => i.id === item.id)!.title = args.title || undefined
    },
    [item.id]
  )
}
export function setIcon(m: ArchModel, args: { id: string; icon: string }): ArchOpResult {
  const item = m.items.get(args.id)
  if (!item || item.kind === 'junction') return fail('Unknown service or group')
  if (args.icon && !validIcon(args.icon)) return fail('Invalid icon')
  const value = args.icon ? `(${args.icon})` : ''
  const patch = item.iconRange ? replace(item.iconRange, value) : insert(item.idRange.to, value)
  return done(
    [patch],
    (s) => {
      s.items.find((i) => i.id === item.id)!.icon = args.icon || undefined
    },
    [item.id]
  )
}
export function setItemKind(
  m: ArchModel,
  args: { id: string; kind: 'service' | 'junction'; icon?: string; title?: string }
): ArchOpResult {
  const item = m.items.get(args.id)
  if (!item || item.kind === 'group') return fail('Only services and junctions can switch kind')
  if (item.kind === args.kind) return done([], () => {}, [item.id])
  if (args.kind === 'junction') {
    const line = `junction ${item.id}${item.parent ? ` in ${item.parent}` : ''}`
    return done(
      [replace(item.stmtRange, line)],
      (s) => {
        const target = s.items.find((i) => i.id === item.id)!
        target.kind = 'junction'
        target.icon = undefined
        target.title = undefined
      },
      [item.id]
    )
  }
  const icon = args.icon ?? 'server'
  const title = args.title ?? item.id
  if (icon && !validIcon(icon)) return fail('Invalid icon')
  if (title && !validTitle(title)) return fail('Invalid title')
  let line = `service ${item.id}`
  if (icon) line += `(${icon})`
  if (title) line += `[${title}]`
  if (item.parent) line += ` in ${item.parent}`
  return done(
    [replace(item.stmtRange, line)],
    (s) => {
      const target = s.items.find((i) => i.id === item.id)!
      target.kind = 'service'
      target.icon = icon || undefined
      target.title = title || undefined
    },
    [item.id]
  )
}
function clearInvalidGroupMarkers(
  m: ArchModel,
  parents: Map<string, string | undefined>,
  deleted: Set<string>,
  patches: Patch[]
): Array<{ index: number; fromGroup: boolean; toGroup: boolean }> {
  const changed: Array<{ index: number; fromGroup: boolean; toGroup: boolean }> = []
  m.edges.forEach((edge, index) => {
    if (deleted.has(edge.from) || deleted.has(edge.to)) return
    if (!parents.has(edge.from) && !parents.has(edge.to)) return
    const fromParent = parents.has(edge.from)
      ? parents.get(edge.from)
      : m.items.get(edge.from)?.parent
    const toParent = parents.has(edge.to) ? parents.get(edge.to) : m.items.get(edge.to)?.parent
    const fromGroup = !!edge.fromGroup && !!fromParent && fromParent !== toParent
    const toGroup = !!edge.toGroup && !!toParent && fromParent !== toParent
    if (!fromGroup && edge.fromGroupRange) patches.push(replace(edge.fromGroupRange, ''))
    if (!toGroup && edge.toGroupRange) patches.push(replace(edge.toGroupRange, ''))
    if (fromGroup !== edge.fromGroup || toGroup !== edge.toGroup)
      changed.push({ index, fromGroup, toGroup })
  })
  return changed
}
export function moveToGroup(
  m: ArchModel,
  args: { ids: string[]; groupId: string | null }
): ArchOpResult {
  const error = groupError(m, args.groupId)
  if (error) return fail(error)
  const ids = [...new Set(args.ids)]
  if (ids.some((id) => !m.items.has(id))) return fail('Unknown item')
  for (const id of ids) {
    let p = args.groupId
    while (p) {
      if (p === id) return fail('Cannot move a group into itself or a descendant')
      p = m.items.get(p)?.parent ?? null
    }
  }
  const changed = ids
    .map((id) => m.items.get(id)!)
    .filter((i) => (i.parent ?? null) !== args.groupId)
  const patches = changed.map((item) => parentPatch(m, item, args.groupId))
  const parents = new Map(changed.map((item) => [item.id, args.groupId ?? undefined]))
  const edges = clearInvalidGroupMarkers(m, parents, new Set(), patches)
  return done(
    patches,
    (s) => {
      for (const item of s.items) if (parents.has(item.id)) item.parent = parents.get(item.id)
      for (const { index, fromGroup, toGroup } of edges)
        Object.assign(s.edges[index], { fromGroup, toGroup })
    },
    ids
  )
}
export function deleteItems(m: ArchModel, args: { ids: string[] }): ArchOpResult {
  const ids = new Set(args.ids)
  if ([...ids].some((id) => !m.items.has(id))) return fail('Unknown item')
  const patches: Patch[] = []
  for (const id of ids) patches.push(replace(m.items.get(id)!.stmtRange, ''))
  const parents = new Map<string, string | undefined>()
  for (const item of m.items.values()) {
    if (ids.has(item.id) || !item.parent || !ids.has(item.parent)) continue
    let parent: string | undefined = item.parent
    while (parent && ids.has(parent)) parent = m.items.get(parent)?.parent
    parents.set(item.id, parent)
    patches.push(parentPatch(m, item, parent ?? null))
  }
  const clearedEdges = clearInvalidGroupMarkers(m, parents, ids, patches)
  m.edges.forEach((edge) => {
    if (ids.has(edge.from) || ids.has(edge.to)) patches.push(replace(edge.stmtRange, ''))
  })
  m.alignments.forEach((a) => {
    const remaining = a.members.filter((id) => !ids.has(id))
    if (remaining.length < 2) {
      if (remaining.length !== a.members.length) patches.push(replace(a.stmtRange, ''))
    } else {
      a.members.forEach((id, index) => {
        if (ids.has(id)) patches.push(replace(a.memberRanges[index], ''))
      })
    }
  })
  return done(
    patches,
    (s) => {
      s.items = s.items.filter((i) => !ids.has(i.id))
      for (const i of s.items) if (parents.has(i.id)) i.parent = parents.get(i.id)
      for (const { index, fromGroup, toGroup } of clearedEdges)
        Object.assign(s.edges[index], { fromGroup, toGroup })
      s.edges = s.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to))
      s.alignments = s.alignments
        .map((a) => ({ ...a, members: a.members.filter((id) => !ids.has(id)) }))
        .filter((a) => a.members.length >= 2)
    },
    []
  )
}
type EdgeArgs = {
  from: string
  fromSide: ArchSide
  to: string
  toSide: ArchSide
  arrow: ArchArrow
  fromGroup?: boolean
  toGroup?: boolean
}
export function connect(m: ArchModel, args: EdgeArgs): ArchOpResult {
  if (
    !m.items.has(args.from) ||
    !m.items.has(args.to) ||
    !validSide(args.fromSide) ||
    !validSide(args.toSide) ||
    !validArrow(args.arrow)
  )
    return fail('Invalid connection')
  const line = `${args.from}${args.fromGroup ? '{group}' : ''}:${args.fromSide} ${args.arrow} ${args.toSide}:${args.to}${args.toGroup ? '{group}' : ''}`
  return done([append(m, [line])], (s) => {
    s.edges.push({ ...args, fromGroup: !!args.fromGroup, toGroup: !!args.toGroup })
  })
}
function edgeAt(m: ArchModel, index: number): ArchEdge | undefined {
  return Number.isInteger(index) ? m.edges[index] : undefined
}
export function setEdgeSides(
  m: ArchModel,
  args: { index: number; fromSide: ArchSide; toSide: ArchSide }
): ArchOpResult {
  const edge = edgeAt(m, args.index)
  if (!edge || !validSide(args.fromSide) || !validSide(args.toSide))
    return fail('Invalid edge or side')
  return done(
    [replace(edge.fromSideRange, args.fromSide), replace(edge.toSideRange, args.toSide)],
    (s) => {
      s.edges[args.index].fromSide = args.fromSide
      s.edges[args.index].toSide = args.toSide
    }
  )
}
export function setEdgeArrow(
  m: ArchModel,
  args: { index: number; arrow: ArchArrow }
): ArchOpResult {
  const edge = edgeAt(m, args.index)
  if (!edge || !validArrow(args.arrow)) return fail('Invalid edge or arrow')
  const raw = m.text.slice(edge.arrowRange.from, edge.arrowRange.to)
  // Whitespace between arrowheads, dashes and the label is legal. Keep it verbatim.
  const match = /^(\s*)[<>]?(\s*-[\s\S]*?-\s*?)[<>]?(\s*)$/.exec(raw)
  if (!match) return fail('Cannot edit arrow')
  const value = `${match[1]}${args.arrow.startsWith('<') ? '<' : ''}${match[2]}${args.arrow.endsWith('>') ? '>' : ''}${match[3]}`
  return done([replace(edge.arrowRange, value)], (s) => {
    s.edges[args.index].arrow = args.arrow
  })
}
export function setEdgeGroups(
  m: ArchModel,
  args: { index: number; fromGroup: boolean; toGroup: boolean }
): ArchOpResult {
  const edge = edgeAt(m, args.index)
  if (!edge) return fail('Invalid edge')
  const patches: Patch[] = []
  if (!!edge.fromGroup !== args.fromGroup)
    patches.push(
      edge.fromGroupRange ? replace(edge.fromGroupRange, '') : insert(edge.fromRange.to, '{group}')
    )
  if (!!edge.toGroup !== args.toGroup)
    patches.push(
      edge.toGroupRange ? replace(edge.toGroupRange, '') : insert(edge.toRange.to, '{group}')
    )
  return done(patches, (s) => {
    s.edges[args.index].fromGroup = args.fromGroup
    s.edges[args.index].toGroup = args.toGroup
  })
}
export function deleteEdge(m: ArchModel, args: { index: number }): ArchOpResult {
  const edge = edgeAt(m, args.index)
  if (!edge) return fail('Invalid edge')
  return done([replace(edge.stmtRange, '')], (s: ArchSnapshot) => {
    s.edges.splice(args.index, 1)
  })
}
