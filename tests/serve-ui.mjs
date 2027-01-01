import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { withVideo } from './mediaSession.mjs'

await withVideo(
  '.work/blind/d.mp4',
  async ({ page, btn, label, click, exportFile, windows }) => {
    const root = page.locator('.mx-serves'),
      board = page.locator('.mx-board')
    if (!windows) await page.setViewportSize({ width: 390, height: 844 })
    await page.getByLabel(/^起點（秒）/).fill('105')
    await page.getByLabel(/^終點（秒）/).fill('350')
    await page.getByRole('combobox', { name: '賽制' }).selectOption('doubles')
    if (!process.argv.includes('--auto')) {
      await page.getByRole('checkbox', { name: '手動定位' }).check()
      const overlay = page.locator('.mx-overlay')
      const { width, height } = await overlay.boundingBox()
      for (const [x, y] of [
        [334, 88],
        [512, 88],
        [689, 362],
        [166, 364],
      ])
        await overlay.click({ position: { x: (width * x) / 854, y: (height * y) / 480 } })
    }
    await click('快速找發球')
    await btn('取消分析').waitFor()
    await click('取消分析')
    await btn('快速找發球').waitFor({ timeout: 30000 })
    await click('快速找發球')
    await root.or(page.locator('p.warn[role=alert]')).first().waitFor({ timeout: 120000 })
    assert(await root.isVisible())
    const n = Number(await root.locator('.serve-tiles b').first().innerText())
    console.log('serve candidates', n)
    assert(n > 2 && n < 18)
    assert.equal(await page.locator('.mx-players').count(), 0)
    await root.scrollIntoViewIfNeeded()
    await page.screenshot({ path: '.work/serve/panel-' + (windows ? 'win' : 'web') + '.png' })
    await root.locator('.serve-mark summary').first().click()
    await click('略過重播或誤判')
    assert.equal(await root.locator('.serve-tiles b').first().innerText(), String(n - 1))
    await click('恢復這一球')
    const side = await label('發球位置 1').inputValue()
    await label('發球位置 1').selectOption(side === 'near' ? 'far' : 'near')
    await label('發球位置 1').selectOption(side)
    await label('連續比賽').check()
    await page.getByRole('combobox', { name: '需領先' }).selectOption('1')
    await click('匯入 ' + n + ' 球待核對')
    await btn('開始逐球核對 · 剩 ' + n + ' 球').waitFor()
    await click('開始逐球核對 · 剩 ' + n + ' 球')
    await page.locator('.mx-stage .mx-review').waitFor()
    await page.waitForFunction(() => !document.querySelector('video').paused)
    await click('本球判定 A 勝')
    await click('撤回上一球')
    await click('本球判定 B 勝')
    await click('回到計分板')
    await btn('開始逐球核對 · 剩 ' + (n - 1) + ' 球').waitFor()
    if (!windows) {
      for (const width of [320, 390, 850, 1200]) {
        await page.setViewportSize({ width, height: 900 })
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      }
    }
    await click('儲存整場分析')
    await btn('已儲存').waitFor()
    const path = await exportFile('匯出單場備份', /\.json$/)
    const saved = JSON.parse(readFileSync(path, 'utf8')).matches[0]
    assert.equal(saved.guide.marks.length, n)
    assert.equal(saved.scoreboard.rallies[0].winner, 'B')
    assert(saved.scoreboard.rallies.slice(1).every((r) => r.winner === null))
    assert(saved.scoreboard.rallies.some((r) => r.candidate))
    assert.equal(saved.scoreboard.rules.winBy, 1)
    assert(!JSON.stringify(saved).includes('signature'))
    await click('返回分析室')
    await click('球員管理')
    await label('選擇球員備份').setInputFiles(path)
    await click('確認還原')
    await click('紀錄庫')
    await page.locator('.match-open').first().click()
    await root.waitFor()
    await board.locator('summary').first().click()
    await btn('開始逐球核對 · 剩 ' + (n - 1) + ' 球').waitFor()
    console.log(
      'PASS quick scan, cancel, edit, recover, review, undo, mobile, save and restore',
      windows ? 'Windows' : 'Web',
    )
  },
  true,
)
