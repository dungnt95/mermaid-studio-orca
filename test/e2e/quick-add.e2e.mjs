// Playwright check for 4-directional quick-add, ghost preview, and unified drag-to-connect
// on the dev host (needs `npm run dev` on :5173).
// Run: node test/e2e/quick-add.e2e.mjs [--shots=<dir>]
import { mkdirSync } from 'node:fs'
import { chromium } from '../../node_modules/playwright/index.mjs'

const URL = 'http://localhost:5173/mmd.html'
const shots = (process.argv.find((a) => a.startsWith('--shots=')) ?? '').slice(8)
if (shots) mkdirSync(shots, { recursive: true })

const DOC = `flowchart TD
  A[Start] --> B[Next]
  B --> C[End]
`

let failed = 0
const check = (name, ok, extra = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` ${extra}` : ''}`)
}

async function open(browser, scheme, text = DOC) {
  const ctx = await browser.newContext({
    viewport: { width: 1300, height: 800 },
    colorScheme: scheme
  })
  const page = await ctx.newPage()
  await page.addInitScript((t) => (window.__studioDevInitial = t), text)
  await page.goto(URL)
  await page.waitForSelector('svg g.node, svg g.rough-node')
  await page.getByRole('button', { name: 'Enter edit mode' }).click()
  await page.waitForTimeout(200)
  return page
}

const fileText = (page) =>
  page.evaluate(async () => {
    await window.__studioDev.flush()
    return window.__studioDev.getFileText()
  })

const nodeBox = (page, id) =>
  page.evaluate((id) => {
    const el = [...document.querySelectorAll('svg g.node, svg g.rough-node')].find((n) =>
      n.id.includes(`-flowchart-${id}-`)
    )
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }
  }, id)

const ghostBox = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-testid="quick-add-ghost-node"]')
    if (!el) return null
    const r = el.getBoundingClientRect()
    return {
      side: el.getAttribute('data-ghost-side'),
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
      cx: r.x + r.width / 2,
      cy: r.y + r.height / 2
    }
  })

const handleStates = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.canvas-quick-add')].map((el) => ({
      side: el.getAttribute('data-add-side'),
      nearby: el.classList.contains('is-nearby'),
      active: el.classList.contains('is-active')
    }))
  )

async function selectNodeById(page, id) {
  await page.locator(`.canvas-node-hit[data-node-id="${id}"]`).first().click()
  await page.waitForSelector('.canvas-quick-add')
  await page.waitForTimeout(100)
}

async function dismissInlineEdit(page) {
  const editor = page.locator('[role="textbox"][aria-label="Edit node label"]')
  if ((await editor.count()) > 0) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
  }
}

async function hoverSide(page, side) {
  const box = await page.locator(`.canvas-quick-add[data-add-side="${side}"]`).boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(150)
  return box
}

async function clickQuickAdd(page, side) {
  const box = await hoverSide(page, side)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(500)
}

const layoutPressed = async (page, name) =>
  (await page.getByRole('button', { name }).first().getAttribute('aria-pressed')) === 'true'

const browser = await chromium.launch()
try {
  // ── 1. Light mode: Idle, Proximity, 4-way Hover + Ghost Preview, Auto/Manual clicks, Undo, Drag-connect ──
  const page = await open(browser, 'light')
  await selectNodeById(page, 'A')

  // Move mouse to node center so handles are idle
  const boxA0 = await nodeBox(page, 'A')
  await page.mouse.move(boxA0.cx, boxA0.cy)
  await page.waitForTimeout(150)

  const idleStates = await handleStates(page)
  const idleSides = idleStates.map((s) => s.side).sort()
  check(
    '[light] selecting A renders 4 directional handles initially idle',
    idleSides.join(',') === 'bottom,left,right,top' &&
      idleStates.every((s) => !s.nearby && !s.active) &&
      (await ghostBox(page)) === null,
    JSON.stringify(idleStates)
  )
  if (shots) await page.screenshot({ path: `${shots}/quick-add-idle.png` })

  // Proximity: move near right edge of A (inside edge band, outside handle button)
  await page.mouse.move(boxA0.x + boxA0.w - 4, boxA0.cy)
  await page.waitForTimeout(150)
  const nearStates = await handleStates(page)
  check(
    '[light] pointer near right edge activates is-nearby ONLY on right',
    nearStates.find((s) => s.side === 'right')?.nearby === true &&
      nearStates.filter((s) => s.side !== 'right').every((s) => !s.nearby && !s.active),
    JSON.stringify(nearStates)
  )
  if (shots) await page.screenshot({ path: `${shots}/quick-add-nearby-right.png` })

  // Hover each of the 4 handles and verify is-active + ghost node & edge direction
  const sideChecks = [
    {
      side: 'right',
      shot: 'quick-add-hover-right.png',
      ok: (g, a) => g.cx > a.cx + 40 && Math.abs(g.cy - a.cy) < 30
    },
    {
      side: 'top',
      shot: 'quick-add-hover-top.png',
      ok: (g, a) => g.cy < a.cy - 30
    },
    {
      side: 'bottom',
      shot: 'quick-add-hover-bottom.png',
      ok: (g, a) => g.cy > a.cy + 30
    },
    {
      side: 'left',
      shot: 'quick-add-hover-left.png',
      ok: (g, a) => g.cx < a.cx - 40 && Math.abs(g.cy - a.cy) < 30
    }
  ]

  for (const sc of sideChecks) {
    await hoverSide(page, sc.side)
    const states = await handleStates(page)
    const ghost = await ghostBox(page)
    const hasEdge = (await page.locator('[data-testid="quick-add-ghost-edge"]').count()) === 1
    check(
      `[light] hover ${sc.side} activates is-active and renders ghost in expected direction`,
      states.find((s) => s.side === sc.side)?.active === true &&
        ghost !== null &&
        ghost.side === sc.side &&
        hasEdge &&
        sc.ok(ghost, boxA0),
      ghost
        ? `A=(${boxA0.cx.toFixed(0)},${boxA0.cy.toFixed(0)}) ghost=(${ghost.cx.toFixed(0)},${ghost.cy.toFixed(0)})`
        : 'no ghost'
    )
    if (shots) await page.screenshot({ path: `${shots}/${sc.shot}` })
  }

  // Click bottom (primary flow-out in TD) -> stays in Auto, adds node below A, Undo removes it
  await clickQuickAdd(page, 'bottom')
  const txtAfterBottom = await fileText(page)
  const aAfterBottom = await nodeBox(page, 'A')
  const n1AfterBottom = await nodeBox(page, 'N1')
  check(
    '[light] clicking bottom (flow-out in TD) stays in Auto and adds node below A',
    (await layoutPressed(page, 'Auto')) &&
      txtAfterBottom.includes('A --> N1') &&
      n1AfterBottom !== null &&
      n1AfterBottom.cy > aAfterBottom.cy + 30,
    n1AfterBottom
      ? `A.cy=${aAfterBottom.cy.toFixed(0)} N1.cy=${n1AfterBottom.cy.toFixed(0)}`
      : 'no N1'
  )

  await dismissInlineEdit(page)
  await page.keyboard.press('Meta+z')
  await page.waitForTimeout(500)
  const txtAfterBottomUndo = await fileText(page)
  check(
    '[light] Undo after Auto bottom quick-add removes N1 and stays in Auto',
    !txtAfterBottomUndo.includes('N1') && (await layoutPressed(page, 'Auto'))
  )

  // Click right (non-flow side in TD) -> switches to Manual, places N1 right of A; ONE Undo returns to Auto
  await selectNodeById(page, 'A')
  await clickQuickAdd(page, 'right')
  const aAfterRight = await nodeBox(page, 'A')
  const n1AfterRight = await nodeBox(page, 'N1')
  check(
    '[light] clicking right (non-flow in TD) switches to Manual and places N1 to the right of A',
    (await layoutPressed(page, 'Manual')) &&
      n1AfterRight !== null &&
      n1AfterRight.cx > aAfterRight.cx + 40 &&
      Math.abs(n1AfterRight.cy - aAfterRight.cy) < 30,
    n1AfterRight
      ? `A=(${aAfterRight.cx.toFixed(0)},${aAfterRight.cy.toFixed(0)}) N1=(${n1AfterRight.cx.toFixed(0)},${n1AfterRight.cy.toFixed(0)})`
      : 'no N1'
  )

  await dismissInlineEdit(page)
  await page.keyboard.press('Meta+z')
  await page.waitForTimeout(600)
  const txtAfterRightUndo = await fileText(page)
  check(
    '[light] ONE Undo after non-flow quick-add removes N1 AND returns to Auto',
    !txtAfterRightUndo.includes('N1') && (await layoutPressed(page, 'Auto')),
    `auto=${await layoutPressed(page, 'Auto')}`
  )

  // Unified drag-to-connect from quick-add handle on A to C -> connects A --> C without adding a node
  await selectNodeById(page, 'A')
  const leftHandleBox = await page
    .locator('.canvas-quick-add[data-add-side="left"]')
    .boundingBox()
  const boxC = await nodeBox(page, 'C')
  const dragFrom = {
    x: leftHandleBox.x + leftHandleBox.width / 2,
    y: leftHandleBox.y + leftHandleBox.height / 2
  }
  await page.mouse.move(dragFrom.x, dragFrom.y)
  await page.mouse.down()
  await page.mouse.move((dragFrom.x + boxC.cx) / 2, (dragFrom.y + boxC.cy) / 2, { steps: 5 })
  await page.mouse.move(boxC.cx, boxC.cy, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(500)
  const txtAfterConnect = await fileText(page)
  check(
    '[light] dragging from quick-add handle on A to C connects A --> C without adding a node',
    txtAfterConnect.includes('A --> C') && !txtAfterConnect.includes('N1'),
    txtAfterConnect.trim().split('\n').slice(-2).join(' | ')
  )
  await page.keyboard.press('Meta+z')
  await page.waitForTimeout(500)

  // Add nodes in all 4 directions around A (right, top, left, bottom) and verify top & left placement
  await selectNodeById(page, 'A')
  await clickQuickAdd(page, 'right') // N1
  await dismissInlineEdit(page)

  await selectNodeById(page, 'A')
  await clickQuickAdd(page, 'top') // N2
  const aForTop = await nodeBox(page, 'A')
  const n2Top = await nodeBox(page, 'N2')
  check(
    '[light] clicking top places new node strictly above A',
    n2Top !== null && n2Top.cy < aForTop.cy - 30,
    n2Top ? `A.cy=${aForTop.cy.toFixed(0)} N2.cy=${n2Top.cy.toFixed(0)}` : 'no N2'
  )
  await dismissInlineEdit(page)

  await selectNodeById(page, 'A')
  await clickQuickAdd(page, 'left') // N3
  const aForLeft = await nodeBox(page, 'A')
  const n3Left = await nodeBox(page, 'N3')
  check(
    '[light] clicking left places new node strictly to the left of A',
    n3Left !== null && n3Left.cx < aForLeft.cx - 40,
    n3Left ? `A.cx=${aForLeft.cx.toFixed(0)} N3.cx=${n3Left.cx.toFixed(0)}` : 'no N3'
  )
  await dismissInlineEdit(page)

  await selectNodeById(page, 'A')
  await clickQuickAdd(page, 'bottom') // N4
  await dismissInlineEdit(page)
  if (shots) await page.screenshot({ path: `${shots}/quick-add-after-4dirs.png` })

  await page.close()

  // ── 2. Dark mode: 4 handles, hover + ghost preview, non-flow Auto -> Manual + single Undo ──
  const darkPage = await open(browser, 'dark')
  await selectNodeById(darkPage, 'A')
  const darkA = await nodeBox(darkPage, 'A')
  await darkPage.mouse.move(darkA.cx, darkA.cy)
  await darkPage.waitForTimeout(150)

  const darkIdle = await handleStates(darkPage)
  check(
    '[dark] selecting A renders 4 idle directional handles',
    darkIdle.length === 4 && darkIdle.every((s) => !s.nearby && !s.active)
  )

  await hoverSide(darkPage, 'right')
  const darkHoverStates = await handleStates(darkPage)
  const darkGhost = await ghostBox(darkPage)
  const darkHasEdge =
    (await darkPage.locator('[data-testid="quick-add-ghost-edge"]').count()) === 1
  check(
    '[dark] hover right activates is-active and renders ghost node + edge to the right of A',
    darkHoverStates.find((s) => s.side === 'right')?.active === true &&
      darkGhost !== null &&
      darkGhost.side === 'right' &&
      darkHasEdge &&
      darkGhost.cx > darkA.cx + 40 &&
      Math.abs(darkGhost.cy - darkA.cy) < 30
  )
  if (shots) await darkPage.screenshot({ path: `${shots}/quick-add-dark-hover.png` })

  await clickQuickAdd(darkPage, 'right')
  await dismissInlineEdit(darkPage)
  const darkSwitched = await layoutPressed(darkPage, 'Manual')
  await darkPage.keyboard.press('Meta+z')
  await darkPage.waitForTimeout(600)
  const darkReturned = await layoutPressed(darkPage, 'Auto')
  check(
    '[dark] non-flow right click switches to Manual and ONE Undo returns to Auto',
    darkSwitched && darkReturned && !(await fileText(darkPage)).includes('N1')
  )
  await darkPage.close()
} finally {
  await browser.close()
}

process.exit(failed ? 1 : 0)
