// Run after the production build. Clips stay local and do not ship.
// Legacy camera checks require an explicitly selected pre-1.19 offline site.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'

const media = '.work/form/stance/'
const out = media + 'check/'
mkdirSync(out, { recursive: true })
const selectedDist = process.env.LEGACY_COACH_DIST || process.env.STANCE_DIST
const outDir = selectedDist || 'dist'
const server = await preview({
  build: { outDir },
  preview: { host: '127.0.0.1', port: 4546, strictPort: false },
})
const base = server.resolvedUrls.local[0]
const cues = {
  feetReady: '雙腳打開，跟肩膀差不多寬。',
  feetFrame: '退後一點，讓雙腳入鏡。',
  feetNarrow: '站得太開了，收一點。',
}
const errors = []
const report = { clips: [], live: [], errors }
let browser, page
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    args: ['--mute-audio', '--use-fake-device-for-media-stream', '--disable-background-networking'],
  })
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) errors.push(r.url())
  })
  await page.addInitScript(() => {
    window.cameras = []
    window.sounds = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const result = start.apply(this, args)
      window.sounds.push([this.buffer.duration, this.context.state])
      return result
    }
    // A video-only canvas stream keeps the real camera API unreachable.
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        async getUserMedia(options) {
          window.cameras.push(options)
          const movie = window.movie
          if (!movie || options.audio !== false) throw Error('Unexpected camera or audio request')
          const canvas = document.createElement('canvas')
          canvas.width = movie.videoWidth
          canvas.height = movie.videoHeight
          const ctx = canvas.getContext('2d')
          await movie.play()
          movie.pause()
          movie.currentTime = 1
          const stream = canvas.captureStream(24)
          const [track] = stream.getVideoTracks()
          window.track = track
          const timer = setInterval(() => {
            if (track.readyState === 'ended') return clearInterval(timer)
            ctx.drawImage(movie, 0, 0)
          }, 40)
          return stream
        },
      },
    })
  })
  await page.goto(base)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 })
  await page.context().setOffline(true)
  await page.reload()
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const field = (name) => page.getByLabel(name, { exact: true })
  const check = page.getByRole('checkbox', { name: /檢查預備站距/ })
  const absent = async () => assert.equal(await check.count(), 0)
  const shot = async (name) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await page.waitForTimeout(120)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width)
    await page.screenshot({ path: out + name + '.png', fullPage: true })
  }
  const layout = async (name) => {
    for (const width of [320, 1280, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await shot(name + '-' + width)
      const box = await check.boundingBox()
      const icon = await page.locator('.fr-stance svg').boundingBox()
      assert.ok(box && icon && box.x + box.width < icon.x)
      assert.ok(
        Math.abs(box.y + box.height / 2 - icon.y - icon.height / 2) < 5,
        'stance row must stay aligned',
      )
    }
  }
  const checkSound = async (name) => {
    const wav = readFileSync(outDir + '/coach/' + name + '.wav')
    const duration = wav.readUInt32LE(wav.indexOf('data') + 4) / 48000
    await page.waitForFunction(
      (seconds) => window.sounds.some(([d, state]) => Math.abs(d - seconds) < 0.001 && state === 'running'),
      duration,
      { timeout: 14000 },
    )
  }
  await page.getByRole('button', { name: /^(動作練習|即時陪練)$/ }).waitFor()
  const legacy = selectedDist && (await button('即時陪練').isVisible())
  await click(legacy ? '即時陪練' : '動作練習')
  for (const option of ['正手', '反手', '發球']) {
    await click(option)
    await absent()
  }
  if (legacy) {
    await click('個人回位')
    for (const option of ['持拍手', '屈膝', '站距']) {
      await click(option)
      await absent()
    }
    await click('球種標準')
  } else {
    await button('四拍跟練').waitFor()
    assert.equal(await page.getByRole('button', { name: /相機四拍|開啟相機|個人回位/ }).count(), 0)
  }
  await click('丁克球')
  assert.equal(await button('正手丁克').getAttribute('aria-pressed'), 'true')
  await check.waitFor()
  assert.equal(await check.isChecked(), false)
  await check.check()
  if (legacy) await page.locator('.fr-choice').filter({ hasText: '從肩膀到雙腳都要入鏡' }).waitFor()
  else await page.locator('.fr-stance').filter({ hasText: '雙腳比肩膀略寬' }).waitFor()
  await layout(legacy ? 'live-dink' : 'practice-dink')
  await click('單手反手丁克')
  assert.equal(await button('單手反手丁克').getAttribute('aria-pressed'), 'true')
  await check.check()
  await shot(legacy ? 'live-back-dink' : 'practice-back-dink')
  await click('用練習影片比對')
  const stroke = field('練習球種')
  assert.equal(await stroke.inputValue(), 'backDink')
  await check.waitFor()
  assert.equal(await check.isChecked(), true)
  for (const option of ['forehand', 'backhand', 'serve']) {
    await stroke.selectOption(option)
    await absent()
  }
  await stroke.selectOption('dink')
  await check.check()
  await layout('clip-dink')
  const clips =
    !process.argv.includes('--no-video') &&
    ['hold', 'upper'].every((name) => existsSync(media + name + '.mp4'))
  if (!clips) {
    console.log('SKIP local stance MP4s')
  } else if (!legacy || !process.argv.includes('--live-only')) {
    const video = page.locator('.fc-video video')
    const prep = page.locator('.fb-prep')
    const note = page.locator('.fc-visibility')
    const analyze = async (name, technique, cue, start) => {
      await stroke.selectOption(technique)
      await check.setChecked(!!cue)
      await field('練習影片').setInputFiles(media + name + '.mp4')
      await page.waitForFunction(
        () =>
          document.querySelector('.fc-video video')?.readyState >= 2 && !!document.querySelector('.fc-time'),
      )
      if (start) {
        await field('影片時間').fill(String(start))
        await page.waitForFunction(
          (t) => Math.abs(document.querySelector('.fc-video video').currentTime - t) < 0.01,
          start,
        )
        await click('設為開始')
      }
      assert.equal(await check.isChecked(), !!cue)
      await click('開始影片比對')
      await page.locator('.fc-results').waitFor({ timeout: 90000 })
      const info = {
        name,
        technique,
        cue,
        start,
        note: await note.innerText(),
        preparation: (await prep.allInnerTexts()).join(' '),
      }
      report.clips.push(info)
      console.log(info)
      assert.equal(await video.evaluate((v) => v.muted && v.paused), true)
      assert.equal(await page.evaluate(() => window.cameras.length), 0)
      if (cue) {
        assert.ok(info.preparation.includes(cues[cue]))
        if (cue === 'feetFrame') {
          assert.match(info.note, /近拍可關閉站距檢查/)
          assert.equal(await field('選擇揮拍').count(), 0)
        }
        await click('查看這一格')
        await page.waitForFunction(
          (t) => Math.abs(document.querySelector('.fc-video video').currentTime - t) < 0.8,
          start || 0,
        )
        const legLine = page.locator('.fc-video svg g:not([data-axis]) > line')
        if (cue === 'feetFrame') {
          assert.doesNotMatch(info.preparation, /當時站距/)
          assert.equal(await legLine.count(), 0)
        } else {
          await legLine.waitFor()
          const ratio = Number(info.preparation.match(/當時站距約為肩寬的 ([\d.]+) 倍/)?.[1])
          assert.ok(cue === 'feetReady' ? ratio < 0.9 : ratio > 1.65)
        }
        await page.evaluate(() => {
          window.sounds = []
        })
        await click('聽預備提示')
        await checkSound(cue)
        await click('停止語音')
      } else {
        assert.doesNotMatch(info.note + info.preparation, /站距|雙腳|站得太開/)
        assert.doesNotMatch(info.note, /找不到穩定的預備姿勢/)
        assert.equal(await page.locator('.fc-video svg g:not([data-axis]) > line').count(), 0)
        assert.equal(await page.locator('.fr-checks').filter({ hasText: '站距／肩寬' }).count(), 0)
      }
      await shot('result-' + name + '-' + (cue || 'off'))
      await click('調整球種或選段')
      await stroke.waitFor()
    }
    await analyze('upper', 'backDink', null)
    await analyze('upper', 'backDink', 'feetFrame')
    await analyze('hold', 'dink', null)
    await analyze('hold', 'dink', 'feetReady')
    await analyze('hold', 'backDink', 'feetNarrow', 7.5)
  }
  await click(legacy ? '回陪練' : '回動作練習')
  assert.equal(await check.isChecked(), true)
  assert.equal(await page.evaluate(() => window.cameras.length), 0)
  if (legacy && clips && !process.argv.includes('--clips-only')) {
    const active = page.locator('.lc-state.active')
    const legs = page.locator('.lc-feed svg g:not([data-axis]) > line')
    const setCamera = async (name, enabled) => {
      await check.setChecked(enabled)
      await field('語音提醒').selectOption('5')
      await page.evaluate(() => {
        const input = document.createElement('input')
        input.type = 'file'
        input.hidden = true
        input.id = 'cameraFixture'
        document.body.append(input)
      })
      await page.locator('#cameraFixture').setInputFiles(media + name + '.mp4')
      await page.evaluate(async () => {
        const input = document.querySelector('#cameraFixture')
        const movie = document.createElement('video')
        movie.muted = true
        movie.src = URL.createObjectURL(input.files[0])
        await new Promise((resolve, reject) => {
          movie.onloadeddata = resolve
          movie.onerror = reject
        })
        window.movie = movie
        window.sounds = []
        input.remove()
      })
      await click('開啟相機，開始陪練')
      await active.waitFor({ timeout: 27000 })
      await checkSound(enabled ? 'stanceStart' : 'startForm')
    }
    const capture = async (name, hasLegs) => {
      assert.equal(await legs.count(), hasLegs ? 1 : 0)
      const data = {
        name,
        state: await active.innerText(),
        prompt: await page.locator('.lc-instruction b').innerText(),
        said: await page.locator('.lc-said').innerText(),
      }
      report.live.push(data)
      console.log(data)
      await shot(name)
    }
    const prompted = async (cue) => {
      await page.locator('.lc-instruction b').filter({ hasText: cues[cue] }).waitFor({ timeout: 15000 })
      await page.locator('.lc-said').filter({ hasText: cues[cue] }).waitFor({ timeout: 15000 })
      await checkSound(cue)
      assert.equal(await active.innerText(), '檢查預備姿勢')
    }
    const endCamera = async () => {
      await click('結束陪練')
      await page.waitForFunction(() => window.track?.readyState === 'ended')
      await page.evaluate(() => {
        URL.revokeObjectURL(window.movie.src)
        window.movie = null
      })
      if (await button('調整練習設定').isVisible()) await click('調整練習設定')
      await check.waitFor()
    }
    // The test feeds recorded frames only. The app still runs its actual pose model.
    await click('單手反手丁克')
    await setCamera('upper', true)
    await prompted('feetFrame')
    await capture('live-cropped', false)
    await endCamera()
    await setCamera('upper', false)
    await active.filter({ hasText: '陪練中' }).waitFor({ timeout: 18000 })
    assert.doesNotMatch(await page.locator('.lc-instruction').innerText(), /站距|讓雙腳入鏡/)
    await capture('live-cropped-off', false)
    await endCamera()
    await click('正手丁克')
    await setCamera('hold', true)
    await prompted('feetReady')
    await capture('live-narrow', true)
    await page.evaluate(() => {
      window.movie.currentTime = 4
    })
    await active.filter({ hasText: '陪練中' }).waitFor({ timeout: 18000 })
    await capture('live-ready', true)
    await endCamera()
    const requests = await page.evaluate(() => window.cameras)
    assert.equal(requests.length, 3)
    assert.ok(requests.every((r) => r.audio === false))
  }
  assert.deepEqual(errors, [])
  console.log('PASS offline dink stance checks')
} catch (e) {
  errors.push(e.message)
  await page?.screenshot({ path: out + 'failure.png', fullPage: true }).catch(() => {})
  throw e
} finally {
  writeFileSync(out + 'summary.json', JSON.stringify(report, null, 2) + '\n')
  await browser?.close()
  await server.close()
}
