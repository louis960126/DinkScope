import { _electron as electron } from 'playwright'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { coachCues } from '../src/coachCues.ts'
import { motion } from '../src/formPlaylist.ts'
await mkdir('test-results', { recursive: true })
await mkdir('.work', { recursive: true })
const profile = await mkdtemp(resolve('.work/windows-'))
const fixture = process.env.DINKSCOPE_FIXTURE || resolve('.work/pickleball.webm')
const app = await electron.launch({
  executablePath: resolve('release/win-unpacked/DinkScope.exe'),
  args: ['--user-data-dir=' + profile, '--mute-audio'],
  timeout: 30000,
})
try {
  const p = await app.firstWindow()
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 220))
  })
  p.on('pageerror', (e) => console.error(e))
  p.setDefaultTimeout(15000)
  await p.getByText('匯入影片', { exact: true }).waitFor()
  console.log('Packaged Windows application', p.url(), await p.title())
  const click = async (name) => p.getByRole('button', { name, exact: true }).first().click()
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: 'test-results/windows.png' })
  await p.evaluate(() => {
    window.captureRequests = 0
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = async () => {
        window.captureRequests++
        throw new DOMException('Windows practice test', 'NotAllowedError')
      }
    }
  })
  await click('動作練習')
  const guide = p.getByRole('group', { name: '示範動作拆解' })
  await guide.waitFor()
  assert.equal(await p.getByRole('button', { name: /開啟相機|相機四拍|個人回位/ }).count(), 0)
  const pressed = async (name) =>
    assert.equal(
      await p.getByRole('button', { name, exact: true }).getAttribute('aria-pressed'),
      'true',
      name,
    )
  await pressed('正手')
  await pressed('開放式')
  await click('跨步式')
  assert.equal(await p.locator('.sg-player').getAttribute('data-stance'), 'step')
  await click('開放式')
  assert.equal(await p.locator('.sg-player').getAttribute('data-stance'), 'open')
  await p.screenshot({ path: 'test-results/windows-coach.png' })
  const samples = p.locator('details.fr-samples')
  const counts = {}
  for (const [stroke, draw, key] of [
    ['正手', '拉拍', 'forehand'],
    ['反手', '拉拍', 'backhand'],
    ['發球', '手放低', 'serve'],
    ['丁克球', '小幅拉拍', 'dink'],
    ['單手反手丁克', '小幅拉拍', 'backDink'],
  ]) {
    await click(stroke)
    await pressed(stroke)
    if (key === 'dink') await pressed('正手丁克')
    if (key === 'backDink') await pressed('丁克球')
    await pressed('預備')
    for (const [i, name] of ['預備', draw, '擊球', '送拍'].entries()) {
      await guide.getByRole('button', { name, exact: true }).click()
      await pressed(name)
      assert.equal(await p.locator('.sg-player').getAttribute('data-pose'), String(i))
    }
    const summary = samples.locator('summary')
    assert.match(await summary.innerText(), /台灣華語.*試聽教練口令/)
    await summary.click()
    const clips = samples.getByRole('button')
    const expected = motion[key]
    counts[key] = await clips.count()
    assert.equal(counts[key], expected.length, stroke)
    for (const [i, [id, title]] of expected.entries()) {
      const text = await clips.nth(i).innerText()
      assert(text.includes(title) && text.includes(coachCues[id]), id)
    }
    await summary.click()
  }
  console.log('Taiwan Mandarin preview counts', JSON.stringify(counts))
  const hand = p.getByRole('combobox', { name: '持拍手' })
  await hand.selectOption('left')
  await pressed('預備')
  await p.getByRole('img', { name: /^左手單手反手丁克/ }).waitFor()
  await hand.selectOption('right')
  await p.getByRole('img', { name: /^右手單手反手丁克/ }).waitFor()
  await p.screenshot({ path: 'test-results/windows-back-dink.png' })
  await click('四拍跟練')
  await p.waitForFunction(() => {
    const track = document.querySelector('audio.rhythm-track')
    return track && !track.paused && track.duration === 30 && track.currentTime > 0
  })
  await click('停止四拍跟練')
  assert(await p.locator('audio.rhythm-track').evaluate((track) => track.paused))
  console.log('Five strokes, four poses, both hands, two forehand stances and four-beat playback verified.')
  await click('發球')
  await click('用練習影片比對')
  await p.getByRole('heading', { name: '練習影片比對' }).waitFor()
  await p.getByRole('button', { name: '選擇練習影片' }).waitFor()
  assert.equal(await p.getByRole('combobox', { name: '練習球種' }).inputValue(), 'serve')
  assert.equal(await p.getByRole('combobox', { name: '持拍手' }).inputValue(), 'right')
  const mirror = p.getByRole('checkbox', { name: '還原自拍鏡像' })
  await mirror.check()
  await mirror.uncheck()
  const compare = p.getByRole('button', { name: '開始影片比對' })
  assert(await compare.isDisabled())
  await p.screenshot({ path: 'test-results/windows-form-clip.png' })
  // Optional public QA material stays outside the application and source packages.
  const serve = resolve('.work/form/fixtures/black.mp4')
  if (existsSync(serve)) {
    await p.getByLabel('練習影片', { exact: true }).setInputFiles(serve)
    await compare.click()
    const chart = p.getByRole('group', { name: '本拍手腕路徑' })
    await chart.waitFor({ timeout: 90000 })
    await chart.screenshot({ path: 'test-results/windows-wrist-path.png' })
    const slider = chart.getByRole('slider')
    const video = p.locator('.fc-video video')
    assert(await video.evaluate((el) => el.muted))
    await slider.press('Home')
    await p.waitForFunction(() => !document.querySelector('.fc-video video').seeking)
    const first = await video.evaluate((el) => el.currentTime)
    await slider.press('End')
    await p.waitForFunction((t) => document.querySelector('.fc-video video').currentTime > t, first)
    await p.getByRole('button', { name: '慢放這一拍' }).waitFor()
    console.log('Local serve clip, wrist chart and source time seeking verified.')
  }
  await click('回動作練習')
  await pressed('發球')
  assert.equal(await p.evaluate(() => window.captureRequests), 0)
  console.log('Practice video entry, hand, stroke, mirror setting and return verified.')
  // Decode through the packaged local protocol without using the camera or speakers.
  const cues = Object.keys(coachCues)
  await p.evaluate(async (names) => {
    const decoder = new OfflineAudioContext(1, 1, 24000)
    for (const name of names) {
      const url = new URL('./coach/' + name + '.wav', document.baseURI)
      const response = await fetch(url)
      if (!response.ok) throw Error('Missing ' + url)
      const clip = await decoder.decodeAudioData(await response.arrayBuffer())
      if (!clip.length) throw Error('Empty ' + url)
    }
  }, cues)
  console.log('Decoded', cues.length, 'packaged coach prompts.')
  await click('返回')
  await click('拍攝指南')
  await p.getByRole('dialog').waitFor()
  await p.screenshot({ path: 'test-results/windows-guide.png' })
  await click('關閉')
  await click('球員分級')
  await p.getByLabel('評估賽制').selectOption('doubles')
  await p.locator('button.anchor').nth(3).click()
  await p.screenshot({ path: 'test-results/windows-grade.png' })
  for (let i = 1; i < 8; i++) await p.locator('button.anchor').nth(3).click()
  await click('儲存評估')
  await p.getByRole('button', { name: '已儲存' }).first().waitFor()
  await p.getByRole('button', { name: '加入訓練計畫' }).first().click()
  await p.getByText('已加入訓練計畫', { exact: true }).waitFor()
  await click('訓練計畫')
  await p.getByRole('button', { name: '完成練習' }).first().waitFor()
  await p.getByText('已加入訓練計畫', { exact: true }).waitFor({ state: 'detached' })
  await p.screenshot({ path: 'test-results/windows-practice.png' })
  await click('分析室')
  if (existsSync(fixture)) {
    await p.getByLabel('選擇影片').setInputFiles(fixture)
    await p.waitForFunction(() => document.querySelector('video')?.readyState >= 2)
    await p.getByLabel('起點（秒）').fill('25.2')
    await p.getByLabel('終點（秒）').fill('29.6')
    await p.getByLabel('分析項目').selectOption('volley')
    await p.getByText('開始分析', { exact: true }).click()
    await p.getByText('動作分析報告', { exact: true }).waitFor({ timeout: 90000 })
    const m = await p.locator('.metric').allTextContents()
    console.log(await p.locator('.quality').innerText(), m)
    assert(m.length >= 3)
    await p.screenshot({ path: 'test-results/windows-report.png' })
    await p.getByText('儲存紀錄', { exact: true }).first().click()
    await p.getByText('已儲存', { exact: true }).first().waitFor()
    await p.reload()
    await p.getByText('紀錄庫', { exact: true }).click()
    await p.getByText('骨架', { exact: true }).first().click()
    await p.getByText('骨架回放 · 未保存原片', { exact: true }).waitFor()
    console.log('Saved report and pose-only replay verified.')
  } else console.warn('No fixture, launch only.')
} finally {
  // A failed test can leave unsaved changes and a native beforeunload prompt.
  await app
    .evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy()))
    .catch(() => {})
  await app.close()
}
