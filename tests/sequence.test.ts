import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  checkSelection,
  splitTake,
  joinTake,
  inside,
  takenDuration,
  orderTakes,
  usableSpan,
  takeTitle,
  groupForMovie,
  type Take,
} from '../src/sequence.ts'
const one: Take = { id: 'a', start: 2, end: 12, selected: true, peak: 5, strength: 0.85, stroke: 'dink' }
const two: Take = { id: 'b', start: 14, end: 23, selected: true, stroke: 'serve' }
test('time order, range limits, invalid times, exact boundaries and gaps', () => {
  assert.deepEqual(orderTakes([two, one]), [one, two])
  assert.equal(checkSelection([one, two], 30), '')
  assert.equal(checkSelection([one, { ...two, start: 12 }], 30), '')
  assert.equal(takenDuration([one, two]), 19)
  assert(checkSelection([one, { ...two, start: 11.9 }], 30))
  assert(checkSelection([two, one], 30))
  assert(checkSelection([], 30))
  for (const t of [
    { start: -1, end: 2 },
    { start: NaN, end: 8 },
    { start: 2, end: Infinity },
    { start: 2, end: 2.9 },
    { start: 0, end: 31 },
    { start: 45, end: 57 },
  ])
    assert(!usableSpan(t, 50))
})
test('split preserves manual stroke, removes inferred peaks and avoids counting the boundary twice', () => {
  const [a, b] = splitTake([one], 'a', 4.5674)
  assert.equal(a.end, 4.567)
  assert.equal(b.start, 4.567)
  assert.equal(a.peak, undefined)
  assert.equal(b.stroke, 'dink')
  assert.notEqual(a.id, b.id)
  assert.deepEqual(
    [2, 3, 4.567, 10, 12].filter((t) => inside(t, a, 12)),
    [2, 3],
  )
  assert.deepEqual(
    [2, 3, 4.567, 10, 12].filter((t) => inside(t, b, 12)),
    [4.567, 10, 12],
  )
  assert(!inside(12, b, 19))
  for (const n of [1, 2, 2.999, 11.01, 12, NaN]) assert.throws(() => splitTake([one], 'a', n))
})
test('joining requires confirmation by reselection, clears conflicting labels, keeps overlap union', () => {
  const [merged] = joinTake([one, two], 'a')
  assert.equal(merged.start, 2)
  assert.equal(merged.end, 23)
  assert.equal(merged.selected, false)
  assert.equal(merged.stroke, undefined)
  assert.equal(joinTake([one, { ...two, start: 3, end: 6 }], 'a')[0].end, 12)
  assert.throws(() => joinTake([one, { ...two, end: 40 }], 'a'))
  assert.throws(() => joinTake([one], 'a'))
})
test('clip names keep timing, including after truncation at a surrogate pair', () => {
  const title = takeTitle('🏓'.repeat(45), one, '放小球')
  assert(title.length <= 60 && title.includes('2.00–12.00s'))
  assert(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(title))
})
test('movie grouping never needs a filename and is scoped to a player', async () => {
  const first = await groupForMovie(new Blob(['sports']), 'p1')
  assert.equal(await groupForMovie(new Blob(['sports']), 'p1'), first)
  assert.notEqual(await groupForMovie(new Blob(['sports']), 'p2'), first)
  assert.notEqual(await groupForMovie(new Blob(['sports2']), 'p1'), first)
  assert(!first.includes('sports'))
})
