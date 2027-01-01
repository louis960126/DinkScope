import { createServer } from 'vite'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

// Exercise the report editor through the app using an isolated browser database.
// The controlled clip has known corners. Optional real footage tests seeking only.
const server = await createServer({
  server: { host: '127.0.0.1', port: 4874, strictPort: false, hmr: false, watch: null },
})
let browser, page
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
  page = await browser.newPage({
    viewport: { width: 320, height: 760 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(10000)
  const by = (name) => page.getByRole('button', { name, exact: true }).first()
  const tap = (name) => by(name).tap()
  const dialog = page.getByRole('dialog')
  const panel = page.locator('.court-panel')
  const target = page.locator('.court-target')
  const fit = async (width) => {
    await page.setViewportSize({ width, height: 760 })
    assert(
      await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('dialog[open],.court-panel[open]')].every(
          (el) => el.scrollWidth <= el.clientWidth + 1,
        ),
      ),
      'overflow at ' + width,
    )
  }
  async function place(x, y) {
    await target.scrollIntoViewIfNeeded()
    const box = await target.boundingBox()
    await target.tap({ position: { x: x * box.width, y: y * box.height } })
  }
  async function position(time) {
    const input = page.getByLabel('定位秒數')
    await input.fill(String(time))
    await input.press('Enter')
    await page.waitForFunction((t) => {
      const v = document.querySelector('.court-photo video')
      return (
        v &&
        !v.seeking &&
        Math.abs(v.currentTime - t) < 0.002 &&
        !document.querySelector('.court-target').disabled
      )
    }, time)
  }
  await page.goto(server.resolvedUrls.local[0])
  await by('紀錄庫').waitFor()
  const corners = [
    [0.3, 0.2],
    [0.7, 0.2],
    [0.9, 0.8],
    [0.1, 0.8],
  ]
  await page.evaluate(async (corners) => {
    const { courtTransform, courtLines } = await import('/src/court.ts')
    const { analyzeMotion } = await import('/src/motion.ts')
    const { load, saveAnalysis } = await import('/src/data.ts')
    const { player } = await load()
    const { image } = courtTransform(corners.map(([x, y]) => ({ x, y })))
    const width = 720,
      height = 480
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    const video = canvas.captureStream(24)
    const recorder = new MediaRecorder(video, { mimeType: 'video/webm;codecs=vp8' })
    const parts = []
    recorder.ondataavailable = (e) => parts.push(e.data)
    recorder.start()
    for (let i = 0; i < 55; i++) {
      ctx.fillStyle = '#0c453c'
      ctx.fillRect(0, 0, width, height)
      ctx.lineWidth = 3
      ctx.strokeStyle = 'white'
      for (const [x, y, u, v] of courtLines) {
        const a = image(x, y),
          b = image(u, v)
        ctx.beginPath()
        ctx.moveTo(a.x * width, a.y * height)
        ctx.lineTo(b.x * width, b.y * height)
        ctx.stroke()
      }
      ctx.fillStyle = 'yellow'
      ctx.fillRect(340 + i, 230, 10, 10)
      await new Promise((r) => setTimeout(r, 40))
    }
    await new Promise((r) => {
      recorder.onstop = r
      recorder.stop()
    })
    video.getTracks().forEach((t) => t.stop())
    const file = new Blob(parts, { type: 'video/webm' })
    const v = document.createElement('video')
    const url = URL.createObjectURL(file)
    await new Promise((resolve, reject) => {
      v.onloadedmetadata = resolve
      v.onerror = reject
      v.src = url
    })
    const duration = v.duration
    URL.revokeObjectURL(url)
    if (!Number.isFinite(duration) || duration < 2) throw Error('Invalid test recording')
    const frames = Array.from({ length: 24 }, (_, i) => {
      const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }))
      const x = 7 + i * 0.25,
        y = 38 - i * 0.45
      for (const j of [27, 28]) {
        const foot = x + (j === 27 ? -1 : 1)
        landmarks[j] = { ...image(foot, y - 1), visibility: 1 }
        landmarks[j + 2] = { ...image(foot, y + 0.45), visibility: 1 }
        landmarks[j + 4] = { ...image(foot, y - 0.45), visibility: 1 }
      }
      return { time: i / 12, landmarks: i === 12 ? null : landmarks }
    })
    const options = { width, height, stroke: 'footwork', hand: 'right', view: 'back' }
    const clip = {
      id: 'court-fixture',
      player: player.id,
      name: '測試場地',
      date: new Date().toISOString(),
      duration,
      start: 0,
      end: 2,
      rate: 12,
      notes: '',
      hits: [],
      tags: [],
      ambiguous: 0,
      options,
      hasVideo: true,
      report: analyzeMotion(frames, options),
    }
    await saveAnalysis({ clip, frames, file })
  }, corners)
  async function open() {
    await page.reload()
    await tap('紀錄庫')
    await page.locator('.cliprow').first().tap()
    await panel.locator('summary').tap()
  }
  await open()
  await tap('定位球場四角')
  await position(0.45)
  await fit(320)
  for (const p of corners) await place(...p)
  assert.equal(await target.locator('line').count(), 9)
  await tap('←')
  await tap('→')
  await tap('套用球場定位')
  await page.locator('.court-map').waitFor()
  assert.equal(await panel.locator('.court-map polyline').count(), 2)
  assert.match(await panel.innerText(), /23 \/ 24 張/)
  await tap('標記彈跳落點')
  await position(1.205)
  await tap('＋0.02 秒')
  await place(0.52, 0.47)
  await tap('成功')
  await page.getByLabel('彈跳落點備註').fill('反手')
  await fit(320)
  await tap('加入落點')
  await page.getByText('1.225 秒 · 成功').waitFor()
  await tap('編輯落點 1')
  await tap('失誤')
  await tap('更新落點')
  await page.getByText('1.225 秒 · 失誤').waitFor()
  await page.getByLabel('回看球場時間').fill('0.500')
  await panel.locator('.court-log button').first().tap()
  await page.waitForFunction(
    () => Math.abs(document.querySelector('.stage video').currentTime - 1.225) < 0.002,
  )
  for (const width of [320, 390, 520, 820, 1280]) await fit(width)
  await page.getByLabel(/在裝置保留整支原片/).uncheck()
  await tap('儲存紀錄')
  await by('已儲存').waitFor()
  const restored = await page.evaluate(async () => {
    const { load, getAnalysis, clipText } = await import('/src/data.ts')
    const { parseBackup } = await import('/src/restore.ts')
    const data = await load()
    const { clip, frames, file } = await getAnalysis(data.clips[0])
    const { clips } = parseBackup(
      JSON.stringify({
        ...data,
        version: 1,
        exportedAt: new Date().toISOString(),
        clips: [{ ...clip, frames }],
      }),
    )
    return { court: clips[0].clip.court, video: !!file, text: clipText(clip, frames) }
  })
  assert.equal(restored.video, false)
  for (let i = 0; i < 4; i++) {
    const { x, y } = restored.court.corners[i]
    assert(
      Math.abs(x - corners[i][0]) < 0.005 && Math.abs(y - corners[i][1]) < 0.005,
      'The frame moved during touch input',
    )
  }
  assert.equal(restored.court.bounces[0].note, '反手')
  assert(
    Math.abs(restored.court.bounces[0].x - 0.52) < 0.005 &&
      Math.abs(restored.court.bounces[0].y - 0.47) < 0.005,
  )
  assert.match(restored.text, /1\.225 秒.*失誤.*反手/)
  await open()
  await panel.locator('.court-map').waitFor()
  assert.equal(await panel.locator('.court-map polyline').count(), 2)
  assert.equal(await page.locator('.court-panel video').count(), 0)
  await tap('移除落點 1')
  await tap('確認移除')
  await tap('清除球場定位')
  await tap('確認清除定位')
  assert.equal(await panel.locator('.court-map').count(), 0)
  await tap('儲存紀錄')
  await by('已儲存').waitFor()
  console.log(
    'Controlled court, touch calibration, paths, seeking, edit, save, parse, reopen and remove passed',
  )
  if (process.env.COURT_FIXTURE) {
    await page.reload()
    await page.getByLabel('選擇影片').setInputFiles(process.env.COURT_FIXTURE)
    await page.waitForFunction(() => document.querySelector('.stage video')?.readyState >= 2)
    await page.getByLabel('起點（秒）').fill('25.2')
    await page.getByLabel('終點（秒）').fill('29.6')
    await page.getByLabel('分析項目').first().selectOption('volley')
    await tap('開始分析')
    await panel.locator('summary').waitFor({ timeout: 120000 })
    await panel.locator('summary').tap()
    const main = page.locator('.stage video')
    const start = await main.evaluate((v) => v.currentTime)
    await tap('定位球場四角')
    await position(26.415)
    await fit(390)
    await dialog.getByRole('button', { name: '關閉' }).tap()
    assert.equal(await main.evaluate((v) => v.currentTime), start)
    assert.equal(await page.locator('.court-photo video').count(), 0)
    console.log('Real clip inference, independent decoder, seek and dismissal passed')
  }
  assert.deepEqual(errors, [])
} catch (error) {
  if (page) {
    console.error(await page.locator('.court-panel, [role=alert]').allInnerTexts())
    console.error(
      await page
        .locator('.court-photo video')
        .evaluateAll((videos) =>
          videos.map((v) => [v.currentTime, v.seeking, v.readyState, v.error?.message]),
        ),
    )
  }
  throw error
} finally {
  await browser?.close()
  await server.close()
}
