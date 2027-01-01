import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { withVideo } from './mediaSession.mjs'

await withVideo(
  process.env.DINKSCOPE_MATCH ?? '.work/m-bestreset.mp4',
  async ({ page, click, btn, exportFile }) => {
    await page.locator('.mx-grid input[type=number]').first().fill('19')
    await page.locator('.mx-grid input[type=number]').last().fill('34')
    await click('開始整場分析')
    await btn('個人估級').waitFor({ timeout: 1200000 })
    const reel = page.locator('.mx-reel')
    await reel.locator('summary').click()
    const boxes = reel.getByRole('checkbox')
    await boxes.first().waitFor()
    assert.ok(await boxes.first().isChecked())
    const count = await boxes.count()
    await click('取消全選')
    assert.ok(await btn('匯出交換精華').isDisabled())
    const players = reel.getByRole('combobox')
    await players.selectOption('1')
    assert.ok((await boxes.count()) <= count)
    await players.selectOption('0')
    assert.equal(await boxes.count(), count)
    await click('取消全選')
    await boxes.first().check()
    await reel
      .getByRole('button', { name: /^預覽交換 / })
      .first()
      .click()
    await page.waitForFunction(() => !document.querySelector('video').paused)
    await page.waitForFunction(() => document.querySelector('video').paused, null, { timeout: 20000 })
    const t = await page
      .locator('video')
      .first()
      .evaluate((v) => v.currentTime)
    assert.ok(t >= 19 && t <= 34.2)
    await click('匯出交換精華')
    const modal = page.getByRole('dialog', { name: '確認匯出交換精華' })
    assert.match(await modal.innerText(), /旁人/)
    await modal.getByRole('button', { name: '取消', exact: true }).click()
    await modal.waitFor({ state: 'hidden' })
    await click('匯出交換精華')
    await click('確認匯出精華')
    await click('取消精華輸出')
    await reel.getByText('已取消精華輸出。').waitFor()
    await click('自動選取')
    await click('匯出交換精華')
    const file = await exportFile('確認匯出精華', /^DinkScope-reel-[a-f0-9-]+\.(mp4|webm)$/i)
    assert.ok((await stat(file)).size > 1024)
    await reel.getByText(/已產生交換精華/).waitFor()
    assert.equal(
      await page
        .locator('video')
        .first()
        .evaluate((v) => v.currentTime),
      t,
    )
    console.log('Match reel exported offline', count, 'exchanges')
  },
  true,
)
