import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planRetest, practiceKey, practiceSeries } from '../src/practice.ts'
import type { Practice } from '../src/data.ts'

function drill(n: number, score?: number, extra?: Partial<Practice>): Practice {
  const stamp = (i: number) => new Date(Date.UTC(2026, 4, i)).toISOString()
  return {
    id: 'trial-' + n,
    player: 'A',
    title: '正手',
    detail: '連續十球斜線',
    conditions: '底線，慢球',
    date: stamp(12 - n),
    done: stamp(12 + n),
    score,
    ...extra,
  }
}

test('only a completed drill from this player gets a result, and a first test has no change', () => {
  assert.deepEqual(
    practiceSeries([drill(1, undefined, { done: undefined }), drill(2, 6, { player: 'B' })], 'A'),
    [],
  )
  const [group] = practiceSeries([drill(1, 0)], 'A')
  assert.deepEqual(
    group.measured.map((p) => p.score),
    [0],
  )
  assert.equal(group.change, undefined)
})

test('completion time orders each series, preserving the source, zero and the ten-ball ceiling', () => {
  const source = [drill(2, 10), drill(3, 0), drill(1, 8)]
  const [group] = practiceSeries(source, 'A')
  assert.deepEqual(
    group.entries.map((p) => p.score),
    [0, 10, 8],
  )
  assert.deepEqual(
    source.map((p) => p.score),
    [10, 0, 8],
  )
  assert.equal(group.change, -10)
  assert.equal(practiceSeries([drill(1, 0), drill(2, 10)], 'A')[0].change, 10)
  assert.equal(practiceSeries([drill(1, 3), drill(2, 3)], 'A')[0].change, 0)
})

test('title, description, player and manually confirmed conditions define comparable tests', () => {
  const source = [
    drill(1, 4),
    drill(2, 7, { conditions: '  底線，慢球 ' }),
    drill(3, 5, { conditions: '快球' }),
    drill(4, 5, { title: '反手' }),
    drill(5, 10, { detail: '直線' }),
    drill(6, 8, { player: 'B' }),
  ]
  const groups = practiceSeries(source, 'A')
  assert.equal(groups.length, 4)
  assert.deepEqual(
    groups.map((g) => g.entries.length),
    [1, 1, 1, 2],
  )
  assert.equal(groups[3].change, 3)
  assert.notEqual(
    practiceKey(drill(1, 4, { detail: 'x/y', title: 'a' })),
    practiceKey(drill(2, 4, { title: 'a/x', detail: 'y' })),
  )
})

test('missing tests stay visible without contributing an invented change or zero', () => {
  const [group] = practiceSeries([drill(1, 4), drill(2), drill(3, 7)], 'A')
  assert.equal(group.entries.length, 3)
  assert.deepEqual(
    group.measured.map((p) => p.score),
    [7, 4],
  )
  assert.equal(group.change, undefined)
  assert.equal(practiceSeries([drill(1, 4), drill(2, 7), drill(3)], 'A')[0].change, undefined)
  const [unverified] = practiceSeries(
    [drill(1, 0, { conditions: ' ' }), drill(2, 8, { conditions: undefined })],
    'A',
  )
  assert.equal(unverified.measured.length, 2)
  assert.equal(unverified.change, undefined)
})

test('a retest carries the planned conditions but never copies old scores, completion, or notes', () => {
  const old = drill(1, 8, { notes: '上次心得' })
  const next = planRetest(old, 'new', '2026-12-20T03:00:00.000Z')
  assert.equal(practiceKey(old), practiceKey(next))
  assert.equal(next.conditions, old.conditions)
  assert.equal(next.id, 'new')
  assert.equal(next.done, undefined)
  assert.equal(next.notes, undefined)
  assert.equal(next.score, undefined)
  assert.equal(old.score, 8)
})
