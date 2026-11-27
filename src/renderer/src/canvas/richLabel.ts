/**
 * Helpers for WYSIWYG contenteditable Mermaid label editing.
 * Preserves the Mermaid HTML subset (`<b>`, `<strong>`, `<i>`, `<em>`, `<u>`, `<s>`, `<br/>`)
 * while falling back to raw-text mode for labels with unsupported HTML tags or markdown strings.
 */

export function isMarkdownStringLabel(label: string): boolean {
  const trimmed = label.trim()
  return trimmed.startsWith('`') && trimmed.endsWith('`') && trimmed.length >= 2
}

const ALLOWED_TAG_RE = /^<\/?(b|strong|i|em|u|s|br)\s*\/?>$/i
const HTML_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9]*\b[^>]*\/?>/g

/**
 * Returns true when `label` contains HTML-like tags outside the supported rich-text whitelist
 * (e.g. `<span>`, `<sub>`, `<a>`, `<code>`, or tags with attributes).
 */
export function hasUnsupportedHtmlTags(label: string): boolean {
  const matches = label.match(HTML_TAG_RE)
  if (!matches) return false
  return matches.some((tag) => !ALLOWED_TAG_RE.test(tag))
}

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function decodeMermaidEntities(text: string): string {
  return text
    .replace(/#quot;|&quot;/g, '"')
    .replace(/#lt;|&lt;/g, '<')
    .replace(/#gt;|&gt;/g, '>')
    .replace(/#amp;|&amp;/g, '&')
}

function encodeMermaidText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Converts a Mermaid source label into HTML for a contenteditable element.
 * When `rawTextMode` is true (markdown-string or unsupported tags), the source label
 * is shown verbatim as plain text so no markup is dropped.
 */
export function labelToEditableHtml(label: string, rawTextMode = false): string {
  if (rawTextMode) {
    return escapeHtmlText(label).replace(/\r\n|\r|\n/g, '<br/>')
  }
  const tagRe = /<\/?[a-zA-Z][a-zA-Z0-9]*\b[^>]*\/?>/g
  let out = ''
  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = tagRe.exec(label)) !== null) {
    if (match.index > lastIndex) {
      out += escapeHtmlText(decodeMermaidEntities(label.slice(lastIndex, match.index)))
    }
    const rawTag = match[0]
    if (ALLOWED_TAG_RE.test(rawTag)) {
      if (/^<br/i.test(rawTag)) {
        out += '<br/>'
      } else {
        const isClosing = rawTag.startsWith('</')
        const tagName = rawTag.replace(/^<\/?|\s*\/?>$/g, '').toLowerCase()
        out += isClosing ? `</${tagName}>` : `<${tagName}>`
      }
    }
    lastIndex = tagRe.lastIndex
  }
  if (lastIndex < label.length) {
    out += escapeHtmlText(decodeMermaidEntities(label.slice(lastIndex)))
  }
  return out.replace(/\r\n|\r|\n/g, '<br/>')
}

function serializeChildNodes(node: Node, rawTextMode: boolean): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const raw = (node.textContent ?? '').replace(/\u00a0/g, ' ')
    return rawTextMode ? raw : encodeMermaidText(raw)
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return ''
  }
  const el = node as HTMLElement
  const tag = el.tagName.toLowerCase()
  if (tag === 'br') {
    return rawTextMode ? '\n' : '<br/>'
  }

  let inner = ''
  const children = Array.from(el.childNodes)
  for (let i = 0; i < children.length; i++) {
    const child = children[i]
    if (
      child.nodeType === Node.ELEMENT_NODE &&
      ['div', 'p', 'li'].includes((child as HTMLElement).tagName.toLowerCase())
    ) {
      const childText = serializeChildNodes(child, rawTextMode)
      if (i > 0 || inner.length > 0) {
        inner += rawTextMode ? '\n' : '<br/>'
      }
      inner += childText
      continue
    }
    inner += serializeChildNodes(child, rawTextMode)
  }

  if (rawTextMode) {
    return inner
  }

  if (tag === 'b' || tag === 'strong') {
    return inner ? `<b>${inner}</b>` : ''
  }
  if (tag === 'i' || tag === 'em') {
    return inner ? `<i>${inner}</i>` : ''
  }
  if (tag === 'u') {
    return inner ? `<u>${inner}</u>` : ''
  }
  if (tag === 's' || tag === 'strike' || tag === 'del') {
    return inner ? `<s>${inner}</s>` : ''
  }
  return inner
}

/**
 * Serializes a contenteditable root element back into a Mermaid label string.
 */
export function editableHtmlToLabel(rootEl: HTMLElement, rawTextMode = false): string {
  const raw = serializeChildNodes(rootEl, rawTextMode)
  if (rawTextMode) {
    return raw.replace(/\n+$/, '')
  }
  // Strip trailing <br/> elements that browsers often append inside contenteditable
  return raw.replace(/(?:<br\/>)+$/, '')
}
