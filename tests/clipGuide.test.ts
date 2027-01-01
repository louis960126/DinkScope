import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SwingReport } from '../src/strokeReference'
import { demonstrationPose, guideFrame } from '../src/clipGuide'
const example = (start: number): SwingReport => ({
  start,
  at: start + 3,
  checks: [],
  split: 1,
  path: [start, start + 1, start + 3].map((t) => ({ x: 0, y: 0, t })),
})
const two = [example(5), example(12)]
test('示範分開按拉拍及送拍時間同步，轉折與結束時間不因手動跳轉的小誤差閃動', () => {
  for (const [time, phase, stage, progress] of [
    [5, '拉拍', 0, 0],
    [5.5, '拉拍', 0, 0.5],
    [6, '轉折', 1, 0],
    [7, '送拍', 1, 0.5],
    [8, '結束', 2, 1],
    [5.9999, '轉折', 1, 0],
    [7.9999, '結束', 2, 1],
    [8.00004, '結束', 2, 1],
  ] as const) {
    const f = guideFrame(two, 33, time)!
    assert.equal(f.inside, true)
    assert.equal(f.activeStep, phase === '拉拍' ? 0 : phase === '轉折' ? 1 : 2)
    assert.deepEqual([f.number, f.phase, f.stage, f.progress], [32, phase, stage, progress])
  }
})
test('空檔只找最近一拍作為跳轉目標，未保留、無效或未到該拍時不顯示同步動作', () => {
  for (const t of [0, 4, 8.01, 10, 10.5, 11, 16, 82]) {
    const f = guideFrame(two, 33, t)!
    assert.equal(f.phase, '片段外')
    assert.equal(f.inside, false)
    assert.equal(f.activeStep, undefined)
    assert.equal(f.number, t <= 10 ? 32 : 33)
  }
  assert.equal(guideFrame([], 0, 1), undefined)
  assert.equal(guideFrame(two, 33, NaN), undefined)
  assert.equal(guideFrame([{ ...two[0], split: 0 }], 1, 6), undefined)
  assert.equal(guideFrame([{ ...two[0], split: 9 }], 1, 6), undefined)
  assert.equal(guideFrame(two, 33, 14)?.number, 33)
})

test('四格示意在轉折後插入擊球姿勢，保留三個實際定位點', () => {
  const times = [5, 5.5, 6, 6.5, 7, 7.4, 8]
  const frames = times.map((t) => guideFrame(two, 33, t)!)
  assert.deepEqual(frames.map(demonstrationPose), [0, 1, 1, 2, 2, 3, 3])
  assert.deepEqual(
    frames.map((f) => f.stage),
    [0, 0, 1, 1, 1, 1, 2],
  )
})
