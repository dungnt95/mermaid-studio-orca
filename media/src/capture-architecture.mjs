import { open, R } from './cap.mjs'

export async function captureArchitecture() {
  const { b, p } = await open('cloud')
  try {
    await p.getByRole('button', { name: 'Enter edit mode' }).click()
    await p.locator('[data-architecture-id="compute"]').first().waitFor({ state: 'visible' })
    await p.getByText('Fit', { exact: true }).click()
    await p.locator('[data-architecture-id="compute"]').first().click()
    await p.getByRole('button', { name: 'Connect compute R', exact: true }).waitFor({ state: 'visible' })
    await p.waitForTimeout(700)
    await p.screenshot({ path: R + 'cloud.png', animations: 'disabled' })
    await p.getByRole('button', { name: 'Icon', exact: true }).click()
    await p.getByRole('dialog', { name: 'Choose icon' }).waitFor({ state: 'visible' })
    await p.waitForTimeout(500)
    await p.screenshot({ path: R + 'icons.png', animations: 'disabled' })
  } finally {
    await b.close()
  }
}
