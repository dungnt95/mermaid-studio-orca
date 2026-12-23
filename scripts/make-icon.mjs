// Generates icon.png (256x256 RGBA) and icon-new-file.png (128x128 RGBA) via Playwright Chromium:
// - icon.png: Pieter Pot–inspired Warm Oat Cream rounded square + playful stylized mermaid tail.
// - icon-new-file.png: Minimalist monochrome Lucide-style mermaid tail outline for Orca's `+` menu.
import { chromium } from '@playwright/test'
import { inflateSync, deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SIZE = 256
const NEW_FILE_SIZE = 128
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../icon.png')
const newFileOut = resolve(dirname(fileURLToPath(import.meta.url)), '../icon-new-file.png')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs>
    <!-- Silky S-curve mermaid tail: plump lower sweep flaring smoothly into twin softly rounded flukes -->
    <path id="tail-shape" d="
      M 146 86
      C 164 46, 200 50, 217 82
      C 221 90, 217 98, 208 104
      C 192 115, 156 113, 150 132
      C 144 166, 126 210, 82 214
      C 54 217, 44 196, 54 178
      C 70 152, 130 146, 124 120
      C 118 100, 92 98, 74 72
      C 69 65, 71 57, 78 51
      C 96 36, 130 45, 146 86
      Z
    " />
    <clipPath id="tail-clip">
      <use href="#tail-shape" />
    </clipPath>
  </defs>

  <!-- 1. Pieter Pot Warm Oat Cream rounded square + subtle 2px inner rim -->
  <rect x="0" y="0" width="256" height="256" rx="56" fill="#FBF7EE" />
  <rect x="1" y="1" width="254" height="254" rx="55" fill="none" stroke="#EAE0CE" stroke-width="2" />

  <!-- 2. Hero Mermaid Tail (Sage Mint + seamless flat Deeper Mint back-fluke & lower belly fold) -->
  <g clip-path="url(#tail-clip)">
    <!-- Base Sage Mint fill -->
    <rect x="0" y="0" width="256" height="256" fill="#96CEC5" />

    <!-- Continuous flat Deeper Mint ribbon: right (back) fluke flowing smoothly down the lower belly -->
    <path d="
      M 146 82
      C 168 42, 208 46, 226 86
      C 210 122, 162 122, 156 142
      C 148 180, 126 222, 70 220
      C 100 204, 126 172, 134 126
      C 138 108, 142 94, 146 82
      Z
    " fill="#7BBDB2" />
  </g>

  <!-- Minimal bold interior linework (fin crease + staggered mermaid scales) -->
  <g fill="none" stroke="#1B1B1B" stroke-linecap="round" stroke-linejoin="round">
    <!-- Crisp fin-center crease curving softly into the waist -->
    <path d="M 146 86 C 142 100, 140 110, 138 119" stroke-width="7.5" />

    <!-- 3 bold staggered mermaid scales (classic 1-over-2 fish-scale rhythm) -->
    <path d="M 111 151 Q 121 161, 131 151" stroke-width="6.5" />
    <path d="M 79 174 Q 89 184, 99 174" stroke-width="6.5" />
    <path d="M 102 181 Q 112 191, 122 181" stroke-width="6.5" />
  </g>

  <!-- Clean uniform warm charcoal outer ink outline -->
  <use href="#tail-shape" fill="none" stroke="#1B1B1B" stroke-width="9.5" stroke-linecap="round" stroke-linejoin="round" />

  <!-- 3. Chunky Pieter Pot Sunny Yellow 4-point sparkle star in left curve pocket -->
  <g transform="translate(56 122) rotate(-12)">
    <path d="
      M 0 -20
      Q 7 -7, 20 0
      Q 7 7, 0 20
      Q -7 7, -20 0
      Q -7 -7, 0 -20
      Z
    " fill="#FDE74C" stroke="#1B1B1B" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" />
  </g>

  <!-- 4. Cute Warm Apricot water-splash bubbles dancing in lower-right pocket -->
  <circle cx="182" cy="184" r="14.5" fill="#FF9F68" stroke="#1B1B1B" stroke-width="8" />
  <circle cx="204" cy="150" r="9.5" fill="#FF9F68" stroke="#1B1B1B" stroke-width="7.5" />
</svg>`

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: ${SIZE}px; height: ${SIZE}px; background: transparent; overflow: hidden; }
  svg { display: block; width: ${SIZE}px; height: ${SIZE}px; }
</style>
</head>
<body>${svg}</body>
</html>`

// Minimalist Lucide-matched monochrome mermaid tail outline (24x24 grid -> 128x128 RGBA)
const newFileSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${NEW_FILE_SIZE}" height="${NEW_FILE_SIZE}" viewBox="0 0 24 24" fill="none" stroke="#7A7A7A" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
  <!-- Smooth S-curve mermaid tail rising from lower-left into twin soft playful flukes -->
  <path d="
    M 13.3 7.8
    C 14.8 4.2, 18.5 4.2, 20.1 7.1
    C 20.6 8.0, 20.2 9.0, 19.2 9.6
    C 17.5 10.6, 14.8 10.7, 14.1 12.6
    C 13.4 16.1, 11.4 20.2, 7.0 20.4
    C 4.1 20.5, 3.1 18.3, 4.3 16.3
    C 5.9 13.7, 10.9 13.5, 10.5 11.3
    C 10.0 9.4, 7.5 9.1, 5.5 6.9
    C 4.9 6.1, 5.1 5.0, 6.0 4.3
    C 8.0 2.9, 11.5 4.1, 13.3 7.8
    Z
  " />
  <!-- Crisp short fin-center notch -->
  <path d="M 13.3 7.8 Q 12.8 9.0, 12.5 10.0" />
  <!-- Airy single scale arc centered inside lower tail belly -->
  <path d="M 7.3 16.6 Q 8.4 17.5, 9.5 16.6" />
  <!-- Minimal water-ripple wave accent balancing the lower-right pocket -->
  <path d="M 15.0 18.7 Q 16.2 17.8, 17.4 18.7 T 19.8 18.7" />
</svg>`

const newFileHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: ${NEW_FILE_SIZE}px; height: ${NEW_FILE_SIZE}px; background: transparent; overflow: hidden; }
  svg { display: block; width: ${NEW_FILE_SIZE}px; height: ${NEW_FILE_SIZE}px; }
</style>
</head>
<body>${newFileSvg}</body>
</html>`

// Losslessly pick the smallest PNG scanline filter strategy + zlib level 9
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const v of buf) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function makeChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}
function unfilter(raw, width, height, bpp = 4) {
  const stride = width * bpp
  const pixels = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const dst = y * stride
    for (let x = 0; x < stride; x++) {
      const val = raw[src + x]
      const a = x >= bpp ? pixels[dst + x - bpp] : 0
      const b = y > 0 ? pixels[dst - stride + x] : 0
      const c = x >= bpp && y > 0 ? pixels[dst - stride + x - bpp] : 0
      let recon = val
      if (f === 1) recon = (val + a) & 0xff
      else if (f === 2) recon = (val + b) & 0xff
      else if (f === 3) recon = (val + ((a + b) >> 1)) & 0xff
      else if (f === 4) recon = (val + paeth(a, b, c)) & 0xff
      pixels[dst + x] = recon
    }
  }
  return pixels
}
function encodeWithFilter(pixels, width, height, filterType, bpp = 4) {
  const stride = width * bpp
  const outBuf = Buffer.alloc(height * (stride + 1))
  for (let y = 0; y < height; y++) {
    const row = y * stride
    const dst = y * (stride + 1)
    outBuf[dst] = filterType
    for (let x = 0; x < stride; x++) {
      const v = pixels[row + x]
      const a = x >= bpp ? pixels[row + x - bpp] : 0
      const b = y > 0 ? pixels[row - stride + x] : 0
      const c = x >= bpp && y > 0 ? pixels[row - stride + x - bpp] : 0
      let d = v
      if (filterType === 1) d = (v - a) & 0xff
      else if (filterType === 2) d = (v - b) & 0xff
      else if (filterType === 3) d = (v - ((a + b) >> 1)) & 0xff
      else if (filterType === 4) d = (v - paeth(a, b, c)) & 0xff
      outBuf[dst + 1 + x] = d
    }
  }
  return deflateSync(outBuf, { level: 9 })
}
function recompressPng(pngBuf) {
  let offset = 8
  let ihdr = null
  const idatParts = []
  while (offset < pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset)
    const type = pngBuf.toString('ascii', offset + 4, offset + 8)
    const data = pngBuf.subarray(offset + 8, offset + 8 + len)
    if (type === 'IHDR') ihdr = data
    else if (type === 'IDAT') idatParts.push(data)
    offset += 12 + len
  }
  const width = ihdr.readUInt32BE(0)
  const height = ihdr.readUInt32BE(4)
  const raw = inflateSync(Buffer.concat(idatParts))
  const pixels = unfilter(raw, width, height, 4)
  let best = deflateSync(raw, { level: 9 })
  for (let f = 0; f <= 4; f++) {
    const cand = encodeWithFilter(pixels, width, height, f, 4)
    if (cand.length < best.length) best = cand
  }
  return Buffer.concat([
    pngBuf.subarray(0, 8),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', best),
    makeChunk('IEND', Buffer.alloc(0))
  ])
}

mkdirSync(dirname(out), { recursive: true })
mkdirSync(dirname(newFileOut), { recursive: true })

const browser = await chromium.launch()
let pngBuf
let newFilePngBuf
try {
  const page = await browser.newPage({
    viewport: { width: SIZE, height: SIZE },
    deviceScaleFactor: 1
  })
  await page.setContent(html)
  pngBuf = await page.screenshot({ omitBackground: true })

  const newFilePage = await browser.newPage({
    viewport: { width: NEW_FILE_SIZE, height: NEW_FILE_SIZE },
    deviceScaleFactor: 1
  })
  await newFilePage.setContent(newFileHtml)
  newFilePngBuf = await newFilePage.screenshot({ omitBackground: true })
} finally {
  await browser.close()
}

const optimized = recompressPng(pngBuf)
writeFileSync(out, optimized)
console.log(`wrote ${out} (${optimized.length} bytes)`)

const newFileOptimized = recompressPng(newFilePngBuf)
writeFileSync(newFileOut, newFileOptimized)
console.log(`wrote ${newFileOut} (${newFileOptimized.length} bytes)`)
