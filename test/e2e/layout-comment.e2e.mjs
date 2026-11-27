// Playwright check for the `%% studio-layout` comment on the dev host (needs `npm run dev` on :5173).
// Run: node test/e2e/layout-comment.e2e.mjs
import { chromium } from '../../node_modules/playwright/index.mjs'

const BASE = 'http://localhost:5173'
const FLOW = 'flowchart TD\n  A[Start] --> B{Check}\n  B -->|yes| C[Done]\n'
const MD = `---\ntitle: Doc\n---\n# Doc\n\n\`\`\`mermaid\n${FLOW}\`\`\`\n`
const OLD_LINE = (hash) =>
  `mermaid-studio-layout: ${JSON.stringify({ version: 1, blocks: [{ key: { index: 0, hash }, mode: 'manual', nodes: { A: { x: 0, y: 0 }, B: { x: 0, y: 140 }, C: { x: 0, y: 280 } }, orphans: {} }] })}`
let failed = 0
const check = (name, ok, extra = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`)
}
const fileText = (p) =>
  p.evaluate(async () => {
    await window.__studioDev.flush()
    return window.__studioDev.getFileText()
  })

async function open(browser, page_, initial) {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 800 } })
  const page = await ctx.newPage()
  await page.addInitScript((t) => (window.__studioDevInitial = t), initial)
  await page.goto(`${BASE}/${page_}`)
  await page.waitForSelector('[data-node-id], svg g.node, svg g.rough-node', { timeout: 30000 })
  await page.getByRole('button', { name: 'Enter edit mode' }).click()
  return page
}
async function dragB(page) {
  await page.getByTestId('layout-mode-manual').click()
  const node = page.locator('[data-node-id="B"]')
  await node.waitFor({ state: 'visible', timeout: 10000 })
  await page.waitForTimeout(800)
  const b = await node.boundingBox()
  const x = b.x + b.width / 2
  const y = b.y + b.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y + 20, { steps: 5 })
  await page.mouse.move(x + 140, y + 40, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(600)
  return b
}

const browser = await chromium.launch()
try {
  // .mmd: drag -> trailing comment, hidden in the editor, restored after reload
  let page = await open(browser, 'mmd.html', FLOW)
  const b0 = await dragB(page)
  const t = await fileText(page)
  check('mmd: file ends with the comment', /\n%% studio-layout: v2;[^\n]*\n?$/.test(t))
  check('mmd: no frontmatter added', !t.startsWith('---'))
  check('mmd: editor hides the comment', !(await page.locator('.cm-content').innerText()).includes('studio-layout'))
  const page2 = await open(browser, 'mmd.html', t)
  await page2.locator('[data-node-id="B"]').waitFor({ state: 'visible', timeout: 10000 })
  await page2.waitForTimeout(1000)
  const b1 = await page2.locator('[data-node-id="B"]').boundingBox()
  check('mmd: reload restores the dragged position', Math.abs(b1.x - b0.x) > 20 || Math.abs(b1.y - b0.y) > 20)

  // .md: comment inside the fence, frontmatter untouched
  page = await open(browser, 'md.html', MD)
  await dragB(page)
  const m = await fileText(page)
  check(
    'md: comment is the last line inside the fence',
    /\n%% studio-layout: v2;[^\n]*\n```\n$/.test(m) && m.startsWith('---\ntitle: Doc\n---\n')
  )

  // legacy frontmatter: opens with positions, migrated on the next edit
  const legacy = `---\n${OLD_LINE('stale')}\n---\n${FLOW}`
  page = await open(browser, 'mmd.html', legacy)
  await page.locator('[data-node-id="C"]').first().waitFor({ state: 'visible', timeout: 15000 })
  await page.waitForTimeout(1200)
  check('legacy: opening does not rewrite', (await page.evaluate(() => window.__studioDev.changeCount())) === 0)
  await page.locator('.cm-content').click()
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+End`)
  await page.keyboard.type('  C --> D')
  const l = await fileText(page)
  check('legacy: migrated to comment, old line gone', /\n%% studio-layout: v2;.*C:/.test(l) && !l.includes('mermaid-studio-layout') && !l.startsWith('---'))
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
