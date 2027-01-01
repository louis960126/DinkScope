// Run with node --import tsx tests/serve-pilot.mjs after building the standalone pilot.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { parseBackup } from '../src/restore.ts'

const html = pathToFileURL(resolve('release/DinkScope-serve-pilot.html')).href
const output = '.work/serve-model'
mkdirSync(output, { recursive: true })
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
})
try {
  const context = await browser.newContext({
    offline: true,
    serviceWorkers: 'block',
    acceptDownloads: true,
    locale: 'zh-TW',
  })
  const errors = []
  await context.route(/^https?:/i, (route) => {
    errors.push('Network request ' + route.request().url())
    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('websocket', (socket) => errors.push('WebSocket ' + socket.url()))
  await page.goto(html)
  assert.equal(await page.evaluate(() => navigator.onLine), false)

  async function layouts(screenshots) {
    for (const [width, height, image] of [
      [320, 740],
      [390, 844, 'phone'],
      [1280, 900, 'preview'],
    ]) {
      await page.setViewportSize({ width, height })
      const size = await page.evaluate(async () => {
        await document.fonts.ready
        return Math.max(document.body.scrollWidth, document.documentElement.scrollWidth)
      })
      assert.ok(size <= width, `Layout width ${size} exceeds viewport ${width}`)
      if (screenshots && image)
        await page.screenshot({ path: `${output}/${image}.png`, animations: 'disabled', fullPage: true })
    }
  }

  async function checkExport(stage, accept = true) {
    assert.equal((await page.locator('#total').innerText()).trim(), '101', stage)
    assert.equal((await page.locator('#diff').innerText()).trim(), '1', stage)
    const choice = page.getByRole('checkbox', { name: '採用第 47 球的修正' })
    if (!accept) await choice.uncheck()
    assert.equal(await choice.isChecked(), accept, stage)
    assert.match(await page.locator('#changes').innerText(), accept ? /採用 1 筆/ : /採用 0 筆/)
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()])
    assert.match(download.suggestedFilename(), /\.json$/i)
    const text = readFileSync(await download.path(), 'utf8')
    assert.doesNotMatch(text, /"scoreboard"\s*:/, stage)
    const { matches } = parseBackup(text)
    assert.equal(matches?.length, 1, stage)
    const { index } = matches[0]
    assert.equal(index.format, 'singles', stage)
    assert.equal(index.scoreboard, undefined, stage)
    const { marks } = index.guide
    assert.equal(marks.length, 101, stage)
    assert.equal(marks[46].end, accept ? 'near' : 'far', stage)
    if (stage === 'scanned' && accept) await download.saveAs(`${output}/full-run.json`)
    return marks
  }

  await page.waitForFunction(() => document.querySelector('#total')?.textContent.trim() === '101')
  await layouts(true)
  const demo = await checkExport('built-in')
  await page.locator('#file').setInputFiles(resolve('.work/blind/s.mp4'))
  await page.waitForFunction(() => document.querySelector('#run:enabled'))
  await page.locator('#run').click()
  await page.locator('#status').filter({ hasText: '掃描完成' }).waitFor({ timeout: 150000 })
  await layouts(false)
  const scanned = await checkExport('scanned')
  const unchanged = await checkExport('scanned', false)
  assert.deepEqual(errors, [])

  // The frozen scan stays in Node and is consulted only after both exports.
  const original = JSON.parse(readFileSync('docs/serve-audit/auto-s.json', 'utf8')).guide.marks
  assert.equal(original[46].end, 'far')
  assert.deepEqual(unchanged, original)
  // A changed end is flagged for review when reopened in the main app.
  const expected = original.map((mark, i) => (i === 46 ? { ...mark, end: 'near', uncertain: true } : mark))
  for (const marks of [demo, scanned]) {
    assert.deepEqual(
      marks.map((m) => m.time),
      original.map((m) => m.time),
    )
    assert.deepEqual(marks, expected)
  }
  console.log(
    'PASS offline pilot at 320/390/1280px, 101 marks, only #47 changed, unchecking restores baseline, no scoreboard',
  )
} finally {
  await browser.close()
}
