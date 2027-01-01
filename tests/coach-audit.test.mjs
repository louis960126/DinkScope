import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changes, currentPairs } from '../scripts/coach-audit.mjs'

test('口令文字與實際音檔符合已記錄的版本', () => {
  const pairs = currentPairs()
  const { keep, ...rest } = changes(pairs)
  assert.deepEqual(rest, { record: [], restore: [], review: [], retired: [] })
  assert.deepEqual(keep, Object.keys(pairs))
})
test('改字、遺失、檔案互換與已另配新音分開處理，避免重複製作', () => {
  const original = {
    a: { text: '甲', hash: 'A' },
    b: { text: '乙', hash: 'B' },
    c: { text: '丙', hash: 'C' },
    d: { text: '丁', hash: 'D' },
  }
  const now = {
    a: { text: '甲一', hash: 'A' },
    b: { text: '乙', hash: null },
    c: { text: '丙', hash: 'E' },
    e: { text: '戊', hash: null },
  }
  const result = changes(now, original)
  assert.deepEqual(
    result.record.map((x) => x.id),
    ['a', 'e'],
  )
  assert.deepEqual(result.restore, [{ id: 'b', text: '乙', from: '備份' }])
  assert.deepEqual(result.review, [{ id: 'c', text: '丙', hash: 'E' }])
  assert.deepEqual(result.retired, ['d'])
  const swap = changes({ ...original, a: { text: '甲', hash: 'B' }, b: { text: '乙', hash: 'A' } }, original)
  assert.equal(swap.record.length, 0)
  assert.deepEqual(
    swap.restore.map((x) => x.from),
    ['b', 'a'],
  )
})
