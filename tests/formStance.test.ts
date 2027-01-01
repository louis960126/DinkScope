import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reviewClip } from '../src/clipCoach'
import type { Hand, Landmark } from '../src/motion'
import { armPosition, readyFault } from '../src/strokeReference'

const hands = ['right', 'left'] as const
const dinks = ['dink', 'backDink'] as const
const width = 400,
  height = 500
type Pose = {
  ratio?: number
  ankleGap?: number
  tilt?: number
  hidden?: number
  wrist?: [number, number]
}

// Front view, 100 px torso, 80 px shoulders. The wrist is expressed relative
// to the playing side. Both knees lie between their respective hip and ankle.
function person(hand: Hand, { ratio = 1.2, ankleGap = 0, tilt = 0, hidden, wrist = [0, 0.5] }: Pose) {
  const p: Landmark[] = []
  const point = (x: number, y: number) => ({ x: (200 + x) / width, y: y / height, visibility: 1 })
  for (const i of [0, 1]) {
    const side = i ? -1 : 1
    p[11 + i] = point(side * 40, 110 + (side * tilt) / 2)
    p[23 + i] = point(side * 24, 210)
    p[25 + i] = point(side * (12 + 20 * ratio), 285 + (i * ankleGap) / 2)
    p[27 + i] = point(side * 40 * ratio, 360 + i * ankleGap)
  }
  const arm = hand === 'right' ? 1 : 0
  const x = (arm ? -1 : 1) * 100 * wrist[0]
  p[13 + arm] = point((arm ? -20 : 20) + x / 2, 170 - 50 * wrist[1])
  p[15 + arm] = point(x, 210 - 100 * wrist[1])
  if (hidden !== undefined) p[hidden].visibility = 0
  return p
}

function reading(hand: Hand, pose: Pose, enabled = true) {
  const arm = armPosition(hand, [person(hand, pose)], width, height, enabled)
  assert.ok('value' in arm)
  return arm
}
const rows = (hand: Hand, poses: Pose[]) =>
  poses.map((pose, i) => ({ time: i / 15, people: [person(hand, pose)] }))
const hold = (pose: Pose, n: number) => Array<Pose>(n).fill(pose)

test('雙踝水平間距以肩寬為基準，依顯示的兩位小數判斷，兩個端點都可就緒', () => {
  const cases = [
    [0.89, 0.89, 'feetReady'],
    [0.896, 0.9, undefined],
    [0.9, 0.9, undefined],
    [1.237, 1.24, undefined],
    [1.65, 1.65, undefined],
    [1.654, 1.65, undefined],
    [1.66, 1.66, 'feetNarrow'],
  ] as const
  for (const hand of hands) {
    for (const [ratio, shown, fault] of cases) {
      const a = reading(hand, { ratio })
      assert.deepEqual([a.stance?.ratio, a.stance?.fault, readyFault(a)], [shown, fault, fault], hand + ratio)
    }
  }
})

test('就緒後站距持續不合時回位，不把同一格標為已就緒', () => {
  const result = reviewClip(
    { stroke: 'dink', hand: 'right', stance: true },
    rows('right', [...hold({ ratio: 1.1 }, 6), ...hold({ ratio: 0.7 }, 32)]),
    width,
    height,
  )
  const frames = result.frames.map((r) => r.guidance)
  assert.ok(frames.some((g) => g.form.stage === 'ready'))
  assert.ok(frames.some((g) => g.form.stage === 'recover'))
  assert.equal(
    frames.some((g) => g.form.stage === 'recover' && g.status === 'aligned'),
    false,
  )
  assert.equal(frames.at(-1)?.action, 'feetReady')
})

test('單側膝或踝失去追蹤時保留手腕讀數，預備提示需全身入鏡', () => {
  for (const hidden of [25, 26, 27, 28]) {
    const a = reading('right', { hidden })
    assert.equal(a.stance?.fault, 'feetFrame')
    assert.equal(readyFault(a), 'feetFrame')
    const off = reading('right', { hidden }, false)
    assert.equal(off.stance, undefined)
    assert.equal(readyFault(off), undefined)
    assert.deepEqual([a.x, a.y, a.value], [off.x, off.y, off.value])
  }
})

test('雙踝高度相差 32% 時仍量水平站距，再多一點或轉肩時先提示正面站立', () => {
  const limit = reading('left', { ankleGap: 32 })
  assert.equal(limit.stance?.ratio, 1.2)
  assert.equal(readyFault(limit), undefined)
  for (const pose of [{ ankleGap: 33 }, { ankleGap: -33 }, { tilt: 40 }]) {
    const a = reading('left', pose)
    assert.equal(a.stance?.fault, 'feetFront')
    assert.equal(readyFault(a), 'feetFront')
  }
})

test('關節雖然可見，膝高於髖或腳踝高於膝也不採用站距', () => {
  for (const [joint, heightPx] of [
    [25, 180],
    [28, 260],
  ]) {
    const p = person('right', {})
    p[joint].y = heightPx / height
    const a = armPosition('right', [p], width, height, true)
    assert.ok('value' in a)
    assert.equal(readyFault(a), 'feetFrame')
    assert.equal(a.stance?.ratio, undefined)
  }
})

test('只在勾選站距的丁克影片要求下半身，其他練法和舊設定不受影響', () => {
  const hand = 'right'
  const partial = rows(hand, hold({ hidden: 27 }, 12))
  for (const stroke of dinks) {
    assert.equal(reviewClip({ hand, stroke }, partial, width, height).stats.started, true)
    assert.equal(reviewClip({ hand, stroke, stance: false }, partial, width, height).stats.started, true)
    const checked = reviewClip({ hand, stroke, stance: true }, partial, width, height)
    assert.equal(checked.stats.started, false)
    assert.equal(checked.stats.preparation?.key, 'feetFrame')
  }
  for (const stroke of ['serve', 'forehand', 'backhand'] as const) {
    const r = reviewClip({ hand, stroke, stance: true }, partial, width, height)
    assert.ok(r.stats.started, stroke)
    assert.ok(r.frames.every(({ reading }) => 'value' in reading && !reading.stance))
  }
})

test('正反手丁克都先修正站距，再等持拍手連續停穩才開始', () => {
  for (const hand of hands) {
    for (const stroke of dinks) {
      const profile = { hand, stroke, stance: true }
      const bad = [...hold({ ratio: 0.75 }, 10), ...hold({ ratio: 1.8 }, 10)]
      const clip = reviewClip(profile, rows(hand, [...bad, ...hold({}, 5)]), width, height)
      assert.ok(clip.frames.slice(0, -1).every((f) => !f.guidance.form.started))
      assert.equal(clip.stats.preparation?.key, 'feetReady')
      assert.equal(clip.stats.preparation?.ratio, 0.75)
      assert.equal(clip.stats.stage, 'ready')
      assert.equal(clip.stats.attempts, 0)
    }
  }
})

test('揮拍中連續四格遮住腳踝不切斷手腕軌跡或改變丁克比對', () => {
  const path: [number, number][] = [
    [0.3, 0.28],
    [0.42, 0.2],
    [0.46, 0.18],
    [0.37, 0.25],
    [0.3, 0.37],
    [0.25, 0.44],
    [0.2, 0.51],
    [0.1, 0.55],
    [0.05, 0.38],
    [0, 0.5],
  ]
  for (const hand of hands) {
    for (const stroke of dinks) {
      const profile = { hand, stroke, stance: true }
      function clip(mask: boolean) {
        const moving = path.map(([x, y], i): Pose => ({
          wrist: [stroke === 'dink' ? x : -x, y],
          hidden: mask && i >= 2 && i <= 5 ? 28 : undefined,
        }))
        return reviewClip(profile, rows(hand, [...hold({}, 8), ...moving, ...hold({}, 8)]), width, height)
      }
      const control = clip(false)
      const masked = clip(true)
      assert.equal(control.stats.clean, 1)
      assert.deepEqual([masked.stats.attempts, masked.stats.clean, masked.stats.missed], [1, 1, 0])
      assert.equal(masked.stats.latest?.stanceRatio, 1.2)
      assert.deepEqual(masked.stats.latest, control.stats.latest)
      const sequence = [
        ...hold({}, 8),
        ...path.map(([x, y]): Pose => ({ wrist: [stroke === 'dink' ? x : -x, y] })),
        ...hold({}, 8),
      ]
      for (const direction of [-1, 1]) {
        for (const movement of ['shuffle', 'brief', 'lean', 'feetOnly', 'small']) {
          const series = rows(hand, sequence)
          series.forEach(({ people }, i) => {
            const dx =
              (Math.max(0, Math.min(i - 8, 3)) * direction * (movement === 'small' ? 10 : 22)) / width
            if (movement === 'brief' && i !== 12) return
            people[0].forEach((landmark, j) => {
              if (movement === 'lean' && j >= 25) return
              if (movement === 'feetOnly' && j < 25) return
              landmark.x += dx
            })
          })
          const result = reviewClip(profile, series, width, height)
          if (movement === 'shuffle') {
            assert.deepEqual([result.stats.attempts, result.stats.relocated, result.stats.missed], [0, 1, 1])
            assert.equal(reviewClip({ ...profile, stance: false }, series, width, height).stats.clean, 1)
          } else {
            assert.equal(result.stats.relocated, undefined, movement)
            assert.equal(result.stats.clean, 1, movement)
          }
        }
      }
    }
  }
})
