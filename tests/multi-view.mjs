// Run after building dist. The single-match release demo can exercise the saved
// positions without shipping video. Pass --demo-only to require only this case.
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'

const sample = resolve('.work/replay/open-rally')
const demoOnly = process.argv.includes('--demo-only')
const demo = existsSync('release')
  ? readdirSync('release')
      .filter((s) => /^DinkScope-\d+\.\d+\.\d+-demo\.json$/.test(s))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .at(-1)
  : undefined
const linked = !demoOnly && existsSync(sample + '.json') && existsSync(sample + '.mp4')
assert(demo || linked, 'Provide release/DinkScope-<version>-demo.json or .work/replay/open-rally.json + .mp4')

const server = await preview({ preview: { host: '127.0.0.1', port: 4458, strictPort: false } })
const base = server.resolvedUrls.local[0]
let browser
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    args: ['--mute-audio'],
  })
  if (demo) await run(resolve('release', demo))
  if (linked) await run(sample + '.json', sample + '.mp4')
  else console.log('Video checks skipped. Supply the open-rally fixture pair to run them.')
} finally {
  await browser?.close()
  await server.close()
}

async function run(backup, movie) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-TW' })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (/^(https?|wss?):/.test(req.url()) && !req.url().startsWith(base)) errors.push(req.url())
  })
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => btn(name).click()
  const track = page.getByLabel('多視角回放時間', { exact: true })
  const time = async () => Number(await track.inputValue())
  const video = page.locator('.mx-film video')
  const speed = page.getByLabel('回放速度', { exact: true })
  const checkFit = async (width) => {
    await page.setViewportSize({ width, height: width === 320 ? 720 : 900 })
    const measured = await page.evaluate(async () => {
      await document.fonts.ready
      return document.documentElement.scrollWidth
    })
    assert.equal(measured, width, 'Unexpected horizontal overflow')
  }
  const advance = async () => {
    const initial = await time()
    await click('播放回放')
    await page.waitForFunction(
      (t) => Number(document.querySelector('[aria-label="多視角回放時間"]').value) > t + 0.1,
      initial,
    )
    await click('暫停回放')
    assert.ok((await time()) > initial)
  }
  const choose = async (id) => {
    await click('追蹤 ' + id)
    assert.equal(await btn('追蹤 ' + id).getAttribute('aria-pressed'), 'true')
    assert.equal(await btn('追蹤 A1').getAttribute('aria-pressed'), 'false')
  }
  try {
    await page.goto(base)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.context().setOffline(true)
    await page.reload()
    await click('球員管理')
    await page.getByLabel('選擇球員備份', { exact: true }).setInputFiles(backup)
    await click('確認還原')
    await click('紀錄庫')
    await page.locator('.match-open').click()
    await click('多視角回放')
    await page.getByText('事件時間軸', { exact: true }).waitFor()
    const toggle = btn('穩定追蹤')
    const pausedAt = await time()
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
    await toggle.click()
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
    await toggle.click()
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
    assert.equal(await time(), pausedAt)
    assert.equal(await video.count(), 0)
    assert.equal(await btn('開啟原聲').count(), 0)
    for (const view of ['斜視球場', '俯視球場'])
      await page.getByRole('img', { name: new RegExp(view) }).waitFor()
    await advance()
    await checkFit(320)
    await choose('A2')
    await track.fill('0')
    assert.ok(await btn('上一拍').isDisabled())
    await click('下一拍')
    const first = await time()
    await click('下一拍')
    assert.ok((await time()) > first)
    await click('上一拍')
    assert.equal(await time(), first)
    assert.ok(await btn('上一拍').isDisabled())
    if (movie) {
      // The 12-second fixture has four located players at 0.92 seconds.
      await track.fill('0.92')
      for (const view of ['斜視球場', '俯視球場']) {
        const label = await page.getByRole('img', { name: new RegExp(view) }).getAttribute('aria-label')
        for (const id of ['A1', 'A2', 'B1', 'B2']) assert.ok(label.includes(id), label)
      }
      const picking = page.waitForEvent('filechooser')
      await click('連結原片回看')
      const chooser = await picking
      assert.equal(await chooser.element().getAttribute('aria-label'), '重新連結比賽原片')
      await chooser.setFiles(movie)
      await page.getByText('原聲波形', { exact: true }).waitFor()
      const seeked = (target) =>
        page.waitForFunction((s) => {
          const media = document.querySelector('.mx-film video')
          return media?.readyState >= 2 && !media.seeking && Math.abs(media.currentTime - s) < 0.005
        }, target)
      await seeked(0.92)
      assert.equal(await video.evaluate((el) => el.muted), true)
      await checkFit(320)
      await click('放大俯視站位')
      await checkFit(320)
      await click('縮小俯視站位')
      await choose('B2')
      await click('疊圖')
      await click('球路')
      assert.equal(await btn('球路').getAttribute('aria-pressed'), 'false')
      await click('球路')
      await checkFit(320)
      await checkFit(1440)
      // A pointer tap just beside the first marked hit must snap, not land at
      // the raw click position. Check both the playback clock and the video.
      const { width, height } = await track.boundingBox()
      assert.equal(first, 1.6)
      await track.click({ position: { x: (width * first) / 12 + 4, y: height / 2 } })
      assert.equal(await time(), first)
      await seeked(first)
      await click('下一拍')
      await seeked(2.08)
      await click('上一拍')
      await seeked(first)
      await speed.selectOption('0.5')
      await click('開啟原聲')
      assert.equal(await video.evaluate((el) => el.muted), false)
      await advance()
      assert.equal(await video.evaluate((el) => el.playbackRate), 0.5)
      await click('播放回放')
      await btn('暫停回放').waitFor()
      await click('返回比賽報告')
      await btn('多視角回放').waitFor()
      assert.ok(await video.evaluate((el) => el.paused && el.muted))
      await click('多視角回放')
      await btn('開啟原聲').waitFor()
      assert.ok(await video.evaluate((el) => el.muted))
    }
    await page.keyboard.press('Escape')
    await btn('多視角回放').waitFor()
    assert.deepEqual(errors, [])
    console.log(
      'PASS offline multi-view',
      basename(backup),
      movie ? 'relinked audio/video' : 'positions only',
    )
  } finally {
    await page.close()
  }
}
