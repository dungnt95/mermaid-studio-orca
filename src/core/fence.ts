export interface Block {
  index: number
  /** UTF-16 offset in `md` of the first character of the block content (line after opening fence). */
  start: number
  /** UTF-16 offset in `md` of the start of the closing fence line. */
  end: number
  /** Prefix-stripped diagram source with `\n` line endings. */
  content: string
  /** Leading container prefix (e.g. `> `, `  `, `>   `) stripped from each line. */
  prefix: string
  /** Deterministic SHA-256 hex digest of `content`. */
  readonly hash: string
}

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
])

const H0 = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
])

const encoder = new TextEncoder()
const W = new Uint32Array(64)
const HS = new Uint32Array(8)
const SCRATCH_MAX = 65536
let scratch = new Uint8Array(1024)

function rotr(n: number, bits: number): number {
  return (n >>> bits) | (n << (32 - bits))
}

/** Synchronous pure-TS SHA-256 hex digest (works identically in browser sandbox and Node). */
export function hashContent(text: string): string {
  const needed = Math.ceil((text.length * 3 + 72) / 64) * 64
  let buf: Uint8Array
  if (needed <= SCRATCH_MAX) {
    if (scratch.length < needed) {
      scratch = new Uint8Array(needed)
    }
    buf = scratch
  } else {
    buf = new Uint8Array(needed)
  }

  const { written: byteLen } = encoder.encodeInto(text, buf)
  const paddedLen = Math.ceil((byteLen + 9) / 64) * 64
  buf.fill(0, byteLen, paddedLen)
  buf[byteLen] = 0x80

  const bitLen = byteLen * 8
  const hi = Math.floor(bitLen / 0x100000000)
  const lo = bitLen >>> 0
  buf[paddedLen - 8] = (hi >>> 24) & 0xff
  buf[paddedLen - 7] = (hi >>> 16) & 0xff
  buf[paddedLen - 6] = (hi >>> 8) & 0xff
  buf[paddedLen - 5] = hi & 0xff
  buf[paddedLen - 4] = (lo >>> 24) & 0xff
  buf[paddedLen - 3] = (lo >>> 16) & 0xff
  buf[paddedLen - 2] = (lo >>> 8) & 0xff
  buf[paddedLen - 1] = lo & 0xff

  HS.set(H0)

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4
      W[i] = (buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3)
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10)
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0
    }

    let a = HS[0]
    let b = HS[1]
    let c = HS[2]
    let d = HS[3]
    let e = HS[4]
    let f = HS[5]
    let g = HS[6]
    let hh = HS[7]

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (hh + S1 + ch + K[i] + W[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0

      hh = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }

    HS[0] = (HS[0] + a) >>> 0
    HS[1] = (HS[1] + b) >>> 0
    HS[2] = (HS[2] + c) >>> 0
    HS[3] = (HS[3] + d) >>> 0
    HS[4] = (HS[4] + e) >>> 0
    HS[5] = (HS[5] + f) >>> 0
    HS[6] = (HS[6] + g) >>> 0
    HS[7] = (HS[7] + hh) >>> 0
  }

  let hex = ''
  for (let i = 0; i < 8; i++) {
    hex += HS[i].toString(16).padStart(8, '0')
  }
  return hex
}

function makeBlock(fields: Omit<Block, 'hash'>): Block {
  let hash: string | undefined
  return Object.defineProperty({ ...fields }, 'hash', {
    enumerable: true,
    get: () => (hash ??= hashContent(fields.content))
  }) as Block
}

interface ParsedOpeningFence {
  prefix: string
  fenceChar: '`' | '~'
  fenceLen: number
  isMermaid: boolean
}

const DIRECT_FENCE_RE = /^([ \t>]*)((`{3,}|~{3,}))(.*)$/
const LIST_ITEM_FENCE_RE = /^([ \t>]*)((?:[-*+]|\d+[.)])[ \t]+)((`{3,}|~{3,}))(.*)$/
const MERMAID_INFO_RE = /^mermaid(?=$|[\s{])/i

function parseOpeningFence(rawLine: string): ParsedOpeningFence | null {
  if (!rawLine.includes('```') && !rawLine.includes('~~~')) return null

  let prefix: string
  let fence: string
  let info: string

  const direct = DIRECT_FENCE_RE.exec(rawLine)
  if (direct) {
    prefix = direct[1]
    fence = direct[2]
    info = direct[4]
  } else {
    const listMatch = LIST_ITEM_FENCE_RE.exec(rawLine)
    if (!listMatch) return null
    prefix = listMatch[1] + ' '.repeat(listMatch[2].length)
    fence = listMatch[3]
    info = listMatch[5]
  }

  const fenceChar = fence[0] as '`' | '~'
  // CommonMark: backtick fence info strings cannot contain backticks
  if (fenceChar === '`' && info.includes('`')) return null

  const trimmedInfo = info.trim()
  const isMermaid = MERMAID_INFO_RE.test(trimmedInfo)

  return {
    prefix,
    fenceChar,
    fenceLen: fence.length,
    isMermaid
  }
}

function buildBlockquotePrefixRegex(prefix: string): RegExp {
  let pattern = '^'
  for (let i = 0; i < prefix.length; i++) {
    const ch = prefix[i]
    if (ch === '>') {
      pattern += '>'
      if (i + 1 < prefix.length && (prefix[i + 1] === ' ' || prefix[i + 1] === '\t')) {
        pattern += '[ \\t]?'
        i++
      }
    } else if (ch === ' ' || ch === '\t') {
      pattern += ch === '\t' ? '[ \\t]' : ' '
    } else {
      pattern += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }
  }
  return new RegExp(pattern)
}

function stripLinePrefix(
  rawLine: string,
  prefix: string,
  blockquoteRe: RegExp | null
): { matched: boolean; stripped: string } {
  if (prefix.length === 0) {
    return { matched: true, stripped: rawLine }
  }
  if (rawLine.startsWith(prefix)) {
    return { matched: true, stripped: rawLine.slice(prefix.length) }
  }
  if (blockquoteRe) {
    const trimmed = prefix.replace(/[ \t]+$/, '')
    if (rawLine === trimmed || rawLine.trimEnd() === trimmed) {
      return { matched: true, stripped: '' }
    }
    const m = blockquoteRe.exec(rawLine)
    if (m) {
      return { matched: true, stripped: rawLine.slice(m[0].length) }
    }
    return { matched: false, stripped: rawLine }
  }
  // Whitespace-only prefix (e.g. list continuation indentation)
  if (/^[ \t]*$/.test(rawLine) && rawLine.length <= prefix.length) {
    return { matched: true, stripped: '' }
  }
  return { matched: true, stripped: rawLine }
}

function isClosingFence(strippedLine: string, fenceChar: '`' | '~', minLen: number): boolean {
  if (!strippedLine.includes(fenceChar === '`' ? '```' : '~~~')) return false
  const m = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(strippedLine)
  if (!m) return false
  const fence = m[1]
  return fence[0] === fenceChar && fence.length >= minLen
}

/**
 * Finds all closed Mermaid fenced code blocks in a markdown document.
 * Handles backtick/tilde fences (>=3 chars), nested container prefixes (callouts/blockquotes, lists),
 * outer non-mermaid fences, and CRLF line endings. Unclosed fences are ignored.
 */
export function findBlocks(md: string): Block[] {
  const blocks: Block[] = []

  interface OpenFence {
    fenceChar: '`' | '~'
    fenceLen: number
    isMermaid: boolean
    prefix: string
    blockquoteRe: RegExp | null
    contentStart: number
    contentLines: string[]
  }

  let open: OpenFence | null = null
  let pos = 0
  const len = md.length

  while (pos < len) {
    const lf = md.indexOf('\n', pos)
    const end = lf === -1 ? len : lf + 1
    const textEnd = lf === -1 ? len : lf > pos && md.charCodeAt(lf - 1) === 13 ? lf - 1 : lf
    const raw = md.slice(pos, textEnd)

    if (!open) {
      const parsed = parseOpeningFence(raw)
      if (parsed) {
        open = {
          fenceChar: parsed.fenceChar,
          fenceLen: parsed.fenceLen,
          isMermaid: parsed.isMermaid,
          prefix: parsed.prefix,
          blockquoteRe: parsed.prefix.includes('>')
            ? buildBlockquotePrefixRegex(parsed.prefix)
            : null,
          contentStart: end,
          contentLines: []
        }
      }
      pos = end
      continue
    }

    const { matched, stripped } = stripLinePrefix(raw, open.prefix, open.blockquoteRe)
    if (!matched) {
      // Container (e.g. blockquote) ended before closing fence -> treat previous fence as unclosed.
      open = null
      continue
    }

    if (isClosingFence(stripped, open.fenceChar, open.fenceLen)) {
      if (open.isMermaid) {
        blocks.push(
          makeBlock({
            index: blocks.length,
            start: open.contentStart,
            end: pos,
            content: open.contentLines.join('\n'),
            prefix: open.prefix
          })
        )
      }
      open = null
    } else if (open.isMermaid) {
      open.contentLines.push(stripped)
    }

    pos = end
  }

  return blocks
}

function detectBlockEol(md: string, block: Block): '\r\n' | '\n' {
  if (block.start >= 2 && md.slice(block.start - 2, block.start) === '\r\n') {
    return '\r\n'
  }
  const region = md.slice(block.start, block.end)
  if (region.includes('\r\n')) return '\r\n'
  if (region.includes('\n')) return '\n'
  return md.includes('\r\n') ? '\r\n' : '\n'
}

function formatEmptyPrefixedLine(prefix: string): string {
  if (prefix.length === 0) return ''
  if (prefix.includes('>')) return prefix.replace(/[ \t]+$/, '')
  if (/^[ \t]+$/.test(prefix)) return ''
  return prefix
}

/**
 * Replaces the content of `block` in `md` with `newContent`, re-applying `block.prefix` per line
 * and preserving the surrounding CRLF or LF line ending style.
 */
export function replaceBlock(md: string, block: Block, newContent: string): string {
  const eol = detectBlockEol(md, block)
  if (newContent.length === 0) {
    return md.slice(0, block.start) + md.slice(block.end)
  }

  const lines = newContent.split(/\r?\n/)
  const formatted =
    lines
      .map((line) =>
        line.length === 0 ? formatEmptyPrefixedLine(block.prefix) : block.prefix + line
      )
      .join(eol) + eol

  return md.slice(0, block.start) + formatted + md.slice(block.end)
}
