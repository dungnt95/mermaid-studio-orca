// Renders media/src/*.html to media/*.png (1600x1000).
// Run: node media/src/render.mjs, then python3 media/src/optimise.py
import { chromium } from 'playwright'
import { fileURLToPath } from 'url'

const dir = fileURLToPath(new URL('./', import.meta.url))
const out = fileURLToPath(new URL('../', import.meta.url))
const pages = ['cover', 'screenshot-1', 'screenshot-2', 'screenshot-3', 'screenshot-4', 'screenshot-5']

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
  await page.waitForTimeout(200)
  await page.screenshot({ path: out + name + '.png' })
  const uniqueFonts = [...new Set(loadedFonts)]
  console.log(`${name} — fonts loaded (${uniqueFonts.length}): ${uniqueFonts.join(', ') || 'none'}`)
}

await browser.close()
