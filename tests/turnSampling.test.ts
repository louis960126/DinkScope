import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Hand, Landmark } from '../src/motion'
import { createStrokeCoach, type StrokeGuidance } from '../src/strokeCoach'
import { armPosition } from '../src/strokeReference'

type Motion = 'early' | 'hipFirst' | 'late' | 'glitch' | 'still' | 'obscured' | 'high'
type View = { hand: Hand; stroke: 'forehand' | 'backhand' | 'serve'; hz: number; phase: number }
const rates = [7, 10, 15].flatMap((hz) => [0, 0.33, 0.67].map((phase) => ({ hz, phase })))
const hands = ['right', 'left'] as const
const drives: View[] = hands.flatMap((hand) =>
  (['forehand', 'backhand'] as const).flatMap((stroke) => rates.map((rate) => ({ ...rate, hand, stroke }))),
)
const ramp = (v: number) => Math.max(0, Math.min(1, v))

// Seconds relative to wrist onset. These angles drive a rigid projection,
// independent of the coach's classification or choice of swing split.
function turn(motion: Motion, t: number): [number, number] {
  const early = ramp((t + 0.6) / 0.45) * ramp((1.15 - t) / 0.5)
  if (motion === 'early') return [25 * early, 18 * early]
  if (motion === 'hipFirst') return [35 * ramp(t / 0.45) * ramp((1.15 - t) / 0.5), 22 * early]
  if (motion === 'glitch' && t >= 0.38 && t < 0.58) return [-35, -24]
  if (motion === 'late') {
    const last = ramp((t - 0.53) / 0.2) * ramp((1.18 - t) / 0.45)
    return [45 * last, 30 * last]
  }
  return [0, 0]
}

function frame({ hand, stroke }: View, motion: Motion, t: number) {
  const side = hand === 'right' ? 1 : -1
  const dir = stroke === 'backhand' ? -1 : 1
  const serve = stroke === 'serve'
  const wrist = (home: number, low: number, finish: number) =>
    home +
    (low - home) * ramp(t / 0.45) +
    (finish - low) * ramp((t - 0.65) / 0.5) +
    (home - finish) * ramp((t - 1.33) / 0.37)
  const x = serve ? wrist(0.04, 0.64, 0.1) : wrist(0.04, dir * 0.76, -dir * 0.49)
  const y = serve ? wrist(0.53, -0.12, 0.91) : wrist(0.53, motion === 'high' ? 0.65 : 0.22, 0.94)
  const p: Landmark[] = []
  const pt = (u: number, v: number, z: number) => ({
    x: (320 + u * 120) / 640,
    y: (290 - v * 120) / 480,
    z: (z * 120) / 640,
    visibility: 0.99,
  })
  const [shoulder, hip] = turn(motion, t)
  for (const [i, radius, angle, h] of [
    [11, 0.35, shoulder, 1],
    [23, 0.23, hip, 0],
  ]) {
    const yaw = (side * dir * angle * Math.PI) / 180
    const dx = radius * Math.cos(yaw),
      dz = radius * Math.sin(yaw)
    p[i] = pt(dx, h, -0.12 * h - dz)
    p[i + 1] = pt(-dx, h, -0.12 * h + dz)
  }
  const d = hand === 'right' ? 1 : 0
  p[13 + d] = pt((-side * (0.35 + x)) / 2, (1 + y) / 2 - 0.08, -0.2)
  p[15 + d] = pt(-side * x, y, -0.3)
  if (motion === 'obscured') p[11].visibility = 0.65
  return armPosition(hand, [p], 640, 480)
}

function play(view: View, ...takes: Motion[]) {
  const step = createStrokeCoach(view.stroke, 5, 'live', true)
  const frames: StrokeGuidance[] = []
  let busyUntil = 2
  for (let i = 0; i < (4 + 5 * takes.length) * view.hz; i++) {
    const now = (i + view.phase) / view.hz
    const take = Math.max(0, Math.floor((now - 4) / 5))
    const reading = frame(view, takes[take], now - 4 - take * 5)
    assert.ok('value' in reading)
    const g = step(reading, now, now < busyUntil)
    if (g.cue) {
      assert.ok(now >= busyUntil)
      busyUntil = now + 1.6
    }
    frames.push(g)
  }
  const key = JSON.stringify({ ...view, takes })
  const stats = frames.at(-1)!.form
  assert.equal(stats.attempts, takes.length, key)
  const cues = frames.flatMap((g) => (g.cue && g.cue !== g.form.count ? [g.cue] : []))
  return { stats, cues, key, frames }
}

test('左右手正反拍都保留先轉身或先轉髖時的正面參考', () => {
  for (const view of drives)
    for (const motion of ['early', 'hipFirst'] as const) {
      const { stats, key } = play(view, motion)
      assert.equal(stats.latest?.turn?.kind, 'together', key)
      assert.equal(stats.clean, 1, key)
    }
})

test('肩髖短暫同時跳動或拉拍末快速轉身，不誤喊未轉或轉反', () => {
  for (const view of drives)
    for (const motion of ['glitch', 'late'] as const) {
      const { stats, cues, key } = play(view, motion)
      const kind = stats.latest?.turn?.kind
      assert.ok(kind === 'unknown' || (motion === 'late' && kind === 'together'), key)
      const corrections = ['turnTogether', 'turnHip', 'turnFore', 'turnBack']
      assert.ok(!cues.some((cue) => corrections.includes(cue)), key)
    }
  for (const hand of hands)
    for (const rate of rates) {
      const { stats, cues, key } = play({ ...rate, hand, stroke: 'serve' }, 'late')
      const kind = stats.latest?.turn?.kind
      assert.ok(kind === 'unknown' || kind === 'through', key)
      assert.ok(!cues.includes('turnTogether'), key)
    }
})

test('轉身被糾正後，下一拍肩膀被遮住不能宣稱改善，確實轉回才肯定', () => {
  const view: View = { hand: 'right', stroke: 'forehand', hz: 15, phase: 0 }
  const blocked = play(view, 'still', 'obscured')
  assert.equal(blocked.stats.recent[0].fix, 'turnTogether')
  assert.equal(blocked.stats.latest?.turn?.kind, 'unknown')
  assert.equal(blocked.cues.filter((c) => c === 'turnTogether').length, 1)
  assert.ok(!blocked.cues.includes('recovered'))
  assert.ok(blocked.frames.every((g) => g.form.feedback !== 'recovered'))
  const fixed = play(view, 'still', 'early')
  assert.deepEqual(fixed.cues, ['turnTogether', 'recovered'])
})

test('同一拍拉拍過高且肩髖沒轉，只說一個優先修正', () => {
  for (const stroke of ['forehand', 'backhand'] as const) {
    const { stats, cues } = play({ hand: 'left', stroke, hz: 15, phase: 0 }, 'high')
    assert.equal(stats.latest?.turn?.fix, 'turnTogether')
    assert.deepEqual(cues, [stroke === 'forehand' ? 'foreLow' : 'backLow'])
  }
})
