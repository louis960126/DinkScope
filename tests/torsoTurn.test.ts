import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Hand, Landmark } from '../src/motion'
import { type FormStroke, armPosition } from '../src/strokeReference'
import { type Torso, readTorso, reviewTurn } from '../src/torsoTurn'
import { reviewClip } from '../src/clipCoach'
import { createStrokeCoach } from '../src/strokeCoach'
import { canCompare } from '../src/formComparison'
import { focusList, nextDrill } from '../src/formPractice'
import { guidedClosing } from '../src/guidedSet'

const front: Torso = { shoulder: 0, hip: 0, shoulders: 0.72, hips: 0.46 }
const turned: Torso = { shoulder: 0.73, hip: 0.58, shoulders: 0.49, hips: 0.36 }
const reversed: Torso = { ...turned, shoulder: -0.73, hip: -0.58 }
const shoulderOnly: Torso = { ...turned, hip: 0, hips: 0.46 }
const repeat = (torso: Torso | undefined, count = 6) => Array<Torso | undefined>(count).fill(torso)
const observed = (beg: number, rows: (Torso | undefined)[]) =>
  rows.map((torso, i) => ({ t: beg + i / 10, torso }))
const neutral = observed(0, repeat(front))
const motion = (load: Torso, send = front) => observed(0.6, [...repeat(load), ...repeat(send)])
const review = (stroke: FormStroke, load: Torso, send?: Torso) =>
  reviewTurn(stroke, neutral, motion(load, send), 5)

test('正反手拉拍的靠前肩相反，整個人站著不動或只有轉肩有各自修正', () => {
  for (const stroke of ['forehand', 'backhand'] as const) {
    const good = stroke === 'forehand' ? turned : reversed
    const opposite = stroke === 'forehand' ? reversed : turned
    const ok = review(stroke, good)
    assert.equal(ok.kind, 'together')
    assert(!ok.fix)
    assert.equal(review(stroke, opposite).fix, stroke === 'forehand' ? 'turnFore' : 'turnBack')
    assert.equal(review(stroke, front).fix, 'turnTogether')
    assert.equal(review(stroke, { ...shoulderOnly, shoulder: good.shoulder }).fix, 'turnHip')
  }
})

test('發球只比較送拍變化，既不規定站姿，也不判先後或發球違例', () => {
  for (const [a, b] of [
    [turned, front],
    [front, reversed],
  ]) {
    const result = review('serve', a, b)
    assert.equal(result.kind, 'through')
    assert.equal(result.fix, undefined)
    assert.ok(result.loadAt! < result.sendAt!)
    assert.deepEqual(
      result.views?.map((q) => [q.phase, q.t, q.shoulder, q.hip]),
      [
        ['拉拍', result.loadAt, a.shoulder, a.hip],
        ['送拍', result.sendAt, b.shoulder, b.hip],
      ],
    )
    assert.equal(result.listen, 'turnServe')
  }
  // Same projected widths across a single abrupt reversal are ambiguous.
  assert.equal(review('serve', turned, reversed).kind, 'unknown')
  assert.equal(review('serve', front, front).kind, 'serveQuiet')
  assert.equal(review('serve', front, front).fix, undefined)
  assert.equal(review('serve', front, turned).kind, 'unknown')
})

test('正反手直線丁克允許小幅轉身，兩組深度與投影都顯著改變才提醒', () => {
  for (const s of ['dink', 'backDink'] as const) {
    assert.equal(review(s, front).kind, 'compact')
    assert.equal(review(s, { ...front, shoulder: 0.21, hip: 0.18 }).kind, 'compact')
    assert.equal(review(s, turned).fix, 'turnDink')
    assert.equal(review(s, reversed).fix, 'turnDink')
    assert.equal(review(s, shoulderOnly).kind, 'unknown')
    assert.equal(review(s, { ...front, shoulder: 0.89, hip: 0.82 }).kind, 'unknown')
    assert.equal(review(s, { ...front, shoulders: 0.44, hips: 0.25 }).kind, 'unknown')
  }
})

test('未站正、肩髖缺測、只看見投影改變、取樣太少或不連續，轉身不下結論', () => {
  const check = (v: ReturnType<typeof reviewTurn>) => {
    assert.equal(v.kind, 'unknown')
    assert(!v.fix && !v.listen && !v.loadAt)
  }
  for (const start of [0.7, 1.41, 4]) {
    const interrupted = [...observed(0.6, repeat(turned)), ...observed(start, repeat(front))]
    check(reviewTurn('forehand', neutral, interrupted, 5))
    check(reviewTurn('serve', neutral, interrupted, 5))
  }
  check(reviewTurn('forehand', [], motion(turned), 5))
  check(reviewTurn('forehand', observed(0, repeat(turned)), motion(turned), 5))
  check(reviewTurn('forehand', neutral, observed(2, repeat(turned, 12)), 5))
  check(reviewTurn('forehand', neutral, observed(0.6, [...repeat(undefined), ...repeat(front)]), 5))
  check(reviewTurn('forehand', neutral, motion(front).slice(0, 7), 5))
  check(
    reviewTurn(
      'forehand',
      neutral,
      motion(front).filter((_, i) => i !== 2 && i !== 3),
      3,
    ),
  )
  check(review('forehand', { ...front, shoulders: 0.44, hips: 0.25 }))
  check(review('forehand', { ...front, shoulder: 0.86, hip: 0.83 }))
  check(review('forehand', { ...turned, hip: -0.68 }))
})

test('轉肩可以早於手腕，不得把已轉身的姿勢當正面基準', () => {
  const earlier = observed(0, [...repeat(front, 5), ...repeat(turned, 7)])
  const after = observed(1.2, [...repeat(turned), ...repeat(front)])
  assert.equal(reviewTurn('forehand', earlier, after, 5).kind, 'together')
  const mild = { ...front, shoulder: 0.4, hip: 0.35 }
  assert.equal(reviewTurn('forehand', observed(0, repeat(mild)), motion(mild), 5).kind, 'unknown')
})
test('鏡頭偏斜時先轉向鏡頭再回原本的站姿，不能誤判拉拍轉反', () => {
  for (const stroke of ['forehand', 'backhand'] as const) {
    const side = stroke === 'forehand' ? -1 : 1
    const start = { shoulder: side * 0.37, hip: side * 0.37, shoulders: 0.67, hips: 0.43 }
    const midway = { shoulder: side * 0.18, hip: side * 0.2, shoulders: 0.71, hips: 0.45 }
    // The most frontal frames are part of the turn. The player never
    // moves past the starting orientation during the return.
    const setup = observed(0, [...repeat(start, 5), midway, ...repeat(front, 4)])
    const swing = observed(1, [front, midway, ...repeat(start, 10)])
    const result = reviewTurn(stroke, setup, swing, 5)
    assert.ok(result.kind === 'unknown' || result.kind === 'together', stroke)
    assert.equal(result.fix, undefined)
  }
})
test('轉折前快速變向或前後三格突然跳動，不能判肩髖沒轉或轉反', () => {
  const finalChange = observed(0.6, [
    ...repeat(front),
    { ...front, shoulder: 0.31, hip: 0.23 },
    { ...front, shoulder: 0.56, hip: 0.37 },
    turned,
    ...repeat(front),
  ])
  for (const stroke of ['serve', 'forehand', 'dink'] as const)
    assert.equal(reviewTurn(stroke, neutral, finalChange, 8).kind, 'unknown')
  const glitch = observed(0.6, [...repeat(front, 3), ...repeat(reversed, 3), ...repeat(front, 10)])
  assert.equal(reviewTurn('forehand', neutral, glitch, 9).kind, 'unknown')
  const irregular = glitch.map((p, i) => ({
    ...p,
    t: i < 3 ? p.t : i === 3 ? 0.905 : i === 4 ? 1.05 : i === 5 ? 1.13 : p.t + 0.035,
  }))
  assert.equal(reviewTurn('forehand', neutral, irregular, 9).kind, 'unknown')
})
// Model a horizontal rigid segment in normalized image space. Anatomical
// left appears at screen right in the original, unmirrored front view.
function pose(hand: Hand, torso: Torso, x = 0, y = 0.52) {
  const p: Landmark[] = []
  function point(u: number, v: number, z: number) {
    return {
      x: (320 + 100 * u) / 640,
      y: (245 - 100 * v) / 360,
      z: (100 * z) / 640,
      visibility: 0.98,
      presence: 0.99,
    }
  }
  const d = hand === 'right' ? 1 : -1
  for (const [i, key, span, h] of [
    [11, 'shoulder', 'shoulders', 1],
    [23, 'hip', 'hips', 0],
  ] as const) {
    const dz = (d * torso[key] * torso[span]) / Math.sqrt(1 - torso[key] ** 2)
    p[i] = point(torso[span] / 2, h, -0.12 * h - dz / 2)
    p[i + 1] = point(-torso[span] / 2, h, -0.12 * h + dz / 2)
  }
  p[hand === 'right' ? 14 : 13] = point((-d * (0.36 + x)) / 2, 0.45 + y / 2, -0.13)
  p[hand === 'right' ? 16 : 15] = point(-d * x, y, -0.15)
  return p
}
test('左右手的正手與反手前後關係從實際左右肩及髖部深度取得，畫面鏡像不改持拍手', () => {
  for (const hand of ['right', 'left'] as const) {
    for (const torso of [turned, reversed, front]) {
      const p = pose(hand, torso)
      const result = readTorso(p, hand, 640, 100)!
      for (const k of ['shoulder', 'hip', 'shoulders', 'hips'] as const)
        assert.ok(Math.abs(result[k] - torso[k]) < 1e-6, k)
      const arm = armPosition(hand, [p], 640, 360)
      assert('axes' in arm && arm.axes && arm.torso)
      assert.equal(arm.axes.shoulders.length, 2)
      const wrong = readTorso(p, hand === 'left' ? 'right' : 'left', 640, 100)!
      assert.ok(Math.abs(wrong.shoulder + result.shoulder) < 1e-6)
    }
  }
})
test('只取信心足夠且在畫面內的四點，缺少深度不把 2D 寬度當成轉身', () => {
  for (const i of [11, 12, 23, 24]) {
    for (const tweak of [
      { visibility: 0.6 },
      { presence: 0.61 },
      { x: 0.02 },
      { y: 0.995 },
      { z: NaN },
      { z: undefined },
    ]) {
      const p = pose('right', turned)
      Object.assign(p[i], tweak)
      assert.equal(readTorso(p, 'right', 640, 100), undefined)
    }
  }
  const p = pose('left', front)
  for (const i of [11, 12, 23, 24]) p[i].z = 0
  assert.equal(readTorso(p, 'left', 640, 100), undefined)
  assert.equal(
    readTorso(
      p.map((item) => ({ ...item, x: 1 - item.x })),
      'left',
      640,
      100,
    ),
    undefined,
  )
})

function exercise(hand: Hand, stroke: 'forehand' | 'backhand', load: Torso, low = 0.24, pause = 10) {
  const s = stroke === 'forehand' ? 1 : -1
  const path: [number, number, Torso][] = [
    ...Array(pause).fill([0, 0.52, front]),
    ...[0.51, 0.65, 0.76, 0.78, 0.8, 0.8].map((v): [number, number, Torso] => [s * v, low, load]),
    [s * 0.33, low + 0.12, front],
    [0, 0.66, front],
    [-0.3 * s, 0.91, front],
    ...Array(7).fill([-0.4 * s, 1.09, front]),
    ...Array(35).fill([0, 0.52, front]),
  ]
  return path.map(([x, y, torso], i) => ({ time: i / 10, people: [pose(hand, torso, x, y)] }))
}
test('同一條手腕路徑能分辨肩髖、只轉肩及轉反，並傳到每拍修正與下一組計畫', () => {
  for (const hand of ['right', 'left'] as const)
    for (const stroke of ['forehand', 'backhand'] as const) {
      const ideal = stroke === 'forehand' ? turned : reversed
      const clip = (torso: Torso, low?: number) =>
        reviewClip({ hand, stroke }, exercise(hand, stroke, torso, low), 640, 360).stats
      const clean = clip(ideal)
      assert.equal(clean.attempts, 1)
      assert.equal(clean.clean, 1)
      assert.equal(clean.latest?.turn?.kind, 'together')
      const pair = clean.latest!.turn!.views!
      assert.deepEqual(
        pair.map((q) => q.phase),
        ['預備', '拉拍'],
      )
      assert.ok(pair[0].t < clean.latest!.start)
      assert.equal(pair[1].t, clean.latest!.turn!.loadAt)
      assert.ok(Math.abs(pair[0].shoulder) < 0.001 && Math.abs(pair[1].shoulder - ideal.shoulder) < 0.001)
      assert.equal(canCompare(clean.latest!), true)
      const quiet = clip(front)
      assert.equal(quiet.clean, 0)
      assert.equal(quiet.latest?.fix, 'turnTogether')
      assert.equal(canCompare(quiet.latest!), false)
      assert.equal(focusList(quiet)[0].key, 'turnTogether')
      assert.match(nextDrill(stroke, quiet.latest?.fix).focus, /肩膀和髖部/)
      const high = clip(front, 0.6)
      assert.equal(high.latest?.turn?.fix, 'turnTogether')
      assert.equal(high.latest?.fix, stroke === 'forehand' ? 'foreLow' : 'backLow')
      const older = exercise(hand, stroke, front)
      for (const row of older) for (const p of row.people[0]) if (p) delete p.z
      const legacy = reviewClip({ stroke, hand }, older, 640, 360).stats
      assert.equal(legacy.latest?.turn?.kind, 'unknown')
      assert.equal(legacy.latest?.turn?.views, undefined)
      assert.equal(legacy.clean, 1)
    }
})
test('即時五拍在完整揮拍後才說轉身重點。手腕正確不會蓋過肩髖提醒', () => {
  const step = createStrokeCoach('forehand', 5, 'live', true)
  const rows = exercise('right', 'forehand', front, 0.24, 52)
  const frames = rows.map((r) => step(armPosition('right', r.people, 640, 360), r.time))
  const cues = frames.map((x) => x.cue).filter(Boolean)
  assert.deepEqual(cues.slice(0, 3), ['oneFore', 'turnTogether', 'countTwo'])
  const stats = frames.at(-1)!.form
  assert.equal(stats.attempts, 1)
  assert.equal(stats.errors.turnTogether, 1)
  assert.equal(stats.clean, 0)
  assert.deepEqual(guidedClosing({ ...stats, attempts: 5 }), ['turnTogether', 'fiveDone'])
})

test('上一拍手腕和轉身都有問題，下一拍肩髖缺測，只能肯定已確認的手腕放低', () => {
  for (const side of [true, false]) {
    const first = side
      ? exercise('right', 'backhand', reversed, 0.24, 52)
      : exercise('right', 'forehand', front, 0.65, 52)
    const next = exercise('right', 'forehand', front, 0.24, 26)
    for (const row of next) row.people[0][11].visibility = 0.65
    const step = createStrokeCoach('forehand', 5, 'live', true)
    const frames = [...first, ...next].map((row, i) =>
      step(armPosition('right', row.people, 640, 360), i / 10),
    )
    const { recent } = frames.at(-1)!.form
    assert.equal(recent.length, 2)
    assert.equal(recent[0].fix, side ? 'foreSide' : 'foreLow')
    assert.equal(recent[0].turn?.fix, side ? 'turnFore' : 'turnTogether')
    assert.equal(recent[1].turn?.kind, 'unknown')
    assert.equal(recent[1].fix, undefined)
    assert.notEqual(recent[1].praise, 'recovered')
    assert.ok(frames.every((g) => g.cue !== 'recovered' && g.form.feedback !== 'recovered'))
    if (!side) {
      assert.equal(recent[1].praise, 'matchLow')
      assert.ok(frames.some((g) => g.cue === 'matchLow'))
    }
  }
})
