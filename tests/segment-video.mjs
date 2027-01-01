import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// Synthetic footage stays in memory. Both independent objects are dark/light
// squares, so a passing test cannot rely on recognising a person or a sport.
function controlledVideo() {
  const width = 192,
    height = 128,
    fps = 12
  const bytes = Buffer.alloc(width * height * fps * 18)
  for (let f = 0; f < fps * 18; f++) {
    const t = f / fps
    const shaking = t >= 9 && t < 11
    const shift = shaking ? (Math.floor(t * 3) % 2 ? 4 : -4) : 0
    const left = t >= 2 && t < 5,
      right = t >= 12 && t < 15
    const origin = (left ? 6 : 104) + Math.round(26 + 26 * Math.sin(5 * t))
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pattern = (Math.floor((x + shift + 64) / 8) * 51 + Math.floor(y / 6) * 37) % 111
        let luma = t < 7 ? 12 + pattern : 243 - pattern
        if ((left || right) && x >= origin && x < origin + 22 && y >= 46 && y < 82) luma = left ? 248 : 9
        bytes[(f * height + y) * width + x] = luma
      }
    }
  }
  return encode(bytes, width, height, fps)
}

function longVideo() {
  // Intentionally low frame rate to exercise the long-duration branch without
  // shipping a large fixture. This is not a phone performance benchmark.
  const width = 96,
    height = 64,
    duration = 1805
  const bytes = Buffer.alloc(width * height * duration, 40)
  for (const start of [324, 1792]) {
    for (let t = start; t < start + 7; t++) {
      for (let y = 24; y < 40; y++) {
        const x = (t * height + y) * width + 32 + (t % 2) * 16
        bytes.fill(225, x, x + 16)
      }
    }
  }
  return encode(bytes, width, height, 1)
}

function encode(bytes, width, height, fps) {
  const ffmpeg =
    process.env.FFMPEG ||
    (process.platform === 'win32' ? 'C:/Program Files/Krita (x64)/bin/ffmpeg.exe' : 'ffmpeg')
  const processResult = spawnSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-s',
      width + 'x' + height,
      '-r',
      String(fps),
      '-i',
      'pipe:0',
      '-an',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libopenh264',
      '-g',
      '12',
      '-b:v',
      '1M',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { input: bytes, maxBuffer: 8 * 1024 * 1024 },
  )
  if (processResult.error) throw processResult.error
  assert.equal(processResult.status, 0, String(processResult.stderr))
  return { name: 'controlled.mp4', mimeType: 'video/mp4', buffer: processResult.stdout }
}

const fixtures = process.argv.includes('--controlled-only')
  ? []
  : ['.work/test-sport.mp4', '.work/pickleball.webm'].map((name) => resolve(name))
await Promise.all(fixtures.map((path) => access(path)))
const synthetic = controlledVideo()
const server = await createServer({
  configFile: false,
  publicDir: false,
  cacheDir: '.work/segment-vite',
  optimizeDeps: { noDiscovery: true },
  server: { host: '127.0.0.1', port: 4298, strictPort: false, hmr: false, watch: null },
  plugins: [
    {
      name: 'isolated-segment-check',
      configureServer({ middlewares }) {
        middlewares.use('/activity-test', (_req, res) => {
          res.setHeader('Content-Type', 'text/html')
          res.end('<input type=file><video muted playsinline preload=auto></video>')
        })
      },
    },
  ],
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage()
  const base = server.resolvedUrls.local[0]
  const errors = [],
    external = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/^https?:/, (route) => {
    if (route.request().url().startsWith(base)) return route.continue()
    external.push(route.request().url())
    return route.abort()
  })
  await page.goto(base + 'activity-test')
  await page.evaluate(async () => {
    const { scanActivity } = await import('/src/segment.ts')
    const video = document.querySelector('video')
    document.querySelector('input').onchange = (event) => {
      if (video.src) URL.revokeObjectURL(video.src)
      video.src = URL.createObjectURL(event.target.files[0])
    }
    window.run = async ({ start, end, area, cancel }) => {
      const controller = new AbortController()
      const progress = []
      const now = performance.now()
      try {
        const result = await scanActivity(
          video,
          start,
          end ?? video.duration,
          area,
          controller.signal,
          (p) => {
            progress.push(p)
            if (cancel && p >= 0.15) controller.abort()
          },
        )
        return { ...result, progress, elapsed: Math.round(performance.now() - now) }
      } catch (e) {
        if (cancel && e.name === 'AbortError') return { cancelled: true, progress }
        throw e
      }
    }
  })
  await page.context().setOffline(true)
  console.log('Chrome', browser.version())
  const load = async (file) => {
    await page.locator('input').setInputFiles(file)
    await page.waitForFunction(() => {
      const v = document.querySelector('video')
      return v.readyState >= 2 && Number.isFinite(v.duration)
    })
    return page.locator('video').evaluate((v) => v.duration)
  }
  const run = async (name, options = {}) => {
    const { progress, ...result } = await page.evaluate((args) => window.run(args), { start: 0, ...options })
    assert.equal(progress[0], 0)
    assert(progress.every((p, i) => p <= 1 && (!i || p > progress[i - 1])))
    if (options.cancel) {
      assert(result.cancelled && progress.at(-1) < 1)
      return
    }
    assert.equal(progress.at(-1), 1)
    assert.equal(result.samples, progress.length - 1)
    console.log(
      name,
      'samples',
      result.samples,
      'cuts',
      result.cuts,
      'ms',
      result.elapsed,
      result.segments.map(({ start, end, peak, strength }) =>
        [start, end, peak, strength].map((v) => +v.toFixed(2)),
      ),
    )
    for (const [i, s] of result.segments.entries()) {
      assert(s.start >= (options.start || 0) && s.end <= (options.end || Infinity))
      assert(s.peak >= s.start && s.peak <= s.end && s.strength > 0 && s.strength <= 1)
      assert(s.end - s.start >= 2 - 1e-6 && s.end - s.start <= 12)
      if (i) assert(s.start >= result.segments[i - 1].end)
    }
    return result
  }
  const duration = await load(synthetic)
  assert(Math.abs(duration - 18) < 0.1)
  await run('cancel', { cancel: true })
  const controlled = await run('controlled')
  const hits = (segments, a, b) => segments.some((s) => s.peak >= a && s.peak <= b)
  assert(hits(controlled.segments, 2, 5) && hits(controlled.segments, 12, 15))
  assert(controlled.cuts >= 1)
  assert(!controlled.segments.some((s) => s.end > 6 && s.start < 11))
  const crop = await run('left half', { area: { x: 0, y: 0, w: 0.5, h: 1 } })
  assert(hits(crop.segments, 2, 5) && !hits(crop.segments, 12, 15))
  const part = await run('subrange', { start: 11.75, end: 16.25 })
  assert(hits(part.segments, 12, 15))
  assert.deepEqual((await run('still + cut + shake', { start: 5.5, end: 11.75 })).segments, [])
  const longDuration = await load(longVideo())
  assert(Math.abs(longDuration - 1805) < 0.1)
  await run('long cancellation', { cancel: true })
  const long = await run('long retry')
  assert.equal(long.samples, Math.ceil(longDuration) + 1)
  assert(hits(long.segments, 323, 332) && hits(long.segments, 1791, 1800))
  assert(long.segments.every((s) => s.end < 335 || s.start > 1788))
  for (const fixture of fixtures) {
    const end = await load(fixture)
    const real = await run(fixture.split(/[\\/]/).pop(), { end })
    assert(real.segments.some((s) => Math.min(29.6, s.end) - Math.max(25.2, s.start) >= 2))
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  console.log('Offline activity checks passed')
} finally {
  await browser?.close()
  await server.close()
}
