import { withVideo } from './mediaSession.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const fixture = process.env.DINKSCOPE_MATCH ?? '.work/m-bestreset.mp4'
const from = Number(process.env.MATCH_START ?? 19),
  to = Number(process.env.MATCH_END ?? 34)
await withVideo(
  fixture,
  async ({ page, windows, btn, click, label, exportFile }) => {
    const widths = async (kind) => {
      for (const width of windows ? [1280] : [320, 390, 780, 1280]) {
        if (!windows) await page.setViewportSize({ width, height: 900 })
        await page.waitForTimeout(140)
        const [client, w] = await page.evaluate(() => [
          document.documentElement.clientWidth,
          document.documentElement.scrollWidth,
        ])
        assert.equal(client, w, kind + ' overflow ' + width)
        if (!windows && (width === 390 || width === 1280))
          await page.screenshot({ path: 'test-results/match-' + kind + '-' + width + '.png', fullPage: true })
      }
    }
    const stop = async () => {
      await click('開始整場分析')
      await click('取消分析')
      await btn('開始整場分析').waitFor()
    }
    await widths('setup')
    await stop()
    await page.locator('.mx-grid input[type=number]').first().fill(String(from))
    await page.locator('.mx-grid input[type=number]').last().fill(String(to))
    await click('開始整場分析')
    await click('暫停分析')
    await btn('繼續分析').waitFor()
    await click('繼續分析')
    const t = Date.now()
    await btn('個人估級').waitFor({ timeout: 1200000 })
    console.log(
      'Processed',
      (Date.now() - t) / 1000,
      'seconds',
      await page.locator('.mx-players').innerText(),
    )
    if (process.env.MATCH_REQUIRE_BANDS === '1') {
      const labels = await page.locator('.mx-players button b').allTextContents()
      assert.ok(labels.length && labels.every((v) => /^[2-5]\.[05]/.test(v)), JSON.stringify(labels))
    }
    await widths('analysis')
    const players = page.locator('.mx-players button')
    assert.equal(await players.count(), process.env.MATCH_SINGLES ? 2 : 4)
    assert.ok(await page.locator('.mx-overlay rect').count())
    for (let i = 0; i < (await players.count()); i++) {
      await players.nth(i).click()
      assert.ok(await page.getByText('追蹤覆蓋').count())
    }
    await click('A 隊戰術')
    await click('B 隊戰術')
    await click('個人估級')
    await players.first().click()
    await page.getByPlaceholder('可留空').fill('測試甲')
    await page.locator('.mx-summary .mx-tip').getByRole('button', { name: '加入訓練計畫' }).click()
    await page.getByRole('button', { name: /^球速 / }).click()
    await page.locator('.mx-event .mx-jump').first().click()
    await click('播放比賽')
    await page.waitForTimeout(380)
    await click('暫停比賽')
    await click('退回 1/30 秒')
    await page.locator('.mx-edit summary').click()
    if (!process.env.MATCH_SINGLES) {
      await click('從此處對調同隊編號')
      await click('確認修訂')
      await click('復原上次')
    }
    await click('標記彈跳')
    const box = await page.locator('.mx-overlay').boundingBox()
    await page.locator('.mx-overlay').click({ position: { x: 0.4 * box.width, y: 0.7 * box.height } })
    await page.getByRole('button', { name: /^落點 / }).click()
    await click('復原上次')
    await page.getByLabel('比賽名稱').fill('實拍回顧')
    await click('儲存整場分析')
    await btn('已儲存').waitFor()
    const textFile = await exportFile('匯出報告', /\.txt$/)
    const text = await readFile(textFile, 'utf8')
    assert.match(text, /測試甲/)
    assert.match(text, /球員 A1/)
    assert.match(text, /拍面候選/)
    assert.match(text, /實拍回顧/)
    const backup = await exportFile('匯出單場備份', /\.json$/)
    const content = JSON.parse(await readFile(backup, 'utf8'))
    assert.equal(content.matches.length, 1)
    assert.equal(content.practice.length, 0)
    await page.locator('summary').filter({ hasText: '請教教練' }).click()
    await page.getByPlaceholder('想請教教練的問題').fill('這拍的步法如何改善？')
    await click('建立 14 天邀請')
    const invitation = await exportFile('匯出邀請檔', /\.json$/)
    assert.doesNotMatch(await readFile(invitation, 'utf8'), /測試甲|實拍回顧/)
    await click('紀錄庫')
    await click('教練回覆球員')
    await label('讀取教練邀請').setInputFiles(invitation)
    await label('教練暱稱').fill('教練乙')
    await label('回覆內容').fill('觸球前先站穩。')
    await label('建議練習（選填）').fill('練十次橫移後回位。')
    const reply = await exportFile('匯出教練回覆', /\.json$/)
    await click('關閉')
    await page.locator('.match-open').filter({ hasText: '實拍回顧' }).first().click()
    await page.locator('summary').filter({ hasText: '請教教練' }).click()
    await label('選擇教練回覆檔').setInputFiles(reply)
    await click('接受回覆')
    await click('加入教練練習')
    await btn('連結原片回看').waitFor()
    await widths('saved')
    assert.ok((await players.first().innerText()).includes('測試甲'))
    await label('重新連結比賽原片').setInputFiles({
      name: 'wrong.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.from('bad'),
    })
    await page.getByText(/來源不同/).waitFor()
    await label('重新連結比賽原片').setInputFiles(fixture)
    await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2)
    await click('紀錄庫')
    await click('刪除 實拍回顧')
    const modal = page.getByRole('dialog')
    await modal.locator('button.danger').click()
    await page.locator('.match-open').waitFor({ state: 'detached' })
    await click('球員管理')
    await label('選擇球員備份').setInputFiles(backup)
    await click('確認還原')
    await click('紀錄庫')
    await page.locator('.match-open').click()
    await btn('連結原片回看').waitFor()
    console.log(
      'PASS offline match review, edits, export, video relink, deletion, restoration',
      windows ? 'Windows' : 'Web',
      text.length,
    )
  },
  true,
)
