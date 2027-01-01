import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { withVideo } from './mediaSession.mjs'

const load = async (file) => JSON.parse(await readFile(file, 'utf8'))
const path = 'release/DinkScope-1.3.0-serve-example.json'
const sample = (await load(path)).matches.find((m) => m.format === 'doubles')
assert.equal(sample.guide.marks.length, 66)
assert.equal(sample.scoreboard, undefined)

await withVideo(
  '.work/m-bestreset.mp4',
  async ({ page, btn, click, label, windows, exportFile }) => {
    await click('返回分析室')
    await click('球員管理')
    await label('選擇球員備份').setInputFiles(path)
    await click('確認還原')
    await click('紀錄庫')
    const records = page.locator('.match-open')
    await records.filter({ hasText: '雙打 · 66 球待核對' }).click()
    await btn('連結原片回看').waitFor()
    assert.equal(await page.locator('video').count(), 0)
    const panel = page.locator('.mx-serves')
    const summary = panel.locator('summary').first()
    const marks = panel.locator('.serve-mark')
    const importButton = '匯入 66 球待核對'
    const filter = label('篩選發球')
    const continuous = label('連續比賽')
    await continuous.waitFor()
    assert.equal(await continuous.isChecked(), false)
    assert.match(await summary.innerText(), /66 球\s+只看發球/)
    assert.equal(await btn(importButton).count(), 0)
    assert.equal(await filter.locator('option[value=unknown]').count(), 0)
    for (const name of ['補近端發球', '補遠端發球']) assert.ok(await btn(name).isDisabled())
    assert.equal(await marks.count(), 5)
    for (let i = 0; i < 5; i++) {
      const row = marks.nth(i)
      assert.match(await row.locator('.mx-jump').innerText(), /\d\d:\d\d\.\d/)
      assert.equal(
        await row.locator('b').innerText(),
        sample.guide.marks[i].end === 'near' ? '近端發球' : '遠端發球',
      )
      assert.doesNotMatch(await row.innerText(), /建議|換邊|換搭檔/)
    }
    await continuous.check()
    assert.match(await summary.innerText(), /3 球尚無勝方建議/)
    assert.match(await marks.first().innerText(), /建議 [AB] 勝/)
    await filter.selectOption('unknown')
    assert.equal(await marks.count(), 3)
    const target = marks.filter({ has: btn('回看發球第 12 筆') })
    await target.locator('summary').click()
    await label('換人設定 12').selectOption('partner')
    assert.match(await summary.innerText(), /0 球尚無勝方建議/)
    assert.equal(await marks.count(), 0)
    await click(importButton)
    await page.locator('.mx-board').getByText('回合明細 · 66 筆', { exact: true }).waitFor()
    const checkLocked = async () => {
      assert.equal(await panel.locator('button').filter({ hasText: importButton }).count(), 0)
      assert.equal(await panel.locator('input[aria-label="連續比賽"]').count(), 0)
      assert.match(await panel.locator('.mx-tip').textContent(), /候選不會覆蓋/)
    }
    await checkLocked()
    assert.equal(await label('第 1 筆結果').inputValue(), '')
    assert.equal(await label('A 隊分數').innerText(), '0')
    assert.equal(await label('B 隊分數').innerText(), '0')
    await click('儲存整場分析')
    await btn('已儲存').waitFor()
    const backup = await load(await exportFile('匯出單場備份', /\.json$/))
    assert.equal(backup.matches.length, 1)
    const [saved] = backup.matches
    assert.equal(saved.guide.marks[11].player, 'partner')
    assert.equal(saved.scoreboard.rallies.length, 66)
    assert.deepEqual(
      saved.scoreboard.rallies.map((r) => r.time),
      sample.guide.marks.map((m) => m.time),
    )
    assert.ok(saved.scoreboard.rallies.every((r) => r.winner === null && ['A', 'B'].includes(r.candidate)))
    await click('紀錄庫')
    await records.filter({ hasText: '雙打 · 66 球待核對' }).click()
    await summary.waitFor()
    await checkLocked()
    console.log(
      'PASS offline example, continuity opt-in, three unresolved, partner correction, 66 unconfirmed, locked after reopen',
      windows ? 'Windows' : 'Chrome',
    )
  },
  true,
)
