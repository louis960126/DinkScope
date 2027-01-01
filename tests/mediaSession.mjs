import { preview } from 'vite'
import { chromium, _electron as electron } from 'playwright'
import { mkdir, mkdtemp, stat } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
const windows = process.argv.includes('--windows')
export async function withVideo(filename, run, match = false, fakeMedia = false) {
  const fixture = resolve(filename)
  await stat(fixture)
  const directory = await mkdtemp(resolve('.work/' + (windows ? 'windows-clips-' : 'chrome-clips-')))
  const downloads = resolve(directory, 'exports')
  await mkdir(downloads)
  let b, app, page, server, nativeDownloads
  try {
    if (windows) {
      const profile = resolve(directory, 'profile')
      await mkdir(profile)
      app = await electron.launch({
        executablePath: resolve('release/win-unpacked/DinkScope.exe'),
        args: ['--user-data-dir=' + profile],
        timeout: 30000,
      })
      page = await app.firstWindow()
      const metadata = await app.evaluate(({ app }) => ({
        packaged: app.isPackaged,
        profile: app.getPath('userData'),
        version: process.versions.electron,
      }))
      assert(metadata.packaged)
      assert.equal(resolve(metadata.profile), profile)
      await page.waitForURL('dinkscope://local/index.html')
      console.log('Packaged Electron', metadata.version, 'isolated run', basename(directory))
      // The app uses its normal Blob downloads. Redirect only this disposable
      // process's session and require confirmation from Electron's done event.
      nativeDownloads = await app.evaluateHandle(({ app, session }, folder) => {
        const completed = []
        app.setPath('downloads', folder)
        session.defaultSession.setDownloadPath(folder)
        session.defaultSession.on('will-download', (event, item) => {
          const name = item.getFilename()
          if (!/^DinkScope-(?:reel-[\da-f-]+\.(?:mp4|webm)|\d+\.(?:json|txt))$/i.test(name)) {
            event.preventDefault()
            completed.push({ name, state: 'unexpected filename' })
            return
          }
          item.setSavePath(folder + '\\' + name)
          item.once('done', (_event, state) => completed.push({ name, state, path: item.getSavePath() }))
        })
        return completed
      }, downloads)
    } else {
      await mkdir('test-results', { recursive: true })
      server = await preview({ preview: { host: '127.0.0.1', port: 4322, strictPort: false } })
      b = await chromium.launch({
        channel: process.env.BROWSER_CHANNEL || 'chrome',
        args: [
          '--enable-unsafe-swiftshader',
          ...(fakeMedia ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] : []),
        ],
      })
      page = await b.newPage({ viewport: { width: 1340, height: 960 }, locale: 'zh-TW' })
    }
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (/^(https?|wss?):/.test(r.url()) && (windows || !r.url().startsWith(server.resolvedUrls.local[0])))
        errors.push(r.url())
    })
    if (server) await page.goto(server.resolvedUrls.local[0])
    const label = (name) => page.getByLabel(name, { exact: true }).first()
    const btn = (name) => page.getByRole('button', { name, exact: true }).first()
    const click = async (name) => btn(name).click()
    const exportFile = async (name, pattern) => {
      if (nativeDownloads) {
        const index = (await nativeDownloads.jsonValue()).length
        await click(name)
        const deadline = Date.now() + 30000
        while (Date.now() < deadline) {
          const result = (await nativeDownloads.jsonValue())[index]
          if (result) {
            assert.equal(result.state, 'completed')
            assert.match(result.name, pattern)
            assert.equal(dirname(result.path), downloads)
            assert.equal(basename(result.path), result.name)
            return result.path
          }
          await wait(100)
        }
        throw Error('Electron download did not finish: ' + name)
      }
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), click(name)])
      const filename = download.suggestedFilename()
      assert.match(filename, pattern)
      const path = resolve(downloads, basename(filename))
      await download.saveAs(path)
      return path
    }
    page.setDefaultTimeout(15000)
    if (!windows) await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.context().setOffline(true)
    await page.reload()
    if (match) {
      await page
        .getByRole('button', { name: /整場比賽分析/ })
        .first()
        .click()
      await label('選擇比賽影片').setInputFiles(fixture)
    } else await label('選擇影片').setInputFiles(fixture)
    await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2)
    if (!match) await page.getByLabel('分析項目').first().selectOption('volley')
    await run({ page, windows, label, btn, click, nativeDownloads, exportFile })
    assert.deepEqual(errors, [])
  } catch (e) {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: resolve(directory, 'segments-fail.png'), fullPage: true }).catch(() => {})
      console.log('Failure in', directory, (await page.locator('body').innerText()).slice(-1200))
      console.log(
        'Visible alerts',
        await page.locator('[role="alert"],.toast,.seq-summary').allTextContents(),
      )
    }
    throw e
  } finally {
    if (app) {
      await app
        .evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy()))
        .catch(() => {})
      await app.close()
    }
    await b?.close()
    await server?.close()
  }
}
