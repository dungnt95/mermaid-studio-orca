import { open, R } from './cap.mjs'

export async function captureData() {
  for (const [entry, dark] of [['json', false], ['yaml', true]]) {
    const { b, p } = await open('deploy', { entry, dark })
    try {
      await p.locator('svg .json-row[data-ast]').first().waitFor({ state: 'visible', timeout: 30000 })
      await p.getByText('Fit', { exact: true }).click()
      for (let i = 0; i < 2; i++) await p.getByText('+', { exact: true }).click()
      await p.locator('svg .json-row[data-ast]').filter({ hasText: 'replicas' }).first().locator('.json-key').click()
      await p.waitForTimeout(500)
      await p.screenshot({ path: R + entry + '.png' })
    } finally {
      await b.close()
    }
  }
}
