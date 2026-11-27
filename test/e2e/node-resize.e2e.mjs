// Playwright check for node resize on the dev host (needs `npm run dev` on :5173).
// Run: node test/e2e/node-resize.e2e.mjs [--shots=<dir>]
import { chromium } from '../../node_modules/playwright/index.mjs'

const URL = 'http://localhost:5173/mmd.html'
const shots = (process.argv.find((a) => a.startsWith('--shots=')) ?? '').slice(8)
const DOC = `flowchart TD
  A[Start] --> B{Check}
  B -->|yes| C[Done]
  B -->|no| D[Retry]
`
let failed = 0
const check = (name, ok, extra = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`)
}

async function open(browser, scheme, text) {
  const ctx = await browser.newContext({
    viewport: { width: 1300, height: 800 },
    colorScheme: scheme
  })
  const page = await ctx.newPage()
  await page.addInitScript((t) => (window.__studioDevInitial = t), text)
  await page.goto(URL)
  await page.waitForSelector('svg g.node, svg g.rough-node')
  await page.getByRole('button', { name: 'Enter edit mode' }).click()
  return page
}
const bbox = (page, id) =>
  page.evaluate((id) => {
    const el = [...document.querySelectorAll('svg g.node, svg g.rough-node')].find((n) =>
      n.id.includes('-flowchart-' + id + '-')
    )
    const r = el.querySelector('rect, polygon, path, circle, ellipse').getBoundingClientRect()
    return { w: r.width, h: r.height, x: r.x, y: r.y }
  }, id)
const fileText = (page) =>
  page.evaluate(async () => {
    await window.__studioDev.flush()
    return window.__studioDev.getFileText()
  })
const zoom = (page) =>
  page.evaluate(() => {
    const s = document.querySelector('svg g.node, svg g.rough-node').closest('svg')
    return (
      s.getBoundingClientRect().width / (s.viewBox.baseVal.width || s.getBoundingClientRect().width)
    )
  })
async function drag(page, from, to, mods = []) {
  for (const m of mods) await page.keyboard.down(m)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 4 })
  await page.mouse.up()
  for (const m of mods) await page.keyboard.up(m)
  await page.waitForTimeout(500)
}
const corner = async (page, h) => {
  const r = await page.locator(`.canvas-resize-corner[data-resize-handle="${h}"]`).boundingBox()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}
const edge = async (page, h) => {
  const r = await page.locator(`.canvas-resize-edge[data-resize-handle="${h}"]`).boundingBox()
  return {
    x: r.x + r.width / 2 + (h === 't' || h === 'b' ? 20 : 0),
    y: r.y + r.height / 2 + (h === 'l' || h === 'r' ? 20 : 0)
  }
}
async function selectNode(page, label) {
  await page.locator(`.canvas-node-hit[aria-label$=": ${label}"]`).first().click()
  await page.waitForSelector('.canvas-resize-corner')
}

const browser = await chromium.launch()
try {
  const HAND = '---\nconfig:\n  look: handDrawn\n---\n'
  const variants = [
    { tag: 'light', scheme: 'light', doc: DOC },
    { tag: 'dark', scheme: 'dark', doc: DOC },
    { tag: 'handDrawn', scheme: 'light', doc: HAND + DOC },
    { tag: 'auto', scheme: 'light', doc: DOC, auto: true }
  ]
  const nodeBox = (page, id) =>
    page.evaluate((id) => {
      const el = [...document.querySelectorAll('svg g.node, svg g.rough-node')].find((n) =>
        n.id.includes('-flowchart-' + id + '-')
      )
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    }, id)
  for (const v of variants) {
    const scheme = v.tag
    const page = await open(browser, v.scheme, v.doc)
    if (!v.auto) {
      await page.getByRole('button', { name: 'Manual' }).first().click()
      await page.waitForTimeout(600)
    }
    await selectNode(page, 'Retry')
    const before = await bbox(page, 'D')
    const nb0 = await nodeBox(page, 'D')
    const z =
      (await page.evaluate(
        () => document.querySelector('svg g.node, svg g.rough-node').getBoundingClientRect().width
      )) /
      (await page.evaluate(
        () => document.querySelector('svg g.node, svg g.rough-node').getBBox().width
      ))
    const br = await corner(page, 'br')
    await drag(page, br, { x: br.x + 80 * z, y: br.y + 40 * z })
    const after = await bbox(page, 'D')
    const nb1 = await nodeBox(page, 'D')
    const dw = (after.w - before.w) / z
    const dh = (after.h - before.h) / z
    check(
      `[${scheme}] corner drag grows by delta ±grid`,
      Math.abs(dw - 80) <= 12 && Math.abs(dh - 40) <= 12,
      `dw=${dw.toFixed(1)} dh=${dh.toFixed(1)}`
    )
    check(
      `[${scheme}] anchored top-left stays at the same SCREEN position`,
      Math.abs(nb1.x - nb0.x) <= 2 && Math.abs(nb1.y - nb0.y) <= 2,
      `dx=${(nb1.x - nb0.x).toFixed(1)} dy=${(nb1.y - nb0.y).toFixed(1)}`
    )
    let txt = await fileText(page)
    check(
      `[${scheme}] file text stores size`,
      /[=;]D:-?\d+,-?\d+,\d+x\d+/.test(txt),
      txt.match(/"D":\{[^}]*\}/)?.[0]
    )
    if (shots) await page.screenshot({ path: `${shots}/resize-${scheme}-corner.png` })
    if (v.auto) {
      const manual = await page
        .getByRole('button', { name: 'Manual' })
        .first()
        .getAttribute('aria-pressed')
      check('[auto] resize switched to Manual', manual === 'true')
      await page.keyboard.press('Meta+z')
      await page.waitForTimeout(600)
      const autoOn = await page
        .getByRole('button', { name: 'Auto' })
        .first()
        .getAttribute('aria-pressed')
      const t2 = await fileText(page)
      check(
        '[auto] ONE undo returns to Auto (size gone)',
        autoOn === 'true' && !/,\d+x\d+/.test(t2),
        `autoPressed=${autoOn}`
      )
      await page.close()
      continue
    }

    const e1 = await bbox(page, 'D')
    const re = await edge(page, 'r')
    await drag(page, re, { x: re.x + 48 * z, y: re.y })
    const e2 = await bbox(page, 'D')
    check(
      `[${scheme}] right edge changes width only`,
      e2.w - e1.w > 30 * z && Math.abs(e2.h - e1.h) < (v.tag === 'handDrawn' ? 8 : 3),
      `dw=${((e2.w - e1.w) / z).toFixed(1)} dh=${((e2.h - e1.h) / z).toFixed(1)}`
    )

    await page.keyboard.press('Meta+z')
    await page.waitForTimeout(500)
    const e3 = await bbox(page, 'D')
    check(
      `[${scheme}] one undo reverts the edge resize`,
      Math.abs(e3.w - e1.w) < 3 && Math.abs(e3.h - e1.h) < 3,
      `w ${e3.w.toFixed(1)} vs ${e1.w.toFixed(1)}`
    )

    txt = await fileText(page)
    const page2 = await open(browser, v.scheme, txt)
    await page2.waitForTimeout(600)
    const persisted = await bbox(page2, 'D')
    check(
      `[${scheme}] size persists after reload`,
      Math.abs(persisted.w - e1.w) < 3 && Math.abs(persisted.h - e1.h) < 3
    )
    await page2.close()

    await selectNode(page, 'Retry')
    const rb0 = await nodeBox(page, 'D')
    await page.getByRole('button', { name: 'Reset size' }).click()
    await page.waitForTimeout(500)
    txt = await fileText(page)
    check(`[${scheme}] Reset size removes it from the file`, !/[=;]D:-?\d+,-?\d+,\d+x\d+/.test(txt))
    const reset = await bbox(page, 'D')
    const rb1 = await nodeBox(page, 'D')
    check(
      `[${scheme}] Reset size restores the natural size`,
      Math.abs(reset.w - before.w) < 3 && Math.abs(reset.h - before.h) < 3
    )
    check(
      `[${scheme}] Reset keeps the centre at the same SCREEN position`,
      Math.abs(rb1.x + rb1.w / 2 - rb0.x - rb0.w / 2) <= 2 &&
        Math.abs(rb1.y + rb1.h / 2 - rb0.y - rb0.h / 2) <= 2
    )
    await page.close()
  }

  // diamond + circle + hand-drawn
  const page = await open(browser, 'light', 'flowchart LR\n  A((Go)) --> B{Choose}\n')
  await page.getByRole('button', { name: 'Manual' }).first().click()
  await page.waitForTimeout(600)
  await selectNode(page, 'Choose')
  const d0 = await bbox(page, 'B')
  const br = await corner(page, 'br')
  await drag(page, br, { x: br.x + 60, y: br.y + 20 })
  const d1 = await bbox(page, 'B')
  check('diamond grows', d1.w > d0.w + 30, `${d0.w.toFixed(0)}→${d1.w.toFixed(0)}`)
  if (shots) await page.screenshot({ path: `${shots}/resize-diamond.png` })
  await selectNode(page, 'Go')
  const c0 = await bbox(page, 'A')
  const cbr = await corner(page, 'br')
  await drag(page, cbr, { x: cbr.x + 60, y: cbr.y + 10 })
  const c1 = await bbox(page, 'A')
  check(
    'circle stays circular',
    Math.abs(c1.w - c1.h) < 2 && c1.w > c0.w + 20,
    `${c1.w.toFixed(1)}x${c1.h.toFixed(1)}`
  )
  await page.close()

  // Auto start inside nested subgraphs: only the resized node moves, by the anchored-corner delta
  {
    const nested = await open(
      browser,
      'light',
      'flowchart TD\n  X[Outside] --> A[Top]\n  subgraph S1\n    A --> B[Mid]\n    subgraph S2\n      C[Deep one] --> D[Deep two]\n    end\n  end\n  B --> C\n'
    )
    await selectNode(nested, 'Deep two')
    const ids = ['X', 'A', 'B', 'C', 'D']
    const pre = Object.fromEntries(await Promise.all(ids.map(async (i) => [i, await nodeBox(nested, i)])))
    const zz = pre.D.w / (await nested.evaluate(() => [...document.querySelectorAll('svg g.node')].find((n) => n.id.includes('-flowchart-D-')).getBBox().width))
    const nbr = await corner(nested, 'br')
    await drag(nested, nbr, { x: nbr.x + 64 * zz, y: nbr.y + 32 * zz })
    const post = Object.fromEntries(await Promise.all(ids.map(async (i) => [i, await nodeBox(nested, i)])))
    const d = post.D
    check('[nested auto] resized node keeps its top-left on screen (±2px)', Math.abs(d.x - pre.D.x) <= 2 && Math.abs(d.y - pre.D.y) <= 2, `dx=${(d.x - pre.D.x).toFixed(1)} dy=${(d.y - pre.D.y).toFixed(1)}`)
    check('[nested auto] node grew', d.w - pre.D.w > 40 * zz && d.h - pre.D.h > 20 * zz)
    const others = ['X', 'A', 'B', 'C'].every((i) => Math.abs(post[i].x - pre[i].x) <= 2 && Math.abs(post[i].y - pre[i].y) <= 2 && Math.abs(post[i].w - pre[i].w) <= 2)
    check('[nested auto] nothing else moves', others, JSON.stringify(['X', 'A', 'B', 'C'].map((i) => [(post[i].x - pre[i].x).toFixed(1), (post[i].y - pre[i].y).toFixed(1)])))
    await nested.close()
  }

  // label wraps to the new width and the node never gets smaller than the label needs
  const wrap = await open(
    browser,
    'light',
    'flowchart LR\n  A[A fairly long label that wraps] --> B[Next]\n'
  )
  await wrap.getByRole('button', { name: 'Manual' }).first().click()
  await wrap.waitForTimeout(600)
  await selectNode(wrap, 'A fairly long label that wraps')
  const w0 = await bbox(wrap, 'A')
  const lines0 = await wrap.evaluate(
    () =>
      [...document.querySelectorAll('svg g.node, svg g.rough-node')]
        .find((n) => n.id.includes('-flowchart-A-'))
        .querySelector('.label')
        .getBoundingClientRect().height
  )
  const re2 = await edge(wrap, 'r')
  await drag(wrap, re2, { x: re2.x - w0.w * 0.45, y: re2.y })
  const w1 = await bbox(wrap, 'A')
  const lines1 = await wrap.evaluate(
    () =>
      [...document.querySelectorAll('svg g.node, svg g.rough-node')]
        .find((n) => n.id.includes('-flowchart-A-'))
        .querySelector('.label')
        .getBoundingClientRect().height
  )
  check(
    'shrinking re-wraps the label',
    w1.w < w0.w - 20 && lines1 > lines0 + 5,
    `w ${w0.w.toFixed(0)}→${w1.w.toFixed(0)} labelH ${lines0.toFixed(0)}→${lines1.toFixed(0)}`
  )
  if (shots) await wrap.screenshot({ path: `${shots}/resize-wrap.png` })
  await wrap.close()
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
