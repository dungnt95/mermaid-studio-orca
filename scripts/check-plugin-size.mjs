// Measures what Orca installs (git-tracked files + the freshly built editor/) against its limits:
// <= 2000 files, <= 50 MiB total, <= 16 MiB per script, <= 1 MiB per .ts/.tsx.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MiB = 1024 * 1024
const LIMITS = { files: 2000, total: 50 * MiB, script: 16 * MiB, ts: 1 * MiB }
const SCRIPT_EXT = new Set(['.js', '.mjs', '.cjs'])
const TS_EXT = new Set(['.ts', '.tsx'])

const files = new Set(
  execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
)
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else files.add(relative(root, p))
  }
}
if (existsSync(join(root, 'editor'))) walk(join(root, 'editor'))

const sized = []
for (const f of files) {
  const p = join(root, f)
  if (existsSync(p)) sized.push({ f, size: statSync(p).size })
}
const total = sized.reduce((n, x) => n + x.size, 0)
const problems = []
if (sized.length > LIMITS.files) problems.push(`${sized.length} files (limit ${LIMITS.files})`)
if (total > LIMITS.total) problems.push(`${(total / MiB).toFixed(2)} MiB total (limit 50 MiB)`)
for (const { f, size } of sized) {
  const ext = extname(f)
  if (SCRIPT_EXT.has(ext) && size > LIMITS.script) problems.push(`${f}: ${(size / MiB).toFixed(2)} MiB script (limit 16 MiB)`)
  if (TS_EXT.has(ext) && size > LIMITS.ts) problems.push(`${f}: ${(size / MiB).toFixed(2)} MiB ts/tsx (limit 1 MiB)`)
}
console.log(`plugin: ${sized.length} files, ${(total / MiB).toFixed(2)} MiB`)
for (const { f, size } of sized.sort((a, b) => b.size - a.size).slice(0, 5))
  console.log(`  ${(size / MiB).toFixed(2)} MiB  ${f}`)
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
