// Two local, muted development videos and a separate camera. The scanner
// receives only the selected video, court geometry, format and interval.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
const keys = process.argv.slice(2)
const root = '.work/serve'
mkdirSync(root, { recursive: true })
const server = await createServer({
  configFile: false,
  appType: 'custom',
  server: { host: '127.0.0.1', port: 4391, hmr: false, watch: null },
})
server.middlewares.use('/measure', (_, res) => {
  res.setHeader('Content-Type', 'text/html')
  res.end('<!doctype html><input type=file><video muted playsinline></video>')
})
await server.listen()
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
})
async function assess(key) {
  const dev = ['s', 'd'].includes(key)
  assert(dev || key === 'extra' || key === 'holdout')
  const dir = key === 'extra' ? '.work/holdout/extra/' : '.work/holdout/'
  const file = resolve(dev ? '.work/blind/' + key + '.mp4' : dir + 'test.mp4')
  const { corners, format } = dev
    ? {
        corners: [
          [334, 88],
          [512, 88],
          [689, 362],
          [166, 364],
        ].map(([x, y]) => ({ x: x / 854, y: y / 480 })),
        format: key === 's' ? 'singles' : 'doubles',
      }
    : JSON.parse(readFileSync(dir + 'meta.json', 'utf8'))
  const digest = createHash('sha256').update(readFileSync(file)).digest('hex')
  if (dev) assert.equal(digest, JSON.parse(readFileSync('.work/blind/' + key + '.mask.json', 'utf8')).sha256)
  const page = await browser.newPage()
  await page.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()))
  await page.goto(base + 'measure')
  await page.locator('input').setInputFiles(file)
  const start = Date.now()
  const info = await page.evaluate(
    async ({ corners, format }) => {
      const file = document.querySelector('input').files[0],
        v = document.querySelector('video')
      v.src = URL.createObjectURL(file)
      await new Promise((yes, no) => {
        v.onloadeddata = yes
        v.onerror = no
      })
      const { readMatch } = await import('/src/matchDecode.ts')
      const { createServeCapture } = await import('/src/serveCapture.ts')
      const scanner = createServeCapture(corners, format)
      const { mode } = await readMatch(
        file,
        v,
        0,
        v.duration,
        6,
        new AbortController().signal,
        scanner.sample,
      )
      return { ...scanner.finish(), duration: v.duration, mode }
    },
    { corners, format },
  )
  const output = { key, format, corners, digest, ...info }
  writeFileSync(root + '/' + key + '-chrome.json', JSON.stringify(output, null, 2))
  console.log(
    key,
    info.frames,
    info.visible,
    info.observations.length,
    info.observations.filter((x) => x.repeat).length,
    'replays',
    Date.now() - start,
    'ms',
  )
  await page.close()
}
try {
  await Promise.all(keys.map(assess))
} finally {
  await browser.close()
  await server.close()
}
