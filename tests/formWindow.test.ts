import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStrokeCoach } from '../src/strokeCoach'
import type { Arm, FormStroke } from '../src/strokeReference'

// Synthetic playing-wrist observations in torso lengths. Only the wrist moves.
type Point = [x: number, y: number]
const center: Point = [0, 0.5]
const hold = (n: number) => Array<Point>(n).fill(center)
function observe(rows: (Point | null)[], stroke: FormStroke = 'serve', hz = 15) {
  const step = createStrokeCoach(stroke, 5, 'clip')
  return rows.map((p, i) => {
    if (!p) return step({ issue: 'upper' }, i / hz).form
    const [x, y] = p
    const arm: Arm = {
      x,
      y,
      value: y * 100,
      scale: 100,
      breadth: 0.7,
      sign: -1,
      origin: { x: 320, y: 240 },
      points: [],
    }
    return step(arm, i / hz).form
  })
}

test('預備停穩不限於片頭第一窗，前置移動後剛好五格也就緒', () => {
  const approach: Point[] = [
    [-0.31, 0.5],
    [-0.24, 0.5],
    [-0.17, 0.5],
    [-0.12, 0.5],
  ]
  for (let n = 0; n <= approach.length; n++) {
    const frames = observe([...approach.slice(n), ...hold(5)])
    assert.equal(
      frames.findIndex((s) => s.started),
      frames.length - 1,
      '裁去 ' + n + ' 格',
    )
    assert.equal(frames.at(-1)?.stage, 'ready')
  }
})

test('看不到手腕或離開預備區後重新累計，格數與停穩時間都要足夠', () => {
  for (const interruption of [null, [0, -0.1] as Point]) {
    const frames = observe([...hold(4), interruption, ...hold(5)], 'serve', 10)
    assert.equal(
      frames.findIndex((s) => s.started),
      9,
    )
  }
  const fast = observe(hold(9), 'serve', 30)
  assert.equal(
    fast.findIndex((s) => s.started),
    8,
  )
})

test('手腕持續滑過身前或突然拉開再折返，不能視為停穩', () => {
  const slide = Array.from({ length: 21 }, (_, i): Point => [-0.3 + i * 0.03, 0.5])
  const loop: Point[] = [center, [0.08, 0.5], [0.24, 0.5], [0.08, 0.5], center]
  for (const rows of [slide, loop]) assert.ok(observe(rows).every((s) => !s.started))
})

test('丁克大幅外拉時的小幅上繞仍是拉拍，真正回送後才提示縮小拉拍', () => {
  const opening: Point[] = [
    [0.43, 0.2],
    [0.66, 0.08],
    [0.83, 0.06],
    [0.88, 0.12],
    [0.94, 0.23],
    [1, 0.31],
    [1.05, 0.37],
    [1.1, 0.25],
    [1.13, 0.17],
  ]
  const send: Point[] = [[1, 0.2], [0.8, 0.28], [0.6, 0.4], [0.4, 0.48], [0.2, 0.58], [0.07, 0.45], center]
  const compact: Point[] = [
    [0.3, 0.28],
    [0.42, 0.2],
    [0.46, 0.18],
    [0.37, 0.25],
    [0.3, 0.37],
    [0.25, 0.44],
    [0.2, 0.51],
    [0.1, 0.55],
    [0.05, 0.38],
    center,
  ]
  for (const stroke of ['dink', 'backDink'] as const) {
    const side = stroke === 'dink' ? 1 : -1
    const play = (path: Point[]) =>
      observe([...hold(5), ...path.map(([x, y]): Point => [side * x, y])], stroke)
    const frames = play([...opening, ...send])
    assert.ok(
      frames.slice(5, 5 + opening.length).every((s) => s.stage === 'load'),
      stroke,
    )
    const last = frames.at(-1)!
    assert.deepEqual([last.attempts, last.clean, last.latest?.fix], [1, 0, 'dinkSmall'], stroke)
    const control = play(compact).at(-1)!
    assert.deepEqual([control.attempts, control.clean], [1, 1], stroke)
  }
})
