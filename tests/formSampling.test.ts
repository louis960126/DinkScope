import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStrokeCoach } from '../src/strokeCoach'
import type { Arm } from '../src/strokeReference'

const ready: Arm = {
  x: 0.04,
  y: 0.53,
  value: 53,
  origin: { x: 320, y: 240 },
  scale: 90,
  sign: -1,
  breadth: 0.7,
  points: [],
}

test('平均每秒四格但長短交錯無法就緒，說明相機過慢，恢復後須重新穩定', () => {
  const smooth = createStrokeCoach('serve', 5)
  const uneven = createStrokeCoach('serve', 5)
  const baseline = Array.from({ length: 25 }, (_, i) => smooth(ready, i / 4))
  const jitter = Array.from({ length: 25 }, (_, i) => uneven(ready, i / 4 + (i % 2) * 0.05))
  assert.ok(baseline.at(-1)?.form.started)
  assert.ok(baseline.every((g) => g.action !== 'slowCamera'))
  assert.ok(jitter.every((g) => !g.form.started && !g.form.attempts))
  assert.ok(jitter.some((g) => g.action === 'slowCamera'))
  assert.ok(jitter.some((g) => g.cue === 'slowCamera'))
  const stable = Array.from({ length: 50 }, (_, i) => uneven(ready, 6.1 + i / 10))
  assert.equal(stable[4].form.started, false)
  assert.ok(stable.at(-1)?.form.started)
  assert.equal(stable.at(-1)?.form.attempts, 0)
})

test('最近六個間隔達三次過長才警示，過期的慢格不累加', () => {
  function sample(gaps: number[]) {
    const step = createStrokeCoach('forehand', 5)
    let t = 0
    step(ready, t)
    return gaps.map((ms) => step(ready, (t += ms / 1000)))
  }
  const slow = sample([300, 200, 300, 200, 200, 300])
  assert.ok(slow.slice(0, 5).every((g) => g.action !== 'slowCamera'))
  assert.equal(slow[5].action, 'slowCamera')
  const sparse = sample([300, 200, 200, 300, 200, 200, 300, 200, 200, 300])
  assert.ok(sparse.every((g) => g.action !== 'slowCamera'))
})

test('拉拍中單次時間中斷仍放棄該拍，既不跨段評分也不提醒持續過慢', () => {
  const step = createStrokeCoach('forehand', 5)
  for (let i = 0; i <= 30; i++) step(ready, i / 10)
  const loaded = { ...ready, x: 0.74, y: 0.17, value: 17 }
  assert.equal(step(loaded, 3.1).form.stage, 'load')
  step(loaded, 3.2)
  const gap = step({ ...ready, x: -0.45, y: 0.84, value: 84 }, 3.51)
  assert.equal(gap.form.missed, 1)
  assert.equal(gap.form.stage, 'recover')
  assert.notEqual(gap.action, 'slowCamera')
  const after = step(ready, 3.61)
  assert.equal(after.form.attempts, 0)
  assert.equal(after.form.missed, 1)
})
