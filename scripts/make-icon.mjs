// Generates icon.png (256x256 RGBA) with built-ins only: rounded square + three linked nodes.
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const N = 256
const SS = 4
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../icon.png')

const nodes = [
  [78, 84],
  [178, 84],
  [128, 176]
]
const R = 24
const edges = [
  [0, 1],
  [0, 2],
  [1, 2]
]
const BG0 = [15, 118, 110] // #0F766E deep teal
const BG1 = [14, 156, 190] // toward cyan
const INK = [11, 18, 32] // #0B1220

function distSeg(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax
  const dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}
function inRoundRect(x, y, s, r) {
  const cx = Math.min(Math.max(x, r), s - r)
  const cy = Math.min(Math.max(y, r), s - r)
  return Math.hypot(x - cx, y - cy) <= r
}

const raw = Buffer.alloc(N * (N * 4 + 1))
for (let y = 0; y < N; y++) {
  raw[y * (N * 4 + 1)] = 0
  for (let x = 0; x < N; x++) {
    let r = 0, g = 0, b = 0, a = 0
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const px = x + (sx + 0.5) / SS
        const py = y + (sy + 0.5) / SS
        if (!inRoundRect(px, py, N, 56)) continue
        const t = (px + py) / (2 * N)
        let c = BG0.map((v, i) => v + (BG1[i] - v) * t)
        const onEdge = edges.some(([i, j]) => distSeg(px, py, nodes[i], nodes[j]) <= 5)
        const dN = nodes.map(([nx, ny]) => Math.hypot(px - nx, py - ny))
        if (onEdge || dN.some((d) => d <= R)) c = [255, 255, 255]
        if (dN.some((d) => d <= R - 9)) c = INK
        r += c[0]; g += c[1]; b += c[2]; a += 255
      }
    }
    const k = SS * SS
    const o = y * (N * 4 + 1) + 1 + x * 4
    const cov = a / 255
    raw[o] = cov ? Math.round(r / cov) : 0
    raw[o + 1] = cov ? Math.round(g / cov) : 0
    raw[o + 2] = cov ? Math.round(b / cov) : 0
    raw[o + 3] = Math.round(a / k)
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const v of buf) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(N, 0)
ihdr.writeUInt32BE(N, 4)
ihdr[8] = 8
ihdr[9] = 6
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
])
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, png)
console.log(`wrote ${out} (${png.length} bytes)`)
