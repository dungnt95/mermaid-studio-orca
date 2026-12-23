// Stages a clean, symlink-free copy of the plugin for Orca's Local folder install.
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync
} from 'node:fs'
import { dirname, extname, isAbsolute, join, parse, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MiB = 1024 * 1024
const LIMITS = { entries: 2000, total: 50 * MiB, script: 16 * MiB, ts: 1 * MiB }
const SCRIPT_EXT = new Set(['.js', '.mjs', '.cjs'])
const TS_EXT = new Set(['.ts', '.tsx'])
const OPTIONAL_TOP_FILES = ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'README.md']
const WINDOWS_DEVICE_NAME_RE =
  /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[1-9\u00B9\u00B2\u00B3]|lpt[1-9\u00B9\u00B2\u00B3])(?:\..*)?$/i
const WINDOWS_FORBIDDEN_CHAR_RE = /[<>:"|?*]/

function fail(message) {
  console.error(`stage-plugin: ${message}`)
  process.exit(1)
}

function parseOutDir(argv) {
  let out = join(root, '.orca', 'stage.nosync')
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--out') {
      const next = argv[++i]
      if (!next) fail('--out requires a directory path')
      out = resolve(process.cwd(), next)
    } else if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length)
      if (!value) fail('--out requires a directory path')
      out = resolve(process.cwd(), value)
    } else {
      fail(`unknown argument: ${arg}`)
    }
  }
  const relToRoot = relative(out, root)
  if (
    out === parse(out).root ||
    relToRoot === '' ||
    (!relToRoot.startsWith('..') && !isAbsolute(relToRoot))
  ) {
    fail(`refusing unsafe --out directory: ${out}`)
  }
  return out
}

function segmentError(segment) {
  if (segment.length === 0 || segment === '.' || segment === '..') {
    return 'empty and dot path segments are not allowed'
  }
  if (segment.endsWith('.') || segment.endsWith(' ')) {
    return 'path segments may not end with a dot or space'
  }
  if (
    WINDOWS_FORBIDDEN_CHAR_RE.test(segment) ||
    [...segment].some((ch) => ch.charCodeAt(0) <= 31)
  ) {
    return 'path segment contains a Windows-forbidden character or control character'
  }
  if (WINDOWS_DEVICE_NAME_RE.test(segment)) {
    return 'path segment is a Windows reserved device name'
  }
  return null
}

function resolveInsideRoot(relPath, label) {
  if (typeof relPath !== 'string' || relPath.length === 0) {
    fail(`${label} must be a non-empty relative path`)
  }
  if (relPath.startsWith('/') || relPath.startsWith('\\') || isAbsolute(relPath)) {
    fail(`${label} must be relative: ${relPath}`)
  }
  const normalized = relPath.replaceAll('\\', '/')
  for (const seg of normalized.split('/')) {
    const err = segmentError(seg)
    if (err) fail(`unsafe path in ${label} (${relPath}): ${err}`)
  }
  const abs = resolve(root, normalized)
  const rel = relative(root, abs)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    fail(`${label} escapes plugin root: ${relPath}`)
  }
  return { rel: rel.replaceAll('\\', '/'), abs }
}

function assertRegularFile(abs, label, relPath) {
  if (!existsSync(abs)) {
    const hint = relPath.startsWith('editor/') ? ' (run "npm run build" first)' : ''
    fail(`missing ${label}: ${relPath}${hint}`)
  }
  const st = lstatSync(abs)
  if (st.isSymbolicLink()) fail(`symlink not allowed in ${label}: ${relPath}`)
  if (!st.isFile()) fail(`${label} is not a regular file: ${relPath}`)
}

function walkEditor(dir, files) {
  for (const name of readdirSync(dir)) {
    if (name === '.DS_Store') continue
    const abs = join(dir, name)
    const rel = relative(root, abs).replaceAll('\\', '/')
    const st = lstatSync(abs)
    if (st.isSymbolicLink()) fail(`symlink not allowed in editor/: ${rel}`)
    if (st.isDirectory()) walkEditor(abs, files)
    else if (st.isFile()) files.add(rel)
    else fail(`unsupported entry in editor/: ${rel}`)
  }
}

function newestMtimeIn(dir) {
  if (!existsSync(dir)) return 0
  let newest = 0
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    const st = lstatSync(abs)
    if (st.isSymbolicLink()) continue
    if (st.isDirectory()) newest = Math.max(newest, newestMtimeIn(abs))
    else if (st.isFile()) newest = Math.max(newest, st.mtimeMs)
  }
  return newest
}

function verifyStagedTree(outDir, manifestPaths) {
  const problems = []
  let entries = 0
  let fileCount = 0
  let totalBytes = 0

  function walk(dir) {
    for (const name of readdirSync(dir)) {
      const segErr = segmentError(name)
      const abs = join(dir, name)
      const rel = relative(outDir, abs).replaceAll('\\', '/')
      if (segErr) problems.push(`unsafe path segment "${name}" at ${rel}: ${segErr}`)
      if (name === '.DS_Store') problems.push(`unexpected .DS_Store in staged folder: ${rel}`)

      entries += 1
      const st = lstatSync(abs)
      if (st.isSymbolicLink()) {
        problems.push(`symlink not allowed in staged folder: ${rel}`)
        continue
      }
      if (st.isDirectory()) {
        walk(abs)
      } else if (st.isFile()) {
        fileCount += 1
        totalBytes += st.size
        const ext = extname(name)
        if (SCRIPT_EXT.has(ext) && st.size > LIMITS.script) {
          problems.push(`${rel}: ${(st.size / MiB).toFixed(2)} MiB script (limit 16 MiB)`)
        }
        if (TS_EXT.has(ext) && st.size > LIMITS.ts) {
          problems.push(`${rel}: ${(st.size / MiB).toFixed(2)} MiB ts/tsx (limit 1 MiB)`)
        }
      } else {
        problems.push(`unsupported entry type: ${rel}`)
      }
    }
  }

  walk(outDir)
  if (entries > LIMITS.entries) problems.push(`${entries} entries (limit ${LIMITS.entries})`)
  if (totalBytes > LIMITS.total) {
    problems.push(`${(totalBytes / MiB).toFixed(2)} MiB total (limit 50 MiB)`)
  }
  for (const rel of manifestPaths) {
    const abs = join(outDir, rel)
    if (!existsSync(abs) || lstatSync(abs).isSymbolicLink() || !lstatSync(abs).isFile()) {
      problems.push(`manifest asset missing from staged folder: ${rel}`)
    }
  }
  if (problems.length) fail(`verification failed:\n  - ${problems.join('\n  - ')}`)
  return { entries, fileCount, totalBytes }
}

const outDir = parseOutDir(process.argv.slice(2))
const manifestAbs = join(root, 'orca-plugin.json')
assertRegularFile(manifestAbs, 'manifest', 'orca-plugin.json')
const manifest = JSON.parse(readFileSync(manifestAbs, 'utf8'))

const manifestRefs = []
if (typeof manifest.icon === 'string') manifestRefs.push(['icon', manifest.icon])
if (typeof manifest.cover?.path === 'string') manifestRefs.push(['cover.path', manifest.cover.path])
for (const [i, shot] of (manifest.screenshots ?? []).entries()) {
  if (typeof shot?.path === 'string') manifestRefs.push([`screenshots[${i}].path`, shot.path])
}
for (const [i, nf] of (manifest.contributes?.newFiles ?? []).entries()) {
  if (typeof nf?.template === 'string') {
    manifestRefs.push([`contributes.newFiles[${i}].template`, nf.template])
  }
  if (typeof nf?.icon === 'string') {
    manifestRefs.push([`contributes.newFiles[${i}].icon`, nf.icon])
  }
}
const editorEntries = []
for (const [i, ed] of (manifest.contributes?.customEditors ?? []).entries()) {
  if (typeof ed?.entry === 'string') {
    manifestRefs.push([`contributes.customEditors[${i}].entry`, ed.entry])
    editorEntries.push(ed.entry)
  }
}

const files = new Set(['orca-plugin.json'])
const verifiedManifestPaths = []
for (const [label, rawPath] of manifestRefs) {
  const { rel, abs } = resolveInsideRoot(rawPath, label)
  assertRegularFile(abs, label, rel)
  files.add(rel)
  verifiedManifestPaths.push(rel)
}

for (const name of OPTIONAL_TOP_FILES) {
  const abs = join(root, name)
  if (!existsSync(abs)) continue
  const st = lstatSync(abs)
  if (st.isSymbolicLink()) fail(`symlink not allowed in plugin root: ${name}`)
  if (st.isFile()) files.add(name)
}

// The README can show more images than Orca's six gallery slots.
if (files.has('README.md')) {
  const readme = readFileSync(join(root, 'README.md'), 'utf8')
  for (const [, path] of readme.matchAll(/!\[[^\]]*\]\((media\/[\w-]+\.png)\)/g)) {
    if (files.has(path)) continue
    const { rel, abs } = resolveInsideRoot(path, 'README image')
    assertRegularFile(abs, 'README image', rel)
    files.add(rel)
  }
}

const editorDir = join(root, 'editor')
if (!existsSync(editorDir)) fail('missing editor/ directory (run "npm run build" first)')
const editorStat = lstatSync(editorDir)
if (editorStat.isSymbolicLink() || !editorStat.isDirectory()) {
  fail('editor/ must be a real directory, not a symlink')
}
walkEditor(editorDir, files)

if (editorEntries.length > 0) {
  const newestSrcMtime = newestMtimeIn(join(root, 'src'))
  const oldestEntryMtime = Math.min(
    ...editorEntries.map((entry) => lstatSync(resolveInsideRoot(entry, 'entry').abs).mtimeMs)
  )
  if (newestSrcMtime > oldestEntryMtime) {
    console.error(
      'warning: src/ has files newer than editor/; run "npm run build" first to stage the latest changes.'
    )
  }
}

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })
for (const rel of [...files].sort()) {
  const src = join(root, rel)
  const st = lstatSync(src)
  if (st.isSymbolicLink() || !st.isFile()) {
    fail(`refusing non-regular file: ${rel}`)
  }
  const dest = join(outDir, rel)
  mkdirSync(dirname(dest), { recursive: true })
  copyFileSync(src, dest)
}

const { entries, fileCount, totalBytes } = verifyStagedTree(outDir, verifiedManifestPaths)
console.log(`staged: ${outDir}`)
console.log(`plugin: ${fileCount} files (${entries} entries), ${(totalBytes / MiB).toFixed(2)} MiB`)
console.log(`Install in Orca: Settings -> Plugins -> Install plugin -> Local folder -> ${outDir}`)
