// Run from the project root with node tests/serve-auto.mjs.
// Only masked local videos and the match formats are supplied to the scanner.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const formats = { s: 'singles', d: 'doubles' }
const output = '.work/serve'
mkdirSync(output, { recursive: true })

const server = await createServer({
  configFile: false,
  appType: 'custom',
  server: { host: '127.0.0.1', port: 4398, hmr: false, watch: null },
})
server.middlewares.use('/check', (_, res) => {
  res.setHeader('Content-Type', 'text/html')
  res.end('<!doctype html><input type=file><video muted playsinline></video>')
})

async function scan(browser, key) {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const base = server.resolvedUrls.local[0]
  try {
    await page.route('**/*', (route) =>
      route.request().url().startsWith(base) ? route.continue() : route.abort(),
    )
    await page.goto(base + 'check')
    await page.locator('input').setInputFiles(`.work/blind/${key}.mp4`)
    const scanner = await page.evaluateHandle(async () => (await import('/src/serveScan.ts')).runServeScan)
    await page.context().setOffline(true)
    const record = await scanner.evaluate(async (runServeScan, format) => {
      if (navigator.onLine) throw Error('The scanner must run offline')
      const file = document.querySelector('input').files[0]
      const video = document.querySelector('video')
      const url = URL.createObjectURL(file)
      try {
        await new Promise((resolve, reject) => {
          video.onloadeddata = resolve
          video.onerror = () => reject(Error(video.error?.message || 'Cannot decode local video'))
          video.src = url
        })
        return await runServeScan(
          file,
          video,
          { format, start: 0, end: video.duration, speed: true },
          new AbortController().signal,
          () => {},
        )
      } finally {
        URL.revokeObjectURL(url)
      }
    }, formats[key])
    writeFileSync(`${output}/auto-${key}.json`, JSON.stringify(record, null, 2))
  } finally {
    await page.close()
  }
}

let browser
try {
  await server.listen()
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  })
  await Promise.all(Object.keys(formats).map((key) => scan(browser, key)))
} finally {
  await browser?.close()
  await server.close()
}

// Read frozen output only after both scans have finished and Chrome has closed.
for (const [key, format] of Object.entries(formats)) {
  const name = `auto-${key}.json`
  const actual = JSON.parse(readFileSync(`${output}/${name}`, 'utf8'))
  const { result, guide } = actual
  assert.equal(result.format, format)
  assert.equal(result.start, 0)
  assert.equal(result.end, result.sourceDuration)
  assert.equal(result.autoCourt, true)
  assert.equal(result.corners.length, 4)
  assert.ok(result.frames > result.skipped)
  assert.deepEqual(actual, JSON.parse(readFileSync(`docs/serve-audit/${name}`, 'utf8')), name)
  console.log('PASS', name, { frames: result.frames, skipped: result.skipped, marks: guide.marks.length })
}
