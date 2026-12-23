// Playwright checks for JSON/YAML documents on the dev host (npm run dev on :5173).
// Run: node test/e2e/json-yaml.e2e.mjs [--shots=.smoke/out]
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '../../node_modules/playwright/index.mjs'

const BASE = 'http://localhost:5173'
const shots = (process.argv.find((arg) => arg.startsWith('--shots=')) ?? '').slice(8)
if (shots) mkdirSync(shots, { recursive: true })
const JSON_DOC =
  '{\n  "branch": {\n    "leaf": "before",\n    "number": 42\n  },\n  "enabled": true\n}\n'
const YAML_DOC = 'branch:\n  leaf: before\n  number: 42\nenabled: true\n'
let failed = 0

function check(name, ok, extra = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` ${extra}` : ''}`)
}

async function scenario(name, fn) {
  try {
    await fn()
  } catch (error) {
    check(name, false, error instanceof Error ? error.message : String(error))
  }
}

async function open(browser, entry, scheme, text) {
  const context = await browser.newContext({
    viewport: { width: 1300, height: 800 },
    colorScheme: scheme
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  await page.addInitScript((initial) => {
    window.__studioDevInitial = initial
  }, text)
  await page.goto(`${BASE}/${entry}.html`)
  await page.locator('.cm-content').waitFor({ timeout: 30000 })
  return page
}

async function rendered(page) {
  await page
    .locator('svg .json-row[data-ast]')
    .first()
    .waitFor({ state: 'visible', timeout: 30000 })
}

async function fileText(page) {
  return page.evaluate(async () => {
    await window.__studioDev.flush()
    return window.__studioDev.getFileText()
  })
}

async function screenshot(page, name) {
  if (shots) await page.screenshot({ path: join(shots, `json-yaml-${name}.png`) })
}

async function replaceBefore(page, entry) {
  await page
    .locator('.json-row[data-ast] .json-value')
    .filter({ hasText: 'before' })
    .first()
    .click()
  await page.keyboard.type(entry === 'json' ? '"after"' : 'after')
}

async function rawCase(browser, entry, label, scheme, source) {
  const page = await open(browser, entry, scheme, source)
  try {
    await rendered(page)
    check(`${label} ${scheme}: opening preserves bytes`, (await fileText(page)) === source)
    check(
      `${label} ${scheme}: no edit-mode button`,
      (await page.getByRole('button', { name: 'Enter edit mode' }).count()) === 0
    )
    await screenshot(page, `${label}-${scheme}`)
    if (label === 'json' || label === 'yaml') {
      await page.getByTestId('theme-button').click()
      await page.getByTestId('theme-forest').click()
      await page.getByTestId('theme-button').click()
      check(
        `${label} ${scheme}: preview theme does not change file`,
        (await fileText(page)) === source
      )
    }

    const branch = page.locator('svg .json-row[data-ast]').filter({ hasText: 'branch' }).first()
    const leaf = page.locator('svg .json-row[data-ast]').filter({ hasText: 'leaf' }).first()
    await leaf.waitFor({ state: 'visible' })
    await branch.click()
    await page.waitForFunction(() => !!document.querySelector('svg .json-row .json-collapsed'))
    check(`${label} ${scheme}: click collapses subtree`, !(await leaf.isVisible()))
    const numberLine = page.locator('.cm-line').filter({ hasText: 'number' }).first()
    await numberLine.click({ position: { x: 48, y: 8 } })
    await page.waitForFunction(() =>
      [...document.querySelectorAll('svg .json-row.data-overlay-selected')].some((row) =>
        row.textContent.includes('branch')
      )
    )
    check(
      `${label} ${scheme}: cursor in folded subtree highlights visible ancestor`,
      await branch.evaluate((row) => row.classList.contains('data-overlay-selected'))
    )
    await branch.click()
    await leaf.waitFor({ state: 'visible' })
    check(`${label} ${scheme}: click expands subtree`, await leaf.isVisible())

    await leaf.locator('.json-key').click()
    check(
      `${label} ${scheme}: row selects its editor key`,
      (await page.evaluate(() => window.getSelection().toString())) ===
        (entry === 'json' ? '"leaf"' : 'leaf')
    )
    await numberLine.click({ position: { x: 48, y: 8 } })
    await page.waitForFunction(() =>
      [...document.querySelectorAll('svg .json-row.data-overlay-selected')].some((row) =>
        row.textContent.includes('number')
      )
    )
    check(
      `${label} ${scheme}: cursor highlights corresponding row`,
      (await page
        .locator('svg .json-row.data-overlay-selected')
        .filter({ hasText: 'number' })
        .count()) > 0
    )

    await replaceBefore(page, entry)
    await page.waitForFunction(() =>
      [...document.querySelectorAll('svg .json-row')].some((row) =>
        row.textContent.includes('after')
      )
    )
    const saved = await fileText(page)
    check(
      `${label} ${scheme}: edit updates preview and saves byte-clean`,
      saved === source.replace('before', 'after')
    )
    check(
      `${label} ${scheme}: no synthetic header or layout comment`,
      !/^(?:json|yaml)(?:-beta)?\r?\n/.test(saved) && !saved.includes('studio-layout')
    )
  } finally {
    await page.context().close()
  }
}

const browser = await chromium.launch()
try {
  for (const scheme of ['light', 'dark']) {
    for (const [entry, label, source] of [
      ['json', 'json', JSON_DOC],
      ['yaml', 'yaml', YAML_DOC],
      // Both file extensions use the same yaml entrypoint in the dev host.
      ['yaml', 'yml', YAML_DOC.replaceAll('\n', '\r\n')],
      ['json', 'json-crlf', JSON_DOC.replaceAll('\n', '\r\n')],
      ['json', 'json-mixed', JSON_DOC.replace('\n', '\r\n')]
    ]) {
      await scenario(`${label} ${scheme}`, () => rawCase(browser, entry, label, scheme, source))
    }

    for (const kind of ['json', 'json-beta', 'yaml', 'yaml-beta']) {
      for (const entry of ['mmd', 'md']) {
        await scenario(`${entry} ${kind} ${scheme}`, async () => {
          const data = kind.startsWith('json') ? JSON_DOC : YAML_DOC
          const diagram = `${kind}\n${data}`
          const source = entry === 'md' ? `# Data\n\n\`\`\`mermaid\n${diagram}\`\`\`\n` : diagram
          const page = await open(browser, entry, scheme, source)
          try {
            await rendered(page)
            check(
              `${entry} ${kind} ${scheme}: renders without modifying source`,
              (await fileText(page)) === source
            )
            const leaf = page.locator('svg .json-row[data-ast]').filter({ hasText: 'leaf' }).first()
            await leaf.locator('.json-key').click()
            check(
              `${entry} ${kind} ${scheme}: key selects its exact diagram source`,
              (await page.evaluate(() => window.getSelection().toString())) ===
                (kind.startsWith('json') ? '"leaf"' : 'leaf')
            )
            await leaf.locator('.json-value').click()
            check(
              `${entry} ${kind} ${scheme}: value selects its exact diagram source`,
              (await page.evaluate(() => window.getSelection().toString())) ===
                (kind.startsWith('json') ? '"before"' : 'before')
            )
            const branch = page.locator('svg .json-row[data-ast]').filter({ hasText: 'branch' }).first()
            await branch.click()
            await page.waitForFunction(() => !!document.querySelector('svg .json-row .json-collapsed'))
            await branch.click()
            await leaf.waitFor({ state: 'visible' })
            await leaf.locator('.json-key').click()
            check(
              `${entry} ${kind} ${scheme}: navigation survives folding remounts`,
              (await page.evaluate(() => window.getSelection().toString())) ===
                (kind.startsWith('json') ? '"leaf"' : 'leaf')
            )
            check(`${entry} ${kind} ${scheme}: folding preserves source`, (await fileText(page)) === source)
          } finally {
            await page.context().close()
          }
        })
      }
    }
  }

  for (const [label, entry, source] of [
    ['empty JSON', 'json', ''],
    ['empty YAML', 'yaml', ''],
    ['invalid JSON', 'json', '{ "branch": }\n'],
    ['custom YAML tag', 'yaml', 'value: !custom hello\n'],
    ['explicit YAML tag', 'yaml', 'value: !!str 123\n'],
    ['complex YAML key', 'yaml', '? [one, two]\n: value\n']
  ]) {
    await scenario(label, async () => {
      const page = await open(browser, entry, 'light', source)
      try {
        await page.locator('.preview-placeholder').first().waitFor({ timeout: 30000 })
        const message = await page.locator('.preview-placeholder').first().innerText()
        check(
          `${label}: shows a nonempty diagnostic rather than a diagram`,
          message.trim().length > 0 && (await page.locator('svg .json-row').count()) === 0,
          message.trim()
        )
        if (source) {
          const diagnostic = page.locator('.error-strip-btn')
          await diagnostic.waitFor({ timeout: 30000 })
          const detail = await diagnostic.innerText()
          check(
            `${label}: diagnostic includes a source location`,
            /Ln\s+1,\s*Col\s+\d+/i.test(detail),
            detail
          )
          const reason = await diagnostic.locator('.error-msg').innerText()
          check(`${label}: diagnostic explains the error`, reason.trim().length > 0)
        }
        check(`${label}: opening does not rewrite input`, (await fileText(page)) === source)
      } finally {
        await page.context().close()
      }
    })
  }

  await scenario('large JSON depth controls', async () => {
    const large =
      JSON.stringify(
        Object.fromEntries(
          Array.from({ length: 22 }, (_, i) => [
            `branch${i}`,
            { child: { nested: { item: { value: i } } } }
          ])
        )
      ) + '\n'
    const page = await open(browser, 'json', 'light', large)
    try {
      await rendered(page)
      check(
        'large JSON: automatically starts at Depth 2',
        (await page
          .getByRole('button', { name: 'Depth 2', exact: true })
          .getAttribute('aria-pressed')) === 'true'
      )
      const initialCount = await page.locator('svg .json-row').count()
      const counts = []
      for (const depth of ['1', '2', '3', 'All']) {
        const button = page.getByRole('button', { name: `Depth ${depth}`, exact: true })
        await button.click()
        await page.waitForFunction(
          (name) =>
            document.querySelector(`[aria-label="Depth ${name}"]`)?.getAttribute('aria-pressed') ===
            'true',
          depth
        )
        if (depth === '1') {
          await page.waitForFunction(
            (previous) => document.querySelectorAll('svg .json-row').length < previous,
            initialCount
          )
        } else {
          await page.waitForFunction(
            (previous) => document.querySelectorAll('svg .json-row').length > previous,
            counts.at(-1)
          )
        }
        counts.push(await page.locator('svg .json-row').count())
        check(
          `large JSON: Depth ${depth} is pressed`,
          (await button.getAttribute('aria-pressed')) === 'true'
        )
      }
      check(
        'large JSON: depth controls expand nested rows',
        counts[0] < counts[1] && counts[1] < counts[2] && counts[2] < counts[3],
        counts.join(', ')
      )
      check('large JSON: depth changes do not modify file', (await fileText(page)) === large)
      await screenshot(page, 'large-depth-all')
    } finally {
      await page.context().close()
    }
  })
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
