import { withVideo } from './mediaSession.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const fixture = process.env.DINKSCOPE_MATCH ?? '.work/m-bestreset.mp4'
await withVideo(
  fixture,
  async ({ page, windows, btn, click, label, exportFile }) => {
    const reload = async () => {
      await page.reload()
      await page
        .getByRole('button', { name: /整場比賽分析/ })
        .first()
        .click()
    }
    await page.locator('.mx-grid input[type=number]').first().fill('19')
    await page.locator('.mx-grid input[type=number]').last().fill('36')
    await page.getByLabel(/原速影片/).uncheck()
    await click('開始整場分析')
    await page.waitForFunction(() => document.querySelector('progress')?.value > 0.23, null, {
      timeout: 90000,
    })
    await click('暫停分析')
    await click('儲存進度並離開')
    await page.getByText('上次的分析進度').waitFor()
    const initial = await page.getByText(/已處理到/).innerText()
    await reload()
    assert.equal(await page.getByText(/已處理到/).innerText(), initial)
    await label('選擇比賽影片').setInputFiles('.work/m-demo2.mp4')
    await page.getByText(/影片不符/).waitFor()
    assert.equal(await btn('從暫存進度繼續').count(), 0)
    await label('選擇比賽影片').setInputFiles(fixture)
    await click('從暫存進度繼續')
    await btn('個人估級').waitFor({ timeout: 120000 })
    await page.getByText(/未確認原速，這段影片/).waitFor()
    await page
      .getByRole('button', { name: /續算點 / })
      .first()
      .click()
    await page.getByLabel('比賽名稱').fill('中斷重開測試')
    await click('儲存整場分析')
    await btn('已儲存').waitFor()
    const content = JSON.parse(await readFile(await exportFile('匯出單場備份', /\.json$/), 'utf8'))
    const d = content.matches[0].data
    assert.equal(d.retimed, true)
    assert.equal(d.speed, false)
    assert.equal(d.start, 19)
    assert.equal(d.end, 36)
    assert.equal(d.resumedAt.length, 1)
    assert.ok(d.resumedAt[0] > 20 && d.resumedAt[0] < 36)
    assert.ok(d.frames >= 505 && d.frames <= 511)
    assert.ok(!JSON.stringify(content).includes('shirt'))
    await click('分析另一場')
    await btn('匯入比賽影片').waitFor()
    await reload()
    assert.equal(await page.getByText('上次的分析進度').count(), 0)
    await page.locator('.match-open').click()
    await btn('連結原片回看').waitFor()
    await page
      .getByRole('button', { name: /續算點 / })
      .first()
      .click()
    await click('分析另一場')
    await btn('匯入比賽影片').waitFor()
    console.log(
      'PASS offline restart, wrong original, resume, retiming, saved metadata, recent match, new match',
      windows ? 'Windows' : 'Web',
      initial,
      d.frames,
      d.resumedAt,
    )
  },
  true,
)
