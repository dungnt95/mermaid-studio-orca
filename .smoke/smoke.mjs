// Browser smoke against the built editor served statically (dev host, no Orca).
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../editor')
const outDir = join(here, 'out')
const NEW_FILE_TEMPLATE = await readFile(resolve(here, '../templates/new.mmd'), 'utf8')
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://x')
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '')
    const file = join(root, rel || 'index.html')
    if (!file.startsWith(root)) throw new Error('outside root')
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404).end('not found')
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

const failures = []
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`)
  if (!ok) failures.push(msg)
}

await mkdir(outDir, { recursive: true })
const browser = await chromium.launch()
try {
  for (const [page_, fileKind] of [
    ['mmd.html', 'mermaid'],
    ['md.html', 'markdown'],
    ['json.html', 'json'],
    ['yaml.html', 'yaml']
  ]) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
    const errors = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.goto(`${base}/${page_}`)

    const svg = page.locator('.preview-svg-host > svg[data-mermaid-version="13.0.0"]')
    try {
      await svg.waitFor({ state: 'attached', timeout: 30000 })
      check(true, `${page_}: diagram svg rendered`)
    } catch {
      check(false, `${page_}: diagram svg rendered`)
    }
    await page.screenshot({ path: join(outDir, `${fileKind}-initial.png`) })

    if (fileKind === 'mermaid') {
      const hasHook = await page.evaluate(() => typeof window.__studioDev?.replaceFromOutside === 'function')
      check(hasHook, 'mmd.html: window.__studioDev.replaceFromOutside present')
      if (hasHook) {
        const label = 'SmokeOutsideLabel'
        await page.evaluate(
          (t) => window.__studioDev.replaceFromOutside(t),
          `flowchart LR\n  A[${label}] --> B[Other]\n`
        )
        try {
          await page.waitForFunction(
            (l) => [...document.querySelectorAll('svg')].some((s) => s.textContent?.includes(l)),
            label,
            { timeout: 15000 }
          )
          check(true, 'mmd.html: preview updated after outside replace')
        } catch {
          check(false, 'mmd.html: preview updated after outside replace')
        }
        await page.screenshot({ path: join(outDir, 'mermaid-replaced.png') })
      }
    }

    check(errors.length === 0, `${page_}: no console errors${errors.length ? ` -> ${errors.join(' | ')}` : ''}`)
    await page.close()
  }

// ---------- Scenario helpers ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function open(page_, { initial, dark } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1400, height: 900 },
    colorScheme: dark ? 'dark' : 'light'
  })
  const page = await ctx.newPage()
  page.errors = []
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()))
  page.on('pageerror', (e) => page.errors.push(String(e)))
  if (initial !== undefined) await page.addInitScript((t) => { window.__studioDevInitial = t }, initial)
  await page.goto(`${base}/${page_}`)
  const ready =
    initial === '' || initial === NEW_FILE_TEMPLATE
      ? '.cm-content'
      : '.preview-svg-host > svg[data-mermaid-version="13.0.0"]'
  await page.locator(ready).waitFor({ state: 'attached', timeout: 10000 })
  await page.waitForFunction(() => typeof window.__studioDev?.flush === 'function')
  return page
}
const fileText = (page) => page.evaluate(() => window.__studioDev.getFileText())
const flush = (page) => page.evaluate(() => window.__studioDev.flush())
const previewHas = (page, t, timeout = 15000) =>
  page
    .waitForFunction((l) => [...document.querySelectorAll('svg')].some((s) => s.textContent?.includes(l)), t, { timeout })
    .then(() => true, () => false)
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
async function typeAtEnd(page, text) {
  await page.locator('.cm-content').click()
  await page.keyboard.press(`${MOD}+End`)
  await page.keyboard.type(text)
}
const scenario = async (name, fn) => {
  let page
  try {
    page = await fn()
  } catch (e) {
    check(false, `${name}: threw ${String(e).split('\n')[0]}`)
  } finally {
    if (page) {
      if (page.errors.length) check(false, `${name}: console errors -> ${page.errors.join(' | ')}`)
      await page.context().close()
    }
  }
}
const BASE = 'flowchart TD\n  A[Start] --> B[Mid]\n  B --> C[End]\n'

try {
  await scenario('guide template preview', async () => {
    const page = await open('md.html', { initial: `\`\`\`mermaid\n${NEW_FILE_TEMPLATE}\`\`\`\n` })
    check(
      (await previewHas(page, 'Open Mermaid', 5000)) &&
        (await previewHas(page, 'Start from scratch', 5000)),
      'guide: renders cleanly as flowchart TD'
    )
    await page.screenshot({ path: join(outDir, 'guide-preview.png') })
    return page
  })

  await scenario('new mermaid guide template', async () => {
    const page = await open('mmd.html', { initial: NEW_FILE_TEMPLATE })
    page.setDefaultTimeout(6000)
    const starter = page.getByRole('region', { name: 'New diagram' })
    await starter.waitFor()
    await page.screenshot({ path: join(outDir, 'starter-guide.png') })
    check(await page.evaluate(() => window.__studioDev.changeCount() === 0), 'guide: opens without a write')
    for (const [label, header] of [
      ['Flowchart', 'flowchart'],
      ['Sequence Diagram', 'sequenceDiagram'],
      ['State Diagram', 'stateDiagram-v2'],
      ['Mindmap', 'mindmap'],
      ['Architecture', 'architecture-beta']
    ]) {
      await starter.getByRole('button', { name: label, exact: true }).click()
      await page.getByRole('button', { name: 'Exit edit mode' }).waitFor()
      await flush(page)
      check((await fileText(page)).startsWith(header), `guide: ${label} replaces guide with editable source`)
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await starter.waitFor()
      await flush(page)
      check((await fileText(page)) === NEW_FILE_TEMPLATE, `guide: undo ${label} restores guide template`)
    }
    await page.getByRole('button', { name: 'Start from scratch' }).click()
    await page.getByRole('button', { name: 'Browse templates' }).waitFor()
    await flush(page)
    check((await fileText(page)) === '', 'guide: start from scratch clears guide template')
    check(await page.evaluate(() => document.activeElement.matches('.cm-content')), 'guide: start from scratch focuses editor')
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await starter.getByRole('button', { name: 'Flowchart', exact: true }).waitFor()
    await flush(page)
    check((await fileText(page)) === NEW_FILE_TEMPLATE, 'guide: undo start from scratch restores guide and templates')
    await typeAtEnd(page, '  Scratch --> Custom[Edited]\n')
    check(await previewHas(page, 'Edited', 5000), 'guide: direct edit leaves starter and renders user flowchart')
    await flush(page)
    check((await fileText(page)).includes('Custom[Edited]'), 'guide: direct edit preserves user changes')
    return page
  })

  await scenario('blank diagram', async () => {
    const page = await open('mmd.html', { initial: '' })
    page.setDefaultTimeout(6000)
    const starter = page.getByRole('region', { name: 'New diagram' })
    await starter.waitFor()
    await page.screenshot({ path: join(outDir, 'starter.png') })
    check(await page.evaluate(() => window.__studioDev.changeCount() === 0), 'blank: opens without a write')
    for (const [label, header] of [
      ['Flowchart', 'flowchart'],
      ['Sequence Diagram', 'sequenceDiagram'],
      ['State Diagram', 'stateDiagram-v2'],
      ['Mindmap', 'mindmap'],
      ['Architecture', 'architecture-beta']
    ]) {
      await starter.getByRole('button', { name: label, exact: true }).click()
      await page.getByRole('button', { name: 'Exit edit mode' }).waitFor()
      await flush(page)
      check((await fileText(page)).startsWith(header), `blank: ${label} creates editable source`)
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await starter.waitFor()
      await flush(page)
      check((await fileText(page)) === '', `blank: undo ${label} restores empty file`)
    }
    await page.getByRole('button', { name: 'Redo', exact: true }).click()
    await page.locator('[data-architecture-id="api"]').first().waitFor()
    await flush(page)
    check((await fileText(page)).includes('api:R --> L:db'), 'blank: redo restores architecture')
    return page
  })

  await scenario('scratch', async () => {
    const page = await open('mmd.html', { initial: '', dark: true })
    page.setDefaultTimeout(6000)
    await page.setViewportSize({ width: 640, height: 520 })
    const starter = page.getByRole('region', { name: 'New diagram' })
    check(await starter.evaluate(el => el.scrollHeight <= el.clientHeight), 'scratch: all choices fit a compact pane')
    await page.screenshot({ path: join(outDir, 'starter-dark.png') })
    await page.getByRole('button', { name: 'Start from scratch' }).click()
    await page.getByRole('button', { name: 'Browse templates' }).click()
    await page.getByRole('button', { name: 'Start from scratch' }).click()
    check(await page.evaluate(() => document.activeElement.matches('.cm-content') &&
      window.__studioDev.changeCount() === 0), 'scratch: focuses code without inserting text')
    await page.keyboard.type('flowchart LR')
    await page.keyboard.insertText('\n  A[First] --> B[Second]\n')
    check(await previewHas(page, 'Second', 5000), 'scratch: typed code renders')
    await flush(page)
    check(await fileText(page) === 'flowchart LR\n  A[First] --> B[Second]\n', 'scratch: only typed text saved')
    return page
  })

  await scenario('paste into empty editor', async () => {
    const page = await open('mmd.html', { initial: '' })
    const editor = page.locator('.cm-content')
    await editor.click()
    await editor.evaluate((el, text) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', text)
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }, BASE)
    check(await previewHas(page, 'Mid', 5000), 'blank: pasted code renders without a template')
    await flush(page)
    check(await fileText(page) === BASE, 'blank: paste preserves exact source')
    return page
  })

  // 1 typing
  await scenario('typing', async () => {
    const page = await open('mmd.html')
    await typeAtEnd(page, '\n  B --> Z[Typed]')
    await flush(page)
    check((await fileText(page)).includes('Typed'), 'typing: file text contains Typed')
    check(await previewHas(page, 'Typed'), 'typing: preview shows Typed')
    await page.screenshot({ path: join(outDir, 'typing.png') })
    return page
  })

  // 2 undo after outside replace
  await scenario('undo', async () => {
    const page = await open('mmd.html', { initial: BASE })
    await typeAtEnd(page, '\n  C --> Z[Typed]')
    await sleep(100)
    await page.evaluate((t) => window.__studioDev.replaceFromOutside(t), BASE.replace('A[Start]', 'A[Start]') + '  %% outside-tail\n')
    await sleep(500)
    await flush(page)
    let t = await fileText(page)
    check(t.includes('Typed') && t.includes('outside-tail'), 'undo: merged file has typed and outside change')
    await page.locator('.cm-content').click()
    await page.keyboard.press(`${MOD}+z`)
    await sleep(500)
    await flush(page)
    t = await fileText(page)
    check(!t.includes('Typed') && t.includes('outside-tail'), 'undo: Meta+Z undoes typed text only, outside change stays')
    return page
  })

  // 3 conflict banner
  await scenario('conflict', async () => {
    const page = await open('mmd.html', { initial: BASE })
    await page.locator('.cm-content').click()
    await page.keyboard.press(`${MOD}+End`)
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('End')
    await page.keyboard.type(' %%mine')
    await sleep(100)
    await page.evaluate(
      (t) => window.__studioDev.replaceFromOutside(t),
      'flowchart TD\n  A[Start] --> B[Changed Elsewhere]\n  B --> C[End]\n'
    )
    const banner = page.getByText('File changed outside')
    try {
      await banner.waitFor({ state: 'visible', timeout: 10000 })
      check(true, 'conflict: banner visible')
    } catch {
      check(false, 'conflict: banner visible')
    }
    await page.screenshot({ path: join(outDir, 'conflict.png') })
    return page
  })

  // 4 canvas op
  await scenario('canvas', async () => {
    const page = await open('mmd.html', { initial: BASE })
    await page.getByRole('button', { name: 'Enter edit mode' }).click()
    const node = page.locator('[data-node-id="C"]')
    await node.waitFor({ state: 'visible', timeout: 10000 })
    await node.click()
    const before = await fileText(page)
    await page.keyboard.press('Tab')
    await sleep(600)
    // Tab opens an inline label editor for the new node; Escape/Enter commits.
    await page.keyboard.press('Enter')
    await sleep(300)
    await flush(page)
    const afterAdd = await fileText(page)
    check(afterAdd !== before && /C\s*-->/.test(afterAdd), 'canvas: Tab adds connected node after C')
    await page.screenshot({ path: join(outDir, 'canvas-add.png') })
    await page.locator('[data-node-id="A"]').click()
    await page.keyboard.press('Delete')
    await sleep(400)
    await flush(page)
    const afterDel = await fileText(page)
    check(!/\bA\[Start\]/.test(afterDel) && afterDel !== afterAdd, 'canvas: Delete removes selected node A')
    return page
  })

  for (const [kind, initial, selector] of [
    ['state', 'stateDiagram-v2\n  Start --> Done\n', '[data-state-id="Done"]'],
    ['sequence', 'sequenceDiagram\n  Alice->>Bob: Hello\n', '[data-testid="seq-participant-top-Alice"]'],
    ['mindmap', 'mindmap\n  root\n    Child\n', '[aria-label="Node Child"]']
  ]) {
    await scenario(kind, async () => {
      const page = await open('mmd.html', { initial })
      await page.getByRole('button', { name: 'Enter edit mode' }).click({ timeout: 4000 })
      await page.locator(selector).dblclick({ timeout: 4000 })
      const input = page.locator('.canvas-inline-content')
      await input.fill('Revised', { timeout: 4000 })
      await input.press('Enter')
      check(await previewHas(page, 'Revised', 4000), `${kind}: inline label visible in v13 SVG`)
      await flush(page)
      check((await fileText(page)).includes('Revised'), `${kind}: rename saved to source`)
      await page.screenshot({ path: join(outDir, `${kind}-rename.png`) })
      return page
    })
  }

  await scenario('architecture', async () => {
    const initial = 'architecture-beta\n  service a(server)[API]\n  service b(database)[Store]\n  a:R --> L:b\n'
    const page = await open('mmd.html', { initial })
    check(await previewHas(page, 'Store', 4000), 'architecture: services rendered')
    await page.getByRole('button', { name: 'Enter edit mode' }).click({ timeout: 4000 })
    check(await page.getByTestId('layout-picker-trigger').innerText() === 'Compass', 'architecture: Compass is the default')
    check((await fileText(page)) === initial, 'architecture: entering edit mode does not change source')
    await page.screenshot({ path: join(outDir, 'palette-architecture.png') })
    // Select service -> toolbar appears -> click empty canvas -> toolbar disappears.
    await page.locator('[data-architecture-id="a"]').click()
    await page.locator('.architecture-toolbar').waitFor({ state: 'visible' })
    const vp = await page.locator('.preview-viewport').boundingBox()
    await page.mouse.click(vp.x + vp.width - 40, vp.y + vp.height - 40)
    await page.locator('.architecture-toolbar').waitFor({ state: 'hidden' })
    check(true, 'architecture: clicking empty canvas hides toolbar')
    // Double-click service -> inline editor opens -> type -> click empty canvas -> commits, blurs, hides toolbar.
    await page.locator('[data-architecture-id="a"]').dblclick()
    const inlineInput = page.locator('.architecture-inline')
    await inlineInput.waitFor({ state: 'visible' })
    await inlineInput.fill('Gateway')
    await page.mouse.click(vp.x + vp.width - 40, vp.y + vp.height - 40)
    await inlineInput.waitFor({ state: 'hidden' })
    await page.locator('.architecture-toolbar').waitFor({ state: 'hidden' })
    check(await previewHas(page, 'Gateway', 4000), 'architecture: clicking empty canvas commits inline rename and blurs')
    // Switch service -> junction -> service while preserving connected edge.
    await page.locator('[data-architecture-id="a"]').click()
    await page.locator('.architecture-toolbar').getByRole('button', { name: 'To junction' }).click()
    await page.locator('.architecture-toolbar').getByRole('button', { name: 'To service' }).waitFor({ state: 'visible' })
    await flush(page)
    check(
      (await fileText(page)).includes('junction a') && (await fileText(page)).includes('a:R --> L:b'),
      'architecture: To junction converts service and keeps connected edge'
    )
    await page.locator('.architecture-toolbar').getByRole('button', { name: 'To service' }).click()
    await page.locator('.architecture-toolbar').getByRole('button', { name: 'To junction' }).waitFor({ state: 'visible' })
    await flush(page)
    check(
      (await fileText(page)).includes('service a(server)[a]') && (await fileText(page)).includes('a:R --> L:b'),
      'architecture: To service converts junction back and keeps connected edge'
    )
    // Junction quick-add: visible junction marker + new service has default server icon & label.
    const jPage = await open('mmd.html', { initial: 'architecture-beta\n  junction J1\n' })
    await jPage.getByRole('button', { name: 'Enter edit mode' }).click()
    await jPage.locator('[data-architecture-id="J1"]').click()
    await jPage.getByRole('button', { name: 'Connect J1 R' }).click()
    await jPage.locator('.architecture-inline').waitFor({ state: 'visible' })
    await jPage.keyboard.press('Enter')
    check(await previewHas(jPage, 'Service', 4000), 'architecture: junction quick-add creates labeled service with icon')
    await flush(jPage)
    check(
      (await fileText(jPage)).includes('service S1(server)[Service]') &&
        (await fileText(jPage)).includes('J1:R --> L:S1'),
      'architecture: junction quick-add keeps junction on left and connects to new service'
    )
    await jPage.screenshot({ path: join(outDir, 'fix-arch-junction-quickadd.png') })
    await jPage.context().close()
    return page
  })

  await scenario('empty palettes', async () => {
    // State from bare stateDiagram-v2
    let page = await open('mmd.html', { initial: 'stateDiagram-v2\n' })
    page.setDefaultTimeout(6000)
    await page.getByRole('button', { name: 'Enter edit mode' }).click()
    const statePalette = page.locator('.state-palette')
    await statePalette.waitFor()
    await statePalette.getByRole('button', { name: 'Add start' }).click()
    check(await previewHas(page, 'State1', 5000), 'palette-state: Add start creates first state on empty canvas')
    await statePalette.getByRole('button', { name: 'Add composite' }).click()
    check(await previewHas(page, 'Group1', 5000), 'palette-state: Add composite creates composite container')
    // Double-click state -> inline editor opens -> type -> click empty canvas -> blurs & commits under Panzoom.
    await page.locator('[data-state-id="State1"]').dblclick()
    const stateInline = page.locator('.state-inline-editor .canvas-inline-content')
    await stateInline.waitFor({ state: 'visible' })
    await stateInline.fill('Running')
    const svp = await page.locator('.preview-viewport').boundingBox()
    await page.mouse.click(svp.x + svp.width - 40, svp.y + svp.height - 40)
    await stateInline.waitFor({ state: 'hidden' })
    check(await previewHas(page, 'Running', 4000), 'palette-state: clicking empty canvas commits inline edit and blurs')
    await page.locator('[data-state-id="Group1"]').click()
    await page.screenshot({ path: join(outDir, 'palette-state.png') })
    // Verify layout picker popover renders above .state-palette (z-index fix)
    await page.getByTestId('layout-picker-trigger').click()
    const pickerMenu = page.getByRole('listbox')
    await pickerMenu.waitFor({ state: 'visible' })
    const menuOnTop = await page.evaluate(() => {
      const menu = document.querySelector('[role="listbox"]')
      const palette = document.querySelector('.state-palette')
      if (!menu || !palette) return false
      const r = palette.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + 20, r.top + 20)
      return Boolean(hit && menu.contains(hit))
    })
    check(menuOnTop, 'palette-state: layout picker menu renders above state palette')
    await sleep(200)
    await page.screenshot({ path: join(outDir, 'fix-layout-menu-zindex.png') })
    await page.context().close()

    // Architecture ELK arrowhead stub clearance (repro with junction + bottom branch)
    page = await open('mmd.html', {
      initial:
        '---\nconfig:\n  layout: elk\n---\narchitecture-beta\n  service api(server)[API]\n  service db(database)[Database]\n  junction j1\n  service s1(server)[56456546]\n  service svc(server)[Service]\n  api:R --> L:db\n  api:R --> L:j1\n  j1:R --> L:s1\n  api:B --> T:svc\n'
    })
    page.setDefaultTimeout(6000)
    const minStub = await page.evaluate(() => {
      const paths = [...document.querySelectorAll('.preview-svg-host path.edge')]
      let min = Infinity
      for (const p of paths) {
        const d = p.getAttribute('d') ?? ''
        const pts = [...d.matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/g)].map((m) => [
          Number(m[1]),
          Number(m[2])
        ])
        if (pts.length >= 2) {
          const [x1, y1] = pts[pts.length - 2]
          const [x2, y2] = pts[pts.length - 1]
          min = Math.min(min, Math.hypot(x2 - x1, y2 - y1))
        }
      }
      return min
    })
    check(minStub >= 23.5, `architecture-elk: end stubs clear of corner (min=${minStub.toFixed(1)}px)`)
    await page.screenshot({ path: join(outDir, 'fix-arch-elk-arrows.png') })
    await page.context().close()

    // Mindmap from bare mindmap (no trailing newline!)
    page = await open('mmd.html', { initial: 'mindmap' })
    page.setDefaultTimeout(6000)
    await page.getByRole('button', { name: 'Enter edit mode' }).click()
    const mmPalette = page.locator('.mindmap-palette')
    await mmPalette.waitFor()
    await mmPalette.getByRole('button', { name: 'Add root topic' }).click()
    check(await previewHas(page, 'Central Topic', 5000), 'palette-mindmap: Add root topic creates root on bare mindmap')
    await page.keyboard.press('Escape')
    await mmPalette.getByRole('button', { name: 'Add child topic' }).click()
    check(await previewHas(page, 'New node', 5000), 'palette-mindmap: Add child topic adds branch from palette')
    await page.keyboard.press('Escape')
    await page.screenshot({ path: join(outDir, 'palette-mindmap.png') })
    await page.context().close()

    // Sequence from bare sequenceDiagram
    page = await open('mmd.html', { initial: 'sequenceDiagram\n' })
    page.setDefaultTimeout(6000)
    await page.getByRole('button', { name: 'Enter edit mode' }).click()
    const seqPalette = page.locator('.sequence-palette')
    await seqPalette.waitFor()
    check(await seqPalette.getByRole('button', { name: 'Add message' }).isDisabled(), 'palette-sequence: Message disabled when 0 actors')
    await seqPalette.getByRole('button', { name: 'Add participant' }).click()
    await page.keyboard.press('Escape')
    await seqPalette.getByRole('button', { name: 'Add actor' }).click()
    await page.keyboard.press('Escape')
    await seqPalette.getByRole('button', { name: 'Add message' }).click()
    await page.keyboard.press('Escape')
    check(await previewHas(page, 'Message', 5000), 'palette-sequence: Participant + Actor + Message built visually from empty canvas')
    await page.screenshot({ path: join(outDir, 'palette-sequence.png') })
    return page
  })
 
  await scenario('math', async () => {
    const page = await open('mmd.html', { initial: 'flowchart LR\n  A["$$x^2$$"] --> B[Result]\n' })
    const formula = page.locator('.preview-svg-host g.node[data-id="A"]')
    check(await formula.locator('path').count() > 0 && !(await formula.textContent()).includes('$$'), 'math: formula typeset as static paths')
    return page
  })

  // 5 manual layout persistence
  await scenario('manual', async () => {
    const page = await open('mmd.html', { initial: BASE })
    await page.getByRole('button', { name: 'Enter edit mode' }).click()
    await page.getByTestId('layout-mode-manual').click()
    const node = page.locator('[data-node-id="B"]')
    await node.waitFor({ state: 'visible', timeout: 10000 })
    await sleep(800)
    const b = await node.boundingBox()
    const sx = b.x + b.width / 2, sy = b.y + b.height / 2
    await page.mouse.move(sx, sy)
    await page.mouse.down()
    await page.mouse.move(sx + 60, sy + 20, { steps: 5 })
    await page.mouse.move(sx + 140, sy + 40, { steps: 10 })
    await page.mouse.up()
    await sleep(600)
    await flush(page)
    const t = await fileText(page)
    check(/\n%% studio-layout: v2;[^\n]*\n?$/.test(t), 'manual: file ends with the %% studio-layout comment')
    check(!t.startsWith('---'), 'manual: frontmatter untouched')
    const editorText = await page.locator('.cm-content').innerText()
    check(!editorText.includes('studio-layout'), 'manual: editor hides layout comment')
    const moved = await page.locator('[data-node-id="B"]').boundingBox()
    check(Math.abs(moved.x - b.x) > 20 || Math.abs(moved.y - b.y) > 20, 'manual: node moved by drag')
    await page.screenshot({ path: join(outDir, 'manual-dragged.png') })
    const p2 = await open('mmd.html', { initial: t })
    await p2.getByRole('button', { name: 'Enter edit mode' }).click()
    const n2 = p2.locator('[data-node-id="B"]')
    await n2.waitFor({ state: 'visible', timeout: 10000 })
    await sleep(800)
    const b2 = await n2.boundingBox()
    // compare relative to node A (viewport fit may differ)
    const a1 = await page.locator('[data-node-id="A"]').boundingBox()
    const a2 = await p2.locator('[data-node-id="A"]').boundingBox()
    const d1 = [moved.x - a1.x, moved.y - a1.y], d2 = [b2.x - a2.x, b2.y - a2.y]
    check(
      Math.abs(d1[0] - d2[0]) <= 4 && Math.abs(d1[1] - d2[1]) <= 4,
      `manual: reload keeps dragged position (rel to A: ${d1.map(Math.round)} vs ${d2.map(Math.round)})`
    )
    await p2.screenshot({ path: join(outDir, 'manual-reloaded.png') })
    if (p2.errors.length) check(false, `manual reload console errors -> ${p2.errors.join(' | ')}`)
    await p2.context().close()
    return page
  })

  // 6 export
  await scenario('export', async () => {
    const page = await open('mmd.html')
    await page.getByTestId('export-menu').click()
    await page.getByTestId('export-svg').click()
    await page.waitForFunction(() => window.__studioDev.saved.length >= 1, null, { timeout: 15000 })
    let r = await page.evaluate(() => {
      const s = window.__studioDev.saved[0]
      const d = typeof s.data === 'string' ? s.data : new TextDecoder().decode(s.data)
      return { mime: s.mimeType, head: d.slice(0, 6), n: window.__studioDev.saved.length, external: d.includes('var(--') }
    })
    check(r.n === 1 && r.mime === 'image/svg+xml' && /^(<svg|<\?xml)/.test(r.head), `export: svg saved (${r.mime}, ${r.head})`)
    check(!r.external, 'export: SVG colours do not depend on CSS variables')
    await page.getByTestId('export-menu').click()
    await page.getByTestId('export-png').click()
    await page.waitForFunction(() => window.__studioDev.saved.length >= 2, null, { timeout: 30000 })
    r = await page.evaluate(() => {
      const s = window.__studioDev.saved[1]
      const d = s.data
      const u8 = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer ?? [], d.byteOffset ?? 0, d.byteLength ?? 0)
      return { mime: s.mimeType, magic: [...u8.slice(0, 4)], isAB: d instanceof ArrayBuffer || ArrayBuffer.isView(d) }
    })
    check(
      r.mime === 'image/png' && r.isAB && r.magic.join() === '137,80,78,71',
      `export: png saved (${r.mime}, magic ${r.magic})`
    )
    return page
  })

  // 7 markdown blocks
  await scenario('md', async () => {
    const page = await open('md.html')
    await page.getByTestId('block-select').selectOption('1')
    check(await previewHas(page, 'Alice'), 'md: block 2 preview shows sequence diagram')
    await page.screenshot({ path: join(outDir, 'md-block2.png') })
    await typeAtEnd(page, '\n  Alice->>Bob: Typed2')
    await flush(page)
    const t = await fileText(page)
    check(t.includes('Typed2'), 'md: typed text in block 2')
    check(t.includes('flowchart LR\n  A --> B --> C') && t.includes('Some text between diagrams.') && t.includes('# Mermaid Studio'), 'md: block 1 and prose unchanged')
    return page
  })

  // 7b markdown: a lone fence line typed inside a block must not duplicate text
  await scenario('md-fence', async () => {
    const page = await open('md.html')
    await typeAtEnd(page, '\n```\n  X --> Y')
    await page.keyboard.type('zz')
    await flush(page)
    const t = await fileText(page)
    check((t.match(/X --> Yzz/g) ?? []).length === 1 && !t.includes('X --> Y\n'), 'md-fence: typed fence line does not duplicate text')
    check(t.includes('Some text between diagrams.') && t.includes('Alice->>Bob: Hello'), 'md-fence: rest of file intact')
    return page
  })

  // 7c manual layout missing a node position: opening must not write the file back
  await scenario('manual-open', async () => {
    const sidecar = {
      version: 1,
      blocks: [{ key: { index: 0, hash: 'stale' }, mode: 'manual', nodes: { A: { x: 0, y: 0 }, B: { x: 0, y: 120 } }, orphans: {} }]
    }
    const initial = `---\nmermaid-studio-layout: ${JSON.stringify(sidecar)}\n---\n${BASE}`
    const page = await open('mmd.html', { initial })
    await page.getByRole('button', { name: 'Enter edit mode' }).click()
    await page.locator('[data-node-id="C"]').first().waitFor({ state: 'visible', timeout: 15000 })
    await sleep(1500)
    await flush(page)
    const n = await page.evaluate(() => window.__studioDev.changeCount())
    check(n === 0, `manual-open: no host.change on open (changeCount ${n})`)
    await typeAtEnd(page, '\n  C --> D')
    await flush(page)
    const t = await fileText(page)
    check(/\n%% studio-layout: v2;.*[=;]C:-?\d+,-?\d+/.test(t), 'manual-open: seeded position persisted as comment with the next real edit')
    check(!t.includes('mermaid-studio-layout'), 'manual-open: legacy frontmatter line migrated away')
    return page
  })

  // scroll: plain wheel pans, Meta/Ctrl+wheel zooms
  await scenario('scroll', async () => {
    const page = await open('mmd.html')
    const read = () =>
      page.evaluate(() => {
        const el = document.querySelector('.preview-stage')
        const m = new DOMMatrixReadOnly(getComputedStyle(el).transform)
        return { scale: m.a, ty: m.f, tx: m.e }
      })
    const box = await page.locator('svg').filter({ hasText: /\S/ }).first().boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    const a = await read()
    await page.mouse.wheel(0, 120)
    await sleep(300)
    const b = await read()
    check(b.ty !== a.ty && Math.abs(b.scale - a.scale) < 1e-6, `scroll: plain wheel pans Y (ty ${a.ty}->${b.ty}) without zoom`)
    await page.screenshot({ path: join(outDir, 'scroll-pan.png') })
    await page.keyboard.down(MOD)
    await page.mouse.wheel(0, -200)
    await sleep(300)
    await page.keyboard.up(MOD)
    const c = await read()
    check(c.scale > b.scale, `scroll: ${MOD}+wheel zooms (scale ${b.scale.toFixed(3)}->${c.scale.toFixed(3)})`)
    await page.screenshot({ path: join(outDir, 'scroll-zoom.png') })
    return page
  })

  // 8 dark mode
  await scenario('dark', async () => {
    const page = await open('mmd.html', { dark: true })
    const lum = await page.evaluate(() => {
      const m = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).map(Number)
      return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255
    })
    await page.screenshot({ path: join(outDir, 'dark.png') })
    check(lum < 0.3, `dark: body background dark (luminance ${lum.toFixed(2)})`)
    return page
  })
} catch (e) {
  check(false, `scenarios crashed: ${e}`)
}
} finally {
  await browser.close()
  server.close()
}
if (failures.length) {
  console.error(`${failures.length} smoke check(s) failed`)
  process.exit(1)
}
console.log('smoke OK; screenshots in .smoke/out')
