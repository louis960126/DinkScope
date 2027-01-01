// Exercise the current UI with a standalone pilot export.
import { withVideo } from './mediaSession.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const input = '.work/serve-model/full-run.json'
await withVideo(
  '.work/m-bestreset.mp4',
  async ({ page, click, btn, label, exportFile }) => {
    await click('返回分析室')
    await click('球員管理')
    await label('選擇球員備份').setInputFiles(input)
    await click('確認還原')
    await click('紀錄庫')
    await page.locator('.match-open').filter({ hasText: '單打 · 發球模型比對' }).click()
    await btn('連結原片回看').waitFor()
    const summary = page.locator('.mx-serves > summary')
    assert.match(await summary.innerText(), /101 球\s+只看發球/)
    await label('連續比賽').check()
    assert.match(await summary.innerText(), /0 球尚無勝方建議/)
    await click('匯入 101 球待核對')
    await btn('開始逐球核對 · 剩 101 球').waitFor()
    await click('儲存整場分析')
    await btn('已儲存').waitFor()
    const path = await exportFile('匯出單場備份', /\.json$/)
    const out = JSON.parse(readFileSync(path, 'utf8')).matches[0]
    assert.equal(out.scoreboard.rallies.length, 101)
    assert(out.scoreboard.rallies.every((r) => r.winner === null))
    assert(out.guide.marks[46].uncertain && out.guide.marks[46].end === 'near')
    console.log('PASS pilot restore, 101 unconfirmed, #47 flagged, save and export')
  },
  true,
)
