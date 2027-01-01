import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { withVideo } from './mediaSession.mjs'
import { readFileSync } from 'node:fs'
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const prefix = resolve('release/DinkScope-' + version + '-demo')
const b = await chromium.launch({ channel: 'chrome' })
try {
  const p = await b.newPage()
  await p.context().setOffline(true)
  await p.goto(pathToFileURL(prefix + '.html').href)
  assert.equal(await p.locator('.identity').count(), 4)
  const panels = p.locator('#abilities + p + .grid article')
  assert.equal(await panels.count(), 4)
  const text = readFileSync(prefix + '.txt', 'utf8')
    .split('能力分項 · ')
    .slice(1)
  assert.equal(text.length, 4)
  for (let i = 0; i < 4; i++) {
    const card = panels.nth(i)
    const rows = card.locator('details.ab')
    assert.equal(await rows.count(), 4)
    assert.ok(text[i].startsWith(['A1', 'A2', 'B1', 'B2'][i] + ' · 雙打'))
    let count = 0
    for (const summary of await rows.locator('summary').all()) {
      const name = await summary.evaluate((el) => el.firstChild.textContent)
      const score = await summary.locator('b').innerText()
      if (score !== '待觀察') count++
      assert.ok(text[i].includes(name + ' · ' + score.replace(' 分', '%')), 'Missing ' + name + ' ' + score)
    }
    assert.equal(await card.locator('h3').innerText(), text[i].slice(0, 2) + '　' + count + ' / 4 項')
  }
  assert.ok((await p.locator('circle').count()) > 0)
  for (const width of [1280, 390, 320]) {
    await p.setViewportSize({ width, height: 920 })
    if (width === 1280) await p.screenshot({ path: '.work/demo.png' })
    await p.locator('details').evaluateAll((list) => list.forEach((node) => (node.open = true)))
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
  }
} finally {
  await b.close()
}
await withVideo(
  '.work/m-bestreset.mp4',
  async ({ page, btn, label, click }) => {
    await click('返回分析室')
    await click('球員管理')
    await label('選擇球員備份').setInputFiles(prefix + '.json')
    await click('確認還原')
    await click('紀錄庫')
    await page.locator('.match-open').click()
    await btn('連結原片回看').waitFor()
    assert.equal(await page.locator('.mx-players button').count(), 4)
    console.log('PASS report layout, import and reopen', await page.locator('.mx-players').innerText())
  },
  true,
)
