// Playwright architecture editor gate on the dev host (npm run dev on :5173).
// Run: node test/e2e/architecture-editor.e2e.mjs [--shots=.smoke/out]
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from '../../node_modules/playwright/index.mjs'

const HOST_URL = 'http://localhost:5173/mmd.html'
const shots = (process.argv.find((arg) => arg.startsWith('--shots=')) ?? '').slice(8)
if (shots) mkdirSync(shots, { recursive: true })
const icons = JSON.parse(
  readFileSync(
    new URL('../../src/renderer/src/canvas/architecture/icons.json', import.meta.url),
    'utf8'
  )
)
const lambdaPath = icons.icons['aws-lambda'].body.match(/\bd="([^"]+)"/)?.[1]
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'
const SINGLE = 'architecture-beta\n  service A(server)[Alpha]\n'
const PAIR = 'architecture-beta\n  service A(server)[Alpha]\n  service S2(database)[Beta]\n'
const CONNECTED = `${PAIR}  A:R --> L:S2\n`
let failed = 0

function check(name, ok, detail = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` ${detail}` : ''}`)
}

async function scenario(browser, scheme, name, text, fn) {
  const context = await browser.newContext({
    viewport: { width: 1300, height: 800 },
    colorScheme: scheme
  })
  const blocked = []
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return route.continue()
    blocked.push(url.href)
    return route.abort()
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(7000)
    await page.addInitScript((source) => {
      window.__studioDevInitial = source
    }, text)
    await page.goto(HOST_URL)
    await page.locator('.preview-svg-host > svg').waitFor()
    await page.getByRole('button', { name: 'Enter edit mode' }).click()
    await page.locator('[data-architecture-id="A"]').waitFor({ state: 'visible', timeout: 30000 })
    await fn(page, blocked)
  } catch (error) {
    check(`[${scheme}] ${name}`, false, error.message)
  } finally {
    await context.close()
  }
}

const fileText = (page) =>
  page.evaluate(async () => {
    await window.__studioDev.flush()
    return window.__studioDev.getFileText()
  })

async function sourceUntil(page, predicate) {
  const deadline = Date.now() + 10000
  let source = ''
  do {
    source = await fileText(page)
    if (predicate(source)) return source
    await page.waitForTimeout(100)
  } while (Date.now() < deadline)
  return source
}

const item = (page, id) => page.locator(`[data-architecture-id="${id}"]`).first()
const port = (page, id, side) =>
  page.getByRole('button', { name: `Connect ${id} ${side}`, exact: true })
async function select(page, id) {
  await item(page, id).click()
  await port(page, id, 'R').waitFor({ state: 'visible' })
}
async function dismissName(page) {
  const input = page.getByRole('textbox', { name: 'Name', exact: true })
  if (await input.isVisible()) await input.press('Escape')
}
async function shot(page, name) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, animations: 'disabled' })
}
async function clickEdge(page, index) {
  // Straight SVG paths have zero width or height. Click the actual stroke, not its bounding box.
  const point = await page.locator(`[data-architecture-edge="${index}"]`).evaluate((path) => {
    const mid = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM())
    return { x: mid.x, y: mid.y }
  })
  await page.mouse.click(point.x, point.y)
}
async function drag(page, source, target, targetSide) {
  const a = await source.boundingBox()
  const b = await target.boundingBox()
  if (!a || !b) throw new Error('Missing drag endpoint geometry')
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 }
  const end = {
    x:
      b.x + (targetSide === 'L' ? b.width * 0.1 : targetSide === 'R' ? b.width * 0.9 : b.width / 2),
    y:
      b.y +
      (targetSide === 'T' ? b.height * 0.1 : targetSide === 'B' ? b.height * 0.9 : b.height / 2)
  }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 12 })
  await page.mouse.up()
}

const sides = [
  ['R', 'L'],
  ['L', 'R'],
  ['T', 'B'],
  ['B', 'T']
]
const browser = await chromium.launch()
try {
  for (const scheme of ['light', 'dark']) {
    for (const [from, to] of sides) {
      await scenario(browser, scheme, `quick-add ${from}`, SINGLE, async (page) => {
        await select(page, 'A')
        for (const [side] of sides)
          check(`[${scheme}] ${side} port visible`, await port(page, 'A', side).isVisible())
        await port(page, 'A', from).hover()
        check(
          `[${scheme}] hovering ${from} shows ghost preview`,
          await page.getByTestId('architecture-ghost').isVisible()
        )
        if (from === 'R') await shot(page, `architecture-${scheme}-port-hover`)
        await port(page, 'A', from).click()
        const text = await sourceUntil(page, (t) => t.includes(`A:${from} --> ${to}:S1`))
        check(
          `[${scheme}] quick-add ${from} creates service and opposite-port edge`,
          /service\s+S1\b/.test(text) && text.includes(`A:${from} --> ${to}:S1`),
          text.trim().replaceAll('\n', ' | ')
        )
        const newName = page.getByRole('textbox', { name: 'Name', exact: true })
        await newName.waitFor({ state: 'visible', timeout: 15000 })
        check(`[${scheme}] quick-add opens inline naming`, await newName.isVisible())
        if (from === 'R') {
          await dismissName(page)
          await page.locator('.cm-content').click()
          await page.keyboard.press(`${modifier}+z`)
          const undone = await sourceUntil(page, (t) => !/\bS1\b/.test(t))
          check(`[${scheme}] one undo removes quick-add service and edge`, !/\bS1\b/.test(undone))
          await page.keyboard.press(`${modifier}+Shift+z`)
          const redone = await sourceUntil(page, (t) => t.includes(`A:${from} --> ${to}:S1`))
          check(
            `[${scheme}] one redo restores service and edge`,
            /service\s+S1\b/.test(redone) && redone.includes(`A:${from} --> ${to}:S1`)
          )
          await shot(page, `architecture-${scheme}-quick-add`)
        }
      })
      await scenario(browser, scheme, `drag-connect ${from}`, PAIR, async (page) => {
        await select(page, 'A')
        await drag(page, port(page, 'A', from), item(page, 'S2'), to)
        const text = await sourceUntil(page, (t) => t.includes(`A:${from} --> ${to}:S2`))
        check(
          `[${scheme}] drag ${from} to S2 ${to} connects existing services`,
          text.includes(`A:${from} --> ${to}:S2`) && !/service\s+S1\b/.test(text),
          text.trim().replaceAll('\n', ' | ')
        )
      })
    }

    await scenario(browser, scheme, 'rename, icon and groups', SINGLE, async (page, blocked) => {
      await item(page, 'A').dblclick()
      const name = page.getByRole('textbox', { name: 'Name', exact: true })
      await name.fill('Cancelled')
      await name.press('Escape')
      check(
        `[${scheme}] Escape cancels inline rename`,
        !(await fileText(page)).includes('Cancelled')
      )
      await item(page, 'A').dblclick()
      await name.fill('API Gateway')
      await name.press('Enter')
      let text = await sourceUntil(page, (t) => t.includes('[API Gateway]'))
      check(
        `[${scheme}] inline rename updates service`,
        /service\s+A\b[^\n]*\[API Gateway\]/.test(text)
      )
      await select(page, 'A')
      await page.getByRole('button', { name: 'Icon', exact: true }).click()
      const picker = page.getByRole('dialog', { name: 'Choose icon' })
      await picker.getByPlaceholder('Search icons').fill('AWS Lambda')
      await picker.getByRole('button', { name: 'AWS Lambda', exact: true }).click()
      text = await sourceUntil(page, (t) => t.includes('(studio:aws-lambda)'))
      check(`[${scheme}] icon picker writes offline icon`, text.includes('(studio:aws-lambda)'))
      await page.waitForFunction(
        (d) =>
          [...document.querySelectorAll('svg [data-ast="service:A"] path')].some(
            (path) => path.getAttribute('d') === d
          ),
        lambdaPath,
        { timeout: 15000 }
      )
      check(
        `[${scheme}] rendered service contains real offline AWS Lambda path`,
        Boolean(lambdaPath) &&
          (await page
            .locator('svg [data-ast="service:A"] path')
            .evaluateAll((paths, d) => paths.some((p) => p.getAttribute('d') === d), lambdaPath))
      )
      check(
        `[${scheme}] no external icon network requests`,
        blocked.length === 0,
        blocked.join(', ')
      )
      await shot(page, `architecture-${scheme}-icon`)
      await page.getByRole('button', { name: 'Add group', exact: true }).click()
      text = await sourceUntil(page, (t) => /group\s+G1\b/.test(t))
      check(`[${scheme}] palette adds group`, /group\s+G1\b/.test(text))
      await page
        .getByRole('textbox', { name: 'Name', exact: true })
        .waitFor({ state: 'visible', timeout: 15000 })
      await dismissName(page)
      await select(page, 'A')
      await page.getByLabel('Group', { exact: true }).selectOption('G1')
      text = await sourceUntil(page, (t) => /service\s+A\b[^\n]*\bin\s+G1\b/.test(t))
      check(`[${scheme}] move service into group`, /service\s+A\b[^\n]*\bin\s+G1\b/.test(text))
      await page.waitForFunction(() => {
        const group = document.querySelector('svg [data-ast="group:G1"]')?.getBoundingClientRect()
        const service = document.querySelector('svg [data-ast="service:A"]')?.getBoundingClientRect()
        return group && service && group.left < service.left && group.right > service.right
      })
      await shot(page, `architecture-${scheme}-group`)
      await select(page, 'A')
      await page.getByLabel('Group', { exact: true }).selectOption('')
      text = await sourceUntil(page, (t) => !/service\s+A\b[^\n]*\bin\s+G1\b/.test(t))
      check(
        `[${scheme}] move service out of group`,
        /service\s+A\b/.test(text) && !/service\s+A\b[^\n]*\bin\s+G1\b/.test(text)
      )
    })

    await scenario(
      browser,
      scheme,
      'grouped quick-add and junction',
      'architecture-beta\n  group G1(cloud)[Cloud]\n  service A(server)[Alpha] in G1\n',
      async (page) => {
        await select(page, 'A')
        await port(page, 'A', 'R').click()
        let text = await sourceUntil(page, (t) => /service\s+S1\b[^\n]*\bin\s+G1\b/.test(t))
        check(
          `[${scheme}] quick-add inherits parent group`,
          /service\s+S1\b[^\n]*\bin\s+G1\b/.test(text) && text.includes('A:R --> L:S1')
        )
        await page
          .getByRole('textbox', { name: 'Name', exact: true })
          .waitFor({ state: 'visible', timeout: 15000 })
        await dismissName(page)
        await page.getByRole('button', { name: 'Add junction', exact: true }).click()
        text = await sourceUntil(page, (t) => /junction\s+J1\b/.test(t))
        check(`[${scheme}] palette adds junction`, /junction\s+J1\b/.test(text))
        await item(page, 'J1').click()
        await page.getByRole('button', { name: 'Delete', exact: true }).click()
        text = await sourceUntil(page, (t) => !/junction\s+J1\b/.test(t))
        check(`[${scheme}] delete removes junction`, !/junction\s+J1\b/.test(text))
      }
    )

    const crlf = CONNECTED.replaceAll('\n', '\r\n')
    await scenario(browser, scheme, 'CRLF editing', crlf, async (page) => {
      await item(page, 'S2').dblclick()
      const input = page.getByRole('textbox', { name: 'Name', exact: true })
      await input.fill('Storage')
      await input.press('Enter')
      const text = await sourceUntil(page, (t) => t.includes('[Storage]'))
      check(
        `[${scheme}] rename preserves CRLF and adjacent edge`,
        text === crlf.replace('Beta', 'Storage')
      )
    })

    await scenario(browser, scheme, 'edge editing and layouts', CONNECTED, async (page) => {
      let text
      for (const arrow of ['--', '<--', '-->', '<-->']) {
        await clickEdge(page, 0)
        await page.getByLabel('Arrow', { exact: true }).selectOption(arrow)
        text = await sourceUntil(page, (t) => t.includes(`A:R ${arrow} L:S2`))
        check(`[${scheme}] change edge arrow to ${arrow}`, text.includes(`A:R ${arrow} L:S2`))
      }
      await clickEdge(page, 0)
      await page.getByLabel('From side', { exact: true }).selectOption('B')
      text = await sourceUntil(page, (t) => t.includes('A:B <--> L:S2'))
      check(`[${scheme}] change edge source side`, text.includes('A:B <--> L:S2'))
      await clickEdge(page, 0)
      await page.getByLabel('To side', { exact: true }).selectOption('T')
      text = await sourceUntil(page, (t) => t.includes('A:B <--> T:S2'))
      check(`[${scheme}] change edge target side`, text.includes('A:B <--> T:S2'))
      await page.locator('.cm-content').click()
      await page.keyboard.press(`${modifier}+z`)
      text = await sourceUntil(page, (t) => t.includes('A:B <--> L:S2'))
      check(`[${scheme}] undo edge change`, text.includes('A:B <--> L:S2'))
      const svg = page.locator('.preview-svg-host > svg')
      const beforeRedo = await svg.getAttribute('id')
      await page.keyboard.press(`${modifier}+Shift+z`)
      text = await sourceUntil(page, (t) => t.includes('A:B <--> T:S2'))
      check(`[${scheme}] redo edge change`, text.includes('A:B <--> T:S2'))
      await waitForRender(beforeRedo, 'Compass')
      const trigger = page.getByTestId('layout-picker-trigger')
      check(`[${scheme}] Compass is default layout`, /Compass/i.test(await trigger.innerText()))
      // The status reflects the setting before the renderer starts. Also require a fresh SVG.
      async function waitForRender(previous, status) {
        await page.waitForFunction(
          ({ previous, status }) => {
            const id = document.querySelector('.preview-svg-host > svg')?.id
            return (
              id &&
              id !== previous &&
              document.querySelector('.preview-status-text')?.textContent.includes(status)
            )
          },
          { previous, status },
          { timeout: 30000 }
        )
      }
      async function chooseLayout(name, status) {
        await trigger.click()
        const previous = await svg.getAttribute('id')
        await page.getByRole('option', { name }).click()
        await waitForRender(previous, status)
      }
      await chooseLayout(/Balanced.*ELK/i, 'Balanced')
      check(`[${scheme}] ELK layout selected`, /Balanced|ELK/i.test(await trigger.innerText()))
      await item(page, 'A').waitFor({ state: 'visible', timeout: 30000 })
      const toolbar = await page.getByRole('toolbar', { name: 'Selection actions' }).boundingBox()
      const endpoints = await Promise.all([
        item(page, 'A').boundingBox(),
        item(page, 'S2').boundingBox()
      ])
      check(
        `[${scheme}] edge toolbar clears both service labels`,
        endpoints.every(
          (box) => toolbar.y + toolbar.height <= box.y || toolbar.y >= box.y + box.height
        )
      )
      await shot(page, `architecture-${scheme}-elk`)
      await chooseLayout(/Compass/i, 'Compass')
      check(`[${scheme}] Compass layout restored`, /Compass/i.test(await trigger.innerText()))
      await item(page, 'A').waitFor({ state: 'visible', timeout: 30000 })
      await shot(page, `architecture-${scheme}-compass`)
    })
  }
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
