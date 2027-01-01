// Integration, after npm run build. Optional local practice clips never ship.
import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
const out = '.work/form/check/'
mkdirSync(out, { recursive: true })
const server = await preview({
  build: { outDir: process.env.CLIP_DIST || 'dist' },
  preview: { host: '127.0.0.1', port: 4536, strictPort: false },
})
const base = server.resolvedUrls.local[0]
let browser
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    args: ['--mute-audio'],
  })
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) errors.push(r.url())
  })
  p.setDefaultTimeout(7000)
  await p.addInitScript(() => {
    window.plays = 0
    window.cameras = 0
    window.releases = 0
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...a) {
      window.plays++
      return start.apply(this, a)
    }
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia() {
          window.cameras++
          throw Error('No camera')
        },
      },
    })
    const revoke = URL.revokeObjectURL
    URL.revokeObjectURL = function (url) {
      window.releases++
      return revoke.call(this, url)
    }
  })
  await p.goto(base)
  await p.waitForFunction(() => !!navigator.serviceWorker.controller)
  await p.context().setOffline(true)
  await p.reload()
  const button = (name) => p.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const get = (name) => p.getByLabel(name, { exact: true })
  const shot = async (n, fullPage = true) => {
    await p.waitForTimeout(180)
    await p.screenshot({ path: out + n + '.png', fullPage })
  }
  const size = async (width, n) => {
    await p.setViewportSize({ width, height: 844 })
    await shot(n + width)
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
  }
  const video = p.locator('.fc-video video')
  const time = () => video.evaluate((v) => v.currentTime)
  const put = async (file) => {
    await get('練習影片').setInputFiles(file)
    await p.waitForFunction(
      () =>
        document.querySelector('.fc-video video')?.readyState >= 2 && !!document.querySelector('.fc-time'),
    )
  }
  const done = async () => {
    await p.locator('.fc-results').waitFor({ timeout: 90000 })
    console.log(await p.locator('.lc-numbers').innerText(), await p.locator('.fc-visibility').innerText())
    await shot('result')
  }
  await click('動作練習')
  await button('四拍跟練').waitFor()
  await click('跨步式')
  await click('用練習影片比對')
  assert.equal(await get('練習影片').getAttribute('capture'), null)
  assert.equal(await button('跨步式').getAttribute('aria-pressed'), 'true')
  await get('練習球種').selectOption('dink')
  assert.equal(await button('跨步式').count(), 0)
  await get('練習球種').selectOption('forehand')
  await get('持拍手').selectOption('left')
  assert.equal(await button('跨步式').getAttribute('aria-pressed'), 'true')
  await click('開放式')
  await click('回動作練習')
  assert.equal(await p.locator('.sg-player').getAttribute('data-stance'), 'open')
  assert.equal(await get('持拍手').inputValue(), 'left')
  await get('持拍手').selectOption('right')
  await click('發球')
  await click('用練習影片比對')
  assert.equal(await get('練習球種').inputValue(), 'serve')
  for (const w of [320, 1366, 390]) await size(w, 'form')
  await get('練習影片').setInputFiles({
    name: 'not-a-clip.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('wrong file'),
  })
  await p.getByRole('alert').waitFor()
  assert.ok(await button('開始影片比對').isDisabled())
  const media = '.work/form/clips/'
  const three = media + 'three.mp4'
  const black = '.work/form/fixtures/black.mp4'
  if (!existsSync(three) || process.argv.includes('--no-video')) {
    console.log('SKIP local mp4 clips')
    await click('回動作練習')
  } else {
    await put(three)
    assert.ok((await video.boundingBox()).height > 120, 'video must have a visible preview')
    await shot('loaded')
    const picker = p.locator('.practice-pick')
    const marker = picker.locator('circle')
    const pickChest = async (x) => {
      const rect = await picker.boundingBox()
      await picker.click({ position: { x: x * rect.width, y: 0.44 * rect.height } })
    }
    await pickChest(0.48)
    const firstX = +(await marker.getAttribute('cx'))
    await pickChest(0.54)
    assert.ok(+(await marker.getAttribute('cx')) > firstX)
    await get('還原自拍鏡像').check()
    assert.ok(+(await marker.getAttribute('cx')) < firstX)
    await get('還原自拍鏡像').uncheck()
    await click('取消選人')
    assert.equal(await marker.count(), 0)
    await pickChest(0.49)
    await click('重設')
    assert.equal(await marker.count(), 0)
    await click('開始影片比對')
    await click('取消比對')
    await p.getByText(/已取消比對/).waitFor()
    await click('開始影片比對')
    await done()
    assert.equal(await p.evaluate(() => window.plays), 0, 'analysis does not autoplay')
    assert.equal(await get('選擇揮拍').locator('option').count(), 3)
    await p.locator('.fb-prep').getByText('預備時，手抬到腰和胸之間。').waitFor()
    assert.equal(await get('選擇揮拍').inputValue(), '2')
    assert.ok((await time()) > 10)
    const pair = button('並排看示範')
    const guide = p.locator('.fc-guide')
    const figure = guide.getByRole('img', { name: /右手正手下手發球/ })
    assert.equal(await pair.getAttribute('aria-pressed'), 'false')
    await pair.click()
    await button('慢放第 3 拍').waitFor()
    await figure.waitFor()
    assert.equal(await button('跨步式').count(), 0)
    await click('動作標記開')
    assert.equal(await p.locator('.fc-video svg').count(), 0)
    assert.ok(await figure.isVisible())
    await click('動作標記關')
    await p.locator('.fc-video svg').waitFor()
    await p.evaluate(() => window.scrollTo(0, 0))
    await size(320, 'paired')
    const left = await video.boundingBox()
    const right = await figure.boundingBox()
    assert.ok(left.x + left.width <= right.x + 1 && right.x + right.width <= 320)
    await p.setViewportSize({ width: 390, height: 844 })
    await click('選這拍做對照')
    await button('清除對照').waitFor()
    assert.equal(await p.locator('.wp-difference').count(), 0)
    await click('上一拍')
    const turn = await time()
    await click('慢放第 2 拍')
    await p.waitForFunction(() => !document.querySelector('.fc-video video').paused)
    assert.ok((await time()) < turn)
    for (const [label, phase] of [
      ['拉拍起點', '拉拍'],
      ['送拍結束', '結束'],
      ['轉折', '轉折'],
    ]) {
      await click(label)
      await guide.getByText('示意 · ' + phase, { exact: true }).waitFor()
      assert.equal(await button(label).getAttribute('aria-pressed'), 'true')
      assert.ok(await figure.isVisible())
      const at = await time()
      assert.ok(phase === '拉拍' ? at < turn : phase === '結束' ? at > turn : Math.abs(at - turn) < 0.01)
    }
    await pair.click()
    assert.equal(await guide.count(), 0)
    await p.locator('.wp-difference').waitFor()
    assert.ok(await p.locator('.wp-reference').count())
    await size(320, 'compare')
    await size(390, 'compare')
    assert.ok(Math.abs((await time()) - 7.15) < 0.7)
    await click('下一拍')
    await get('選擇揮拍').selectOption('0')
    const now = await time()
    assert.ok(Math.abs(now - 3.15) < 0.7)
    await click('下一個手腕位置')
    assert.ok((await time()) > now)
    await click('聽預備提示')
    await p.waitForFunction(() => window.plays === 1)
    await click('停止語音')
    await click('查看這一格')
    assert.ok((await time()) < 0.85)
    await pair.click()
    await button('慢放第 1 拍').waitFor()
    await figure.waitFor()
    await click('慢放這一拍')
    await p.waitForFunction(() => !document.querySelector('.fc-video video').paused)
    assert.equal(await get('影片速度').inputValue(), '0.5')
    await guide.getByText('示意 · 送拍', { exact: true }).waitFor()
    await p.waitForFunction(() => document.querySelector('.fc-video video').paused, {}, { timeout: 10500 })
    assert.ok((await time()) > 3.3 && (await time()) < 4.75)
    await guide.getByText('等待揮拍片段').waitFor()
    assert.equal(await figure.count(), 0)
    await p.evaluate(() => window.scrollTo(0, 0))
    for (const w of [320, 768, 1366, 390]) await size(w, 'results')
    await click('加入訓練計畫')
    await button('已在訓練計畫').waitFor()
    assert.ok(await button('已在訓練計畫').isDisabled())
    await shot('at-plan', false)
    if (!process.argv.includes('--quick')) {
      await click('調整球種或選段')
      await put(media + 'mirror.mp4')
      await get('還原自拍鏡像').check()
      await click('開始影片比對')
      await done()
      assert.equal(await pair.getAttribute('aria-pressed'), 'false')
      assert.equal(await guide.count(), 0)
      assert.equal(await get('選擇揮拍').locator('option').count(), 3)
      assert.ok(await button('已在訓練計畫').isDisabled())
      await click('調整球種或選段')
      await put(media + 'wide.mp4')
      await click('開始影片比對')
      await p.locator('.fc progress').waitFor()
      await p.evaluate(() => window.dispatchEvent(new Event('pagehide')))
      await p.getByText(/已暫停播放並取消/).waitFor()
      assert.equal(await get('還原自拍鏡像').isChecked(), false)
      await get('影片時間').fill('29')
      await click('設為開始')
      assert.match(await p.locator('.fc-window').innerText(), /0:29.00.*0:42.00/)
      await click('開始影片比對')
      await done()
      assert.equal(await get('選擇揮拍').locator('option').count(), 3)
      await click('調整球種或選段')
      if (existsSync(black)) {
        await put(black)
        await click('開始影片比對')
        await done()
        assert.equal(await get('選擇揮拍').locator('option').count(), 1)
        assert.equal(await p.locator('.fb-prep').count(), 0)
        await shot('original')
        await click('調整球種或選段')
      }
      await put('.work/form/fixtures/idle.mp4')
      await click('開始影片比對')
      await done()
      assert.equal(await get('選擇揮拍').count(), 0)
      assert.equal(await pair.count(), 0)
      await shot('idle')
    }
    // Reuse the first swing for the guide controls only, not to validate stroke recognition.
    await click('調整球種或選段')
    await get('練習球種').selectOption('forehand')
    await put(three)
    await get('影片時間').fill('4.7')
    await click('設為結束')
    await click('開始影片比對')
    await p.locator('.fc progress').waitFor()
    assert.equal(await button('跨步式').count(), 0)
    await p.locator('.fc-results').waitFor({ timeout: 90000 })
    await pair.click()
    await click('轉折')
    const reference = guide.locator('.sg-player')
    assert.equal(await reference.getAttribute('data-stance'), 'open')
    assert.equal(await reference.getAttribute('data-pose'), '1')
    const before = await time()
    const summary = await p.locator('.lc-numbers').innerText()
    const source = await video.evaluate((v) => v.currentSrc)
    await p.setViewportSize({ width: 320, height: 844 })
    await click('跨步式')
    assert.equal(await button('跨步式').getAttribute('aria-pressed'), 'true')
    assert.equal(await reference.getAttribute('data-stance'), 'step')
    assert.equal(await reference.getAttribute('data-pose'), '1')
    assert.equal(await time(), before)
    assert.equal(await video.evaluate((v) => v.currentSrc), source)
    assert.equal(await p.locator('.lc-numbers').innerText(), summary)
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320)
    await p.setViewportSize({ width: 390, height: 844 })
    const revoked = await p.evaluate(() => window.releases)
    await click('回動作練習')
    assert.ok((await p.evaluate(() => window.releases)) > revoked)
    assert.equal(await p.locator('.sg-player').getAttribute('data-stance'), 'step')
    const referenceLabel = p.locator('.lc-reference').filter({ hasText: '正手下手發球第 3 拍' })
    await referenceLabel.waitFor()
    await click('發球')
    await referenceLabel.waitFor()
    await click('返回')
    await click('動作練習')
    await button('四拍跟練').waitFor()
    assert.equal(await p.locator('.lc-reference').count(), 0)
    await click('返回')
    await click('訓練計畫')
    await p
      .getByText(/正手下手發球・穩定練習/)
      .first()
      .waitFor()
    await shot('plan')
  }
  assert.equal(await p.evaluate(() => window.cameras), 0)
  assert.deepEqual(errors, [])
  console.log('PASS offline form clip checks')
} finally {
  await browser?.close()
  await server.close()
}
