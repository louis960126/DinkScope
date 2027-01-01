import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { readFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { portrait, distinctPoses } from '../../tests/portrait.mjs'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const hasSample = !process.argv.includes('--clean')
const output = '.work/form/trainer/'
mkdirSync(output, { recursive: true })
const url = pathToFileURL(
  resolve('release/DinkScope-' + version + (hasSample ? '-trainer.html' : '-trainer-clean.html')),
).href
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-background-networking', '--mute-audio', '--use-fake-device-for-media-stream'],
})
try {
  const p = await browser.newPage({
    viewport: { width: 1300, height: 890 },
    offline: true,
    serviceWorkers: 'block',
    acceptDownloads: false,
  })
  const errors = []
  p.setDefaultTimeout(7600)
  p.on('pageerror', (err) => {
    errors.push(err.message)
    console.log(err.message.slice(0, 230))
  })
  p.on('request', (r) => {
    if (!r.url().startsWith('blob:') && r.url() !== url) errors.push(r.url().slice(0, 120))
  })
  p.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text().slice(0, 185))
  })
  await p.addInitScript(() => {
    window.camera = []
    window.played = []
    window.volumes = []
    const gain = BaseAudioContext.prototype.createGain
    BaseAudioContext.prototype.createGain = function (...args) {
      const node = gain.apply(this, args)
      window.volumes.push(node)
      return node
    }
    window.rejections = []
    addEventListener('securitypolicyviolation', (e) => {
      if (e.blockedURI !== 'https://play.google.com')
        window.rejections.push([e.violatedDirective, e.blockedURI.slice(0, 60)])
    })
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.played.push([this.context.state, this.buffer.duration])
      return start.apply(this, args)
    }
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async (opts) => {
          window.camera.push(opts)
          if (window.movie) {
            const v = window.movie
            const canvas = document.createElement('canvas')
            canvas.width = v.videoWidth
            canvas.height = v.videoHeight
            const ctx = canvas.getContext('2d')
            await v.play()
            v.pause()
            v.currentTime = 1
            const stream = canvas.captureStream(24)
            window.stream = stream
            const timer = setInterval(() => {
              if (stream.getVideoTracks()[0].readyState === 'ended') {
                clearInterval(timer)
                URL.revokeObjectURL(v.src)
              } else ctx.drawImage(v, 0, 0)
            }, 40)
            return stream
          }
          throw new DOMException('offline test', 'NotAllowedError')
        },
      },
    })
  })
  const button = (name) => p.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const label = (name) => p.getByLabel(name, { exact: true })
  const shot = async (name, width = 390) => {
    await p.setViewportSize({ width, height: 855 })
    await p.waitForTimeout(225)
    await p.screenshot({ path: output + name + width + '.png', fullPage: true })
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width, name)
  }
  await p.goto(url)
  await button('即時陪練').first().waitFor()
  for (const w of [1300, 768, 390, 320]) await shot('home', w)
  const volume = label('教練音量')
  await volume.fill('70')
  await p.locator('.tr-samples button').first().click()
  await p.waitForFunction(() => window.played.length === 1)
  assert.ok(await p.evaluate(() => Math.abs(window.volumes.at(-1).gain.value - 0.7) < 0.001))
  await volume.fill('45')
  await p.waitForFunction(() => Math.abs(window.volumes.at(-1).gain.value - 0.45) < 0.005)
  await p.locator('.tr-samples button').first().click()
  if (hasSample && !process.argv.includes('--camera')) {
    await click('用範例試三拍')
    await button('開始影片比對').waitFor()
    await p.waitForFunction(() => document.querySelector('.fc-video video')?.duration > 12)
    await shot('sample')
    assert.equal(await label('練習球種').inputValue(), 'serve')
    await click('開始影片比對')
    await p.locator('.fc progress,.fb,[role="alert"]').first().waitFor()
    try {
      await label('選擇揮拍').waitFor({ timeout: 28000 })
    } catch (e) {
      console.log((await p.locator('main').innerText()).slice(0, 520))
      throw e
    }
    assert.equal(await label('選擇揮拍').locator('option').count(), 3)
    await p.locator('.fr-turn[data-turn="through"]').filter({ hasText: '送拍時肩髖都有轉動' }).waitFor()
    await click('動作標記開')
    for (const [name, at] of [
      ['看拉拍時的肩髖', 10.933],
      ['看送拍時的肩髖', 11.4],
    ]) {
      await click(name)
      await p.waitForFunction((t) => {
        const v = document.querySelector('.fc-video video')
        return !v.seeking && v.paused && Math.abs(v.currentTime - t) < 0.075
      }, at)
      assert.equal(await button(name).getAttribute('aria-current'), 'true')
      for (const axis of ['shoulders', 'hips'])
        await p.locator('.fc-video [data-axis="' + axis + '"]').waitFor()
    }
    await click('聽轉身提示')
    await p.waitForFunction(() => window.played.length === 2)
    await click('停止語音')
    await click('選這拍做對照')
    await click('上一拍')
    await p.locator('.wp-difference').waitFor()
    assert.equal(await p.locator('.tc svg').count(), 4)
    assert.match(await p.locator('.tc-other').innerText(), /第 3 拍/)
    await p.locator('.tc').evaluate((el) => el.scrollIntoView({ block: 'end' }))
    await p.waitForFunction(
      () =>
        document.querySelector('.tc').getBoundingClientRect().top >=
        document.querySelector('.lc-panel').getBoundingClientRect().bottom,
    )
    await p.locator('.tc').screenshot({ path: output + 'two-swings.png' })
    await shot('comparison', 320)
    await shot('comparison', 1250)
    await click('並排看示範')
    await p.locator('.fc-guide .sg-wrist').waitFor()
    const frame = p.locator('.fc-guide small')
    assert.equal(await frame.innerText(), '示意 · 轉折')
    assert.equal(await p.locator('.fc-phases button').count(), 3)
    assert.match(await p.locator('.fc-explain').innerText(), /無法判斷觸球時刻/)
    const poses = []
    const seeks = []
    for (const [name, phase, step] of [
      ['拉拍起點', '拉拍', 0],
      ['轉折', '轉折', 1],
      ['送拍結束', '結束', 3],
    ]) {
      await click(name)
      await p.waitForFunction(
        (t) => document.querySelector('.fc-guide small')?.textContent.includes(t),
        phase,
      )
      poses.push(await portrait(p, 'serve', step, false, '.fc-guide'))
      seeks.push(await p.locator('.fc-video video').evaluate((video) => video.currentTime))
    }
    // The contact picture illustrates part of the forward swing. Only the
    // wrist-based landmarks have seek buttons and labels.
    const [, turn, finish] = seeks
    assert.ok(finish > turn)
    for (const [fraction, pose] of [
      [0.1, 1],
      [0.5, 2],
      [0.85, 3],
    ]) {
      await p.locator('.fc-video video').evaluate(
        (video, t) => {
          video.currentTime = t
        },
        turn + (finish - turn) * fraction,
      )
      await p.locator(`.fc-guide .sg-player[data-pose="${pose}"][data-stage="${pose}"]`).waitFor()
      assert.equal(await frame.innerText(), '示意 · 送拍')
      if (pose === 2) poses.push(await portrait(p, 'serve', 2, false, '.fc-guide'))
    }
    distinctPoses(poses)
    await click('轉折')
    for (const w of [320, 390, 768, 1250]) {
      await shot('side', w)
      await p.locator('.lc-panel').screenshot({ path: output + 'player' + w + '.png' })
    }
    await click('慢放第 2 拍')
    await p.waitForFunction(() => document.querySelector('.fc-guide small')?.textContent.includes('送拍'))
    await p.waitForFunction(() => document.querySelector('.fc-video video')?.paused, undefined, {
      timeout: 12000,
    })
    assert.equal(await frame.innerText(), '示意 · 未同步')
    assert.equal(await p.locator('.fc-guide svg').count(), 0)
    await click('轉折')
    await click('並排看示範')
    await click('下一個手腕位置')
    await click('聽預備提示')
    await p.waitForFunction(() => window.played.length === 3)
    await click('停止語音')
    await click('慢放這一拍')
    await p.waitForFunction(() => !document.querySelector('.fc-video video').paused)
    await p.waitForFunction(() => document.querySelector('.fc-video video').paused, undefined, {
      timeout: 12500,
    })
    await click('加入訓練計畫')
    await button('已在訓練計畫').waitFor()
    await click('回陪練')
    await button('清除對照').waitFor()
    await click('返回')
    await p.locator('.tr-notes article').waitFor()
  }
  await click('匯入練習影片')
  const original = '.work/form/fixtures/black.mp4'
  if (existsSync(original) && !process.argv.includes('--camera')) {
    await label('練習影片').setInputFiles(original)
    await label('練習球種').selectOption('serve')
    await click('開始影片比對')
    await label('選擇揮拍').waitFor({ timeout: 25000 })
    assert.equal(await label('選擇揮拍').locator('option').count(), 1)
  }
  await click('回陪練')
  await click('返回')
  await click('即時陪練')
  assert.equal(await volume.inputValue(), '45')
  await click('反手')
  const demo = []
  for (const [stage, action] of ['預備', '拉拍', '擊球', '送拍'].entries()) {
    await click(action)
    demo.push(await portrait(p, 'backhand', stage, false))
  }
  distinctPoses(demo)
  // A single correction should replace the running animation and select the
  // same pose as the offline guide, even when the previous pose was different.
  await p.locator('.fr-samples summary').click()
  await click('播放示範')
  await button('停止示範').waitFor()
  const samples = p.locator('.fr-samples button')
  for (const [cue, pose] of [
    ['反手拉拍，再放低一點。', 1],
    ['反手，往前上方送。', 3],
    ['預備時，手抬到腰和胸之間。', 0],
  ]) {
    const before = await p.evaluate(() => window.played.length)
    await samples.filter({ hasText: cue }).click()
    await p.waitForFunction((n) => window.played.length > n, before)
    assert.equal(await p.locator('.lc-instruction b').innerText(), cue)
    assert.equal(await p.locator('.sg-player').getAttribute('data-pose'), String(pose))
    assert.equal(await button('停止示範').count(), 0)
  }
  await click('擊球')
  assert.equal(await p.locator('.fr-samples [aria-pressed="true"]').count(), 0)
  assert.equal(await p.locator('.sg-player').getAttribute('data-pose'), '2')
  await p.locator('.fr-samples summary').click()
  await click('預備')
  await click('聽轉身示範')
  await p.locator('.lc-instruction b').filter({ hasText: '肩膀跟髖部一起轉' }).waitFor()
  await p.locator('.lc-instruction b').filter({ hasText: '拿拍的肩膀朝前' }).waitFor()
  await p.locator('.lc-instruction b').filter({ hasText: '身體順勢轉回來' }).waitFor()
  assert.equal(await button('送拍').getAttribute('aria-pressed'), 'true')
  await click('停止轉身示範')
  await click('聽轉身示範')
  await click('預備')
  await button('聽轉身示範').waitFor()
  assert.equal(await button('預備').getAttribute('aria-pressed'), 'true')
  await click('丁克球')
  await click('單手反手丁克')
  await label('每組目標').selectOption('five')
  await label('檢查預備站距').check()
  await shot('setup')
  assert.equal(await p.evaluate(() => window.camera.length), 0)
  await click('開啟相機，開始陪練')
  await p.waitForFunction(() => window.camera.length === 1)
  assert.equal(await p.evaluate(() => window.camera[0].audio), false)
  await p.locator('[role="alert"]').first().waitFor()
  const upper = '.work/form/stance/upper.mp4'
  if (hasSample && existsSync(upper)) {
    await p.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'file'
      input.id = 'test-upper'
      input.hidden = true
      document.body.append(input)
    })
    await p.locator('#test-upper').setInputFiles(upper)
    await p.evaluate(async () => {
      const v = document.createElement('video')
      const input = document.getElementById('test-upper')
      v.src = URL.createObjectURL(input.files[0])
      v.muted = true
      await new Promise((ok, fail) => {
        v.onloadeddata = ok
        v.onerror = fail
      })
      window.movie = v
      input.remove()
    })
    const before = await p.evaluate(() => window.played.length)
    await click('開啟相機，開始陪練')
    await p
      .locator('.lc-said')
      .filter({ hasText: '讓雙腳入鏡' })
      .waitFor({ timeout: 24000 })
      .catch(async (e) => {
        console.log(
          await p.evaluate(() => [
            document.querySelector('main').innerText.slice(0, 520),
            window.camera.length,
            window.rejections,
            window.stream?.getVideoTracks().map((t) => [t.readyState, t.muted]),
            window.played,
          ]),
        )
        throw e
      })
    await p.waitForFunction((n) => window.played.length >= n + 2, before)
    await shot('live', 390)
    await click('結束陪練')
    await p.waitForFunction(() => window.stream.getVideoTracks()[0].readyState === 'ended')
    assert.equal(await p.evaluate(() => window.camera[1].audio), false)
  }
  const blocked = await p.evaluate(() => window.rejections)
  assert.deepEqual(
    blocked.filter(
      ([kind, url]) => kind !== 'connect-src' || !url.startsWith('https://odml.pa.googleapis.com/v1/log'),
    ),
    [],
  )
  await p.reload()
  await button('即時陪練').first().waitFor()
  assert.equal(await p.locator('.tr-notes article').count(), 0)
  assert.equal(await volume.inputValue(), '100')
  assert.deepEqual(errors, [])
  console.log('PASS offline trainer', version, hasSample ? 'with sample' : 'empty')
} finally {
  await browser.close()
}
