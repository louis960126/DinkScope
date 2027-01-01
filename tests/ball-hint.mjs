// Local test only, takes a 30 fps clip beginning at frame 0 of train-m1-r1.
// The source material is deliberately not included in any release.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { withVideo } from './mediaSession.mjs'
const path = '.work/corpus/singles/'
const truth = readFileSync(path + 'p2/train-m1-r1/labels.csv', 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((s) => s.split(',').map(Number))
await withVideo(
  path + 'sample.mp4',
  async ({ page, windows, click, btn }) => {
    const mode = page.getByLabel('賽制', { exact: false }).first()
    const marker = page.locator('.mx-ball-hint')
    assert.equal(await btn('AI 找球').count(), 0)
    await mode.selectOption('singles')
    await click('AI 找球')
    await page.getByText(/這一格用來比對背景/).waitFor()
    const slider = page.getByLabel('比賽時間', { exact: true })
    let tp = 0,
      wrong = 0,
      miss = 0,
      unknown = 0,
      first
    for (let i = 3; i < 200; i += 4) {
      await slider.fill(((i + 0.4) / 30).toFixed(3))
      await page.waitForFunction(
        () =>
          !document.querySelector('video').seeking &&
          /推測球位|未找到可信/.test(document.querySelector('.mx-ball-tools small').textContent),
      )
      const [, , x, y] = truth[i]
      if (!x && !y) {
        unknown++
        continue
      }
      if (!(await marker.count())) {
        miss++
        continue
      }
      const [a, b] = await marker.evaluate((el) => [
        parseFloat(el.style.left) * 19.2,
        parseFloat(el.style.top) * 10.8,
      ])
      if (Math.hypot(x - a, y - b) <= 24) {
        tp++
        if (first == null) first = i
      } else wrong++
    }
    console.log({ windows, tp, wrong, miss, unknown })
    assert.ok(tp > 5 && tp > wrong * 3)
    await slider.fill(((first + 0.4) / 30).toFixed(3))
    await marker.waitFor()
    await click('播放比賽')
    await marker.waitFor({ state: 'hidden' })
    await click('暫停比賽')
    if (!windows)
      for (const w of [320, 390, 1280]) {
        await page.setViewportSize({ width: w, height: 900 })
        await page.waitForTimeout(120)
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
          ),
        )
      }
    await click('AI 找球')
    await marker.waitFor({ state: 'hidden' })
    await mode.selectOption('doubles')
    assert.equal(await btn('AI 找球').count(), 0)
  },
  true,
)
