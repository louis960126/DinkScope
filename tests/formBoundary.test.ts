import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Hand, Landmark } from '../src/motion'
import { armPosition, inspectSwing, readyFault, type FormStroke } from '../src/strokeReference'

const hands = ['right', 'left'] as const
const scales = [48, 90, 120, 150] as const
const delta = 1e-10

// Centered, front-facing torso. Projection through normalized MediaPipe
// coordinates can put the two hands a few floating-point units apart.
function arm(hand: Hand, scale: number, x: number, y: number) {
  const point = (u: number, v: number) => ({
    x: (320 + scale * u) / 640,
    y: (240 - scale * v) / 360,
    visibility: 1,
  })
  const pose: Landmark[] = []
  const d = hand === 'right' ? 1 : 0
  const sign = d ? -1 : 1
  pose[11] = point(0.35, 1)
  pose[12] = point(-0.35, 1)
  pose[23] = point(0.23, 0)
  pose[24] = point(-0.23, 0)
  pose[13 + d] = point((sign * (0.35 + x)) / 2, (1 + y) / 2 - 0.09)
  pose[15 + d] = point(sign * x, y)
  const reading = armPosition(hand, [pose], 640, 360)
  assert.ok('value' in reading)
  return reading
}

function evaluate(stroke: FormStroke, hand: Hand, scale: number, side: number) {
  const load = arm(hand, scale, side, 0.1)
  const finish = arm(hand, scale, 0.05, 0.59)
  const path = [load, load, load, finish, finish, finish].map(({ x, y }, i) => ({ x, y, t: i / 15 }))
  return inspectSwing(stroke, path, 2)
}

test('預備區含左右 38% 端點，鏡像或縮放不改變是否提醒回中', () => {
  for (const hand of hands) {
    for (const scale of scales) {
      for (const sign of [-1, 1]) {
        const check = (x: number) => readyFault(arm(hand, scale, sign * x, 0.53))
        assert.equal(check(0.38 - delta), undefined)
        assert.equal(check(0.38), undefined)
        assert.equal(check(0.38 + delta), 'centerHand')
      }
    }
  }
})

test('正反手抽球拉拍至少 38% 即可判斷方向，略短時仍保留未比對', () => {
  for (const hand of hands) {
    for (const scale of scales) {
      for (const stroke of ['forehand', 'backhand'] as const) {
        const sign = stroke === 'forehand' ? 1 : -1
        const check = (x: number) => evaluate(stroke, hand, scale, sign * x)
        assert.equal(check(0.38 - delta), undefined)
        for (const side of [0.38, 0.38 + delta]) {
          const good = check(side)
          assert.ok(good)
          assert.equal(good.fix, undefined)
          assert.equal(check(-side)?.fix, stroke === 'forehand' ? 'foreSide' : 'backSide')
        }
      }
    }
  }
})

test('丁克與發球朝反方向超過 38% 才提醒，端點換手後仍一致', () => {
  for (const hand of hands) {
    for (const scale of scales) {
      for (const [stroke, sign, fix] of [
        ['dink', -1, 'dinkSide'],
        ['backDink', 1, 'backDinkSide'],
        ['serve', -1, 'foreSide'],
      ] as const) {
        for (const side of [0.38 - delta, 0.38, 0.38 + delta]) {
          const report = evaluate(stroke, hand, scale, sign * side)
          assert.ok(report)
          assert.equal(report.fix, side > 0.38 ? fix : undefined, [hand, scale, stroke, side].join(' '))
        }
      }
    }
  }
})
