import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCoach, observe, type Reading, type Drill } from '../src/liveCoach'
import type { Landmark } from '../src/motion'
import { coachCues } from '../src/coachCues'
import { readFileSync } from 'node:fs'

const person = (): Landmark[] => {
  const p: Landmark[] = []
  function pt(i: number, x: number, y: number) {
    p[i] = { x: x / 960, y: y / 540, visibility: 0.95, presence: 0.94 }
  }
  pt(11, 540, 120)
  pt(12, 420, 120)
  pt(13, 556, 210)
  pt(14, 401, 210)
  pt(15, 521, 181)
  pt(16, 459, 216)
  pt(23, 524, 288)
  pt(24, 439, 288)
  pt(27, 574, 489)
  pt(28, 394, 495)
  return p
}
const read = (n: number): Reading => ({ value: n, points: [{ x: 100, y: 100 }], scale: 130 })
const right = { drill: 'wrist', hand: 'right' } as const
test('near-shot does not require feet and uses anatomical hand before preview mirror', () => {
  const p = person().slice(0, 25)
  const r = observe(right, [p], 960, 540)
  const l = observe({ ...right, hand: 'left' }, [p], 960, 540)
  assert.ok('value' in r && 'value' in l && r.value < l.value)
  assert.ok(Math.abs(r.value - 7200 / Math.hypot(168, 19)) < 0.001)
  assert.deepEqual(observe({ drill: 'stance', hand: 'right' }, [p], 960, 540), { issue: 'feet' })
  const stance = observe({ drill: 'stance', hand: 'right' }, [person()], 960, 540)
  assert.ok('value' in stance && stance.value === 1.5)
})
test('withholds guidance for bad crop, poor visibility, uncertain view or several people', () => {
  const p = person()
  assert.deepEqual(observe(right, [], 960, 540), { issue: 'lost' })
  assert.deepEqual(observe(right, [p, p], 960, 540), { issue: 'single' })
  for (const v of [
    { x: 1.02 },
    { y: -0.1 },
    { y: NaN },
    { visibility: 0.1 },
    { presence: 0.45 },
    { visibility: undefined },
  ]) {
    const a = person()
    Object.assign(a[16], v)
    assert.deepEqual(observe(right, [a], 960, 540), { issue: 'upper' })
  }
  p[11].x = p[12].x
  assert.deepEqual(observe(right, [p], 960, 540), { issue: 'front' })
})
test('knee angle uses actual image axes and the selected leg', () => {
  const p = person()
  const setup = { drill: 'knee', hand: 'right' } as const
  p[26] = { x: 439 / 960, y: 388 / 540, visibility: 0.95 }
  p[28] = { x: 519 / 960, y: 468 / 540, visibility: 0.95 }
  assert.deepEqual(observe(setup, [p], 960, 540), { issue: 'side' })
  p[11].x = p[12].x + 0.01
  const r = observe(setup, [p], 960, 540)
  assert.ok('value' in r && Math.abs(r.value - 45) < 1e-6)
  assert.deepEqual(observe({ ...setup, hand: 'left' }, [p], 960, 540), { issue: 'leg' })
})
test('reference needs two continuous seconds and rejects the player leaving the shot', () => {
  const step = createCoach('wrist', 5)
  for (let i = 0; i < 18; i++) assert.equal(step(read(74), i / 10).target, undefined)
  assert.equal(step({ issue: 'single' }, 1.8).target, undefined)
  for (let i = 19; i < 36; i++) assert.equal(step(read(74), i / 10).target, undefined)
  assert.equal(step(read(74), 5).target, undefined)
  for (let i = 51; i < 70; i++) assert.equal(step(read(74), i / 10).target, undefined)
  assert.equal(step(read(74), 7).cue, 'go')
})
test('short transients stay quiet, sustained offsets produce directional prompts, recovery confirmed once', () => {
  const cases: [Drill, number, number, string, string][] = [
    ['wrist', 50, 33, 'raise', 'lower'],
    ['knee', 28, 17, 'bend', 'rise'],
    ['stance', 1.5, 0.45, 'wider', 'narrow'],
  ]
  for (const [drill, base, change, low, high] of cases) {
    const step = createCoach(drill, 5)
    const cues = []
    for (let i = 0; i < 190; i++) {
      const v =
        i >= 45 && i <= 48
          ? base + change
          : i >= 60 && i <= 93
            ? base - change
            : i >= 140
              ? base + change
              : base
      const g = step(read(v), i / 10)
      if (g.cue) cues.push(g.cue)
      if (i >= 20) assert.equal(g.target, base)
    }
    assert.deepEqual(cues, ['go', low, 'good', high])
  }
})
test('a lost track cancels pending cues and reminders are rate limited in source time', () => {
  const step = createCoach('wrist', 10)
  const cues: { t: number; cue: string }[] = []
  for (let i = 0; i < 340; i++) {
    const g = step(i >= 190 ? { issue: 'lost' } : read(i < 45 ? 44 : 77), i / 10)
    if (g.cue) cues.push({ t: i / 10, cue: g.cue })
    if (i >= 190) assert.equal(g.value, undefined)
  }
  assert.deepEqual(
    cues.map((c) => c.cue),
    ['go', 'lower', 'lower', 'lost', 'lost'],
  )
  assert.ok(cues[2].t - cues[1].t >= 10 && cues[4].t - cues[3].t >= 10)
})
test('every offline cue is short, non-empty PCM16 audio and has a matching visual instruction', () => {
  for (const [name, text] of Object.entries(coachCues)) {
    const wav = readFileSync('public/coach/' + name + '.wav')
    assert.ok(text.length)
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wav.readUInt16LE(20), 1)
    assert.equal(wav.readUInt16LE(22), 1)
    assert.equal(wav.readUInt16LE(34), 16)
    const duration = (wav.length - 44) / wav.readUInt32LE(28)
    assert.ok(duration > 0.3 && duration < 2.6)
    assert.ok(wav.subarray(44).some((b) => b !== 0))
  }
})
