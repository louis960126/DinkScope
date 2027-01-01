import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { preview } from 'vite'
import { tsImport } from 'tsx/esm/api'

if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('.tools/browser')) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = resolve('.tools/browser')
}
const { webkit } = await import('playwright')
const fixture = resolve('.work/m-demo2.mp4')
const source = await readFile(fixture)
const samplePath = '/test-only-match.mp4'
let fallback = false
let ranges = 0
const server = await preview({
  preview: { host: '127.0.0.1', port: 4479, strictPort: true, open: false },
  plugins: [
    {
      name: 'test-match-byte-range',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          if (!fallback || req.url !== samplePath || !['GET', 'HEAD'].includes(req.method)) return next()
          res.setHeader('Accept-Ranges', 'bytes')
          res.setHeader('Content-Type', 'video/mp4')
          res.setHeader('Cache-Control', 'no-store')
          const range = req.headers.range
          const match = range?.match(/^bytes=(\d+)-(\d*)$/)
          const first = Number(match?.[1] ?? 0)
          const last = Math.min(source.length - 1, Number(match?.[2] || source.length - 1))
          if (range && (!match || first > last)) {
            res.statusCode = 416
            res.setHeader('Content-Range', 'bytes */' + source.length)
            return res.end()
          }
          if (match) {
            ranges++
            res.statusCode = 206
            res.setHeader('Content-Range', 'bytes ' + first + '-' + last + '/' + source.length)
          }
          res.setHeader('Content-Length', last - first + 1)
          res.end(req.method === 'HEAD' ? undefined : source.subarray(first, last + 1))
        })
      },
    },
  ],
})
let browser
let page
// Optional diagnostic for this fixed video. Compare the actual pixels at
// seeked with a later rendering opportunity, without changing the app.
async function inspectCourt(page) {
  const { findCourt, courtFit } = await tsImport('../src/matchCourt.ts', import.meta.url)
  const { default: sharp } = await import('sharp')
  const reference = [
    [229, 69],
    [408, 69],
    [615, 339],
    [35, 342],
  ].map(([x, y]) => ({ x: x / 640, y: y / 402 }))
  for (const target of [0.34, 2.15, 5.434 * 0.42, 5.434 * 0.85, 5.434 * 0.15]) {
    const frames = await page
      .locator('video')
      .first()
      .evaluate(async (video, target) => {
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth)
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        const out = []
        function capture(stage) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          out.push({ stage, png: canvas.toDataURL().split(',')[1] })
        }
        await new Promise((resolve) => {
          video.addEventListener('seeked', resolve, { once: true })
          video.currentTime = target
        })
        capture('seeked')
        let callback
        const frame = new Promise((resolve) => {
          if (!video.requestVideoFrameCallback) return resolve('unsupported')
          callback = video.requestVideoFrameCallback((_, metadata) => {
            capture('videoFrame')
            resolve(metadata.mediaTime)
          })
        })
        for (let i = 0; i < 2; i++) await new Promise((resolve) => requestAnimationFrame(resolve))
        capture('raf2')
        const videoTime = await Promise.race([frame, new Promise((r) => setTimeout(() => r('timeout'), 220))])
        if (callback !== undefined) video.cancelVideoFrameCallback(callback)
        return { out, videoTime }
      }, target)
    for (const { stage, png } of frames.out) {
      const { data, info } = await sharp(Buffer.from(png, 'base64'))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      const pixels = { width: info.width, height: info.height, data: new Uint8ClampedArray(data) }
      console.log(
        'Court probe',
        target,
        stage,
        'video callback',
        frames.videoTime,
        'detected',
        findCourt(pixels)?.score ?? 'none',
        'reference fit',
        courtFit(pixels, reference).toFixed(3),
      )
    }
  }
}
try {
  browser = await webkit.launch()
  const base = server.resolvedUrls.local[0]
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  })
  const errors = []
  await context.route(/^https?:/, (route) => {
    const url = route.request().url()
    if (url.startsWith(base)) return route.continue()
    errors.push('External request blocked: ' + new URL(url).origin)
    return route.abort()
  })
  page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(18000)
  await page.goto(base)
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const alert = page.getByRole('alert').first()
  await page
    .getByRole('button', { name: /整場比賽分析/ })
    .first()
    .tap()
  const input = page.getByLabel('選擇比賽影片', { exact: true })
  const start = button('開始整場分析')
  // Record the native Blob failure before the app unmounts the player.
  await page.evaluate(() => {
    document.addEventListener(
      'error',
      (event) => {
        const v = event.target
        if (v instanceof HTMLVideoElement && v.src.startsWith('blob:')) {
          window.matchBlobError = v.error?.code
        }
      },
      true,
    )
  })
  await input.setInputFiles(fixture)
  await page.waitForFunction(
    () => document.querySelector('video')?.readyState >= 1 || document.querySelector('[role="alert"]'),
  )
  const code = await page.evaluate(() => window.matchBlobError)
  console.log('WebKit', browser.version(), 'platform', process.platform, 'native Blob error', code ?? 'none')
  if (code === 4 && process.platform === 'win32') {
    assert.ok(await alert.isVisible())
    fallback = true
    console.warn(
      'Windows WebKit rejected the original Blob URL. Retrying the same local file with loopback HTTP byte ranges. This does not test iOS file access.',
    )
    // The real file still enters through the UI and supplies its own bytes
    // to the decoder. Only the failing HTML video transport is replaced.
    await page.evaluate((path) => {
      function retry(event) {
        const v = event.target
        if (!(v instanceof HTMLVideoElement) || !v.src.startsWith('blob:') || v.error?.code !== 4) return
        document.removeEventListener('error', retry, true)
        event.stopImmediatePropagation()
        v.src = path
        v.load()
      }
      document.addEventListener('error', retry, true)
    }, samplePath)
    await input.setInputFiles(fixture)
  }
  await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2)
  await start.waitFor()
  const media = await page
    .locator('video')
    .first()
    .evaluate((v) => ({ duration: v.duration, w: v.videoWidth, h: v.videoHeight }))
  assert.ok(Math.abs(media.duration - 5.433333) < 0.1)
  assert.ok(media.w > 0 && media.h > 0)
  console.log('Loaded', media)
  const sample = () =>
    page
      .locator('video')
      .first()
      .evaluate((v) => {
        const c = document.createElement('canvas')
        c.width = 160
        c.height = 100
        const ctx = c.getContext('2d')
        ctx.drawImage(v, 0, 0, 160, 100)
        const bytes = ctx.getImageData(0, 0, 160, 100).data
        let total = 0
        for (let i = 0; i < bytes.length; i += 4) total += bytes[i + 1]
        return { state: v.readyState, time: v.currentTime, green: total / 16000 }
      })
  const deadline = Date.now() + 6000
  while ((await sample()).green < 5 && Date.now() < deadline) await page.waitForTimeout(50)
  console.log('Frame', await sample())
  await start.tap()
  await button('個人估級').or(alert).first().waitFor({ timeout: 180000 })
  let manual = false
  if ((await alert.isVisible()) && (await alert.innerText()).includes('找不到穩定的球場四角')) {
    if (process.env.DINKSCOPE_WEBKIT_PROBE === '1') await inspectCourt(page)
    manual = true
    console.warn(
      'Automatic court detection failed. Testing the manual four-corner workflow on the same video.',
    )
    await page.getByLabel('手動定位', { exact: true }).check()
    const overlay = page.locator('.mx-overlay')
    const rect = await overlay.boundingBox()
    for (const [x, y] of [
      [229, 69],
      [408, 69],
      [615, 339],
      [35, 342],
    ]) {
      await overlay.tap({ position: { x: (rect.width * x) / 640, y: (rect.height * y) / 402 } })
    }
    await start.tap()
    await alert.waitFor({ state: 'hidden' })
    await button('個人估級').or(alert).first().waitFor({ timeout: 180000 })
  }
  if (await alert.isVisible()) {
    console.log('Last frame', await sample())
    throw Error(await alert.innerText())
  }
  const players = page.locator('.mx-players button')
  assert.equal(await players.count(), 2)
  console.log('Players', await page.locator('.mx-players').innerText())
  async function readCoverage() {
    const rows = []
    for (let i = 0; i < 2; i++) {
      await players.nth(i).tap()
      rows.push(
        await page
          .locator('.mx-samples progress')
          .first()
          .evaluate((p) => ({ samples: p.value, total: p.max })),
      )
    }
    return rows
  }
  const coverage = await readCoverage()
  console.log('Coverage', coverage)
  await players.first().tap()
  await page.getByPlaceholder('可留空').fill('球員甲')
  const name = 'WebKit 比賽實測'
  await page.getByLabel('比賽名稱').fill(name)
  await button('儲存整場分析').tap()
  await button('已儲存').waitFor()
  await page.reload()
  await button('紀錄庫').tap()
  await page.locator('.match-open').filter({ hasText: name }).first().tap()
  await button('連結原片回看').waitFor()
  assert.equal(await page.getByLabel('比賽名稱').inputValue(), name)
  assert.equal(await players.count(), 2)
  assert.match(await players.first().innerText(), /球員甲/)
  assert.deepEqual(await readCoverage(), coverage)
  assert.ok(coverage.every((r) => r.total >= 30 && r.samples > 0 && r.samples <= r.total))
  const { index, packet, ...saved } = await page.evaluate(async () => {
    function request(req) {
      return new Promise((ok, fail) => {
        req.onsuccess = () => ok(req.result)
        req.onerror = () => fail(req.error)
      })
    }
    const db = await request(indexedDB.open('dinkscope'))
    try {
      const tx = db.transaction(['matches', 'matchData', 'media'])
      const [records, packets, media] = await Promise.all([
        request(tx.objectStore('matches').getAll()),
        request(tx.objectStore('matchData').getAll()),
        request(tx.objectStore('media').count()),
      ])
      const pack = packets[0]
      return {
        index: records[0],
        packet: { ...pack, bytes: [...new Uint8Array(pack.bytes)] },
        matches: records.length,
        packets: packets.length,
        media,
        name: records[0].name,
        format: pack.format,
        frames: pack.frames,
        skipped: pack.skipped,
        autoCourt: pack.autoCourt,
        autoFormat: pack.autoFormat,
        bytes: pack.bytes.byteLength,
        duration: pack.sourceDuration,
        mode: pack.mode,
      }
    } finally {
      db.close()
    }
  })
  assert.equal(saved.matches, 1)
  assert.equal(saved.packets, 1)
  assert.equal(saved.media, 0)
  assert.equal(saved.name, name)
  assert.equal(saved.format, 'singles')
  assert.ok(saved.frames >= 140 && saved.frames <= 170 && saved.skipped < saved.frames && saved.bytes > 0)
  assert.equal(saved.autoCourt, !manual)
  assert.ok(saved.autoFormat)
  assert.ok(Math.abs(saved.duration - media.duration) < 0.01)
  const { unpackMatch } = await tsImport('../src/matchArchive.ts', import.meta.url)
  const { result } = unpackMatch(index, { ...packet, bytes: Uint8Array.from(packet.bytes).buffer })
  assert.equal(result.lineups.length, coverage[0].total)
  const positions = [1, 3].map(
    (id) => result.lineups.filter((l) => l.players.some((p) => p.id === id)).length,
  )
  assert.ok(positions.every((n) => n > 0))
  console.log('Decoded saved match', {
    positions,
    paddles: result.lineups.flatMap((l) => l.players).filter((p) => p.paddle).length,
    points: result.points.length,
    events: result.events.length,
    speeds: result.speeds.length,
  })
  assert.deepEqual(errors, [])
  if (fallback) assert.ok(ranges > 0)
  console.log('PASS WebKit match analysis, save and reload', { fallback, ranges, ...saved })
} catch (error) {
  if (page && !page.isClosed())
    console.error(
      await page
        .locator('body')
        .innerText({ timeout: 3000 })
        .then((t) => t.slice(0, 1400))
        .catch(() => ''),
    )
  throw error
} finally {
  await browser?.close()
  await server.close()
}
