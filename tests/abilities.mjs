import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 4289, strictPort: false } })
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const origin = server.resolvedUrls.local[0]
  const page = await browser.newPage({ viewport: { width: 1280, height: 920 }, locale: 'zh-TW' })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  page.context().on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(origin)) errors.push(r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const click = (name) => button(name).click()
  const manual = page.locator('.ab-manual')
  const video = page.locator('.ab-match')
  const rows = manual.locator('details.ab-row')
  const values = (panel) => panel.locator('details.ab-row summary .ab-value').allInnerTexts()
  const mode = page.getByLabel('評估賽制')
  const radar = page.locator('svg.radar')
  const pending = '待觀察'
  const blank = Array(8).fill(pending)

  async function fit(panel, width) {
    await page.setViewportSize({ width, height: 880 })
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    assert.ok(
      await panel.evaluate((p) =>
        [p, ...p.querySelectorAll('summary, .ab-detail, button')].every((el) => {
          const { left, right } = el.getBoundingClientRect()
          return left >= 0 && right <= innerWidth && el.scrollWidth <= el.clientWidth + 1
        }),
      ),
      '分項評分超出畫面 ' + width,
    )
    if (width === 390 && process.env.ABILITY_SHOTS) {
      const name = panel === manual ? 'manual' : 'match'
      await page.locator('.toast').waitFor({ state: 'hidden' })
      await page.setViewportSize({ width, height: 1020 })
      await panel.evaluate((p) =>
        window.scrollBy({ top: p.getBoundingClientRect().top - 24, behavior: 'instant' }),
      )
      const box = await panel.boundingBox()
      await page.screenshot({
        path: '.work/ability-' + name + '.png',
        clip: { x: 0, y: Math.floor(box.y) - 10, width, height: Math.ceil(box.height) + 20 },
      })
    }
  }

  async function addPlayer(name) {
    await click('球員管理')
    await click('新增球員')
    await page.getByPlaceholder('輸入暱稱').fill(name)
    await click('儲存球員')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    await click('球員分級')
    await manual.waitFor()
    assert.deepEqual(await values(manual), blank)
    assert.equal(await radar.locator('circle').count(), 0)
  }

  async function openRecord(count, format, covered) {
    await click('紀錄庫')
    await click('技能評估 ' + count)
    await page.getByLabel('篩選賽制').selectOption(format)
    await page
      .locator('button.grow.left')
      .filter({ hasText: covered + '/8' })
      .click()
    await manual.waitFor()
    assert.equal(await mode.inputValue(), format)
    assert.ok(await button('已儲存').isDisabled())
  }

  async function detail(row) {
    if ((await row.getAttribute('open')) === null) await row.locator('summary').click()
    const body = row.locator('.ab-detail')
    await body.waitFor()
    const text = await body.innerText()
    assert.match(text, /練習\s+.{10,}/)
    return text
  }

  await page.goto(origin)
  await button('匯入影片').waitFor()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await page.context().setOffline(true)
  await page.reload()
  await button('匯入影片').waitFor()

  await addPlayer('觀察甲')
  const grid = await radar.locator('polygon').count()
  assert.deepEqual(await rows.locator('summary b').allInnerTexts(), [
    '正手抽球',
    '反手抽球',
    '發球',
    '接發球',
    '網前小球',
    '第三拍',
    '截擊',
    '站位與戰術',
  ])
  await mode.selectOption('singles')
  await page.getByLabel('實戰觀察局數').fill('3')
  const ten = page.locator('details.item').filter({ hasText: '十球測試（選填）' })
  await ten.locator('summary').click()
  await ten.getByRole('combobox', { name: '發球', exact: true }).selectOption('0')
  await ten.getByRole('combobox', { name: '正手接發', exact: true }).selectOption('10')
  await page.setViewportSize({ width: 320, height: 880 })
  await click('查看分項評分')
  await page.waitForFunction(
    () =>
      document.activeElement?.matches('.ab-manual') &&
      document.activeElement.getBoundingClientRect().top < innerHeight,
  )
  const serve = rows.nth(2)
  assert.match(await detail(serve), /觀察重點/)
  await serve.getByRole('button', { name: '回到評分' }).click()
  await page.locator('button.skill[aria-expanded="true"]:focus').filter({ hasText: '發球' }).waitFor()
  await page.locator('button.anchor').nth(3).click()
  const singles = [...blank]
  singles[2] = '3.5'
  assert.deepEqual(await values(manual), singles)
  assert.equal(await radar.locator('polygon').count(), grid)
  assert.deepEqual(await radar.locator('circle title').allTextContents(), ['發球 3.5'])
  assert.equal(await page.locator('.rating strong').innerText(), '—')
  assert.match(await detail(serve), /下次目標 4\.0/)
  await fit(manual, 320)
  await click('儲存評估')
  await button('已儲存').waitFor()
  await page.reload()
  await openRecord(1, 'singles', 1)
  assert.deepEqual(await values(manual), singles)
  assert.match(await detail(serve), /發球十球測試\s+0\/10\s+低於觀察等級門檻 8\/10/)
  const returns = await detail(rows.nth(3))
  assert.match(returns, /正手接發十球測試\s+10\/10/)
  assert.match(returns, /反手接發十球測試\s+未測/)
  assert.match(await detail(rows.last()), /5 個單打回合/)
  await fit(manual, 320)

  await click('新增評估')
  await mode.selectOption('doubles')
  const doubles = ['3.5', '3.0', '4.0', '3.0', '3.5', '3.0', '4.0', '3.5']
  for (const level of doubles) await page.locator('button.anchor strong').filter({ hasText: level }).click()
  assert.deepEqual(await values(manual), doubles)
  assert.equal(await radar.locator('circle').count(), 8)
  assert.equal(await radar.locator('polygon').count(), grid + 1)
  assert.equal(await manual.getByLabel('與上次差異').count(), 0)
  assert.match(await detail(rows.last()), /5 個雙打中路/)
  await fit(manual, 390)
  await click('儲存評估')
  await button('已儲存').waitFor()

  await addPlayer('觀察乙')
  await mode.selectOption('doubles')
  await page.locator('button.anchor').nth(2).click()
  assert.equal(await manual.getByLabel('與上次差異').count(), 0)
  await click('儲存評估')
  await button('已儲存').waitFor()
  await click('球員管理')
  await click('觀察甲')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await openRecord(2, 'doubles', 8)
  assert.deepEqual(await values(manual), doubles)
  console.log('PASS offline grading, 0/10, radar, singles/doubles, restore and profile isolation')

  await click('球員管理')
  await page.getByLabel('選擇球員備份').setInputFiles('release/DinkScope-1.4.0-demo.json')
  await click('確認還原')
  await page.getByText('已還原為獨立球員').waitFor()
  await click('紀錄庫')
  await page.locator('.match-open').click()
  await button('連結原片回看').waitFor()
  const players = page.locator('.mx-players button')
  assert.equal(await players.count(), 4)
  // Eligible samples from the bundled doubles fixture. A1's 3/3 is below the four-shot minimum.
  const expected = [
    [pending, pending, pending, pending],
    ['100 分', pending, '75 分', pending],
    ['100 分', pending, '60 分', '100 分'],
    [pending, pending, '100 分', pending],
  ]
  const stats = video.locator('details.ab-row')
  for (const i of [0, 1, 2, 3, 0]) {
    const who = players.nth(i)
    await who.click()
    assert.equal(await who.getAttribute('aria-pressed'), 'true')
    assert.equal(await video.getAttribute('aria-label'), (await who.locator('span').innerText()) + ' 影片分項評分')
    assert.deepEqual(await stats.locator('summary b').allInnerTexts(), [
      '回球穩定性',
      '深短及邊路落點',
      '雙打隊形',
      '快球或移位後回球',
    ])
    assert.deepEqual(await values(video), expected[i])
    for (let j = 0; j < 4; j++) {
      const row = stats.nth(j)
      const text = await detail(row)
      assert.match(text, /判讀方式\s+.{10,}/)
      if (expected[i][j] === pending) assert.match(text, /至少需要 [24] 拍/)
      else {
        const [, yes, n] = (await row.locator('summary small').innerText()).match(/符合 (\d+) \/ (\d+) 拍/)
        assert.equal(Math.round((100 * Number(yes)) / Number(n)) + ' 分', expected[i][j])
      }
      await fit(video, 320)
      if (i === 2 && j === 2) await fit(video, 390)
      await row.locator('summary').click()
    }
  }
  assert.deepEqual(errors, [])
  console.log('PASS offline 1.4.0 match import, four players, evidence, drills and 320px layout')
} finally {
  await browser.close()
  await server.close()
}
