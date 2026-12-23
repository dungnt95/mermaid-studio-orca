import {open,R} from './cap.mjs'
import {captureArchitecture} from './capture-architecture.mjs'
import {captureData} from './capture-data.mjs'
const edit = async p => { await p.getByRole('button',{name:'Enter edit mode'}).click(); await p.waitForTimeout(300) }
const fit = async (p,out=1) => { await p.getByText('Fit',{exact:true}).click(); await p.waitForTimeout(500); for(let i=0;i<out;i++){ await p.getByText('−',{exact:true}).click(); await p.waitForTimeout(200)} await p.waitForTimeout(400) }
const sel = async (p,id) => { await p.locator(`[data-node-id="${id}"]`).click({force:true}); await p.waitForTimeout(500) }
const which = process.argv[2]
const capture = id => !which || which === id
if (capture('architecture')) await captureArchitecture()
if (capture('data')) await captureData()
// shot 1 + cover: flowchart edit
if (capture('1')) {
  const {b,p}=await open('checkout'); await edit(p); await fit(p,1); await sel(p,'Auth')
  await p.screenshot({path:R+'s1.png'}); await b.close()
}
if (capture('2')) {
  const {b,p}=await open('checkout'); await edit(p); await fit(p,1); await sel(p,'Pay')
  await p.getByLabel('Fill color').click(); await p.waitForTimeout(600)
  await p.screenshot({path:R+'s2a.png'})
  await p.keyboard.press('Escape'); await sel(p,'Pay')
  await p.getByLabel('Change node shape').click(); await p.waitForTimeout(600)
  await p.screenshot({path:R+'s2b.png'})
  await p.keyboard.press('Escape'); await p.waitForTimeout(200)
  await p.getByLabel('More shapes').click(); await p.waitForTimeout(600)
  await p.screenshot({path:R+'s2c.png'}); await b.close()
}
if (capture('3')) {
  const {b,p}=await open('checkout'); await edit(p); await fit(p,1)
  await p.getByRole('button',{name:/Manual/}).first().click(); await p.waitForTimeout(500)
  const bx=await p.locator('[data-node-id="Wal"]').boundingBox()
  await p.mouse.move(bx.x+bx.width/2,bx.y+bx.height/2); await p.mouse.down(); await p.mouse.move(bx.x+bx.width/2+60,bx.y+bx.height/2+40,{steps:8}); await p.mouse.up(); await p.waitForTimeout(600)
  await p.screenshot({path:R+'s3a.png'})
  await p.locator('.cm-content').click(); await p.keyboard.press('Meta+End'); await p.waitForTimeout(500)
  await p.screenshot({path:R+'s3b.png'}); await b.close()
}
if (capture('4')) {
  let {b,p}=await open('auth'); await edit(p); await p.getByText('Fit',{exact:true}).click(); await p.waitForTimeout(800)
  await p.screenshot({path:R+'s4a.png'}); await b.close()
  ;({b,p}=await open('order',{dark:true})); await edit(p); await p.getByText('Fit',{exact:true}).click(); await p.waitForTimeout(800)
  await p.screenshot({path:R+'s4b.png'}); await b.close()
}
if (capture('5')) {
  let {b,p}=await open('checkout',{dark:true}); await edit(p); await fit(p,1)
  await p.getByRole('button',{name:'Theme'}).click(); await p.waitForTimeout(800)
  await p.screenshot({path:R+'s5a.png'}); await b.close()
  ;({b,p}=await open('checkout',{dark:true})); await edit(p); await fit(p,1)
  await p.getByRole('button',{name:'Theme'}).click(); await p.waitForTimeout(500)
  await p.getByRole('button',{name:'Hand-drawn'}).click(); await p.waitForTimeout(800)
  await p.getByRole('button',{name:'Theme'}).click(); await p.waitForTimeout(600)
  await p.screenshot({path:R+'s5b.png'}); await b.close()
}

if (capture('6')) {
  const {b,p}=await open('launch'); await edit(p); await p.getByText('Fit',{exact:true}).click(); await p.waitForTimeout(900)
  await p.screenshot({path:R+'s6.png'}); await b.close()
}
