import { withVideo } from './mediaSession.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
if (process.argv.includes('--windows'))
  throw Error('This test requires a fake microphone in an isolated browser.')
await withVideo(
  '.work/test-sport.mp4',
  async ({ page, label, btn, click, exportFile }) => {
    await label('起點（秒）').fill('25.2')
    await label('終點（秒）').fill('29.6')
    await click('開始分析')
    await page.getByText('動作分析報告', { exact: true }).waitFor({ timeout: 90000 })
    await page
      .getByText(/語音註記（/)
      .first()
      .click()
    await click('在目前時間錄音')
    await page.waitForTimeout(1150)
    await page.getByRole('button', { name: /停止錄音/ }).click()
    await page.locator('audio').waitFor()
    await page.waitForFunction(() => document.querySelector('audio')?.duration > 0.3)
    await click('儲存紀錄')
    await btn('已儲存').waitFor()
    await click('紀錄庫')
    await click('匯出球員資料')
    const one = await exportFile('匯出備份', /\.json$/)
    assert.ok(!JSON.parse(await readFile(one, 'utf8')).clips[0].voices)
    await click('匯出球員資料')
    await label('一併匯出錄製的語音註記').check()
    const second = await exportFile('匯出備份', /\.json$/)
    assert.ok(JSON.parse(await readFile(second, 'utf8')).clips[0].voices[0].pcm.length > 1000)
    console.log('PASS fake capture, playback metadata, local storage and opt-in voice export')
  },
  false,
  true,
)
