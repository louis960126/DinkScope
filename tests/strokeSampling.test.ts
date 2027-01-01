import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reviewClip } from '../src/clipCoach'
import type { Landmark } from '../src/motion'
import type { FormStroke } from '../src/strokeReference'

type Point = [x: number, y: number]
type Path = [time: number, x: number, y: number][]
const ready: Point = [0.04, 0.53]
const rates = [7, 10, 15].flatMap((hz) => [0, 0.5, 0.9].map((phase) => ({ hz, phase })))

function swing(load: Point, finish: Point, pause = 0.2): Path {
  return [
    [0, ...ready],
    [0.45, ...load],
    [0.75, ...load],
    [1.2, ...finish],
    [1.2 + pause, ...finish],
    [1.65 + pause, ...ready],
  ]
}

function position(path: Path, t: number): Point {
  if (t <= 0) return [path[0][1], path[0][2]]
  for (let i = 1; i < path.length; i++) {
    const [a, x, y] = path[i - 1]
    const [b, u, v] = path[i]
    if (t <= b) return [x + ((u - x) * (t - a)) / (b - a), y + ((v - y) * (t - a)) / (b - a)]
  }
  return ready
}

// One continuous wrist trajectory sampled at different times. Only the
// wrist landmark jumps in the outlier case. The elbow and camera stay put.
function sample(
  stroke: FormStroke,
  path: Path,
  { hz, phase }: (typeof rates)[number],
  { start = 4, stretch = 1, spike = false } = {},
) {
  const pt = (x: number, y: number): Landmark => ({
    x: (320 + 120 * x) / 640,
    y: (245 - 120 * y) / 360,
    visibility: 0.99,
    presence: 0.99,
  })
  const rows = Array.from({ length: 8 * hz }, (_, i) => {
    const time = (i + phase) / hz
    const [x, y] = position(path, (time - start) / stretch)
    const p: Landmark[] = []
    p[11] = pt(0.35, 1)
    p[12] = pt(-0.35, 1)
    p[23] = pt(0.23, 0)
    p[24] = pt(-0.23, 0)
    p[14] = pt(-(0.35 + x) / 2, (1 + y) / 2 - 0.09)
    p[16] = spike && i === Math.round(hz * (start + 0.6)) ? pt(-0.76, 0.8) : pt(-x, y)
    return { time, people: [p] }
  })
  const result = reviewClip({ stroke, hand: 'right' }, rows, 640, 360)
  assert.equal(result.visible, rows.length)
  return result
}

test('身前小幅拉拍的下手發球與丁克都有完整上送，快速短拍也各算一次', () => {
  const cases: [FormStroke, Path, number][] = [
    ['serve', swing([0.16, 0.14], [0.14, 0.84]), 1],
    ['dink', swing([0.21, 0.18], [0.06, 0.51]), 1],
    ['serve', swing([0.16, 0.14], [0.14, 0.84]), 0.78],
    ['dink', swing([0.44, 0.18], [0.06, 0.51]), 0.78],
  ]
  for (const rate of rates) {
    for (const [stroke, path, stretch] of cases) {
      const { stats } = sample(stroke, path, rate, { stretch })
      assert.deepEqual(
        [stats.attempts, stats.clean, stats.missed],
        [1, 1, 0],
        JSON.stringify({ stroke, stretch, ...rate }),
      )
    }
  }
})

test('拉拍中單格手腕尖峰不會提前切掉真正的正手上送', () => {
  const drive = swing([0.76, 0.22], [-0.49, 0.94])
  for (const rate of rates) {
    const control = sample('forehand', drive, rate).stats
    const noisy = sample('forehand', drive, rate, { spike: true }).stats
    for (const r of [control, noisy]) {
      assert.deepEqual([r.attempts, r.clean, r.missed], [1, 1, 0], JSON.stringify(rate))
      assert.ok(r.latest && r.latest.at >= 5.2)
      assert.ok(r.latest.path.some((p) => p.t >= 5.2 && p.y > 0.9))
    }
  }
})

test('低位平推後抬手回位不獲稱讚，可提示上送不足或保留未比對', () => {
  const flat: [FormStroke, Path, string][] = [
    ['serve', swing([0.71, 0], [0.04, 0.04], 0.14), 'serveLift'],
    ['forehand', swing([0.74, 0.17], [0.04, 0.19], 0.14), 'foreLift'],
    ['dink', swing([0.53, 0.23], [0.05, 0.24], 0.16), 'dinkLift'],
  ]
  for (const rate of rates) {
    for (const [stroke, path, fix] of flat) {
      const { stats, frames } = sample(stroke, path, rate)
      assert.equal(stats.clean, 0, JSON.stringify({ stroke, ...rate }))
      assert.ok(frames.every((f) => f.guidance.form.feedback !== 'niceSwing'))
      if (stats.attempts) assert.deepEqual(stats.errors, { [fix]: 1 })
    }
  }
})

test('開頭持拍手持續下降滑過預備區，直到完成揮動才停穩，不追認第一拍', () => {
  const slide: Path = [
    [0, 0.04, 1.15],
    [2.4, 0.18, -0.08],
    [2.7, 0.18, -0.08],
    [3.5, 0.18, 0.81],
    [3.8, 0.18, 0.81],
    [4.2, ...ready],
  ]
  for (const rate of rates) {
    const { stats, frames } = sample('serve', slide, rate, { start: 0 })
    assert.ok(
      frames.filter((f) => f.time < 2.4).every((f) => !f.guidance.form.started),
      JSON.stringify(rate),
    )
    assert.equal(stats.attempts, 0)
    assert.ok(stats.started)
  }
})

test('單純側舉再放下、垂手再回到原位都不算合格揮拍', () => {
  for (const rate of rates) {
    const raise = sample('forehand', swing([0.7, 1.34], ready), rate)
    const drop = sample('serve', swing([0.04, -0.03], ready), rate)
    for (const { frames, stats } of [raise, drop]) {
      assert.ok(stats.started)
      assert.equal(stats.clean, 0, JSON.stringify(rate))
      assert.ok(frames.every((f) => f.guidance.form.feedback !== 'niceSwing'))
    }
  }
})
