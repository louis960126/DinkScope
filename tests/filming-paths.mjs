import assert from 'node:assert/strict'
import { mkdtemp, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium, _electron as electron } from 'playwright'
import { preview } from 'vite'

const windows = process.argv.includes('--windows')
const dir = resolve('.work/film/halfcheck')
const pair = resolve(dir, 'duo-long.mp4')
const solo = resolve('.work/film/takes/solo/volley.mp4')
await Promise.all([stat(pair), stat(solo)])
const temp = await mkdtemp(resolve(dir, 'filming-'))
let app, browser, server, page
try {
  // Start at the home screen to exercise the real file chooser and its mode.
  if (windows) {
    const profile = resolve(temp, 'profile')
    app = await electron.launch({
      executablePath: resolve('release/win-unpacked/DinkScope.exe'),
      args: ['--user-data-dir=' + profile, '--force-device-scale-factor=1'],
      timeout: 45000,
    })
    const info = await app.evaluate(({ app }) => ({
      packaged: app.isPackaged,
      profile: app.getPath('userData'),
      version: app.getVersion(),
    }))
    assert(info.packaged)
    assert.equal(resolve(info.profile), profile)
    console.log('Windows packaged', info.version)
    page = await app.firstWindow()
    await page.waitForURL('dinkscope://local/index.html')
  } else {
    server = await preview({ preview: { host: '127.0.0.1', port: 4338, strictPort: false } })
    browser = await chromium.launch({
      channel: process.env.BROWSER_CHANNEL || 'chrome',
      args: ['--enable-unsafe-swiftshader'],
    })
    page = await browser.newPage({ viewport: { width: 1340, height: 920 }, locale: 'zh-TW' })
  }
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^(https?|wss?):/.test(r.url()) && (windows || !r.url().startsWith(server.resolvedUrls.local[0])))
      errors.push(r.url())
  })
  const btn = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = (name) => btn(name).click()
  const field = (name) => page.getByLabel(name).first()
  const home = async () => {
    await btn('匯入影片').waitFor()
    await btn(/半場雙人/).waitFor()
    await btn(/側拍動作/).waitFor()
  }
  const ready = () =>
    page.waitForFunction(() => {
      const video = document.querySelector('video')
      return video?.readyState >= 2 && !video.seeking
    })
  const choose = async (name, file) => {
    const picker = page.waitForEvent('filechooser')
    await click(name)
    const chooser = await picker
    assert.equal(chooser.isMultiple(), false)
    assert.equal(
      await chooser.element().getAttribute('aria-label'),
      name === '匯入比賽影片' ? '選擇比賽影片' : '選擇影片',
    )
    await chooser.setFiles(file)
    await ready()
  }
  const fit = async () => {
    const width = await page.evaluate(async () => {
      await document.fonts.ready
      return [innerWidth, document.documentElement.scrollWidth]
    })
    assert(width[1] <= width[0], 'Page overflow ' + width.join(' / '))
    if (!windows) assert.equal(width[0], 320)
  }
  const preset = async (stroke, view) => {
    await field('分析項目').waitFor()
    assert.equal(await field('分析項目').inputValue(), stroke)
    assert.equal(await field('拍攝方向').inputValue(), view)
    await fit()
  }
  const fileInfo = () =>
    page
      .locator('video')
      .first()
      .evaluate(async (v) => {
        // The two pages may create different blob URLs for the same local file.
        if (!v.currentSrc.startsWith('blob:')) throw Error('Expected a local video blob')
        const bytes = await (await fetch(v.currentSrc)).arrayBuffer()
        const digest = await crypto.subtle.digest('SHA-256', bytes)
        return [v.videoWidth, v.videoHeight, v.duration, ...new Uint8Array(digest)]
      })
  if (server) {
    await page.goto(server.resolvedUrls.local[0])
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.setViewportSize({ width: 320, height: 860 })
  }
  await page.context().setOffline(true)
  await page.reload()
  await home()
  await fit()
  await choose(/側拍動作/, solo)
  await preset('drive', 'side')
  await click('返回')
  await home()
  await choose(/半場雙人/, pair)
  await preset('footwork', 'back')
  const source = await fileInfo()
  assert.deepEqual(source.slice(0, 3), [488, 196, 4])
  await click('返回')
  await home()

  await click(/整場比賽分析/)
  await choose('匯入比賽影片', pair)
  assert.deepEqual(await fileInfo(), source)
  const start = '0.5',
    end = '3.8'
  await field('起點（秒）').fill(start)
  await field('終點（秒）').fill(end)
  await fit()
  await click('改用半場雙人')
  await ready()

  const note = '左側搭檔回位，先穩住重心。'
  const marks = page.locator('button[aria-label="移除擊球標記"]')
  const rally = page.locator('button.rly-expand')
  const saved = ['左側搭檔步法', '右側搭檔步法']
  for (const [index, name] of saved.entries()) {
    await preset('footwork', 'back')
    assert.equal(await field('紀錄名稱').inputValue(), '半場練習 · 搭檔 ' + (index + 1))
    assert.deepEqual(await fileInfo(), source)
    assert.equal(Number(await field('起點（秒）').inputValue()), +start)
    assert.equal(Number(await field('終點（秒）').inputValue()), +end)
    if (index === 0) await click('框選球員')
    const overlay = page.locator('.screen .crop')
    await overlay.waitFor()
    assert.equal(await page.locator('.screen .box').count(), 0)
    await fit()
    await overlay.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const box = await overlay.boundingBox()
    const [left, right] = index === 0 ? [0.077, 0.524] : [0.535, 0.952]
    await page.mouse.move(box.x + left * box.width, box.y + 0.005 * box.height)
    await page.mouse.down()
    await page.mouse.move(box.x + right * box.width, box.y + 0.989 * box.height, { steps: 15 })
    await page.mouse.up()
    await page.locator('.screen .box').waitFor()
    await field('紀錄名稱').fill(name)
    await click('分析框選球員')
    await page.getByRole('heading', { name: '動作分析報告' }).waitFor({ timeout: 120000 })
    const quality = await page.locator('.quality').first().innerText()
    const coverage = quality.match(/(\d+)\s*\/\s*(\d+) 張有可用姿態/)
    // 3.3 seconds sampled at the standard 12 Hz gives 40 observations.
    assert(coverage && Number(coverage[2]) === 40 && Number(coverage[1]) >= 20, quality)
    assert((await page.locator('.metric').count()) > 0, 'Missing footwork measurements')
    console.log(name, coverage[0])
    assert.equal(await field('教練筆記').inputValue(), '')
    assert.equal(await marks.count(), 0)
    assert.equal(await rally.count(), 0)
    await field('影片時間').fill('2.7')
    await ready()
    await page.locator('.skeleton line').first().waitFor({ state: 'attached' })
    const center = await page.locator('svg.skeleton').evaluate((el) => {
      const x = Array.from(el.querySelectorAll('line'), (n) => Number(n.getAttribute('x1')))
      return x.reduce((a, b) => a + b, 0) / x.length / el.viewBox.baseVal.width
    })
    assert(center > left && center < right, 'Skeleton outside selected player: ' + center)
    await fit()
    if (index === 0) {
      assert(await btn('分析另一位搭檔').isDisabled())
      await field('教練筆記').fill(note)
      await click('標記擊球')
      await marks.waitFor()
      await click('延續')
      await rally.waitFor()
      assert.match(await rally.innerText(), /統計與回放 · 1 拍/)
    }
    await click('儲存紀錄')
    await btn('已儲存').waitFor()
    if (index === 0) {
      await click('分析另一位搭檔')
      await overlay.waitFor()
    }
  }

  await page.reload()
  await home()
  await click('紀錄庫')
  await btn('影片分析 2').waitFor()
  const records = page.locator('button.cliprow')
  assert.deepEqual((await records.locator('b').allTextContents()).sort(), [...saved].sort())
  await fit()
  for (const [i, name] of saved.entries()) {
    await records.filter({ hasText: name }).click()
    await field('教練筆記').waitFor()
    assert.equal(await field('教練筆記').inputValue(), i === 0 ? note : '')
    assert.equal(await marks.count(), i === 0 ? 1 : 0)
    assert.equal(await rally.count(), i === 0 ? 1 : 0)
    await click('返回')
    await btn('影片分析 2').waitFor()
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS offline filming entry points, same video and range, two independent player reports',
    windows ? 'Windows' : 'Chrome 320px',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error(temp, (await page.locator('body').innerText()).slice(0, 750))
    await page.screenshot({ path: resolve(temp, 'failure.png'), timeout: 10000 }).catch(() => {})
  }
  throw error
} finally {
  if (app) {
    await app
      .evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy()))
      .catch(() => {})
    await app.close()
  }
  await browser?.close()
  await server?.close()
}
