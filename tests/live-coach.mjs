// Run after building dist. To replay the historical webcam checks, select a
// pre-1.19 offline build with LEGACY_COACH_DIST. No real devices are used.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'

async function checkFourBeat(p, click, legacy) {
  const track = p.locator('audio.rhythm-track')
  const modes = p.getByRole('group', { name: '四拍口令' })
  const select = async (name) => {
    const button = modes.getByRole('button', { name, exact: true })
    await button.click()
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
  }
  const begin = async () => {
    await click('四拍跟練')
    await p.getByRole('button', { name: '停止四拍跟練', pressed: true }).waitFor()
    await p.waitForFunction(() => {
      const audio = document.querySelector('audio.rhythm-track')
      if (!audio || audio.paused || audio.currentTime <= 0 || audio.duration !== 30) return false
      window.rhythmAudio = audio
      return true
    })
  }
  const stopped = async () => {
    await p.getByRole('button', { name: '四拍跟練', exact: true, pressed: false }).waitFor()
    assert.ok(await p.evaluate(() => window.rhythmAudio.paused))
  }
  // Check all 30 seconds of the playing WAV against the local 24 kHz mono cues.
  const checkTrack = async (keys) => {
    const expected = Buffer.alloc(30 * 48000)
    keys.forEach((key, i) => {
      const pcm = readFileSync('src/beatAudio/' + key + '.wav').subarray(44)
      for (const second of [0, 6, 12, 18, 24]) pcm.copy(expected, Math.round((second + i + 1.8) * 48000))
    })
    const { audible, digest } = await track.evaluate(async (audio) => {
      const wav = await (await fetch(audio.currentSrc)).arrayBuffer()
      return {
        audible: !audio.muted && audio.volume > 0,
        digest: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', wav.slice(44)))),
      }
    })
    if (keys.length) assert.ok(audible)
    assert.deepEqual(Buffer.from(digest), createHash('sha256').update(expected).digest())
  }
  const beat = (step) =>
    p.waitForFunction((step) => {
      const t = window.rhythmAudio.currentTime
      return (
        t >= 0.8 + step &&
        t < 1.8 + step &&
        document.querySelector('.rhythm-player')?.dataset.step === String(step) &&
        document.querySelector('.sg-player')?.dataset.pose === String(step % 4)
      )
    }, step)
  await select('中文')
  await click('播放示範')
  await begin()
  assert.equal(await p.getByRole('button', { name: '停止示範', exact: true }).count(), 0)
  await checkTrack(['draw', 'hit', 'send', 'reset'])
  for (const step of [1, 2, 3, 4]) await beat(step)
  await track.evaluate((audio) => {
    audio.currentTime = 29.2
  })
  await stopped()
  assert.equal(await p.locator('.sg-player').getAttribute('data-pose'), '0')
  await select('數字')
  await begin()
  await checkTrack(['one', 'two', 'three', 'four'])
  await click('擊球')
  await stopped()
  assert.equal(await p.locator('.sg-player').getAttribute('data-pose'), '2')
  await begin()
  await click('耳機試音')
  await p.waitForFunction(() => window.audioPlays.length === 1)
  await stopped()
  await begin()
  await p.getByRole('button', { name: '耳機試音', exact: true }).waitFor()
  const voice = p.getByLabel('語音提醒', { exact: true })
  if (legacy) {
    await voice.selectOption('0')
    await stopped()
    await p.locator('.lc-rhythm-note').waitFor()
  } else {
    await click('停止四拍跟練')
    await stopped()
  }
  await select('關閉')
  assert.equal(await p.locator('.lc-rhythm-note').count(), 0)
  await begin()
  await checkTrack([])
  await track.evaluate((audio) => {
    audio.currentTime = 3.95
  })
  await beat(3)
  await select('中文')
  await stopped()
  if (legacy) await voice.selectOption('5')
  await begin()
  await click('跨步式')
  await stopped()
  await click('開放式')
  await click('發球')
  await begin()
  await checkTrack(['low', 'hit', 'send', 'reset'])
  await click('丁克球')
  await stopped()
  await begin()
  await checkTrack(['draw', 'hit', 'soft', 'reset'])
  await click('正手')
  await stopped()
  assert.equal(await p.evaluate(() => window.requests.length), 0)
  if (!legacy) return
  await begin()
  await click('開啟相機，開始陪練')
  await p.getByText(/相機權限未開啟/).waitFor()
  await stopped()
  assert.equal(await p.evaluate(() => window.overlap), false)
  const goal = p.getByLabel('每組目標', { exact: true })
  assert.equal(await goal.inputValue(), '60')
  await begin()
  await click('相機四拍')
  await p.getByText(/相機權限未開啟/).waitFor()
  await stopped()
  assert.equal(await p.evaluate(() => window.overlap), false)
  assert.equal(await goal.inputValue(), 'rhythm')
  const paced = p.locator('.lc-paced')
  await select('數字')
  assert.match(await paced.innerText(), /數字口令/)
  await select('關閉')
  assert.match(await paced.innerText(), /保留報數/)
  await voice.selectOption('0')
  assert.match(await paced.innerText(), /全程靜音/)
  await select('中文')
  assert.match(await paced.innerText(), /全程靜音/)
  await voice.selectOption('5')
  await goal.selectOption('guided')
  assert.match(await paced.innerText(), /試聽五拍口令/)
  await goal.selectOption('five')
  assert.equal(await paced.count(), 0)
  await goal.selectOption('rhythm')
  assert.match(await paced.innerText(), /中文口令/)
  await click('個人回位')
  assert.equal(await p.locator('.lc-camera-start').count(), 0)
  await click('球種標準')
  assert.equal(await goal.inputValue(), '60')
  await p.evaluate(() => {
    window.audioPlays = []
    window.playEvents = []
  })
}

async function checkCameraBeats(p, click, start, ended, shot) {
  const goal = p.getByLabel('每組目標', { exact: true })
  const voice = p.getByLabel('語音提醒', { exact: true })
  const phase = (name) => p.locator('.lc-camera-beats[data-phase="' + name + '"]')
  const step = (n) => p.locator('.lc-camera-beats[data-step="' + n + '"]')
  const finish = async () => {
    await click('結束陪練')
    await ended()
    await click('調整練習設定')
    await p.evaluate(() => {
      window.audioPlays = []
      window.playEvents = []
      window.cover = false
    })
  }
  await p.evaluate(() => {
    window.delay = 0.49
  })
  await click('數字')
  await click('相機四拍')
  await phase('count').waitFor({ timeout: 18000 })
  await step(1).waitFor()
  await p.evaluate(() => window.film.play())
  await step(2).waitFor()
  assert.equal(await step(2).locator('[aria-current=step]').textContent(), '2擊球')
  await step(3).waitFor()
  await p.evaluate(() => window.film.pause())
  await step(4).waitFor()
  await shot('camera-four')
  await phase('return').waitFor()
  assert.equal(await p.locator('.fr-checks, .lc-numbers, .lc-count [data-completed=true]').count(), 0)
  const durations = await p.evaluate(() => window.audioPlays.map(([t]) => t))
  for (const [i, name] of ['one', 'two', 'three', 'four'].entries()) {
    const seconds = (readFileSync('src/beatAudio/' + name + '.wav').length - 44) / 48000
    assert.ok(Math.abs(durations[2 + i] - seconds) < 0.002)
  }
  await p.evaluate(() => {
    window.film.currentTime = 0.49
  })
  await phase('feedback').waitFor()
  assert.equal(await p.locator('.lc-count [data-completed=true]').count(), 1)
  await p.locator('.fr-checks').waitFor()
  await p.evaluate(() => {
    window.cover = true
  })
  await phase('position').waitFor()
  assert.equal(await p.locator('.fr-checks, .lc-said, .beat-line [aria-current]').count(), 0)
  await finish()
  assert.equal(await goal.inputValue(), 'rhythm')
  await p.getByRole('group', { name: '四拍口令' }).getByRole('button', { name: '關閉' }).click()
  await start()
  await phase('retry').waitFor({ timeout: 24000 })
  assert.equal(await p.locator('.lc-count [data-completed=true]').count(), 0)
  await p.waitForFunction(() => window.audioPlays.length >= 3)
  assert.equal(await p.evaluate(() => window.audioPlays.length), 3, 'opening, count and retry only')
  await finish()
  await click('中文')
  await voice.selectOption('0')
  await start()
  await step(2).waitFor({ timeout: 18000 })
  assert.equal(await p.evaluate(() => window.audioPlays.length), 0)
  await finish()
  await goal.selectOption('60')
  await voice.selectOption('5')
  await p.evaluate(() => {
    window.delay = 1.13
  })
}

const selectedDist = process.env.LEGACY_COACH_DIST || process.env.LIVE_DIST
const server = await preview({
  build: { outDir: selectedDist || 'dist' },
  preview: { host: '127.0.0.1', port: 4528, strictPort: false },
})
const out = '.work/live/check/'
mkdirSync(out, { recursive: true })
let browser
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    args: ['--mute-audio'],
  })
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  p.setDefaultTimeout(8500)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(server.resolvedUrls.local[0])) errors.push(r.url())
  })
  await p.addInitScript(() => {
    window.requests = []
    window.audioPlays = []
    window.playEvents = []
    window.mode = 'deny'
    const old = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const pos = window.playEvents.length
      window.playEvents.push(['start', pos, this.buffer.duration])
      this.addEventListener('ended', () => window.playEvents.push(['end', pos, this.buffer.duration]), {
        once: true,
      })
      window.audioPlays.push([
        this.buffer.duration,
        this.context.state,
        document.querySelector('.lc-said')?.textContent,
      ])
      return old.apply(this, args)
    }
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async (opts) => {
          window.overlap = !!window.rhythmAudio && !window.rhythmAudio.paused
          window.requests.push(opts)
          if (window.mode === 'deny') throw new DOMException('test', 'NotAllowedError')
          if (window.mode === 'wait') await new Promise((resolve) => (window.finish = resolve))
          const canvas = document.createElement('canvas'),
            c = canvas.getContext('2d')
          const movie = window.film
          canvas.width = movie?.videoWidth ?? 640
          canvas.height = movie?.videoHeight ?? 480
          if (movie) {
            movie.currentTime = 0
            await movie.play()
            if (window.delay) {
              movie.pause()
              movie.currentTime = window.delay
            }
          }
          const stream = canvas.captureStream(24)
          window.track = stream.getVideoTracks()[0]
          const timer = setInterval(() => {
            if (window.track !== stream.getVideoTracks()[0] || window.track.readyState === 'ended') {
              clearInterval(timer)
              movie?.pause()
              return
            }
            if (window.cover) c.fillRect(0, 0, canvas.width, canvas.height)
            else if (movie) c.drawImage(movie, 0, 0)
            else c.fillRect(0, 0, 10, 10)
          }, 40)
          return stream
        },
      },
    })
  })
  await p.goto(server.resolvedUrls.local[0])
  await p.waitForFunction(() => !!navigator.serviceWorker.controller)
  await p.context().setOffline(true)
  await p.reload()
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const click = (name) => btn(name).click()
  const shot = (name) => p.screenshot({ path: out + name + '.png', fullPage: true })
  const start = () => click('開啟相機，開始陪練')
  const ended = () => p.waitForFunction(() => window.track?.readyState === 'ended')
  await p.getByRole('button', { name: /^(動作練習|即時陪練)$/ }).waitFor()
  const legacy = selectedDist && (await btn('即時陪練').isVisible())
  if (!legacy) assert.equal(await btn('即時陪練').count(), 0)
  await click(legacy ? '即時陪練' : '動作練習')
  if (legacy) assert.equal(await btn('球種標準').getAttribute('aria-pressed'), 'true')
  else {
    await btn('四拍跟練').waitFor()
    assert.equal(await p.getByRole('button', { name: /相機四拍|開啟相機|個人回位/ }).count(), 0)
    assert.equal(await p.locator('.lc video, .lc input[capture]').count(), 0)
  }
  const player = p.locator('.sg-player')
  for (const width of [1366, 768, 320, 390]) {
    await p.setViewportSize({ width, height: 844 })
    for (const mode of ['丁克球', '單手反手丁克', '正手丁克', '發球', '反手', '正手']) {
      await click(mode)
      assert.equal(await btn('跨步式').count(), mode === '正手' ? 1 : 0)
      assert.equal(await player.getAttribute('data-stance'), mode === '正手' ? 'open' : null)
      const steps = p.locator('.sg-step')
      assert.equal(await steps.count(), 4)
      for (const index of [1, 2, 3, 0]) {
        await steps.nth(index).click()
        assert.equal(await steps.nth(index).getAttribute('aria-pressed'), 'true')
        assert.equal(await player.getAttribute('data-pose'), String(index))
        assert.equal(await player.getAttribute('data-stage'), String(index))
        if (mode === '正手' && index === 2) {
          await click('跨步式')
          assert.equal(await btn('跨步式').getAttribute('aria-pressed'), 'true')
          assert.equal(await player.getAttribute('data-stance'), 'step')
          assert.equal(await player.getAttribute('data-pose'), '2')
          assert.match(await p.locator('.lc-instruction b').innerText(), /左腳/)
          assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
          await click('開放式')
          assert.equal(await player.getAttribute('data-stance'), 'open')
          assert.equal(await player.getAttribute('data-pose'), '2')
        }
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
      }
    }
    await p.waitForTimeout(230)
    await shot('standard' + width)
  }
  await click('播放示範')
  await btn('停止示範').waitFor()
  await btn('播放示範').waitFor()
  assert.equal(await btn('送拍').getAttribute('aria-pressed'), 'true')
  await click('拉拍')
  await click('播放示範')
  await btn('停止示範').waitFor()
  await click('跨步式')
  // Wait for the effect, then verify that the cancelled timer cannot advance a pose.
  await btn('播放示範').waitFor({ timeout: 1000 })
  assert.equal(await btn('停止示範').count(), 0)
  await p.waitForTimeout(1350)
  assert.equal(await player.getAttribute('data-pose'), '1')
  await p.getByLabel('持拍手', { exact: true }).selectOption('left')
  await p.getByText('左手腕', { exact: true }).waitFor()
  assert.equal(await player.getAttribute('data-stance'), 'step')
  assert.equal(await player.getAttribute('data-pose'), '0')
  await click('擊球')
  assert.match(await p.locator('.lc-instruction b').innerText(), /右腳/)
  if (legacy) {
    await click('個人回位')
    assert.equal(await btn('跨步式').count(), 0)
    assert.equal(await btn('四拍跟練').count(), 0)
    await click('球種標準')
  }
  await click('反手')
  assert.equal(await player.getAttribute('data-stance'), null)
  await click('正手')
  assert.equal(await player.getAttribute('data-stance'), 'step')
  await click('開放式')
  await p.getByLabel('持拍手', { exact: true }).selectOption('right')
  await p.locator('.fr-samples summary').click()
  await p.locator('.fr-samples button').first().click()
  await p.waitForFunction(() => window.audioPlays.length === 1)
  await p.locator('.fr-samples button').first().click()
  assert.equal(await p.locator('.fr-samples button[aria-pressed=true]').count(), 0)
  await p.locator('.fr-samples summary').click()
  await p.evaluate(() => {
    window.audioPlays = []
  })
  await p.locator('.fr-info:not(.fr-samples) summary').click()
  await p.locator('.fr-info:not(.fr-samples)[open]').waitFor()
  assert.equal(await p.evaluate(() => window.requests.length), 0)
  await checkFourBeat(p, click, legacy)
  const serve = '.work/form/fixtures/black.mp4'
  if (legacy && existsSync(serve) && !process.argv.includes('--no-video')) {
    await click('發球')
    await p.evaluate(() => {
      const f = document.createElement('input')
      f.id = 'serve'
      f.type = 'file'
      f.hidden = true
      document.body.append(f)
    })
    await p.locator('#serve').setInputFiles(serve)
    await p.evaluate(async () => {
      const f = document.getElementById('serve')
      const v = document.createElement('video')
      v.muted = true
      v.playsInline = true
      v.src = URL.createObjectURL(f.files[0])
      await new Promise((resolve, reject) => {
        v.onloadeddata = resolve
        v.onerror = reject
      })
      window.film = v
      window.mode = 'ok'
      window.delay = 1.13
      f.remove()
    })
    await checkCameraBeats(p, click, start, ended, shot)
    await start()
    assert.equal(await p.locator('.lc-camera-beats').count(), 0)
    await p.locator('.lc-said').filter({ hasText: '預備時，手抬到腰和胸之間' }).waitFor({ timeout: 18000 })
    await p.waitForFunction(() => window.audioPlays.length >= 2)
    assert.equal(await p.locator('.lc-state').innerText(), '檢查預備姿勢')
    await shot('serve-low')
    assert.equal(await btn('鏡像預覽').getAttribute('aria-pressed'), 'false')
    await click('鏡像預覽')
    await p.locator('.lc-feed.reverse').waitFor()
    await click('鏡像預覽')
    await p.evaluate(() => {
      window.film.currentTime = 0.49
    })
    await p.getByText('陪練中', { exact: true }).waitFor({ timeout: 16000 })
    await shot('serve-ready')
    await p.waitForTimeout(1550)
    await p.evaluate(() => window.film.play())
    await p.locator('.fr-checks').waitFor({ timeout: 13000 })
    await p.waitForFunction(() => window.audioPlays.length >= 4)
    await shot('serve-check')
    const plays = await p.evaluate(() => window.audioPlays)
    console.log(
      'Serve',
      plays.map((a) => a[0]),
      await p.locator('.fr-checks').innerText(),
    )
    assert.ok(plays.length >= 4)
    await click('結束陪練')
    await ended()
    await p.locator('.lc-done').waitFor()
    await shot('serve-summary')
    const fiveMovie = '.work/form/clips/live-five.mp4'
    if (existsSync(fiveMovie) && !process.argv.includes('--form-only')) {
      await click('選這拍做對照')
      await click('調整練習設定')
      await p.locator('.lc-reference').waitFor()
      await p.getByLabel('每組目標', { exact: true }).selectOption('five')
      await p.locator('.lc-goal').waitFor()
      await p.evaluate(() => {
        const input = document.createElement('input')
        input.type = 'file'
        input.id = 'fiveMovie'
        input.hidden = true
        document.body.append(input)
      })
      await p.locator('#fiveMovie').setInputFiles(fiveMovie)
      await p.evaluate(async () => {
        const input = document.querySelector('#fiveMovie')
        const v = window.film
        URL.revokeObjectURL(v.src)
        v.src = URL.createObjectURL(input.files[0])
        await new Promise((resolve, reject) => {
          v.onloadeddata = resolve
          v.onerror = reject
        })
        input.remove()
        window.delay = 0
        window.audioPlays = []
        window.playEvents = []
      })
      await start()
      await p.locator('.lc-said').filter({ hasText: '這組練五拍' }).waitFor({ timeout: 19000 })
      await p.locator('.lc-done').waitFor({ timeout: 36500 })
      await ended()
      await p.locator('.wp-difference').waitFor()
      await p.getByText('五拍完成，休息一下。', { exact: true }).waitFor()
      assert.equal(await p.getByLabel('選擇揮拍', { exact: true }).locator('option').count(), 5)
      const finishAudio = readFileSync('public/coach/fiveDone.wav')
      const finishTime = finishAudio.readUInt32LE(finishAudio.indexOf('data') + 4) / 48000
      await p.waitForFunction(
        (duration) =>
          window.playEvents.at(-1)?.[0] === 'end' && Math.abs(window.playEvents.at(-1)[2] - duration) < 0.01,
        finishTime,
      )
      const events = await p.evaluate(() => window.playEvents)
      assert.ok(events.length >= 8)
      assert.ok(events.every(([e], i) => e === (i % 2 ? 'end' : 'start')))
      console.log(
        'Five reps, automatic stop and voice sequence',
        events.filter((a) => a[0] === 'start').map((a) => a[2].toFixed(2)),
      )
      await shot('serve-five')
      await click('清除對照')
      assert.equal(await p.locator('.wp-reference').count(), 0)
    }
    await p.evaluate(() => {
      window.mode = 'deny'
      window.delay = 0
      URL.revokeObjectURL(window.film.src)
      window.film = null
      window.audioPlays = []
    })
    await click('調整練習設定')
  }
  if (!legacy) {
    assert.deepEqual(await p.evaluate(() => window.requests), [])
    assert.deepEqual(errors, [])
    console.log(
      'PASS offline stroke guides, Chinese and numeric beats, silent mode, playback stops and no camera requests',
    )
  } else if (process.argv.includes('--form-only')) {
    assert.deepEqual(errors, [])
    console.log('PASS form mode')
  } else {
    await click('個人回位')
    for (const width of [1366, 768, 320, 390]) {
      await p.setViewportSize({ width, height: 844 })
      for (const d of ['站距', '屈膝', '持拍手']) {
        await click(d)
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
      }
      await shot('setup' + width)
    }
    const beforeTest = await p.evaluate(() => window.requests.length)
    await click('耳機試音')
    await p.waitForFunction(() => window.audioPlays.length)
    assert.equal(await p.evaluate(() => window.requests.length), beforeTest)
    await btn('耳機試音').waitFor()
    await start()
    await p.getByText(/相機權限未開啟/).waitFor()
    await p.evaluate(() => {
      window.mode = 'wait'
    })
    await start()
    await p.waitForFunction(() => !!window.finish)
    await click('結束陪練')
    await p.evaluate(() => window.finish())
    await ended()
    await p.evaluate(() => {
      window.mode = 'ok'
    })
    await start()
    await p.locator('.lc-state.active').waitFor({ timeout: 20000 })
    await p.getByText('請回到鏡頭前。', { exact: true }).first().waitFor()
    await click('語音提示')
    assert.equal(await btn('語音提示').getAttribute('aria-pressed'), 'false')
    await click('語音提示')
    await p.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await ended()
    const inputs = [
      ['wrist', '持拍手', '拿拍的手抬高一點。'],
      ['side', '屈膝', '稍微站高一點。'],
      ['stance', '站距', '雙腳打開一點。'],
    ]
    for (const [file, mode, line] of inputs) {
      const movie = '.work/live/fixtures/' + file + '.mp4'
      if (!existsSync(movie) || process.argv.includes('--no-video')) {
        console.log('skip', file)
        continue
      }
      await click(mode)
      await p.evaluate(() => {
        const input = document.createElement('input')
        input.id = 'film'
        input.type = 'file'
        input.hidden = true
        document.body.append(input)
      })
      await p.locator('#film').setInputFiles(movie)
      await p.evaluate(async () => {
        const input = document.getElementById('film')
        const v = document.createElement('video')
        v.muted = true
        v.playsInline = true
        v.src = URL.createObjectURL(input.files[0])
        await new Promise((resolve, reject) => {
          v.onloadeddata = resolve
          v.onerror = reject
        })
        window.film = v
        input.remove()
        window.audioPlays = []
      })
      await start()
      await p.getByText('陪練中', { exact: true }).waitFor({ timeout: 15000 })
      await shot(file + '-go')
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390)
      await p.locator('.lc-said').filter({ hasText: line }).waitFor({ timeout: 15000 })
      await p.waitForFunction(() => window.audioPlays.length >= 3)
      await shot(file + '-cue')
      const plays = await p.evaluate(() => window.audioPlays)
      assert.ok(plays.every((a) => a[0] > 0 && a[1] === 'running'))
      console.log(
        file,
        plays.map((a) => a[0].toFixed(2)),
        await p.locator('.lc-said').innerText(),
      )
      await click('結束陪練')
      await ended()
      await p.evaluate(() => {
        URL.revokeObjectURL(window.film.src)
        window.film = null
      })
    }
    await click('返回')
    await click('訓練計畫')
    await click('即時陪練')
    await p.getByLabel('語音提醒', { exact: true }).selectOption('0')
    await p.getByLabel('相機', { exact: true }).selectOption('environment')
    const count = await p.evaluate(() => window.audioPlays.length)
    await start()
    await p.locator('.lc-state.active').waitFor({ timeout: 18000 })
    await click('拍攝指南')
    await ended()
    assert.equal(await p.evaluate(() => window.audioPlays.length), count)
    assert.equal(await p.evaluate(() => window.requests.at(-1).video.facingMode.ideal), 'environment')
    assert.ok(await p.evaluate(() => window.requests.every((r) => r.audio === false)))
    assert.deepEqual(errors, [])
    console.log(
      'PASS offline, 320-1366px, audio, no microphone, denied and late grants, background and modal stop, training entry',
    )
  }
} finally {
  await browser?.close()
  await server.close()
}
