// Run only against an isolated test-player backup produced by the Android QA emulator.
import { _electron as electron } from 'playwright'
import { readFile, mkdtemp } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

const file = resolve('.work/and-transfer.json')
const bytes = await readFile(file)
assert(bytes.length > 768 * 1024, 'Use the emulator fixture which requires multiple bridge chunks')
const data = JSON.parse(bytes.toString('utf8'))
assert.equal(data.version, 1)
const clip = data.clips.find((c) => c.sourceId && c.report.usableFrames >= 25 && c.report.metrics.length)
assert(clip)
const profile = await mkdtemp(resolve('.work/transfer-profile-'))
const app = await electron.launch({
  executablePath: resolve('release/win-unpacked/DinkScope.exe'),
  args: ['--user-data-dir=' + profile],
  timeout: 30000,
})
try {
  const page = await app.firstWindow()
  assert.equal(resolve(await app.evaluate(({ app }) => app.getPath('userData'))), profile)
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(12000)
  await click('球員管理')
  await page.getByLabel('選擇球員備份').setInputFiles(file)
  await click('確認還原')
  await page.getByText('已還原為獨立球員').waitFor()
  await page.reload()
  await click('紀錄庫')
  await page.getByRole('button', { name: '影片分析 ' + data.clips.length, exact: true }).waitFor()
  await page.getByText(clip.name, { exact: true }).first().click()
  await page.getByText('骨架回放 · 未保存原片', { exact: true }).waitFor()
  const quality = await page.locator('.quality').innerText()
  assert(quality.includes(clip.report.usableFrames + ' / ' + clip.frames.length))
  assert.equal(await page.locator('.metric').count(), clip.report.metrics.length)
  await page.locator('.metric').first().click()
  await page.locator('.skeleton').waitFor()
  assert.deepEqual(errors, [])
  console.log('Android to Windows backup, reopen and replay passed', {
    bytes: bytes.length,
    clips: data.clips.length,
    quality,
  })
} finally {
  await app
    .evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy()))
    .catch(() => {})
  await app.close()
}
