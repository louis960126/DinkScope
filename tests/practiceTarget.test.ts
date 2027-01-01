import assert from 'node:assert/strict'
import test from 'node:test'
import type { Landmark } from '../src/motion'
import { reviewClip } from '../src/clipCoach'
import { armPosition } from '../src/strokeReference'
import {
  cornerPose,
  practicePoint,
  practiceRows,
  practiceTracker,
  type PracticeObservation,
} from '../src/practiceTarget'

function torso(x: number, y = 0.34) {
  const p: Landmark[] = []
  for (const [i, dx, dy] of [
    [11, 0.06, 0],
    [12, -0.06, 0],
    [23, 0.04, 0.3],
    [24, -0.04, 0.3],
  ])
    p[i] = { x: x + dx, y: y + dy, visibility: 0.99 }
  return p
}

test('點選位置對應原片座標，略過上下和左右黑邊', () => {
  const box = { left: 10, top: 10, width: 300, height: 300 }
  assert.equal(practicePoint(box, 1600, 900, 85, 30), undefined)
  assert.equal(practicePoint(box, 900, 1600, 30, 160), undefined)
  assert.deepEqual(practicePoint(box, 1600, 900, 85, 160), { x: 0.25, y: 0.5 })
})

test('四個角落都排除，手動點選不能把小窗帶回評分', () => {
  for (const x of [0.1, 0.9])
    for (const y of [0.15, 0.85]) {
      const inset = torso(x, y)
      assert.ok(cornerPose(inset))
      assert.deepEqual(armPosition('right', [inset], 640, 360), { issue: 'front' })
      assert.equal(practiceTracker({ x, y: y + 0.12 }, 640, 360)([inset], 0).status, 'outside')
      const rows = practiceRows([{ time: 0, people: [inset] }], 640, 360)
      const report = reviewClip({ stroke: 'forehand', hand: 'right' }, rows, 640, 360)
      assert.equal(report.stats.attempts, 0)
      assert.match(report.note, /排除角落小窗/)
    }
  const main = torso(0.5, 0.15)
  assert.deepEqual(practiceRows([{ time: 0, people: [torso(0.94, 0.09), main] }], 640, 360), [
    { time: 0, people: [main], excluded: 1 },
  ])
})

test('從選人時間往前和往後追蹤，模型輸出次序互換也不換人，未選人則多人不評', () => {
  const moving = Array.from({ length: 7 }, (_, i) => torso(0.3 + i * 0.02))
  const other = torso(0.78)
  const sample = (): PracticeObservation[] =>
    moving.map((p, i) => ({ time: i / 15, people: i % 2 ? [other, p] : [p, other] }))
  const rows = practiceRows(sample(), 640, 360, { time: 0.2, x: 0.36, y: 0.49 })
  for (const [i, row] of rows.entries()) {
    assert.equal(row.people.length, 1)
    assert.equal(row.people[0], moving[i])
    assert.equal(row.target, 'matched')
  }
  for (const row of practiceRows(sample(), 640, 360))
    assert.deepEqual(armPosition('right', row.people, 640, 360), { issue: 'single' })
  const outside = practiceRows(sample(), 640, 360, { time: 0.2, x: 0.5, y: 0.49 })
  assert.ok(outside.every((row) => row.people.length === 0 && row.target === 'outside'))
  assert.match(reviewClip({ stroke: 'forehand', hand: 'right' }, outside, 640, 360).note, /無法確認點選的人/)
})

test('短暫掉幀允許同一人回來，超過時限後不交棒', () => {
  const track = practiceTracker({ x: 0.3, y: 0.49 }, 640, 360)
  assert.equal(track([torso(0.3)], 0).index, 0)
  assert.equal(track([torso(0.7)], 0.1).status, 'missing')
  assert.equal(track([torso(0.7), torso(0.31)], 0.2).index, 1)
  assert.equal(track([torso(0.31)], 0.6).status, 'missing')
  assert.equal(track([torso(0.31)], 0.7).status, 'missing')
})

test('位置接近仍排除不同衣色的人，影像色彩不帶入分析報告', () => {
  const rows = practiceRows(
    [
      { time: 0, people: [torso(0.3)], colors: [[10, 10, 10]] },
      { time: 0.1, people: [torso(0.3)], colors: [[210, 210, 210]] },
      {
        time: 0.2,
        people: [torso(0.3), torso(0.32)],
        colors: [
          [210, 210, 210],
          [20, 10, 10],
        ],
      },
    ],
    640,
    360,
    { time: 0, x: 0.3, y: 0.49 },
  )
  assert.deepEqual(
    rows.map((row) => row.target),
    ['matched', 'missing', 'matched'],
  )
  assert.deepEqual(rows[2].people, [torso(0.32)])
  assert.ok(rows.every((row) => !row.colors))
})

test('交錯時無法確定目標就停止，剩下的人不自動接手', () => {
  const track = practiceTracker({ x: 0.4, y: 0.49 }, 640, 360)
  assert.equal(track([torso(0.4)], 0).status, 'matched')
  assert.equal(track([torso(0.39), torso(0.41)], 0.1).status, 'uncertain')
  assert.deepEqual(track([torso(0.41)], 0.2), { status: 'uncertain' })
})
