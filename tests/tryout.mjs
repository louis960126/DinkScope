// Test only a staged internal copy. Never stream external recordings.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
const root = resolve(process.argv[2] || 'release')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--disable-background-networking'],
})
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (!r.url().startsWith('file:')) errors.push(r.url())
  })
  page.setDefaultTimeout(6000)
  await page.goto(pathToFileURL(resolve(root, 'DinkScope-' + version + '-start.html')).href)
  const deck = page.locator('.deck button'),
    video = page.locator('video'),
    chapters = page.locator('#chapters button')
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1)
  assert.equal(await deck.count(), 6)
  for (const width of [320, 375, 390, 768, 980, 1366]) {
    await page.setViewportSize({ width, height: 812 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }
  const n = [6, 4, 4, 4, 4, 8]
  let total = 0
  await page
    .locator('details')
    .first()
    .evaluate((d) => (d.open = true))
  await page.locator('#pace').selectOption('.75')
  for (let i = 0; i < 6; i++) {
    await deck.nth(i).click()
    await page.waitForFunction(() => document.querySelector('video').readyState >= 2)
    const meta = await video.evaluate((v) => [v.duration, v.playbackRate, v.getAttribute('src')])
    assert.equal(meta[1], 0.75)
    const srt = readFileSync(resolve(root, meta[2].replace('.mp4', '.zh-TW.srt')), 'utf8')
    const starts = Array.from(
      srt.matchAll(/(\d\d):(\d\d):(\d\d),(\d\d\d) -->/g),
      ([, h, m, s, ms]) => 3600 * h + 60 * m + Number(s) + ms / 1000,
    )
    const lines = page.locator('#words button')
    assert.equal(await lines.count(), starts.length)
    total += starts.length
    assert.equal(await chapters.count(), n[i])
    const times = await chapters.locator('time').allInnerTexts()
    for (const [j, clock] of times.entries()) {
      const [m, s] = clock.split(':').map(Number)
      await chapters.nth(j).click()
      await page.waitForFunction(() => !document.querySelector('video').seeking)
      const seconds = await video.evaluate((v) => v.currentTime)
      assert.ok(Math.abs(m * 60 + s - seconds) < 1.35)
      await page.waitForFunction(
        (j) => document.querySelectorAll('#chapters button')[j].getAttribute('aria-current') === 'time',
        j,
      )
    }
    for (const [k, time] of starts.entries()) {
      await lines.nth(k).click()
      await page.waitForFunction((t) => {
        const v = document.querySelector('video')
        return !v.seeking && !v.paused && Math.abs(t - v.currentTime) < 0.35
      }, time)
    }
    for (const link of await page
      .locator('a')
      .evaluateAll((nodes) => nodes.map((a) => a.getAttribute('href')))) {
      if (link.startsWith('#')) continue
      assert(existsSync(link.startsWith('file:') ? new URL(link) : resolve(root, link)), link)
    }
  }
  await page.setViewportSize({ width: 375, height: 667 })
  await deck.nth(0).click()
  await chapters.nth(1).click()
  await page.waitForFunction(() => !document.querySelector('#repeat').disabled)
  await page.locator('#repeat').click()
  await video.evaluate((v) => {
    v.currentTime = 13.04
  })
  await page.waitForFunction(() => {
    const v = document.querySelector('video')
    return !v.seeking && v.currentTime > 9.44 && v.currentTime < 10.25
  })
  assert.equal(await page.locator('#repeat').getAttribute('aria-pressed'), 'true')
  await page.locator('.voice audio').evaluate((a) => a.play())
  assert.ok(await video.evaluate((v) => v.paused))
  await deck.nth(5).click()
  assert.equal(await page.locator('#repeat').getAttribute('aria-pressed'), 'false')
  await page.waitForFunction(() => document.querySelector('audio').paused)
  const track = page.locator('#track')
  await page.waitForFunction(() => document.querySelector('#track').duration > 200)
  const groups = page.locator('#sets button')
  assert.equal(await groups.count(), 6)
  assert.match(await groups.nth(0).innerText(), /正手抽球・開放式/)
  assert.match(await groups.nth(1).innerText(), /正手抽球・跨步式/)
  const route = [0, 50, 97, 144, 191, 238]
  const lines = [12.25, 59.25, 106.25, 153.25, 200.25, 247.25]
  const labels = ['中文口令', '數字口令']
  const modes = page.locator('#cueMode button')
  assert.deepEqual(await modes.allInnerTexts(), labels)
  assert.equal(await page.locator('#ear audio').count(), 1)
  assert.equal(await page.locator('#swingSteps li').count(), 4)
  const base = 'DinkScope-' + version + '-earphone'
  const source = (idx) => base + (idx ? '-count' : '')
  const captions = [0, 1].map((idx) =>
    readFileSync(resolve(root, source(idx) + '.zh-TW.srt'), 'utf8')
      .trim()
      .split(/\r?\n\s*\r?\n/),
  )
  assert.equal(captions[0].length, 175)
  const stamps = (rows) => rows.map((s) => s.split(/\r?\n/)[1])
  assert.deepEqual(stamps(captions[1]), stamps(captions[0]))
  const checkMode = async (idx, t, paused) => {
    await page.waitForFunction(
      ({ src, t, paused }) => {
        const a = document.querySelector('#track')
        return (
          a.currentSrc.endsWith(src) &&
          a.readyState >= 2 &&
          !a.seeking &&
          a.paused === paused &&
          Math.abs(a.currentTime - t) < (paused ? 0.04 : 0.7)
        )
      },
      { src: source(idx) + '.mp3', t, paused },
    )
    assert.equal(await track.evaluate((a) => a.playbackRate), 0.8)
    assert.equal(await modes.nth(idx).getAttribute('aria-pressed'), 'true')
    assert.equal(await modes.nth(1 - idx).getAttribute('aria-pressed'), 'false')
    assert.equal(await page.locator('#earMp3').getAttribute('href'), source(idx) + '.mp3')
    assert.equal(await page.locator('#earSrt').getAttribute('href'), source(idx) + '.zh-TW.srt')
    assert.equal(
      await page.locator('video, audio').evaluateAll((nodes) => nodes.filter((v) => !v.paused).length),
      paused ? 0 : 1,
    )
  }
  await page.locator('#rhythm').selectOption('.8')
  for (let i = 0; i < route.length; i++) {
    await groups.nth(i).click()
    await page.waitForFunction((t) => {
      const a = document.querySelector('#track')
      return !a.paused && !a.seeking && Math.abs(a.currentTime - t) < 0.65 && a.playbackRate === 0.8
    }, route[i])
    assert.ok(await video.evaluate((v) => v.paused))
    for (let k = 0; k < 5; k++) {
      await track.evaluate(
        (a, t) => {
          a.currentTime = t
        },
        lines[i] + k * 6 + 0.1,
      )
      await page.waitForFunction((n) => document.querySelectorAll('#pulses .past').length === n, k + 1)
      assert.equal(await groups.nth(i).getAttribute('aria-current'), 'time')
      assert.match(await page.locator('#activeCue').innerText(), new RegExp('第' + '一二三四五'[k] + '拍'))
    }
  }
  await page.locator('#oneSet').check()
  // A live switch keeps the current set, second, speed and playing state.
  await track.evaluate((a) => {
    a.currentTime = 250.3
  })
  await page.waitForFunction(() => !document.querySelector('#track').seeking)
  for (const idx of [1, 0]) {
    const before = await track.evaluate((a) => a.currentTime)
    await modes.nth(idx).click()
    await checkMode(idx, before, false)
    assert.equal(await groups.nth(5).getAttribute('aria-current'), 'time')
    assert.ok(await page.locator('#oneSet').isChecked())
  }
  // Paused switches should update captions and the displayed action immediately.
  await track.evaluate((a) => {
    a.pause()
    a.currentTime = 204.18
  })
  await page.waitForFunction(() => document.querySelector('#activeCue').textContent === '輕推')
  for (const idx of [1, 0]) {
    await modes.nth(idx).click()
    await checkMode(idx, 204.18, true)
    assert.equal(await page.locator('#activeCue').innerText(), idx ? '三' : '輕推')
    assert.match(await page.locator('#swingSteps [aria-current]').innerText(), /輕推/)
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 812 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    }
    const errors = await page.evaluate(
      async ({ lines, numeric }) => {
        const a = document.querySelector('#track')
        const errors = []
        for (const [i, base] of lines.entries()) {
          const names = [i === 3 ? '放低' : '拉拍', '擊球', i >= 4 ? '輕推' : '送拍', '回位']
          for (let k = 0; k < 5; k++) {
            for (let j = -1; j < 4; j++) {
              const target = base + 6 * k + (j < 0 ? 0.2 : 2 + j)
              await new Promise((ok) => {
                a.addEventListener('seeked', ok, { once: true })
                a.currentTime = target
              })
              const cue = document.querySelector('#activeCue').textContent
              const cells = Array.from(document.querySelectorAll('#swingSteps li'))
              const step = cells.findIndex((li) => li.hasAttribute('aria-current'))
              const expected = j < 0 ? '第' + '一二三四五'[k] + '拍' : numeric ? '一二三四'[j] : names[j]
              if (
                !a.paused ||
                document.querySelectorAll('#pulses .past').length !== k + 1 ||
                !document.querySelectorAll('#sets button')[i].hasAttribute('aria-current') ||
                step !== j ||
                !cue.startsWith(expected) ||
                (j >= 0 && !cells[j].textContent.includes(names[j]))
              ) {
                errors.push({ target, cue, step, expected })
              }
            }
          }
        }
        return errors
      },
      { lines, numeric: !!idx },
    )
    assert.deepEqual(errors, [])
    await track.evaluate((a) => {
      a.currentTime = 204.18
    })
    await page.waitForFunction(() => !document.querySelector('#track').seeking)
  }
  // Exercise a second change before loadedmetadata for the first one.
  await page.locator('#cueMode').evaluate((panel) => {
    panel.children[1].click()
    panel.children[0].click()
    panel.children[1].click()
  })
  await checkMode(1, 204.18, true)
  assert.equal(await page.locator('#activeCue').innerText(), '三')
  console.log('PASS subtitle parity, live/paused switches, 120 steps per voice mode, rapid reselect')
  await groups.nth(2).click()
  await track.evaluate((a) => {
    a.currentTime = 143.34
  })
  await page.waitForFunction(() => document.querySelector('#track').paused)
  assert.equal(await groups.nth(2).getAttribute('aria-current'), 'time')
  await page.locator('#oneSet').uncheck()
  await track.evaluate(async (a) => {
    a.currentTime = 143.93
    await a.play()
  })
  await page.waitForFunction(
    () => document.querySelector('#sets button:nth-child(4)').getAttribute('aria-current') === 'time',
  )
  await page.locator('.voice audio').evaluate((a) => a.play())
  assert.ok(await track.evaluate((a) => a.paused))
  await groups.first().click()
  await deck.nth(1).click()
  assert.ok(await track.evaluate((a) => a.paused))
  console.log('PASS 30 timed beats, single set, next set, rate, exclusive music/video playback')
  await video.evaluate((v) => v.pause())
  const start = readFileSync(resolve(root, '00-START-DinkScope-' + version + '.txt'), 'utf8')
  assert(start.includes('DinkScope-' + version + '-start.html'))
  for (const idx of [0, 1]) assert(start.includes(source(idx) + '.mp3'))
  const poses = page.locator('.poses a')
  assert.equal(await poses.count(), 2)
  const pairs = page.locator('.stance-pair a')
  assert.deepEqual(
    await pairs.evaluateAll((links) => links.map((link) => link.getAttribute('href'))),
    ['right', 'left'].map((hand) => 'DinkScope-' + version + '-stances-' + hand + '.png'),
  )
  const films = page.locator('.films a')
  assert.equal(await films.count(), 2)
  for (const [i, hand] of ['right', 'left'].entries()) {
    const diagram = await poses.nth(i).getAttribute('href')
    assert.equal(diagram, 'DinkScope-' + version + '-poses-' + hand + '.png')
    assert(start.includes(diagram))
    // Follow the standalone PNG link like the user. The trial page disallows
    // embedded external images, so don't fetch via a synthetic inline image.
    const viewer = await browser.newPage({ offline: true })
    await viewer.goto(new URL(diagram, page.url()).href)
    await viewer.locator('img').evaluate(async (img) => {
      await img.decode()
      if (img.naturalWidth < 1000 || img.naturalHeight < 1500) throw Error('Incomplete diagram ' + img.src)
    })
    await viewer.close()
    const f = await films.nth(i).getAttribute('href')
    assert.equal(f, 'DinkScope-' + version + '-shadow-' + hand + '.mp4')
    assert(start.includes(f))
    const film = await page.evaluate(async (f) => {
      const v = document.createElement('video')
      v.muted = true
      v.src = f
      await v.play()
      v.pause()
      const size = [v.duration, v.videoWidth, v.videoHeight]
      // File URLs have opaque origins. Check decoder state without reading a canvas.
      for (const t of [14.95, 62.85, 110, 155.8, 203, 250.5]) {
        await new Promise((ok, bad) => {
          v.onseeked = ok
          v.onerror = bad
          v.currentTime = t
        })
        if (v.error || v.readyState < 2 || Math.abs(v.currentTime - t) > 0.05)
          throw Error('cannot seek to exercise at ' + t)
      }
      v.removeAttribute('src')
      v.load()
      return size
    }, f)
    assert.ok(Math.abs(film[0] - 281) < 0.1)
    assert.deepEqual(film.slice(1), [720, 1280])
  }
  console.log('PASS both handheld exercise films and the offline first-use guide')
  assert.deepEqual(errors, [])
  console.log(
    'PASS',
    n.length,
    'movies',
    total,
    'lines',
    n.reduce((a, b) => a + b),
    'chapters, loop, speed, sound, offline',
  )
} finally {
  await browser.close()
}
