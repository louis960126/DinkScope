import assert from 'node:assert/strict'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
const path = resolve('release/DinkScope-1.3.0-serve-test')
assert.equal(
  readFileSync(path + '.csv', 'utf8')
    .trim()
    .split(/\r?\n/).length,
  351,
)
mkdirSync('.work/serve', { recursive: true })
const b = await chromium.launch({ channel: 'chrome' })
try {
  const p = await b.newPage(),
    errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.context().setOffline(true)
  await p.goto(pathToFileURL(path + '.html').href)
  const cells = p.locator('#cells button')
  for (const width of [1280, 750, 390, 320]) {
    await p.setViewportSize({ width, height: 900 })
    for (const [game, mode, count, bad, miss] of [
      ['s', 'auto-', 101, 23, 10],
      ['s', '', 101, 0, 1],
      ['d', 'auto-', 66, 0, 3],
      ['d', '', 66, 0, 3],
      ['holdout', '', 16, 5, 3],
    ]) {
      await p.locator('[data-game="' + game + '"]').click()
      if (game !== 'holdout') await p.locator('#mode').selectOption(mode)
      assert.equal(await cells.count(), count)
      assert.equal(await p.locator('#cells .wrong').count(), bad)
      assert.equal(await p.locator('#cells .miss').count(), miss)
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
      if (game === 's' && mode && (width === 1280 || width === 390))
        await p.screenshot({ path: '.work/serve/report-' + width + '.png' })
      await cells.first().click()
      await p.locator('#next').click()
      assert.match(await p.locator('#detail').innerText(), /第 2 球/)
      await p.locator('#filter').selectOption('issue')
      assert.equal(await p.locator('#cells .good').count(), 0)
      await p.locator('#filter').selectOption('wrong')
      assert.equal(await cells.count(), bad)
      if (!bad) assert(await p.locator('#prev').isDisabled())
    }
  }
  assert.deepEqual(errors, [])
  console.log('PASS offline audit, 350 reference rows, 5 scans, filters, next, 320/390/750/1280')
} finally {
  await b.close()
}
