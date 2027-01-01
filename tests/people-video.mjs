import { withVideo } from './mediaSession.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

// 4s, 1120x540 mirrored pair. Synthetic coordinates exercise the court UI only.
await withVideo(
  '.work/team-30.mp4',
  async ({ page, windows, label, btn, click, nativeDownloads, exportFile }) => {
    const widths = async (kind) => {
      const current = await page.evaluate(() => innerWidth)
      for (const width of windows ? [current] : [320, 390, 780, 1280]) {
        if (!windows) await page.setViewportSize({ width, height: 880 })
        await page.waitForTimeout(100)
        const actual = await page.evaluate(() => document.documentElement.scrollWidth)
        assert.equal(
          actual,
          await page.evaluate(() => document.documentElement.clientWidth),
          kind + ' overflows ' + width,
        )
        if (!windows && (width === 390 || width === 1280))
          await page.screenshot({ path: 'test-results/' + kind + '-' + width + '.png', fullPage: true })
      }
    }
    const run = async () => {
      await click('多人追蹤')
      await page.locator('.who-target button').first().waitFor({ timeout: 90000 })
    }
    const apply = async () => {
      await page.getByRole('checkbox', { name: /已確認所選/ }).check()
      await click('產生個人報告')
      await btn('更正人選').waitFor()
      assert((await page.locator('.metric').count()) > 0)
    }
    await page.locator('.frame-step summary').click()
    await click('下一影格')
    await page.getByText('已定位第 2 格').waitFor()
    await click('上一影格')
    await page.getByText('已定位第 1 格').waitFor()
    await page.locator('.frame-step summary').click()
    await run()
    const candidates = page.locator('.who-target button')
    assert.equal(await candidates.count(), 2)
    const left = (await candidates.nth(0).boundingBox()).x < (await candidates.nth(1).boundingBox()).x ? 0 : 1
    assert(await btn('產生個人報告').isDisabled())
    await candidates.nth(left).click()
    await page.getByText('已選 48', { exact: true }).waitFor()
    await widths('people')
    await candidates.nth(1 - left).click()
    await btn('替換重疊時段').waitFor()
    await page.locator('dialog').getByRole('button', { name: '取消', exact: true }).click()
    await click('略過這張')
    await page.getByText('已選 47', { exact: true }).waitFor()
    await click('復原')
    await page.getByText('已選 48', { exact: true }).waitFor()
    await click('只選這張')
    await candidates.nth(1 - left).click()
    await page.getByText(/與目前選取的 1 張重疊/).waitFor()
    await click('替換重疊時段')
    await click('復原')
    await apply()
    await click('更正人選')
    await candidates.nth(1 - left).click()
    await page.getByRole('button', { name: /只保留人選/ }).click()
    await apply()
    console.log(
      'Verified MP4 frame steps, selection, conflicts, undo, corrected report',
      await page.locator('.quality').innerText(),
    )
    await page.locator('.court-panel summary').click()
    await click('定位球場四角')
    const target = page.locator('.court-target')
    const mark = async (x, y) => {
      await target.waitFor()
      const r = await target.boundingBox()
      await target.click({ position: { x: r.width * x, y: r.height * y } })
    }
    for (const [x, y] of [
      [0.15, 0.2],
      [0.85, 0.2],
      [0.96, 0.96],
      [0.04, 0.96],
    ])
      await mark(x, y)
    await click('套用球場定位')
    await click('標記彈跳落點')
    await mark(0.59, 0.46)
    await label('彈跳落點備註').fill('整合測試')
    await click('加入落點')
    await page
      .locator('.court-log')
      .getByText(/整合測試/)
      .waitFor()
    await widths('court-report')
    const report = await readFile(await exportFile('匯出報告', /^DinkScope-\d+\.txt$/), 'utf8')
    for (const s of ['多人追蹤 · 已選 48／48', '球場定位', '手動彈跳落點 1 筆', '整合測試'])
      assert(report.includes(s), s)
    await click('儲存紀錄')
    await btn('已儲存').waitFor()
    await page.reload()
    await click('紀錄庫')
    await btn('影片分析 1').waitFor()
    const path = await exportFile('匯出球員資料', /^DinkScope-\d+\.json$/)
    const { clips } = JSON.parse(await readFile(path, 'utf8'))
    assert.equal(clips.length, 1)
    const c = clips[0]
    assert(!c.hasVideo)
    assert.deepEqual(Object.keys(c.track).sort(), ['ids', 'multi', 'uncertain'])
    assert.equal(c.track.multi.length, 48)
    assert.equal(new Set(c.track.ids).size, 1)
    assert.equal(c.court.bounces[0].note, '整合測試')
    assert.equal(c.court.corners.length, 4)
    assert.equal(c.frames.length, 48)
    for (const f of c.frames) {
      assert(!f.people)
      assert.equal(f.landmarks.length, 33)
      assert(f.landmarks[23].x > 0.5 && f.landmarks[24].x > 0.5)
    }
    await click('球員管理')
    await label('選擇球員備份').setInputFiles(path)
    await click('確認還原')
    await page.getByText('已還原為獨立球員').waitFor()
    await click('紀錄庫')
    await page.locator('.cliprow').getByText(c.name, { exact: true }).click()
    await page.getByText('骨架回放 · 未保存原片').waitFor()
    await page.locator('.court-panel summary').click()
    await page
      .locator('.court-log')
      .getByText(/整合測試/)
      .waitFor()
    await page.getByText(/選人紀錄 · 48 張/).waitFor()
    assert.equal(await btn('更正人選').count(), 0)
    if (nativeDownloads) assert.equal((await nativeDownloads.jsonValue()).length, 2)
    console.log(
      'Offline 48/48 right-side hip pairs, four corners, bounce, TXT, JSON and skeleton restore passed',
    )
  },
)
