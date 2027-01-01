import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
const prefix = 'release/DinkScope-1.2.0-score-test'
const rows = readFileSync(prefix + '.csv', 'utf8')
  .trim()
  .split(/\r?\n/)
assert.equal(rows.length, 168)
assert(rows.every((r) => r.split(',').length === 23))
const chrome = await chromium.launch({ channel: 'chrome' })
try {
  const page = await chrome.newPage({ viewport: { width: 1200, height: 998 } })
  await page.context().setOffline(true)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(pathToFileURL(prefix + '.html').href)
  const count = async (n) => assert.equal(await page.locator('#body tr').count(), n)
  const focus = async (text) => assert((await page.locator('#focus').innerText()).includes(text), text)
  await count(66)
  await focus('勝方判反')
  await page.screenshot({ path: '.work/blind/report.png' })
  await page.locator('#next').click()
  await focus('全場第 7 球')
  await page.locator('#filter').selectOption('issues')
  await count(6)
  await page.locator('#method').selectOption('ordinal')
  await count(2)
  await page.locator('#s').click()
  await count(101)
  await page.locator('#filter').selectOption('issues')
  await count(0)
  await page.locator('#jumpS').click()
  await focus('全場第 40 球')
  await focus('0–3')
  await page.locator('button[data-n="101"]').click()
  await focus('全場第 101 球')
  await page.locator('#jumpD').click()
  await focus('同隊改二發')
  await page.locator('#method').selectOption('automatic')
  await focus('暫停累計')
  await page.locator('details').evaluateAll((xs) => xs.forEach((x) => (x.open = true)))
  for (const width of [1280, 750, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    for (const id of ['s', 'd']) {
      await page.locator('#' + id).click()
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    }
    if (width === 390) await page.screenshot({ path: '.work/blind/report-mobile.png' })
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS offline report, 167 rows, both formats, 4 widths, time and ordinal filters, interruptions',
  )
} finally {
  await chrome.close()
}
