// Post-hoc UI repair using two known errors. This is NOT a blind evaluation.
// Run with node tests/serve-repair.mjs against the existing web build.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'

const load = async (file) => JSON.parse(await readFile(file, 'utf8'))
const sample = await load('release/DinkScope-1.3.0-serve-example.json')
const cases = [
  { format: 'singles', row: 47, time: 1312.683, expected: 101 },
  { format: 'doubles', row: 12, time: 390.25, expected: 66 },
]
assert.equal(sample.matches.length, cases.length)
for (const { format, row, time, expected } of cases) {
  const match = sample.matches.find((m) => m.format === format)
  assert.equal(match.scoreboard, undefined)
  const { guide } = await load('docs/serve-audit/auto-' + format[0] + '.json')
  assert.equal(guide.settings.format, format)
  assert.equal(guide.marks.length, expected + Number(format === 'doubles'))
  assert.equal(guide.marks[row - 1].time, time)
  assert.ok(guide.marks.every((m) => !m.skip && !m.player))
  guide.settings.winBy = 1 // Published event rule, first to eleven.
  match.guide = guide
}

// Only the temporary input contains the raw, uncorrected scans. No footage
// or score reference goes into the application.
await mkdir('.work/serve', { recursive: true })
const directory = await mkdtemp('.work/serve/repair-')
const input = join(directory, 'input.json')
await writeFile(input, JSON.stringify(sample))
console.log('Post-hoc repair outputs:', directory)
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 4528, strictPort: false },
})
let browser, page
try {
  browser = await chromium.launch({ channel: 'chrome' })
  page = await browser.newPage({ locale: 'zh-TW', viewport: { width: 390, height: 844 } })
  const errors = []
  const url = server.resolvedUrls.local[0]
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) errors.push(r.url())
  })
  page.setDefaultTimeout(15000)
  const label = (name) => page.getByLabel(name, { exact: true })
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const click = async (name) => btn(name).click()
  await page.goto(url)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await page.context().setOffline(true)
  await page.reload()
  await click('球員管理')
  await label('選擇球員備份').setInputFiles(input)
  await click('確認還原')

  for (const { format, row, expected } of cases) {
    const match = sample.matches.find((m) => m.format === format)
    const original = match.guide.marks
    await click('紀錄庫')
    await page.locator('.match-open').filter({ hasText: match.name }).click()
    const panel = page.locator('.mx-serves')
    const summary = panel.locator('summary').first()
    const continuous = label('連續比賽')
    await continuous.waitFor()
    assert.equal(await page.locator('video').count(), 0)
    assert.equal(await continuous.isChecked(), false)
    assert.match(await summary.innerText(), new RegExp(original.length + ' 球\\s+只看發球'))
    assert.equal(await panel.getByRole('button', { name: /^匯入/ }).count(), 0)
    await continuous.check()
    assert.equal(await page.getByRole('combobox', { name: '需領先' }).inputValue(), '1')
    const mark = panel.locator('.serve-mark').filter({ has: btn('回看發球第 ' + row + ' 筆') })
    for (let n = 0; !(await mark.count()) && n < original.length; n++) {
      assert.ok(await btn('下一頁發球').isEnabled(), 'Missing serve ' + row)
      await click('下一頁發球')
    }
    await mark.locator('summary').click()
    if (format === 'singles') {
      const side = label('發球位置 ' + row)
      assert.equal(await side.inputValue(), 'far')
      await side.selectOption('near')
      assert.equal(await side.inputValue(), 'near')
    } else {
      await mark.getByRole('button', { name: '略過重播或誤判' }).click()
      assert.match(await mark.innerText(), /已略過/)
    }
    assert.match(await summary.innerText(), /0 球尚無勝方建議/)
    await click('匯入 ' + expected + ' 球待核對')
    await btn('開始逐球核對 · 剩 ' + expected + ' 球').waitFor()
    for (const team of ['A', 'B']) assert.equal(await label(team + ' 隊分數').innerText(), '0')
    await click('儲存整場分析')
    await btn('已儲存').waitFor()
    const [download] = await Promise.all([page.waitForEvent('download'), click('匯出單場備份')])
    const output = join(directory, format + '.json')
    await download.saveAs(output)
    const { matches } = await load(output)
    assert.equal(matches.length, 1)
    const [saved] = matches
    assert.equal(saved.format, format)
    assert.equal(saved.scoreboard.rules.winBy, 1)
    assert.equal(saved.guide.marks.length, original.length)
    if (format === 'singles') assert.equal(saved.guide.marks[row - 1].end, 'near')
    else assert.equal(saved.guide.marks[row - 1].skip, true)
    const { rallies } = saved.scoreboard
    assert.equal(rallies.length, expected)
    assert.ok(rallies.every((r) => r.winner === null), 'A candidate was confirmed during import')
    assert.deepEqual(
      rallies.map((r) => r.time),
      original.filter((_, i) => format !== 'doubles' || i !== row - 1).map((m) => m.time),
    )
  }
  assert.deepEqual(errors, [])
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(directory, 'failure.png'), fullPage: true }).catch(() => {})
    console.error((await page.locator('body').innerText()).slice(-1200))
  }
  throw error
} finally {
  await browser?.close()
  await server.close()
}

// Compare by rally order only after both independent exports have finished.
for (const { format, expected } of cases) {
  const { matches } = await load(join(directory, format + '.json'))
  const { rallies } = await load('docs/score-audit/' + format + '-reference.json')
  assert.equal(rallies.length, expected)
  const exported = matches[0].scoreboard.rallies
  for (const [i, r] of rallies.entries()) {
    assert.ok(['A', 'B'].includes(r.winner))
    assert.equal(exported[i].candidate, r.winner, format + ' candidate at rally ' + (i + 1))
  }
  console.log('PASS Chrome post-hoc repair:', format, expected + '/' + expected, 'in order, all unconfirmed')
}
