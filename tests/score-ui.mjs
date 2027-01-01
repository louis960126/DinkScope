// A short real clip supplies controls and candidate exchanges. Manual outcomes
// here are a UI test vector, not reference annotations of the broadcast.
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { withVideo } from './mediaSession.mjs'

await withVideo(
  process.env.DINKSCOPE_MATCH ?? '.work/m-bestreset.mp4',
  async ({ page, windows, click, btn, label, exportFile }) => {
    await page.locator('.mx-grid input[type=number]').first().fill('19')
    await page.locator('.mx-grid input[type=number]').last().fill('34')
    await click('開始整場分析')
    await btn('個人估級').waitFor({ timeout: 1200000 })
    const board = page.locator('.mx-board')
    const score = board.locator('[aria-label="計分結果"]')
    const open = async () => {
      await board.locator('summary').first().click()
      await score.waitFor()
    }
    const expect = async (a, b, call) => {
      assert.equal(await score.locator('[aria-label="A 隊分數"]').innerText(), String(a))
      assert.equal(await score.locator('[aria-label="B 隊分數"]').innerText(), String(b))
      assert.ok((await score.locator('.mx-tip').innerText()).includes(call))
    }
    await open()
    await expect(0, 0, '報分 0-0-2')
    assert.equal(await board.locator('.mx-edit').count(), 0)
    await click('匯入交換候選')
    await board.getByText(/第 1 筆待確認，目前/).waitFor()
    assert.equal(await label('第 1 筆結果').inputValue(), '')
    await label('第 1 筆結果').selectOption('B')
    await expect(0, 0, '報分 0-0-1')
    await click('清空計分')
    await click('確認清空計分')
    await expect(0, 0, '報分 0-0-2')
    await score.locator('summary').click()
    await label('第一局首發').selectOption('B')
    await label('第一局首發').selectOption('A')
    await label('局制').selectOption('3')
    await label('勝分差').selectOption('1')
    await label('開局近端').selectOption('B')
    await label('交換場地').selectOption('game')
    const slider = label('比賽時間')
    // Drive the same range input used for seeking in the video UI.
    const mark = async (time, result) => {
      await slider.evaluate((el, t) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(t))
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.dispatchEvent(new Event('change', { bubbles: true }))
      }, time)
      await click(result)
      assert.equal(await btn('A 勝').isDisabled(), true)
    }
    await mark(19, 'A 勝')
    await expect(1, 0, '報分 1-0-2')
    await mark(21, 'B 勝')
    await expect(1, 0, '報分 0-1-1')
    await mark(23, 'B 勝')
    await expect(1, 1, '報分 1-1-1')
    await mark(27, '待確認')
    await mark(30, 'A 勝')
    await mark(25, '重打')
    await board.getByText(/第 5 筆待確認，目前/).waitFor()
    await expect(1, 1, '報分 1-1-1')
    await click('回看第一筆待確認')
    assert.equal(Number(await slider.inputValue()), 27)
    await label('第 5 筆結果').selectOption('A')
    await expect(1, 1, '報分 1-1-1')
    assert.match(await score.locator('.mx-tip').innerText(), /A 隊發球/)
    await click('刪除計分第 4 筆')
    await click('確認刪除這筆')
    await label('第 5 筆近端').selectOption('A')
    await click('回看計分第 2 筆')
    assert.equal(Number(await slider.inputValue()), 21)
    await label('計分方式').selectOption('rally')
    await expect(3, 2, '報分 3-2')
    await label('計分方式').selectOption('sideout')
    await expect(1, 1, '報分 1-1-1')
    for (const width of windows ? [1280] : [320, 390, 820, 1280]) {
      if (!windows) await page.setViewportSize({ width, height: 900 })
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      assert.equal(overflow, 0, 'Overflow at ' + width)
    }
    await label('比賽名稱').fill('計分流程測試')
    await click('儲存整場分析')
    await btn('已儲存').waitFor()
    const txt = await readFile(await exportFile('匯出報告', /\.txt$/), 'utf8')
    assert.match(txt, /比賽計分/)
    assert.match(txt, /領先 1 分/)
    assert.match(txt, /30.000 秒/)
    const path = await exportFile('匯出單場備份', /\.json$/)
    const data = JSON.parse(await readFile(path, 'utf8')).matches[0].scoreboard
    assert.equal(data.rules.bestOf, 3)
    assert.equal(data.rules.winBy, 1)
    assert.equal(data.rules.changeAt, null)
    assert.deepEqual(data.rallies, [
      { time: 19, winner: 'A' },
      { time: 21, winner: 'B' },
      { time: 23, winner: 'B' },
      { time: 27, winner: 'A' },
      { time: 30, winner: 'A', near: 'A' },
    ])
    await click('紀錄庫')
    await page.locator('.match-open').filter({ hasText: '計分流程測試' }).click()
    await open()
    await expect(1, 1, '報分 1-1-1')
    await click('紀錄庫')
    await click('球員管理')
    await label('選擇球員備份').setInputFiles(path)
    await click('確認還原')
    await click('紀錄庫')
    await page.locator('.match-open').filter({ hasText: '計分流程測試' }).click()
    await open()
    await expect(1, 1, '報分 1-1-1')
    assert.equal(await label('第 5 筆近端').inputValue(), 'A')
    console.log(
      'PASS score controls, unknown freeze, chronological insert, review, edit, delete, export, restore',
      windows ? 'Windows' : 'Web',
    )
  },
  true,
)
