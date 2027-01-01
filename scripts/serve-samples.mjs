// Extract motion statistics only. No reference or winner data enters the browser.
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright'
import { createServer } from 'vite'
const file = '.work/blind/s.mp4'
const root = '.work/serve-model'
mkdirSync(root, { recursive: true })
const digest = createHash('sha256').update(readFileSync(file)).digest('hex')
const baseline = JSON.parse(readFileSync('docs/serve-audit/auto-s.json'))
assert.equal(digest, JSON.parse(readFileSync('docs/serve-audit/s.json')).input.digest)
const server = await createServer({
  configFile: false,
  appType: 'custom',
  server: { host: '127.0.0.1', port: 4403, hmr: false, watch: null },
})
server.middlewares.use('/samples', (_, res) => {
  res.setHeader('Content-Type', 'text/html')
  res.end('<!doctype html><input type=file><video muted playsinline></video>')
})
let b
try {
  await server.listen()
  b = await chromium.launch({
    channel: 'chrome',
    args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  })
  const p = await b.newPage({ serviceWorkers: 'block' })
  const base = server.resolvedUrls.local[0]
  await p.route('**/*', (route) =>
    route.request().url().startsWith(base) ? route.continue() : route.abort(),
  )
  await p.goto(base + 'samples')
  await p.locator('input').setInputFiles(file)
  const api = await p.evaluateHandle(async () => ({
    vision: (await import('/src/serveVision.ts')).createServeVision,
    scan: (await import('/src/matchDecode.ts')).readMatch,
    windows: (await import('/src/serveWindows.ts')).serveWindows,
  }))
  await p.context().setOffline(true)
  const sample = await api.evaluate(async ({ vision, scan, windows }, corners) => {
    const file = document.querySelector('input').files[0],
      v = document.querySelector('video')
    const url = URL.createObjectURL(file)
    try {
      await new Promise((resolve, reject) => {
        v.onloadeddata = resolve
        v.onerror = reject
        v.src = url
      })
      const observe = vision(corners),
        frames = []
      await scan(file, v, 0, v.duration, 6, new AbortController().signal, (t, img) => {
        const f = observe(t, img)
        if (f) frames.push(f)
      })
      return { frames, windows: windows(frames, 'singles') }
    } finally {
      URL.revokeObjectURL(url)
    }
  }, baseline.result.corners)
  assert.equal(sample.frames.length, baseline.result.frames - baseline.result.skipped)
  assert.deepEqual(
    sample.windows.map(({ time, end }) => [time, end]),
    baseline.guide.marks.map(({ time, end }) => [time, end]),
  )
  writeFileSync(root + '/motion.json', JSON.stringify({ digest, ...sample }))
  console.log(
    'Reproduced',
    sample.windows.length,
    'serve windows from',
    sample.frames.length,
    'visible frames',
  )
} finally {
  await b?.close()
  await server.close()
}
