import { preview } from 'vite'
import { webkit } from 'playwright'
import { mkdir, readFile, stat } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
await mkdir('test-results', { recursive: true })
let serveSample
const server = await preview({
  plugins: [
    {
      name: 'test-fixture',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          if (serveSample && req.url === '/test-only-sport.mp4') serveSample(req, res)
          else next()
        })
      },
    },
  ],
  preview: { host: '127.0.0.1', port: 4296 },
})
let browser
try {
  browser = await webkit.launch()
  const page = await browser.newPage({
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
  })
  const errors = []
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 160))
  })
  page.setDefaultTimeout(12000)
  await page.goto(server.resolvedUrls.local[0])
  const by = (name) => page.getByRole('button', { name, exact: true }).first()
  await by('匯入影片').waitFor()
  await page.screenshot({ path: 'test-results/webkit.png' })
  console.log(
    'WebKit ' + browser.version(),
    await page.evaluate(() => ({
      webgl2: !!document.createElement('canvas').getContext('webgl2'),
      webm: document.createElement('video').canPlayType('video/webm;codecs="av01.0.05M.08"'),
      h264: document.createElement('video').canPlayType('video/mp4;codecs="avc1.42E01E"'),
      wasm: typeof WebAssembly,
    })),
  )
  await by('球員分級').tap()
  for (let i = 0; i < 8; i++) await page.locator('button.anchor').nth(3).tap()
  await by('儲存評估').tap()
  await by('已儲存').waitFor()
  await page.reload()
  await page.getByText('3.5 中階', { exact: true }).waitFor()
  await by('紀錄庫').tap()
  await by('技能評估 1').tap()
  await page.getByText('最近技能估級').waitFor()
  assert.deepEqual(errors, [])
  console.log('WebKit local UI, grading and persistence passed.')
  const fixture = process.env.DINKSCOPE_FIXTURE || resolve('.work/pickleball.webm')
  if (existsSync(fixture)) {
    await by('分析室').tap()
    await page.getByLabel('選擇影片').setInputFiles(fixture)
    await page.waitForTimeout(1200)
    console.log(
      await page.evaluate(() => {
        const v = document.querySelector('video')
        return {
          page: document.querySelector('h1')?.textContent,
          video: v?.src,
          ready: v?.readyState,
          error: v?.error?.message,
          network: v?.networkState,
          duration: v?.duration,
          alert: document.querySelector('[role="alert"]')?.textContent,
        }
      }),
    )
    if (
      (await page.evaluate(() => document.querySelector('video')?.error?.code === 4)) &&
      process.platform === 'win32'
    ) {
      if (!fixture.endsWith('.mp4'))
        throw Error(
          'Windows WebKit cannot decode blob URLs on this host. Set DINKSCOPE_FIXTURE to the H264 MP4 fixture.',
        )
      console.warn(
        'Windows WebKit rejected the Blob URL. Testing decoding and inference separately via localhost byte ranges. This does not verify the iOS file bridge.',
      )
      const bytes = await readFile(fixture)
      serveSample = (req, res) => {
        if (req.url !== '/test-only-sport.mp4') return
        const range = req.headers.range
        const start = +(range?.match(/(\d+)-/)?.[1] ?? 0)
        const end = Math.min(bytes.length - 1, +(range?.match(/-(\d+)/)?.[1] ?? bytes.length - 1))
        res.setHeader('Accept-Ranges', 'bytes')
        res.setHeader('Content-Type', 'video/mp4')
        if (range) {
          res.statusCode = 206
          res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + bytes.length)
        }
        res.setHeader('Content-Length', end - start + 1)
        res.end(bytes.subarray(start, end + 1))
      }
      await page.evaluate(() => {
        const video = document.querySelector('video')
        video.src = '/test-only-sport.mp4'
        video.load()
      })
    }
    await page.waitForFunction(() => document.querySelector('video')?.readyState >= 1)
    await page.getByLabel('起點（秒）').fill('25.2')
    await page.getByLabel('終點（秒）').fill('29.6')
    await by('開始分析').tap()
    await page
      .getByText('動作分析報告', { exact: true })
      .or(page.getByRole('alert'))
      .waitFor({ timeout: 120000 })
    console.log(
      await page.locator('.quality,[role="alert"]').allTextContents(),
      await page.locator('.metric').allTextContents(),
    )
    assert((await page.locator('.metric').count()) >= 3)
    await page.getByLabel(/在裝置保留整支原片/).check()
    await by('儲存紀錄').tap()
    await by('已儲存').waitFor()
    await page.screenshot({ path: 'test-results/webkit-analysis.png' })
    await page.reload()
    await by('紀錄庫').tap()
    await by('影片分析 1').waitFor()
    const storage = await page.evaluate(async () => {
      const db = indexedDB.open('dinkscope')
      await new Promise((ok, no) => {
        db.onsuccess = ok
        db.onerror = no
      })
      const read = async (name) => {
        const r = db.result.transaction(name).objectStore(name).getAll()
        await new Promise((ok, no) => {
          r.onsuccess = ok
          r.onerror = no
        })
        return r.result[0]
      }
      const media = await read('media'),
        frames = await read('frames')
      db.result.close()
      return {
        file: media instanceof Blob ? media.size : media.bytes.byteLength,
        frames: frames instanceof Blob ? JSON.parse(await frames.text()).length : frames.length,
      }
    })
    assert.deepEqual(storage, { file: (await stat(fixture)).size, frames: 53 })
    console.log('WebKit report, frames and video length verified after reload', storage)
    assert.deepEqual(errors, [])
  }
} finally {
  await browser?.close()
  await server.close()
}
