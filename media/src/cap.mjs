import { chromium } from 'playwright'
import fs from 'fs'
export async function open(name, {dark=false, w=1500, h=940}={}) {
  const b = await chromium.launch(); 
  const ctx = await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,colorScheme:dark?'dark':'light'})
  const p = await ctx.newPage()
  const t = fs.readFileSync(new URL(`./samples/${name}.mmd`, import.meta.url),'utf8')
  await p.addInitScript(t=>{window.__studioDevInitial=t},t)
  await p.goto('http://localhost:5173/mmd.html'); await p.waitForTimeout(2500)
  return {b,p}
}
export const R = new URL('./raw/', import.meta.url).pathname
