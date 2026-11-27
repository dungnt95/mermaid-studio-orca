// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildModel, compareModel, extractDb, splitStatements } from './index'

interface CorpusEntry {
  id: string
  file: string
  source: string
  label: string
  diagramType: string
}

interface Manifest {
  totalAcceptedUnique: number
  accepted: CorpusEntry[]
}

const CORPUS_DIR = path.resolve(process.cwd(), 'test/corpus/flowchart')
const manifest = JSON.parse(
  fs.readFileSync(path.join(CORPUS_DIR, 'manifest.json'), 'utf8')
) as Manifest

describe('flowchart corpus (1,047 diagrams)', () => {
  it('enforces 100% byte-identical no-op invariant and 100% model↔db match', async () => {
    expect(manifest.accepted).toHaveLength(1047)

    const failures: Array<{ file: string; reason: string }> = []

    for (const entry of manifest.accepted) {
      const input = fs.readFileSync(path.join(CORPUS_DIR, entry.file), 'utf8')
      const stmts = splitStatements(input)

      const reconstructed = stmts.map((s) => s.text).join('')
      if (reconstructed !== input) {
        failures.push({ file: entry.file, reason: 'no-op text reconstruction mismatch' })
        continue
      }
      if (stmts.length > 0) {
        if (stmts[0].start !== 0 || stmts[stmts.length - 1].end !== input.length) {
          failures.push({ file: entry.file, reason: 'boundary range mismatch' })
          continue
        }
        let contiguous = true
        for (let i = 0; i < stmts.length; i++) {
          if (stmts[i].text !== input.slice(stmts[i].start, stmts[i].end)) {
            contiguous = false
            break
          }
          if (i > 0 && stmts[i].start !== stmts[i - 1].end) {
            contiguous = false
            break
          }
        }
        if (!contiguous) {
          failures.push({ file: entry.file, reason: 'non-contiguous statement ranges' })
          continue
        }
      }

      const model = buildModel(stmts)
      const db = await extractDb(input)
      const cmp = compareModel(model, db)
      if (!cmp.ok) {
        failures.push({
          file: entry.file,
          reason: cmp.diffs.map((d) => `${d.kind}: ${d.detail}`).join('; ')
        })
      }
    }

    expect(failures).toEqual([])
  }, 60_000)

  it('matches ost-retention.md (36 vertices, 34 edges, 9 classDefs)', async () => {
    const ostEntry = manifest.accepted.find((e) => e.source === 'vault:ost-retention.md')
    expect(ostEntry).toBeDefined()
    const input = fs.readFileSync(path.join(CORPUS_DIR, ostEntry!.file), 'utf8')
    const stmts = splitStatements(input)
    const model = buildModel(stmts)
    const db = await extractDb(input)

    expect(model.nodes.size).toBe(36)
    expect(model.edges).toHaveLength(34)
    expect(model.classDefs.size).toBe(9)
    expect(compareModel(model, db)).toEqual({ ok: true, diffs: [] })
  })
})
