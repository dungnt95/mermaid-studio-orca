// Renders media/src/*.html to media/*.png (1600x1000).
// Run: node media/src/render.mjs, then python3 media/src/optimise.py
import { chromium } from 'playwright'
import { fileURLToPath } from 'url'
import manifest from '../../orca-plugin.json' with { type: 'json' }
import { basename } from 'node:path'

const dir = fileURLToPath(new URL('./', import.meta.url))
const out = fileURLToPath(new URL('../', import.meta.url))
// The README also includes the full flowchart view shown on the cover.
const pages = ['screenshot-1', ...[manifest.cover, ...manifest.screenshots].map(({ path }) => basename(path, '.png'))]

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 })

for (const name of pages) {
  await page.goto('file://' + dir + name + '.html', { waitUntil: 'load' })
  const loadedFonts = await page.evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts]
      .filter((f) => f.status === 'loaded')
      .map((f) => `${f.family} (${f.style} ${f.weight})`)
  })
  await page.evaluate(() => Promise.all([...document.images].map(img => img.decode())))
  await page.screenshot({ path: out + name + '.png' })
  const uniqueFonts = [...new Set(loadedFonts)]
  console.log(`${name} — fonts loaded (${uniqueFonts.length}): ${uniqueFonts.join(', ') || 'none'}`)
}

await browser.close()
