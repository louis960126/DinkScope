import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStrokeCoach } from '../src/strokeCoach'
import type { Arm, FormStroke } from '../src/strokeReference'

type Point = [x: number, y: number]
const ready: Point = [0.04, 0.53]
const hold = (n: number, p = ready) => Array<Point>(n).fill(p)
const move = ([x, y]: Point, [u, v]: Point) =>
  Array.from({ length: 5 }, (_, i): Point => [x + ((u - x) * (i + 1)) / 5, y + ((v - y) * (i + 1)) / 5])
const motion = (start: Point, low: Point, finish: Point) => [
  ...move(start, low),
  ...hold(2, low),
  ...move(low, finish),
]

// 10 Hz fixed camera with simulated speaker occupancy, including the introduction.
function guided(stroke: FormStroke, path: Point[], seconds = 1.6) {
  const step = createStrokeCoach(stroke, 5, 'live', true)
  let free = 2.2
  const frames = path.map(([x, y], i) => {
    const t = i / 10
    const a: Arm = {
      x,
      y,
      value: y * 100,
      points: [],
      origin: { x: 320, y: 240 },
      scale: 100,
      breadth: 0.7,
      sign: -1,
    }
    const result = step(a, t, t < free)
    if (result.cue) {
      assert.ok(t >= free, '口令不能打斷上一句')
      free = t + seconds
    }
    return result
  })
  return { frames, heard: frames.flatMap((f) => (f.cue ? [f.cue] : [])), last: frames.at(-1)!.form }
}

test('在預備區內垂手後沿原路回位，不當成下手發球或正反手丁克', () => {
  const high: Point = [0.04, 0.75]
  for (const stroke of ['serve', 'dink', 'backDink'] as const) {
    const drop = motion(high, [0.17, 0.13], high)
    const { last, heard } = guided(stroke, [...hold(40, high), ...drop, ...hold(45, high)])
    assert.ok(last.started)
    assert.equal(last.attempts, 0, stroke)
    assert.ok(!heard.includes('niceSwing') && !heard.includes('countTwo'))
  }
  // Same descent, but now the wrist stays extended instead of retracing it.
  const finish: Point = [0.14, 0.74]
  const push = motion(high, [0.17, 0.13], finish)
  const { last } = guided('dink', [...hold(40, high), ...push, ...hold(10, finish)])
  assert.equal(last.clean, 1)
})

test('保留短丁克的側向推起，以及從身前向上延伸的低手發球', () => {
  const cases: [FormStroke, Point, Point][] = [
    ['dink', [0.21, 0.18], [0.06, 0.51]],
    ['backDink', [-0.17, 0.18], [0.02, 0.51]],
    ['serve', [0.16, 0.14], [0.14, 0.84]],
  ]
  for (const [stroke, low, finish] of cases) {
    const { last } = guided(stroke, [...hold(40), ...motion(ready, low, finish), ...hold(9, finish)])
    assert.deepEqual([last.attempts, last.clean], [1, 1], stroke)
  }
})

test('手持續在身前來回擺動，初次報數和下一拍都要等到真正停穩', () => {
  const sway = (size: number) =>
    Array.from({ length: 50 }, (_, i): Point => [0.04 + size * Math.sin((i * Math.PI) / 3), 0.53])
  const opening = guided('dink', [...sway(0.17), ...hold(50)])
  assert.ok(opening.frames.slice(0, 50).every((f) => !f.form.started))
  assert.ok(opening.heard.includes('oneDink'))

  const good = motion(ready, [0.47, 0.2], ready)
  const before = [...hold(40), ...good, ...hold(5), ...sway(0.24)]
  const next = guided('dink', [...before, ...hold(30)])
  assert.equal(next.last.clean, 1)
  assert.ok(next.frames.slice(0, before.length).every((f) => f.cue !== 'countTwo'))
  assert.equal(next.heard.filter((k) => k === 'countTwo').length, 1)
})

test('連續兩次未能比對，等待聲道可用再說一次重試，然後重報原拍次', () => {
  const drop = motion(ready, [ready[0], -0.03], ready)
  for (const seconds of [1.6, 2.96]) {
    const { heard, last } = guided(
      'serve',
      [...hold(40), ...drop, ...hold(26), ...drop, ...hold(65)],
      seconds,
    )
    assert.deepEqual([last.attempts, last.missed], [0, 2])
    assert.deepEqual(heard, ['oneServe', 'oneServe', 'againPace', 'oneServe'])
  }
})
