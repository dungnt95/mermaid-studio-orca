import { HighlightStyle, LanguageSupport, StreamLanguage } from '@codemirror/language'
import type { StringStream } from '@codemirror/language'
import { tags } from '@lezer/highlight'

interface MermaidStreamState {
  atDocStart: boolean
  inFrontmatter: boolean
  inDirective: boolean
  inAttrBlock: boolean
  inPipeLabel: boolean
  inStyleLine: boolean
  dataKind: 'json' | 'yaml' | null
  diagramStarted: boolean
  expectClassName: boolean
  inlineEdgeTarget: '-->' | '.->' | '==>' | null
}
const DIAGRAM_HEADERS: Record<string, true> = {
  flowchart: true,
  'flowchart-v2': true,
  graph: true,
  sequenceDiagram: true,
  classDiagram: true,
  'classDiagram-v2': true,
  stateDiagram: true,
  'stateDiagram-v2': true,
  erDiagram: true,
  gantt: true,
  pie: true,
  gitGraph: true,
  mindmap: true,
  timeline: true,
  journey: true,
  quadrantChart: true,
  requirementDiagram: true,
  C4Context: true,
  C4Container: true,
  C4Component: true,
  C4Dynamic: true,
  C4Deployment: true,
  'sankey-beta': true,
  'xychart-beta': true,
  'block-beta': true,
  'packet-beta': true,
  kanban: true,
  'architecture-beta': true,
  zenuml: true,
  'radar-beta': true,
  radar: true,
  architecture: true,
  json: true,
  'json-beta': true,
  yaml: true,
  'yaml-beta': true,
  sankey: true,
  xychart: true,
  block: true,
  packet: true,
  treeview: true,
  'treeview-beta': true,
  treemap: true,
  'treemap-beta': true,
  venn: true,
  'venn-beta': true,
  wardley: true,
  'wardley-beta': true,
  ishikawa: true,
  'ishikawa-beta': true,
  cynefin: true,
  'cynefin-beta': true,
  eventmodeling: true,
  'eventmodeling-beta': true,
  railroad: true,
  'railroad-beta': true,
  usecase: true,
  'usecase-beta': true,
  agentflow: true,
  'agentflow-beta': true,
  info: true
}

const DIRECTIONS: Record<string, true> = {
  TB: true,
  TD: true,
  BT: true,
  RL: true,
  LR: true
}

const STYLE_KEYWORDS: Record<string, true> = {
  classDef: true,
  style: true,
  linkStyle: true
}

const KEYWORDS: Record<string, true> = {
  classDef: true,
  class: true,
  style: true,
  linkStyle: true,
  click: true,
  subgraph: true,
  end: true,
  direction: true,
  call: true,
  href: true,
  participant: true,
  actor: true,
  activate: true,
  deactivate: true,
  Note: true,
  note: true,
  loop: true,
  alt: true,
  else: true,
  opt: true,
  par: true,
  and: true,
  critical: true,
  option: true,
  break: true,
  rect: true,
  section: true,
  dateFormat: true,
  title: true,
  accTitle: true,
  accDescr: true,
  state: true,
  namespace: true,
  link: true,
  over: true,
  group: true,
  service: true,
  junction: true,
  in: true
}

const ARROW_RE =
  /^(?:<<-->>|<<->>|<-.->|<-->|<==>|-.->|-.-|==>|===|-->>|-->|---|o--o|x--x|--o|--x|~~~|->>|-x|-\)|--\)|<\|--|--\|>|\*--|--\*|o--|\.\.>|\.\.\|>|<\.\.|<\|\.\.|\|\|--o\{|\}o--\|\||\|\|--\|\{|\}\|\|--\|\||\|\|--\|\||\|o--o\||<--|--|->|<-)/

const BRACKET_RE =
  /^(?:\(\(\(|\)\)\)|\[\[|\]\]|\(\(|\)\)|\[\(|\]\)|\{\{|\}\}|\[\/|\/\]|\[\\|\\\]|\[|\]|\(|\)|\{|\})/

function readQuoted(stream: StringStream, quote: '"' | "'"): string {
  stream.next()
  let escaped = false
  while (!stream.eol()) {
    const ch = stream.next()
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\') {
      escaped = true
      continue
    }
    if (ch === quote) break
  }
  return 'string'
}

function tokenizeData(stream: StringStream, kind: 'json' | 'yaml'): string | null {
  if (stream.eatSpace()) return null
  if (kind === 'yaml' && stream.match(/^#.*/)) return 'lineComment'
  if (stream.match(/^"(?:\\.|[^"\\])*"(?=\s*:)/)) return 'propertyName'
  if (kind === 'yaml' && stream.match(/^'(?:''|[^'])*'(?=\s*:)/)) return 'propertyName'
  if (kind === 'yaml' && stream.match(/^[^\s[\]{},:#][^:[\]{},#]*?(?=\s*:\s|:$)/)) {
    return 'propertyName'
  }
  const ch = stream.peek()
  if (ch === '"' || (kind === 'yaml' && ch === "'")) return readQuoted(stream, ch)
  if (stream.match(/^(?:true|false|null)\b/)) return 'bool'
  if (stream.match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?\b/)) return 'number'
  if (stream.match(/^[[\]{}]/)) return 'bracket'
  if (stream.match(/^[:,-]/)) return 'punctuation'
  stream.match(/^[^\s[\]{},:#"']+/) || stream.next()
  return kind === 'yaml' ? 'string' : null
}

const jsonStreamLanguage = StreamLanguage.define({
  name: 'json-data',
  token: (stream) => tokenizeData(stream, 'json')
})

const yamlStreamLanguage = StreamLanguage.define({
  name: 'yaml-data',
  token: (stream) => tokenizeData(stream, 'yaml')
})

function tokenizeFrontmatter(stream: StringStream, state: MermaidStreamState): string | null {
  if (stream.sol() && stream.match(/^---\s*$/)) {
    state.inFrontmatter = false
    return 'meta'
  }
  if (stream.eatSpace()) return null
  if (stream.match(/^#.*$/)) return 'lineComment'

  const ch = stream.peek()
  if (ch === '"' || ch === "'") return readQuoted(stream, ch)
  if (stream.match(/^[A-Za-z_][\w-]*(?=\s*:)/)) return 'propertyName'
  if (stream.match(/^(?:true|false|null)\b/)) return 'bool'
  if (stream.match(/^-?\d+(?:\.\d+)?\b/)) return 'number'
  if (stream.match(/^[:\-,[\]{}]/)) return 'punctuation'
  stream.match(/^[^\s:\-,[\]{}"'#]+/) || stream.next()
  return null
}

function tokenizeDirective(stream: StringStream, state: MermaidStreamState): string {
  const closeIdx = stream.string.indexOf('}%%', stream.pos)
  if (closeIdx !== -1) {
    stream.pos = closeIdx + 3
    state.inDirective = false
  } else {
    stream.skipToEnd()
  }
  return 'meta'
}

function tokenizeAttrBlock(stream: StringStream, state: MermaidStreamState): string | null {
  if (stream.eatSpace()) return null
  if (stream.match(/^%%.*$/)) return 'lineComment'
  const ch = stream.peek()
  if (ch === '}') {
    stream.next()
    state.inAttrBlock = false
    return 'brace'
  }
  if (ch === '"' || ch === "'") return readQuoted(stream, ch)
  if (stream.match(/^[A-Za-z_][\w-]*(?=\s*:)/)) return 'propertyName'
  if (stream.match(/^(?:true|false)\b/)) return 'bool'
  if (stream.match(/^-?\d+(?:\.\d+)?\b/)) return 'number'
  if (stream.match(/^[:,]/)) return 'punctuation'
  if (stream.match(/^[A-Za-z_][\w-]*/)) return 'atom'
  stream.next()
  return null
}

function tokenizeStyleLine(stream: StringStream): string | null {
  if (stream.eatSpace()) return null
  if (stream.match(/^%%.*$/)) return 'lineComment'
  const ch = stream.peek()
  if (ch === '"' || ch === "'") return readQuoted(stream, ch)
  if (stream.match(/^#[0-9a-fA-F]{3,8}\b/)) return 'color'
  if (stream.match(/^[A-Za-z-]+(?=\s*:)/)) return 'propertyName'
  if (stream.match(/^-?\d+(?:\.\d+)?(?:px|em|rem|%)?/)) return 'number'
  if (stream.match(/^[,:;]/)) return 'punctuation'
  if (stream.match(/^[A-Za-z_][\w-]*/)) return 'variableName'
  stream.next()
  return null
}

export const mermaidStreamLanguage = StreamLanguage.define<MermaidStreamState>({
  name: 'mermaid',
  startState: () => ({
    atDocStart: true,
    inFrontmatter: false,
    inDirective: false,
    inAttrBlock: false,
    inPipeLabel: false,
    inStyleLine: false,
    dataKind: null,
    diagramStarted: false,
    expectClassName: false,
    inlineEdgeTarget: null
  }),
  copyState: (s) => ({ ...s }),
  blankLine: (state) => {
    state.inPipeLabel = false
    state.inStyleLine = false
    state.expectClassName = false
    state.inlineEdgeTarget = null
  },
  token: (stream, state) => {
    if (stream.sol()) {
      state.inPipeLabel = false
      state.inStyleLine = false
      state.expectClassName = false
      state.inlineEdgeTarget = null

      if (state.atDocStart && stream.match(/^---\s*$/)) {
        state.atDocStart = false
        state.inFrontmatter = true
        return 'meta'
      }
    }

    if (state.inFrontmatter) {
      return tokenizeFrontmatter(stream, state)
    }

    if (state.dataKind) return tokenizeData(stream, state.dataKind)

    if (state.inDirective) {
      return tokenizeDirective(stream, state)
    }

    if (stream.eatSpace()) return null
    state.atDocStart = false

    // Directive %%{ ... }%%
    if (stream.match(/^%%\{/)) {
      state.inDirective = true
      return tokenizeDirective(stream, state)
    }

    // Line comment %% ...
    if (stream.match(/^%%.*$/)) {
      return 'lineComment'
    }

    // Inline edge label body: -- text --> / -. text .-> / == text ==>
    if (state.inlineEdgeTarget) {
      if (stream.match(state.inlineEdgeTarget)) {
        state.inlineEdgeTarget = null
        return 'operator'
      }
      const rest = stream.string.slice(stream.pos)
      const endIdx = rest.indexOf(state.inlineEdgeTarget)
      if (endIdx > 0) {
        stream.pos += endIdx
        return 'string.special'
      }
      state.inlineEdgeTarget = null
    }

    // Pipe edge label body: |label|
    if (state.inPipeLabel) {
      if (stream.peek() === '|') {
        stream.next()
        state.inPipeLabel = false
        return 'punctuation'
      }
      stream.match(/^[^|]+/)
      return 'string.special'
    }

    // v12 attribute block @{ ... }
    if (state.inAttrBlock) {
      return tokenizeAttrBlock(stream, state)
    }

    // classDef / style / linkStyle tail
    if (state.inStyleLine) {
      return tokenizeStyleLine(stream)
    }

    // :::cls class shorthand
    if (state.expectClassName) {
      state.expectClassName = false
      if (stream.match(/^[A-Za-z_][\w-]*/)) {
        return 'className'
      }
    }
    if (stream.match(':::')) {
      state.expectClassName = true
      return 'operator'
    }

    // v12 @{ opening
    if (stream.match('@{')) {
      state.inAttrBlock = true
      return 'brace'
    }

    // Opening pipe label
    if (stream.peek() === '|') {
      stream.next()
      state.inPipeLabel = true
      return 'punctuation'
    }

    // Quoted strings
    const ch = stream.peek()
    if (ch === '"' || ch === "'") {
      return readQuoted(stream, ch)
    }

    // Inline edge text openers (check before plain arrows)
    if (stream.match(/^--(?=\s+[^\n]*?-->)/)) {
      state.inlineEdgeTarget = '-->'
      return 'operator'
    }
    if (stream.match(/^-\.(?=\s+[^\n]*?\.->)/)) {
      state.inlineEdgeTarget = '.->'
      return 'operator'
    }
    if (stream.match(/^==(?=\s+[^\n]*?==>)/)) {
      state.inlineEdgeTarget = '==>'
      return 'operator'
    }

    // Architecture ports and group-edge markers.
    if (stream.match(/^(?::[LRTB]\b|[LRTB](?=:)|\{group\})/)) return 'atom'

    // Arrows & connectors
    if (stream.match(ARROW_RE)) {
      return 'operator'
    }

    // Asymmetric node opener `id>label]`
    if (ch === '>' && stream.pos > 0 && /[A-Za-z0-9_]/.test(stream.string[stream.pos - 1])) {
      stream.next()
      return 'bracket'
    }

    // Shape brackets
    if (stream.match(BRACKET_RE)) {
      return 'bracket'
    }

    // Operators / punctuation
    if (stream.match(/^[&;,:]/)) {
      return 'punctuation'
    }

    // Numbers
    if (stream.match(/^\d+(?:\.\d+)?\b/)) {
      return 'number'
    }

    // Identifiers, diagram headers, directions, keywords
    const wordMatch = stream.match(/^[A-Za-z_][\w-]*/)
    if (wordMatch && Array.isArray(wordMatch)) {
      const word = wordMatch[0]
      if (Object.hasOwn(DIAGRAM_HEADERS, word)) {
        if (!state.diagramStarted && /^(?:json|yaml)(?:-beta)?$/.test(word)) {
          state.dataKind = word.startsWith('json') ? 'json' : 'yaml'
        }
        state.diagramStarted = true
        return 'definitionKeyword'
      }
      if (Object.hasOwn(DIRECTIONS, word)) return 'atom'
      if (Object.hasOwn(KEYWORDS, word)) {
        if (Object.hasOwn(STYLE_KEYWORDS, word)) {
          state.inStyleLine = true
        }
        return 'keyword'
      }
      return 'variableName'
    }

    stream.next()
    return null
  }
})

export const mermaidHighlightStyle = HighlightStyle.define([
  { tag: tags.definitionKeyword, class: 'cm-mm-header' },
  { tag: tags.atom, class: 'cm-mm-atom' },
  { tag: tags.bool, class: 'cm-mm-atom' },
  { tag: tags.keyword, class: 'cm-mm-keyword' },
  { tag: tags.lineComment, class: 'cm-mm-comment' },
  { tag: tags.meta, class: 'cm-mm-meta' },
  { tag: tags.string, class: 'cm-mm-string' },
  { tag: tags.special(tags.string), class: 'cm-mm-edgeLabel' },
  { tag: tags.className, class: 'cm-mm-class' },
  { tag: tags.operator, class: 'cm-mm-operator' },
  { tag: tags.bracket, class: 'cm-mm-bracket' },
  { tag: tags.brace, class: 'cm-mm-bracket' },
  { tag: tags.punctuation, class: 'cm-mm-punct' },
  { tag: tags.propertyName, class: 'cm-mm-prop' },
  { tag: tags.number, class: 'cm-mm-number' },
  { tag: tags.color, class: 'cm-mm-color' },
  { tag: tags.variableName, class: 'cm-mm-node' }
])

export function mermaidLanguage(dataKind?: 'json' | 'yaml'): LanguageSupport {
  return new LanguageSupport(
    dataKind === 'json'
      ? jsonStreamLanguage
      : dataKind === 'yaml'
        ? yamlStreamLanguage
        : mermaidStreamLanguage
  )
}
