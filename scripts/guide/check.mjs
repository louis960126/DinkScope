import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve, join } from 'node:path'
import { readFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { portrait, distinctPoses } from '../../tests/portrait.mjs'
import { coachCues } from '../../src/coachCues.ts'
import { motion, setup, framing, stanceLines, guidedList } from './playlist.mjs'
const out = resolve('.work/form/guide')
mkdirSync(out, { recursive: true })
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const url = pathToFileURL(resolve('release', 'DinkScope-' + version + '-form.html')).href
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--mute-audio', '--disable-background-networking', '--use-fake-device-for-media-stream'],
})
try {
  const p = await b.newPage({
    offline: true,
    serviceWorkers: 'block',
    viewport: { width: 1320, height: 890 },
  })
  const errors = []
  p.setDefaultTimeout(5600)
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.error(m.text().slice(0, 150))
    }
  })
  p.on('request', (r) => {
    if (!/^(file|blob|data):/.test(r.url())) errors.push(r.url())
  })
  await p.addInitScript(() => {
    const createURL = URL.createObjectURL.bind(URL)
    URL.createObjectURL = (blob) => {
      if (blob.type === 'audio/wav') window.track = blob
      return createURL(blob)
    }
    window.captures = 0
    window.events = []
    window.live = 0
    window.max = 0
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: () => {
          window.captures++
          throw Error('No camera')
        },
      },
    })
    for (const k of ['playing', 'pause', 'ended', 'error'])
      window.addEventListener(
        k,
        (e) => {
          if (e.target.tagName !== 'AUDIO') return
          const a = e.target
          window.events.push([k, a.duration, a.currentTime])
          window.max = Math.max(
            window.max,
            [...document.querySelectorAll('audio')].filter((a) => !a.paused).length,
          )
        },
        true,
      )
  })
  await p.goto(url)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const tap = (name) => button(name).click()
  const cue = (id) => p.locator('[data-id="' + id + '"]')
  const waitPlaying = (id) =>
    p.waitForFunction(
      (id) =>
        document.querySelector('audio')?.currentTime > 0.018 &&
        document.querySelector('[data-id="' + id + '"]')?.getAttribute('aria-pressed') === 'true',
      id,
    )
  const stopped = async () =>
    assert(
      await p.evaluate(
        () =>
          document.querySelector('audio').paused &&
          !document.querySelector('.cue[aria-pressed="true"]') &&
          !document.querySelector('[aria-label="停止示範"]'),
      ),
    )
  const frame = (name) =>
    p.screenshot({ path: join(out, name + '.png'), fullPage: true, animations: 'disabled' })
  const dinkChoices = p.getByRole('group', { name: '丁克打法' })
  const selected = async (name) => assert.equal(await button(name).getAttribute('aria-pressed'), 'true', name)
  const keys = {
    正手: 'forehand',
    反手: 'backhand',
    發球: 'serve',
    正手丁克: 'dink',
    單手反手丁克: 'backDink',
  }
  const checkPose = async (width, name, phase) => {
    const layout = await p.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      overflow: [...document.querySelectorAll('button')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.innerText),
      hand: document.querySelector('.hands [aria-pressed="true"]').textContent,
    }))
    assert.equal(layout.width, width)
    assert.deepEqual(layout.overflow, [])
    assert.ok(['左手', '右手'].includes(layout.hand))
    return portrait(p, keys[name], phase, layout.hand === '左手')
  }
  await button('正手').waitFor()
  assert.equal(await p.locator('.picker button').count(), 4)
  assert.equal(await dinkChoices.count(), 0)
  for (const [width, height] of [
    [1320, 890],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 700],
  ]) {
    await p.setViewportSize({ width, height })
    await frame('layout' + width)
    await selected('開放式')
    await tap('擊球')
    const open = await checkPose(width, '正手', 2)
    await tap('跨步式')
    await selected('跨步式')
    const step = await checkPose(width, '正手', 2)
    assert.notEqual(step.hash, open.hash, 'switch must change the actual artwork')
    assert.match(await p.locator('.tip p').innerText(), /左腳/)
    await frame('step' + width)
    await tap('反手')
    assert.equal(await button('跨步式').count(), 0)
    await tap('正手')
    await selected('跨步式')
    await tap('左手')
    await tap('擊球')
    assert.match(await p.locator('.tip p').innerText(), /右腳/)
    assert.equal((await checkPose(width, '正手', 2)).hash, step.hash)
    await tap('開放式')
    await tap('右手')
    for (const [i, name] of ['正手', '反手', '發球', '正手丁克', '單手反手丁克'].entries()) {
      if (name === '正手丁克') await tap('丁克球')
      await tap(name)
      assert.equal(await dinkChoices.count(), i >= 3 ? 1 : 0)
      if (i >= 3) {
        await selected('丁克球')
        await selected(name)
        if (i === 4) await selected('左手')
      }
      await tap(i % 2 ? '左手' : '右手')
      const poses = []
      for (const phase of [1, 2, 3, 0]) {
        await p.locator('.sg-step').nth(phase).click()
        assert.equal(await p.locator('.sg-step').nth(phase).getAttribute('aria-pressed'), 'true')
        poses.push(await checkPose(width, name, phase))
        if (i === 4 && phase === 1) await frame('backDink' + width)
      }
      distinctPoses(poses)
    }
    await tap('左手')
    await tap('小幅拉拍')
    await checkPose(width, '單手反手丁克', 1)
    await selected('單手反手丁克')
    if (width === 390) await frame('backDinkLeft')
    await tap('正手')
    await tap('右手')
    console.log('viewport', width)
  }
  if (!process.argv.includes('--layout')) {
    // Check the clock against the actual sound track, even if a rendering frame was dropped.
    const timed = p.locator('.timed')
    const audio = p.locator('audio')
    for (const [index, stroke] of ['正手', '正手', '反手', '發球', '正手丁克', '單手反手丁克'].entries()) {
      if (index === 4) await tap('丁克球')
      await tap(stroke)
      if (index < 2) await tap(index === 0 ? '開放式' : '跨步式')
      for (const hand of ['右手', '左手']) {
        await tap(hand)
        await tap('跟練五拍')
        await p.waitForFunction(() => {
          const a = document.querySelector('audio')
          return a.duration === 42 && a.currentTime > 0 && !a.paused
        })
        await audio.evaluate((a) => a.pause())
        assert.equal(
          await p.locator('.timed .sg-athlete').evaluate((e) => e.getScreenCTM().a < 0),
          hand === '左手',
        )
        const draw = stroke === '發球' ? '手放低' : stroke.includes('丁克') ? '小幅拉拍' : '拉拍'
        const opening = ['turnFore', 'turnFore', 'turnBack', 'serveStart', 'dinkSide', 'backDinkSide'][index]
        const second = [
          'turnTogether',
          'turnTogether',
          'turnTogether',
          'turnServe',
          'quietDink',
          'quietDink',
        ][index]
        const stance = ['open', 'step'][index] ?? null
        assert.equal(await timed.locator('.sg-player').getAttribute('data-stance'), stance)
        for (const [time, cue, pose, phase] of [
          [0.5, opening, 1, draw],
          [3.5, second, index < 3 ? 1 : 3, index < 3 ? draw : '送拍'],
          [6.5, 'guidedStart', 0, '預備'],
        ]) {
          await audio.evaluate((a, t) => {
            a.currentTime = t
          }, time)
          await p.waitForFunction(
            (t) => Math.abs(document.querySelector('.timed progress').value - t) < 0.01,
            time,
          )
          assert.equal(await timed.locator('.clock-line span').innerText(), coachCues[cue])
          assert.equal(await timed.locator('.clock-line b').innerText(), time < 6 ? '動作重點' : '預備')
          assert.equal(await timed.locator('.sg-orientation strong').innerText(), phase)
          assert.equal(await timed.locator('.sg-player').getAttribute('data-pose'), String(pose))
        }
        const firstSwing = []
        for (let n = 0; n < 5; n++) {
          const start = 9 + n * 6
          for (const [offset, phase, step] of [
            [2.7, stroke === '發球' ? '放低' : '拉拍', 1],
            [3.25, '擊球', 2],
            [4, stroke.includes('丁克') ? '輕推' : '送拍', 3],
            [5, '回位', 0],
          ]) {
            await audio.evaluate((a, t) => {
              a.currentTime = t
            }, start + offset)
            await p.waitForFunction(
              ([phase, t]) => {
                const node = document.querySelector('.timed')
                return (
                  node?.dataset.phase === phase && Math.abs(node.querySelector('progress').value - t) < 0.01
                )
              },
              [phase, start + offset],
            )
            assert.equal(await timed.locator('.clock-line b').innerText(), '第 ' + (n + 1) + ' / 5 次')
            assert.equal(await timed.getAttribute('data-step'), String(step || 4))
            assert.equal(await timed.locator('[aria-current=step]').textContent(), (step || 4) + phase)
            assert.equal(await timed.locator('.clock-line span').innerText(), phase)
            assert.equal(await timed.locator('.sg-player').getAttribute('data-pose'), String(step))
            assert.equal(await timed.locator('.sg-player').getAttribute('data-stage'), String(step))
            assert.equal(await timed.locator('.sg-player').getAttribute('data-stance'), stance)
            if (n === 0) firstSwing.push(await portrait(p, keys[stroke], step, hand === '左手', '.timed'))
            if (n === 0 && offset === 4 && hand === '左手') await frame('timed' + index)
          }
        }
        distinctPoses(firstSwing)
        if (index === 0) {
          await tap('跨步式')
          assert.equal(await timed.locator('.sg-player').getAttribute('data-stance'), 'step')
          assert.equal(await audio.evaluate((a) => a.currentTime), 38)
          await tap('開放式')
        }
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320)
        await tap('停止跟練')
        await stopped()
        assert.equal(await timed.count(), 0)
      }
    }
    // Start in portrait, then turn the phone both ways. The exercise, current
    // prompt and stop control should all stay visible without another scroll.
    await tap('跟練五拍')
    for (const [width, height] of [
      [320, 568],
      [568, 320],
      [375, 667],
      [740, 360],
      [390, 844],
      [844, 390],
    ]) {
      await p.setViewportSize({ width, height })
      await p.waitForFunction(() =>
        [
          '.timed .sg-canvas',
          '.timed .beat-line',
          '.timed .clock-line',
          '.timed progress',
          '.exercise button',
        ].every((selector) => {
          const rect = document.querySelector(selector)?.getBoundingClientRect()
          return (
            rect &&
            rect.height > 0 &&
            rect.top >= 0 &&
            rect.bottom <= innerHeight &&
            rect.left >= 0 &&
            rect.right <= innerWidth
          )
        }),
      )
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
      if (width === 844) await p.screenshot({ path: join(out, 'follow-wide.png') })
    }
    await p.setViewportSize({ width: 320, height: 700 })
    await tap('停止跟練')
    await stopped()
    await tap('跟練五拍')
    await cue('dinkSmall').click()
    await waitPlaying('dinkSmall')
    await p.keyboard.press('Escape')
    await stopped()
    await tap('跟練五拍')
    await tap('右手')
    await stopped()
    await tap('跟練五拍')
    await p.keyboard.press('Escape')
    await stopped()
    assert.equal(await timed.count(), 0)
    await tap('正手')
    for (const [mode, ids] of [
      ['數字', ['one', 'two', 'three', 'four']],
      ['關閉', []],
      ['中文', ['draw', 'hit', 'send', 'reset']],
    ]) {
      await tap(mode)
      await selected(mode)
      await tap('跟練五拍')
      await p.waitForFunction(() => {
        const a = document.querySelector('audio')
        return a.duration === 42 && a.currentTime > 0 && !a.paused
      })
      await audio.evaluate((a) => {
        a.pause()
        a.currentTime = 13.95
      })
      await p.waitForFunction(() => document.querySelector('.timed').dataset.step === '4')
      assert.equal(await timed.locator('.clock-line span').innerText(), mode === '數字' ? '4 · 回位' : '回位')
      const match = await p.evaluate(
        async (clips) => {
          const data = new Uint8Array(await window.track.arrayBuffer(), 44)
          const expected = clips.map((str) => Uint8Array.from(atob(str), (ch) => ch.charCodeAt(0)))
          for (let n = 0; n < 5; n++) {
            const start = (9 + 6 * n) * 48000
            if (!data.subarray(start, start + 86400).some(Boolean)) return false
            for (let i = 0; i < 4; i++) {
              const p = start + 86400 + i * 48000
              if (!data.subarray(p, p + 48000).every((v, j) => v === (expected[i]?.[j] ?? 0))) return false
            }
          }
          return true
        },
        ids.map((id) =>
          readFileSync('src/beatAudio/' + id + '.wav')
            .subarray(44)
            .toString('base64'),
        ),
      )
      assert(match, mode)
      await tap('停止跟練')
      await stopped()
    }
    console.log('PASS 6 demonstrations, both hands, 240 synchronized poses, speech override, stop and Escape')
  }
  if (!process.argv.includes('--layout') && !process.argv.includes('--follow')) {
    await p.setViewportSize({ width: 1210, height: 875 })
    assert.equal(await p.evaluate(() => navigator.onLine), false)
    const all = new Set()
    for (const [name, rows] of [
      ['正手', motion.forehand],
      ['反手', motion.backhand],
      ['發球', motion.serve],
      ['正手丁克', motion.dink],
      ['單手反手丁克', motion.backDink],
      ['預備姿勢', [...stanceLines, ...setup]],
      ['入鏡檢查', framing],
    ]) {
      if (name === '正手丁克') await tap('丁克球')
      await tap(name)
      for (const [id] of rows) {
        await cue(id).click()
        await waitPlaying(id)
        const actual = await p.evaluate(() => document.querySelector('audio').src.split(',')[1])
        assert.equal(actual === readFileSync('public/coach/' + id + '.wav').toString('base64'), true, id)
        all.add(id)
        if (id === 'backLow') await frame('voice')
      }
      if (rows[0][0].endsWith('Start') && name !== '預備姿勢') {
        const kind = Object.keys(motion).find((s) => motion[s] === rows)
        if (kind) {
          await tap('逐拍帶練')
          for (const [id] of guidedList(kind)) {
            await cue(id).click()
            await waitPlaying(id)
            const encoded = await p.evaluate(() => document.querySelector('audio').src.split(',')[1])
            assert.equal(encoded === readFileSync('public/coach/' + id + '.wav').toString('base64'), true, id)
            all.add(id)
          }
        }
      }
      await tap('停止試聽')
      await stopped()
    }
    console.log('WAV matched and played', all.size)
    await button('單手反手丁克').focus()
    await p.keyboard.press('Enter')
    await cue('backDinkStart').click()
    await waitPlaying('backDinkStart')
    await tap('正手丁克')
    await stopped()
    await button('單手反手丁克').focus()
    await p.keyboard.press('Space')
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await button('播放示範').focus()
    await p.keyboard.press('Enter')
    await button('停止示範').waitFor()
    await p.waitForTimeout(600)
    await checkPose(1210, '單手反手丁克', 0)
    await button('播放示範').waitFor()
    await selected('送拍')
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await tap('正手丁克')
    await tap('反手')
    await tap('左手')
    await tap('播放示範')
    await button('停止示範').waitFor()
    await cue('backSide').click()
    await waitPlaying('backSide')
    await button('播放示範').waitFor()
    await tap('右手')
    await stopped()
    await tap('連續試聽')
    await waitPlaying('backStart')
    await waitPlaying('backSide')
    await tap('預備姿勢')
    await stopped()
    await cue('readyLow').focus()
    await p.keyboard.press('Enter')
    await waitPlaying('readyLow')
    await p.keyboard.press('Escape')
    await stopped()
    await tap('發球')
    await tap('播放示範')
    await button('停止示範').waitFor()
    await button('播放示範').waitFor()
    assert.equal(await button('送拍').getAttribute('aria-pressed'), 'true')
    await p.getByRole('checkbox').check()
    await button('播放示範').focus()
    await p.keyboard.press('Space')
    await button('停止示範').waitFor()
    await button('播放示範').waitFor()
    assert.equal(await button('手放低').getAttribute('aria-pressed'), 'true')
    await tap('播放示範')
    await button('停止示範').waitFor()
    await tap('丁克球')
    await stopped()
    assert.equal(await button('預備').getAttribute('aria-pressed'), 'true')
    await cue('dinkSmall').click()
    await waitPlaying('dinkSmall')
    await cue('dinkSmall').click()
    await stopped()
    await tap('播放示範')
    await tap('停止示範')
    await stopped()
    const before = await p.evaluate(() => window.events.filter((x) => x[0] === 'ended').length)
    await tap('連續試聽')
    await waitPlaying('dinkStart')
    // Add startup time per clip to the PCM duration. Eight prompts already
    // contain 15.47 s of audio before any device or decoder startup.
    const playMs = motion.dink.reduce(
      (total, [key]) => total + (readFileSync('public/coach/' + key + '.wav').length - 44) / 48,
      0,
    )
    await p.waitForFunction(
      () => document.querySelector('audio').paused && !document.querySelector('.cue[aria-pressed="true"]'),
      null,
      { timeout: Math.ceil(playMs) + motion.dink.length * 500 },
    )
    const details = await p.evaluate(() => [
      window.captures,
      window.max,
      window.events.filter((x) => x[0] === 'ended').length,
      window.events.filter((x) => x[0] === 'error').length,
    ])
    assert.equal(before, 1) // First sequence stopped during the second prompt.
    assert.deepEqual(details, [0, 1, before + motion.dink.length, 0])
    console.log('Camera calls, max voices, completions, failures', details)
  }
  assert.deepEqual(errors, [])
  console.log('PASS offline')
} finally {
  await b.close()
}
