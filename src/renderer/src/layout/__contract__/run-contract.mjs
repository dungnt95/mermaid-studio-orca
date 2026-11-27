/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../../../../..')
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-fixed-contract-'))
const bundlePath = path.join(tmpDir, 'contract-bundle.js')
const mermaidMinPath = path.join(repoRoot, 'node_modules/mermaid/dist/mermaid.min.js')
const rolldownBin = path.join(repoRoot, 'node_modules/.bin/rolldown')

function assert(cond, message) {
  if (!cond) throw new Error(message)
}

function checkNoNaN(res, name) {
  for (const d of res.allPathDs) {
    assert(!/NaN|Infinity|undefined/i.test(d), `${name}: invalid path d="${d}"`)
  }
  for (const tr of res.allTransforms) {
    assert(!/NaN|Infinity|undefined/i.test(tr), `${name}: invalid transform="${tr}"`)
  }
}

function checkRequestedPositions(res, expectedMap, name) {
  const nodeMap = new Map(res.nodes.map((n) => [n.id, n]))
  for (const [id, expected] of Object.entries(expectedMap)) {
    const actual = nodeMap.get(id)
    assert(actual, `${name}: node "${id}" missing from SVG`)
    const dx = Math.abs(actual.x - expected.x)
    const dy = Math.abs(actual.y - expected.y)
    assert(
      dx <= 1 && dy <= 1,
      `${name}: node "${id}" at (${actual.x.toFixed(2)}, ${actual.y.toFixed(2)}) != expected (${expected.x}, ${expected.y})`
    )
  }
}

function checkClusterContains(outer, inner, label, name) {
  const oMinX = outer.x - outer.width / 2
  const oMaxX = outer.x + outer.width / 2
  const oMinY = outer.y - outer.height / 2
  const oMaxY = outer.y + outer.height / 2
  const iMinX = inner.x - inner.width / 2
  const iMaxX = inner.x + inner.width / 2
  const iMinY = inner.y - inner.height / 2
  const iMaxY = inner.y + inner.height / 2
  assert(
    iMinX >= oMinX - 1 && iMaxX <= oMaxX + 1 && iMinY >= oMinY - 1 && iMaxY <= oMaxY + 1,
    `${name}: ${label} escapes cluster bounds`
  )
  if (outer.titleBBox) {
    assert(
      iMinY >= outer.titleBBox.y + outer.titleBBox.height - 1,
      `${name}: ${label} overlaps cluster title`
    )
  }
}

let browser
try {
  console.log('Bundling src/renderer/src/layout/__contract__/entry.ts with rolldown...')
  execFileSync(
    rolldownBin,
    [path.join(__dirname, 'entry.ts'), '--file', bundlePath, '--format', 'iife'],
    { stdio: 'inherit', cwd: repoRoot }
  )

  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } })

  const consoleErrors = []
  const pageErrors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => {
    pageErrors.push(String(err))
  })

  await page.setContent(`<!doctype html>
<html>
<head><meta charset="utf-8" /><title>studioFixed Contract</title></head>
<body>
  <div id="seed-host" style="position:absolute;left:-99999px;top:0;"></div>
  <div id="stage"></div>
</body>
</html>`)

  await page.addScriptTag({ path: mermaidMinPath })
  await page.addScriptTag({ path: bundlePath })

  const scenarios = [
    {
      name: 'chain-fixed-override',
      sample: 'chain',
      overrides: { B: { x: 260, y: 180 }, C: { x: 480, y: 60 } },
      seedWithDagre: true
    },
    {
      name: 'chain-fixed-no-seed',
      sample: 'chain',
      overrides: { A: { x: 80, y: 120 }, B: { x: 260, y: 120 } },
      seedWithDagre: false
    },
    {
      name: 'subgraph-labels-fixed',
      sample: 'subgraph-labels',
      overrides: {
        Client: { x: 80, y: 260 },
        GW: { x: 300, y: 120 },
        Auth: { x: 560, y: 120 },
        Orders: { x: 560, y: 290 },
        DB: { x: 800, y: 290 },
        Queue: { x: 300, y: 420 }
      },
      seedWithDagre: true
    },
    {
      name: 'ost-retention-fixed',
      sample: 'ost-retention',
      overrides: {
        BO: { x: 90, y: 740 },
        PO: { x: 320, y: 740 },
        TS: { x: 90, y: 1200 },
        NO: { x: 90, y: 1580 }
      },
      seedWithDagre: true
    },
    {
      name: 'overlap-no-nan',
      sample: 'chain',
      overrides: {
        A: { x: 100, y: 120 },
        B: { x: 180, y: 120 },
        C: { x: 320, y: 120 },
        D: { x: 320, y: 120 }
      },
      seedWithDagre: true
    },
    {
      name: 'frontmatter-fixed',
      sample: 'chain-frontmatter',
      initLayout: 'dagre',
      overrides: { B: { x: 260, y: 180 } },
      seedWithDagre: true
    },
    {
      name: 'parallel-self-loop',
      sample: 'parallel-self-loop',
      overrides: { A: { x: 140, y: 220 }, B: { x: 420, y: 220 } },
      seedWithDagre: false
    },
    {
      name: 'incremental-relative-seed',
      sample: 'incremental-node',
      overrides: {},
      seedWithDagre: true,
      shiftOverridesBySeedDelta: { dx: 300, dy: 200, exceptIds: ['D'] }
    }
  ]

  for (const sc of scenarios) {
    const res = await page.evaluate(async (cfg) => {
      const api = window.__studioLayoutContract
      if (!api) throw new Error('window.__studioLayoutContract missing')
      return await api.renderScenario({
        name: cfg.name,
        code: api.samples[cfg.sample],
        initLayout: cfg.initLayout,
        overrides: cfg.overrides,
        seedWithDagre: cfg.seedWithDagre,
        shiftOverridesBySeedDelta: cfg.shiftOverridesBySeedDelta
      })
    }, sc)

    assert(res.telemetry?.layoutName === 'studio-fixed', `${sc.name}: studio-fixed did not run`)
    checkNoNaN(res, sc.name)
    checkRequestedPositions(res, sc.overrides, sc.name)

    for (const n of res.nodes) {
      assert(n.width > 0 && n.height > 0, `${sc.name}: node ${n.id} zero bbox`)
    }
    for (const e of res.edges) {
      assert(e.d && e.startPoint && e.endPoint, `${sc.name}: edge ${e.dataId} missing geometry`)
    }

    if (sc.sample === 'subgraph-labels') {
      const nodeMap = new Map(res.nodes.map((n) => [n.id, n]))
      const clusterMap = new Map(res.clusters.map((c) => [c.id, c]))
      const core = clusterMap.get('Core')
      const asyncC = clusterMap.get('Async')
      assert(core && asyncC, `${sc.name}: missing Core or Async cluster`)
      for (const id of ['GW', 'Auth', 'Orders', 'DB']) {
        checkClusterContains(core, nodeMap.get(id), `Core>${id}`, sc.name)
      }
      checkClusterContains(asyncC, nodeMap.get('Queue'), 'Async>Queue', sc.name)
      checkClusterContains(core, asyncC, 'Core>Async', sc.name)
      assert(
        res.edges.filter((e) => e.labelText.length > 0).length === 6,
        `${sc.name}: expected 6 edge labels`
      )
    }

    if (sc.sample === 'ost-retention') {
      const nodeMap = new Map(res.nodes.map((n) => [n.id, n]))
      const bo = nodeMap.get('BO')
      assert(bo?.hasForeignObject, `${sc.name}: BO missing foreignObject`)
      assert(
        bo.fill.includes('207, 232, 255') || bo.fill.toLowerCase().includes('#cfe8ff'),
        `${sc.name}: BO classDef color mismatch (${bo.fill})`
      )
      assert(
        res.nodes.length === 36 && res.edges.length === 34,
        `${sc.name}: unexpected element counts`
      )
    }

    if (sc.sample === 'parallel-self-loop') {
      assert(res.edges.length === 5, `${sc.name}: expected 5 edges (3 parallel + 2 self-loops)`)
      const distinctDs = new Set(res.edges.map((e) => e.d))
      assert(
        distinctDs.size === 5,
        `${sc.name}: parallel/self-loop edges collapsed to identical path`
      )
    }

    if (sc.name === 'incremental-relative-seed') {
      const nodeMap = new Map(res.nodes.map((n) => [n.id, n]))
      const dSeed = res.seedPositions.D
      const dActual = nodeMap.get('D')
      assert(dSeed && dActual, `${sc.name}: missing D seed or node`)
      const dx = Math.abs(dActual.x - (dSeed.x + 300))
      const dy = Math.abs(dActual.y - (dSeed.y + 200))
      assert(
        dx <= 1 && dy <= 1,
        `${sc.name}: unpositioned node D (${dActual.x.toFixed(1)}, ${dActual.y.toFixed(1)}) not shifted relative to dagre (${(dSeed.x + 300).toFixed(1)}, ${(dSeed.y + 200).toFixed(1)})`
      )
    }

    console.log(
      `PASS ${sc.name}: nodes=${res.nodes.length} clusters=${res.clusters.length} edges=${res.edges.length}`
    )
  }

  assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join('; ')}`)
  assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`)
  console.log(
    `ALL ${scenarios.length}/${scenarios.length} CONTRACT SCENARIOS PASSED (0 console errors)`
  )
} finally {
  if (browser) await browser.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
