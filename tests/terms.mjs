import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { coachCues } from '../src/coachCues.ts'
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--mute-audio', '--disable-background-networking'],
})
try {
  const p = await browser.newPage({ offline: true, viewport: { width: 1280, height: 880 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  p.on('request', (r) => {
    if (!/^(?:file|data):/.test(r.url())) errors.push(r.url())
  })
  await p.addInitScript(() => {
    window.heard = []
    document.addEventListener(
      'playing',
      (e) => {
        window.heard.push(e.target.src.length)
      },
      true,
    )
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      window.out = this
      window.heard.push(this.src.length)
      return play.call(this)
    }
  })
  await p.goto(pathToFileURL(resolve('release/DinkScope-' + version + '-terms.html')).href)
  p.setDefaultTimeout(6000)
  assert.equal(await p.locator('article').count(), 10)
  assert.equal(await p.locator('#list button').count(), Object.keys(coachCues).length)
  const decoded = await p.evaluate(async () => {
    const ac = new AudioContext()
    const clips = await Promise.all(
      Object.entries(sounds).map(async ([k, s]) => {
        const raw = Uint8Array.from(atob(s.split(',')[1]), (x) => x.charCodeAt(0))
        const digest = await crypto.subtle.digest('SHA-256', raw.buffer)
        const sound = await ac.decodeAudioData(raw.buffer)
        if (!Number.isFinite(sound.duration) || sound.duration < 0.4) throw Error(k)
        return [
          k,
          Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(''),
          labels[k],
        ]
      }),
    )
    await ac.close()
    return clips
  })
  const { createHash } = await import('node:crypto')
  for (const [k, hash, caption] of decoded) {
    assert.equal(
      hash,
      createHash('sha256')
        .update(readFileSync('public/coach/' + k + '.wav'))
        .digest('hex'),
    )
    assert.equal(caption, coachCues[k])
  }
  for (const w of [1280, 768, 390, 320]) {
    await p.setViewportSize({ width: w, height: 880 })
    if (process.argv.includes('--shots')) await p.screenshot({ path: '.work/form/tw/terms-' + w + '.png' })
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), w)
  }
  await p.click('#sample')
  await p.waitForFunction(() => window.heard.length >= 2)
  await p.waitForFunction(() => window.out.paused && document.querySelector('#now').hidden)
  assert.equal(await p.evaluate(() => window.heard.length), 2)
  await p.click('article button')
  await p.keyboard.press('Escape')
  assert(await p.evaluate(() => window.out.paused))
  await p.fill('#q', '拉拍')
  assert.equal(
    await p.locator('#list button').count(),
    Object.values(coachCues).filter((text) => text.includes('拉拍')).length,
  )
  await p.getByRole('button', { name: '丁克球', exact: true }).click()
  assert.equal(await p.locator('#list button').count(), 1)
  await p.click('#play')
  await p.waitForFunction(() => window.out.currentTime > 0 && !window.out.paused)
  await p.fill('#q', '沒有口令')
  assert(await p.isDisabled('#play'))
  assert(await p.evaluate(() => window.out.paused))
  await p.click('#clear')
  assert.equal(await p.locator('#list button').count(), Object.keys(coachCues).length)
  await p.click('#play')
  await p.click('#stop')
  assert(await p.evaluate(() => window.out.paused))
  assert.deepEqual(errors, [])
  console.log(
    'PASS',
    decoded.length,
    'offline WAV hashes, texts, Web Audio, 4 viewports, filter, sequence, stop and escape',
  )
} finally {
  await browser.close()
}
