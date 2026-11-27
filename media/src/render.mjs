// Renders media/src/*.html to media/*.png (1600x1000). Run: node media/src/render.mjs, then python3 media/src/optimise.py
import { chromium } from 'playwright'
import { fileURLToPath } from 'url'
const dir = fileURLToPath(new URL('./', import.meta.url))
const out = fileURLToPath(new URL('../', import.meta.url))
const pages = ['cover','screenshot-1','screenshot-2','screenshot-3','screenshot-4','screenshot-5']
const b = await chromium.launch(); const p = await b.newPage({viewport:{width:1600,height:1000},deviceScaleFactor:1})
for (const n of pages) { await p.goto('file://'+dir+n+'.html'); await p.waitForTimeout(400); await p.screenshot({path:out+n+'.png'}); console.log(n) }
await b.close()
