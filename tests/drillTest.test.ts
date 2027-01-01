import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countPractice } from '../src/drillTest.ts'
import type { RallyTag } from '../src/rally.ts'

function series(n = 10): RallyTag[] {
  return Array.from({ length: n }, (_, i) => ({
    id: 'tag' + i,
    time: i + 1,
    stroke: 'return',
    actor: 'self',
    wing: 'forehand',
    result: i % 3 ? 'kept' : 'out',
  }))
}
test('never selects a subset or counts a partner in a practice test', () => {
  for (const n of [0, 9, 11, 25]) assert.deepEqual(countPractice(series(n)), [])
  const a = series()
  a[0].actor = 'partner'
  assert.deepEqual(countPractice(a), [])
  a[0].actor = undefined
  assert.deepEqual(countPractice(a), [])
})
test('ten-ball tests keep handedness, error count, zero and serve distinctions', () => {
  const a = series()
  a[0].wing = 'backhand'
  assert.deepEqual(countPractice(a), [])
  const b = series().map((t) => ({ ...t, stroke: 'serve' as const, wing: undefined, result: 'net' as const }))
  assert.deepEqual(
    countPractice([...series(), ...b]).map((t) => [t.id, t.hits]),
    [
      ['serve', 0],
      ['returnForehand', 6],
    ],
  )
})
