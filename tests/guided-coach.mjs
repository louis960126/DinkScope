// Build the offline site first. Only explicitly selected pre-1.19 sites use
// the old camera guide checks. Those tests replay a local video-only stream.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { preview } from 'vite'
import { chromium } from 'playwright'

const serve = '.work/form/fixtures/black.mp4'
const rhythm = process.argv.includes('--rhythm')
const out = rhythm ? '.work/form/guided/rhythm/' : '.work/form/guided/check/'
const beatNames = Object.fromEntries(
  ['low', 'hit', 'send', 'reset', 'one', 'two', 'three', 'four'].map((key) => [
    createHash('sha256')
      .update(readFileSync('src/beatAudio/' + key + '.wav'))
      .digest('hex'),
    key,
  ]),
)
mkdirSync(out, { recursive: true })
const selectedDist = process.env.LEGACY_COACH_DIST || process.env.GUIDED_DIST
const server = await preview({
  build: { outDir: selectedDist || 'dist' },
  preview: { host: '127.0.0.1', port: 4551, strictPort: false },
})
const base = server.resolvedUrls.local[0]
const counts = ['oneServe', 'countTwo', 'countThree', 'countFour', 'countFive']
const words = ['第一拍', '第二拍', '第三拍', '第四拍', '第五拍']
const errors = []
let browser, page
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    args: ['--mute-audio', '--disable-background-networking', '--use-fake-device-for-media-stream'],
  })
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) errors.push(r.url())
  })
  await page.addInitScript((beats) => {
    const trace = (window.trace = []),
      names = new WeakMap(),
      active = new Set()
    window.run = 'setup'
    window.requests = []
    window.swings = 0
    window.readSet = () => {
      const text = (selector) => document.querySelector(selector)?.textContent
      return {
        phase: text('.lc-state'),
        finished: !!document.querySelector('.lc-done'),
        message: text('.lc-said') || text('.lc-paced p') || text('.lc-instruction b'),
        attempts: document.querySelector('.lc-camera-beats')
          ? document.querySelectorAll('.lc-count [data-completed="true"]').length
          : parseInt(text('.lc-numbers div:nth-child(2) strong') || '0', 10),
        current: text('.lc-count [data-current="true"]'),
        completed: document.querySelectorAll('.lc-count [data-completed="true"]').length,
      }
    }
    window.logEvent = (type, details = {}) =>
      trace.push({
        ms: Math.round(performance.now()),
        run: window.run,
        type,
        swings: window.swings,
        sourceTime: window.movie?.currentTime,
        ...window.readSet(),
        ...details,
      })
    let last = ''
    new MutationObserver(() => {
      const current = JSON.stringify(window.readSet())
      if (current !== last) {
        last = current
        window.logEvent('screen')
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })

    // Identify the WAV by its response URL, not by the UI text or approximate duration.
    const bytes = Response.prototype.arrayBuffer
    Response.prototype.arrayBuffer = function (...args) {
      const result = bytes.apply(this, args)
      const name = this.url.match(/\/coach\/(\w+)\.wav(?:\?.*)?$/)?.[1]
      if (name)
        result.then(
          (b) => names.set(b, name),
          () => {},
        )
      return result
    }
    // Short beats are inlined. Identify each by the actual bytes passed to Web Audio.
    const identify = async (data) => {
      const bytes = await crypto.subtle.digest('SHA-256', data)
      return beats[Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')]
    }
    const decode = BaseAudioContext.prototype.decodeAudioData
    BaseAudioContext.prototype.decodeAudioData = function (data, ...args) {
      const name = names.get(data) ?? identify(data)
      const result = decode.call(this, data, ...args)
      return Promise.all([result, name]).then(([b, key]) => {
        names.set(b, key)
        return b
      })
    }
    const proto = AudioBufferSourceNode.prototype
    const start = proto.start,
      stop = proto.stop
    let id = 0
    // Register before the app's onended callback can synchronously queue the next clip.
    const playing = new WeakMap()
    const create = BaseAudioContext.prototype.createBufferSource
    BaseAudioContext.prototype.createBufferSource = function (...args) {
      const source = create.apply(this, args)
      source.addEventListener(
        'ended',
        () => {
          if (active.delete(source)) window.logEvent('end', playing.get(source))
        },
        { once: true },
      )
      return source
    }
    proto.start = function (...args) {
      const info = {
        id: ++id,
        key: names.get(this.buffer),
        context: this.context.state,
        duration: this.buffer.duration,
      }
      const result = start.apply(this, args)
      window.logEvent('start', { ...info, overlap: active.size })
      active.add(this)
      playing.set(this, info)
      return result
    }
    proto.stop = function (...args) {
      const result = stop.apply(this, args)
      if (active.delete(this)) window.logEvent('cancel', { key: names.get(this.buffer) })
      return result
    }

    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        async getUserMedia(options) {
          window.requests.push(options)
          const movie = window.movie
          if (!movie || options.audio !== false || !options.video)
            throw Error('Expected the video-only replay fixture')
          const canvas = document.createElement('canvas')
          canvas.width = movie.videoWidth
          canvas.height = movie.videoHeight
          const context = canvas.getContext('2d')
          const stream = canvas.captureStream(30)
          const [track] = stream.getVideoTracks()
          window.track = track
          const timer = setInterval(() => {
            if (track.readyState === 'ended') {
              clearInterval(timer)
              movie.pause()
              return
            }
            context.drawImage(movie, 0, 0)
          }, 33)
          return stream
        },
      },
    })
  }, beatNames)
  await page.goto(base)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 })
  await page.context().setOffline(true)
  await page.reload()
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const field = (name) => page.getByLabel(name, { exact: true })
  const phase = (name) =>
    page.evaluate((name) => {
      window.run = name
      window.swings = 0
      window.logEvent('phase')
    }, name)
  const events = () => page.evaluate(() => window.trace.filter((e) => e.run === window.run))
  const keys = async () => (await events()).filter((e) => e.type === 'start').map((e) => e.key)
  const sound = async (key, type = 'start') =>
    page.waitForFunction(
      ({ key, type }) => window.trace.some((e) => e.run === window.run && e.type === type && e.key === key),
      { key, type },
      { timeout: 17000 },
    )
  const shot = async (name) => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width)
    await page.screenshot({ path: out + name + '.png', fullPage: true })
  }
  const verifyAudio = async () => {
    const rows = await events()
    const starts = rows.filter((e) => e.type === 'start')
    assert.ok(starts.length > 0)
    for (const e of starts) {
      assert.ok(e.key && e.context === 'running' && e.overlap === 0 && e.duration > 0, JSON.stringify(e))
      assert.ok(
        rows.some((end) => end.type === 'end' && end.id === e.id),
        'Audio did not finish ' + e.key,
      )
    }
    assert.ok(!rows.some((e) => e.type === 'cancel'), 'Unexpected interrupted cue')
    console.log(rows[0].run, starts.map((e) => e.key).join(' → '))
  }
  await page.getByRole('button', { name: /^(動作練習|即時陪練)$/ }).waitFor()
  const legacy = selectedDist && (await button('即時陪練').isVisible())
  if (!legacy) {
    assert.equal(await button('即時陪練').count(), 0)
    await click('訓練計畫')
    assert.equal(await button('即時陪練').count(), 0)
  }
  await click(legacy ? '即時陪練' : '動作練習')
  await click('發球')
  if (legacy && !rhythm) {
    await field('每組目標').selectOption('guided')
    assert.equal(await field('每組目標').locator('option:checked').innerText(), '逐拍帶練 · 5 拍')
    await field('語音提醒').selectOption('5')
    const listen = '試聽五拍口令'
    for (const width of [320, 1280, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await shot('setup-' + width)
    }
    await phase('short-preview')
    await click(listen)
    await sound('oneServe')
    await page.locator('.lc-paced p').filter({ hasText: words[0] }).waitFor()
    await shot('preview-first')
    await click('停止試聽')
    await button(listen).waitFor()
    await page.waitForTimeout(2400)
    assert.deepEqual(await keys(), ['guidedStart', 'oneServe'])
    assert.ok((await events()).some((e) => e.type === 'cancel' && e.key === 'oneServe'))
    await phase('preview')
    await click(listen)
    await sound('fiveDone', 'end')
    await button(listen).waitFor()
    assert.deepEqual(await keys(), ['guidedStart', ...counts, 'fiveDone'])
    await verifyAudio()
    assert.equal(await page.evaluate(() => window.requests.length), 0)
    assert.equal(await page.locator('.lc-done').count(), 0)
  }
  if (!legacy) {
    assert.equal(await field('每組目標').count(), 0)
    assert.equal(await field('相機').count(), 0)
    assert.equal(await page.getByRole('button', { name: /相機四拍|開啟相機|個人回位/ }).count(), 0)
    await shot('practice-serve')
    const stopOn = async (name, interrupt) => {
      await phase(name)
      await click('四拍跟練')
      const track = await page.locator('audio.rhythm-track').elementHandle()
      await page.waitForFunction((audio) => !audio.paused && audio.currentTime > 0, track)
      await interrupt()
      await page.waitForFunction((audio) => audio.paused, track)
      await track.dispose()
    }
    await stopOn('escape', () => page.keyboard.press('Escape'))
    await stopOn('background', () => page.evaluate(() => window.dispatchEvent(new Event('pagehide'))))
    await stopOn('modal', () => button('拍攝指南').first().click())
    await page.getByRole('dialog').getByRole('button', { name: '關閉', exact: true }).click()
    await stopOn('video', () => click('用練習影片比對'))
    assert.equal(await field('練習球種').inputValue(), 'serve')
    await click('回動作練習')
    await stopOn('exit', () => click('返回'))
    await button('動作練習').waitFor()
    assert.deepEqual(await page.evaluate(() => window.requests), [])
  } else if (!existsSync(serve) || process.argv.includes('--no-video')) {
    console.log('SKIP local guided camera fixture')
  } else {
    await page.evaluate(() => {
      const input = document.createElement('input')
      input.id = 'guidedMovie'
      input.type = 'file'
      input.hidden = true
      document.body.append(input)
    })
    await page.locator('#guidedMovie').setInputFiles(serve)
    await page.evaluate(async () => {
      const input = document.querySelector('#guidedMovie')
      const movie = (window.movie = document.createElement('video'))
      movie.muted = true
      movie.playsInline = true
      movie.src = URL.createObjectURL(input.files[0])
      input.remove()
      await movie.play()
      movie.pause()
    })
    const ready = () =>
      page.evaluate(async () => {
        const v = window.movie
        v.pause()
        if (Math.abs(v.currentTime - 0.49) > 0.005) {
          await new Promise((ok, fail) => {
            v.onseeked = ok
            v.onerror = fail
            v.currentTime = 0.49
          })
        }
        window.logEvent('return')
      })
    const start = async () => {
      await ready()
      await click('開啟相機，開始陪練')
      await sound('guidedStart')
      await page.locator('.lc-state.active').waitFor()
      assert.equal(await page.locator('.lc-count span').count(), 5)
    }
    const ended = () => page.waitForFunction(() => window.track?.readyState === 'ended')
    if (rhythm) {
      await phase('camera-rhythm')
      await ready()
      await click('相機四拍')
      await sound('guidedStart')
      for (const [i, key] of counts.entries()) {
        await sound(key)
        await page.locator('.lc-camera-beats[data-phase=count]').waitFor()
        await page.locator('.lc-camera-beats[data-step="1"]').waitFor()
        await page.evaluate(async (n) => {
          window.swings = n
          window.logEvent('swing')
          await window.movie.play()
        }, i + 1)
        for (const step of [2, 3, 4]) {
          await page.locator('.lc-camera-beats[data-step="' + step + '"] [aria-current=step]').waitFor()
          if (i === 0) await shot('step-' + step)
        }
        await page.locator('.lc-camera-beats[data-phase=return]').waitFor()
        if (!i) {
          await page.waitForTimeout(1300)
          await shot('waiting')
        }
        assert.equal((await page.evaluate(() => window.readSet())).attempts, i)
        assert.equal((await keys()).at(-1), 'reset')
        await ready()
        await page.waitForFunction((n) => window.readSet().attempts === n, i + 1)
        if (!i) await shot('report')
      }
      await ended()
      await page.locator('.lc-done').waitFor()
      await page.waitForFunction(() =>
        window.trace.some((e) => e.type === 'end' && ['fiveDone', 'fiveClean'].includes(e.key)),
      )
      await verifyAudio()
      const rows = await events()
      const starts = rows.filter((e) => e.type === 'start')
      const returns = rows.filter((e) => e.type === 'return' && e.swings > 0)
      assert.equal(returns.length, 5)
      assert.equal(starts.length, 32)
      for (const [i, count] of counts.entries()) {
        const group = starts.slice(1 + i * 6, 7 + i * 6)
        assert.deepEqual(
          group.slice(0, 5).map((e) => e.key),
          [count, 'low', 'hit', 'send', 'reset'],
        )
        assert(
          [
            'niceSwing',
            'recovered',
            'matchLow',
            'serveLow',
            'serveLift',
            'turnServe',
            'turnThrough',
          ].includes(group[5].key),
        )
        assert(group[5].ms - returns[i].ms >= 480, 'Feedback before a stable return')
      }
      await shot('five')
      await click('調整練習設定')
      await click('數字')
      await phase('interrupt')
      await start()
      await sound('one')
      await sound('two')
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
      await ended()
      await page.waitForTimeout(2100)
      assert.deepEqual(await keys(), ['guidedStart', 'oneServe', 'one', 'two'])
      assert.equal(await page.locator('.lc-camera-beats').count(), 0)
    } else {
      await phase('guided')
      await start()
      for (const [i, key] of counts.entries()) {
        await sound(key)
        await page.locator('.lc-said').filter({ hasText: words[i] }).waitFor()
        await shot('count-' + (i + 1))
        await sound(key, 'end')
        const before = await page.evaluate(() => window.readSet())
        assert.equal(before.attempts, i)
        assert.equal(before.completed, i)
        assert.equal(before.current, String(i + 1))
        assert.equal(before.finished, false)
        await page.evaluate(async (n) => {
          window.swings = n
          window.logEvent('swing')
          await window.movie.play()
        }, i + 1)
        await page.waitForFunction((n) => window.readSet().attempts >= n, i + 1, { timeout: 8000 })
        if (i < 4) {
          await ready()
          assert.equal(await page.locator('.lc-done').count(), 0)
          await shot('return-' + (i + 1))
        }
      }
      await ended()
      await page.locator('.lc-done').waitFor()
      await page.waitForFunction(
        () =>
          window.trace.some(
            (e) => e.run === 'guided' && e.type === 'end' && ['fiveDone', 'fiveClean'].includes(e.key),
          ),
        null,
        { timeout: 15000 },
      )
      await page.waitForFunction(() => {
        const last = window.trace
          .filter((e) => e.run === 'guided' && ['start', 'end'].includes(e.type))
          .at(-1)
        return last?.type === 'end' && last.key !== 'lastTip' && performance.now() - last.ms > 350
      })
      await shot('completed')
      assert.equal(await field('選擇揮拍').locator('option').count(), 5)
      assert.equal((await page.evaluate(() => window.readSet())).attempts, 5)
      await verifyAudio()
      const trace = await events()
      const prompts = trace.filter((e) => e.type === 'start' && counts.includes(e.key))
      assert.deepEqual(
        prompts.map((e) => e.key),
        counts,
      )
      assert.deepEqual(
        prompts.map((e) => e.swings),
        [0, 1, 2, 3, 4],
      )
      const finishing = trace.filter(
        (e) => e.type === 'start' && ['fiveClean', 'fiveDone', 'timedOut'].includes(e.key),
      )
      assert.equal(finishing.length, 1)
      assert.equal(finishing[0].swings, 5)
      assert.ok(finishing[0].sourceTime > 1.85, 'Closing cue before the last serve')
      const clean = parseInt(await page.locator('.lc-numbers strong').last().innerText(), 10)
      assert.equal(finishing[0].key, clean === 5 ? 'fiveClean' : 'fiveDone')
      if (clean === 5) {
        assert.equal(await page.locator('.lc-instruction b').innerText(), '五拍完成，手腕都有到位。')
      }
      assert.equal(
        trace.some((e) => e.attempts > e.swings || (e.finished && e.swings < 5)),
        false,
      )
      for (let n = 1; n <= 5; n++) {
        const completed = trace.find((e) => e.attempts === n)
        assert.ok(
          completed?.swings === n && completed.sourceTime > 1.85,
          'Miscount before swing ' + n + ' ' + JSON.stringify(completed),
        )
      }
      await click('調整練習設定')
      assert.equal(await field('每組目標').inputValue(), 'guided')
      await phase('background')
      await start()
      await sound('oneServe')
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
      await ended()
      await page.locator('.lc-state.idle').waitFor()
      await page.getByText(/已停止陪練並關閉相機/).waitFor()
      await page.waitForTimeout(3100)
      assert.deepEqual(await keys(), ['guidedStart', 'oneServe'])
      assert.ok((await events()).some((e) => e.type === 'cancel' && e.key === 'oneServe'))
      assert.equal(await page.locator('.lc-done').count(), 0)
      assert.equal(await page.evaluate(() => document.querySelector('.lc video')?.srcObject ?? null), null)
      await shot('background')
    }
    const requests = await page.evaluate(() => window.requests)
    assert.equal(requests.length, 2)
    assert.ok(requests.every((r) => r.audio === false && r.video))
    await page.evaluate(() => URL.revokeObjectURL(window.movie.src))
  }
  const overlap = await page.evaluate(() => window.trace.filter((e) => e.type === 'start' && e.overlap > 0))
  assert.deepEqual(overlap, [])
  assert.deepEqual(errors, [])
  console.log(
    legacy
      ? 'PASS offline guided set'
      : 'PASS offline four-beat interruptions, training entry and no media requests',
  )
} catch (e) {
  errors.push(e.message)
  await page?.screenshot({ path: out + 'failure.png', fullPage: true }).catch(() => {})
  throw e
} finally {
  const log = await page
    ?.evaluate(() => ({ trace: window.trace, requests: window.requests }))
    .catch(() => null)
  writeFileSync(out + 'timing.json', JSON.stringify({ ...log, errors }, null, 2) + '\n')
  await browser?.close()
  await server.close()
}
