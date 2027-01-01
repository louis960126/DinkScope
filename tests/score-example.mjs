// Fresh non-persistent browser context. No player data or video is used for import.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'

const load = (file) => JSON.parse(readFileSync(file, 'utf8'))
const path = resolve('release/DinkScope-1.2.0-score-example.json')
const examples = [
  { name: '單打', ref: 'a', movie: 's' },
  { name: '雙打', ref: 'b', movie: 'd' },
]
const server = await preview({ preview: { host: '127.0.0.1', port: 4327, strictPort: false } })
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
  const page = await browser.newPage({ locale: 'zh-TW', viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(15000)
  const errors = []
  const origin = server.resolvedUrls.local[0]
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^(https?|wss?):/.test(r.url()) && !r.url().startsWith(origin)) errors.push(r.url())
  })
  const btn = (name) => page.getByRole('button', { name, exact: true }).first()
  const label = (name) => page.getByLabel(name, { exact: true })
  await page.goto(origin)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await page.context().setOffline(true)
  await page.reload()
  await btn('球員管理').click()
  await label('選擇球員備份').setInputFiles(path)
  await page.getByText('還原「官方計分核對」', { exact: true }).waitFor()
  await btn('確認還原').click()
  await page.locator('.profile b').getByText('官方計分核對', { exact: true }).waitFor()
  await page.reload()

  for (const { name, ref, movie } of examples) {
    const { games, rallies } = load('.work/source-' + ref + '/truth/rallies.json')
    await btn('紀錄庫').click()
    const records = page.locator('.match-open')
    await records.first().waitFor()
    assert.equal(await records.count(), examples.length)
    await records.filter({ hasText: name + ' · 官方校對' }).click()
    await btn('連結原片回看').waitFor()
    assert.equal(await page.locator('video').count(), 0)
    const board = page.locator('.mx-board')
    await board.locator('summary').filter({ hasText: '比賽計分' }).click()
    const results = label('計分結果')
    await results.waitFor()
    const final = games.at(-1)
    const wins = (team) => games.filter((g) => g.winner === team).length
    await results.getByText(final.winner + ' 隊獲勝', { exact: true }).waitFor()
    await results.getByText('局數 A ' + wins('A') + ' 比 ' + wins('B') + ' B', { exact: true }).waitFor()
    assert.deepEqual(
      await results.locator('.mx-jump').allTextContents(),
      games.map(
        (g) => '第 ' + g.game + ' 局　A ' + g.score[0] + ' 比 ' + g.score[1] + ' B　' + g.winner + ' 隊勝',
      ),
    )
    assert.equal(Number(await label('A 隊分數').textContent()), final.score[0])
    assert.equal(Number(await label('B 隊分數').textContent()), final.score[1])
    await board.getByText('回合明細 · ' + rallies.length + ' 筆', { exact: true }).waitFor()
    const detail = board.locator('.mx-edit')
    let checked = 0
    while (checked < rallies.length) {
      await btn('回看計分第 ' + (checked + 1) + ' 筆').waitFor()
      const rows = await detail.evaluateAll((list) =>
        list.map((row) => ({
          winner: row.querySelector('select').value,
          text: row.innerText,
        })),
      )
      assert.ok(rows.length)
      for (const row of rows) {
        const actual = rallies[checked++]
        const { scoreBefore, scoreAfter, server, serverNumber } = actual
        const called = [...scoreBefore]
        if (server === 'B') called.reverse()
        if (serverNumber != null) called.push(serverNumber)
        assert.equal(row.winner, actual.winner)
        assert.ok(row.text.includes('第 ' + actual.game + ' 局 · ' + server + ' 隊發球'))
        assert.ok(row.text.includes('報分 ' + called.join('-') + ' ·'))
        assert.ok(row.text.includes('A ' + scoreAfter[0] + ' 比 ' + scoreAfter[1] + ' B'))
      }
      if (checked < rallies.length) await btn('後頁回合').click()
    }
    assert.equal(checked, rallies.length)
    await btn('回看計分第 ' + checked + ' 筆').click()
    assert.ok(Math.abs(Number(await label('比賽時間').inputValue()) - rallies.at(-1).time) < 0.001)
    // Relinking the masked movie is optional and occurs only after the offline assertions.
    await label('重新連結比賽原片').setInputFiles(resolve('.work/blind/' + movie + '.mp4'))
    await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2)
    await btn('返回分析室').click()
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS offline score example import, reopen, official scores, service rotation and masked relink',
  )
} finally {
  await browser?.close()
  await server.close()
}
