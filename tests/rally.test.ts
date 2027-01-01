import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  chronological,
  filterRallies,
  putTag,
  rallyStats,
  rallySummary,
  rallyTime,
  type RallyTag,
} from '../src/rally.ts'

function tag(change: Partial<RallyTag> = {}): RallyTag {
  return { id: '1', time: 42.35, stroke: 'drive', result: 'kept', ...change }
}

test('rounding carries into the next minute or hour while original timestamps remain untouched', () => {
  assert.equal(rallyTime(0), '00:00.0')
  assert.equal(rallyTime(59.99), '01:00.0')
  assert.equal(rallyTime(3599.98), '01:00:00.0')
  assert.equal(rallyTime(7275.236), '02:01:15.2')
  assert.equal(rallyTime(Infinity), '--:--.-')
  assert.equal(putTag([], tag({ time: 7275.236 }))[0]!.time, 7275.236)
})

test('adding and revising an earlier shot leave the source snapshot available for undo', () => {
  const old = [tag({ time: 25, zone: 'midRight' }), tag({ id: '2', time: 1 })]
  const copy = structuredClone(old)
  assert.deepEqual(
    chronological(old).map((t) => t.id),
    ['2', '1'],
  )
  const next = putTag(old, tag({ id: '3', time: 12 }))
  assert.deepEqual(
    next.map((t) => t.id),
    ['2', '3', '1'],
  )
  const changed = putTag(next, tag({ time: 0, result: 'out', zone: 'midRight' }))
  assert.deepEqual(
    changed.map((t) => t.id),
    ['1', '2', '3'],
  )
  assert.equal(changed[0]!.zone, undefined)
  assert.equal(next[2]!.zone, 'midRight')
  assert.deepEqual(old, copy)
})

test('direction is never assigned to a miss or to a shot with no observed bounce', () => {
  const tags = [
    tag({ result: 'kept', zone: 'shortLeft' }),
    tag({ id: '2', stroke: 'volley', result: 'winner' }),
    tag({ id: '3', stroke: 'dink', result: 'winner', zone: 'shortLeft' }),
    tag({ id: '4', result: 'net', zone: 'midLeft' }),
    tag({ id: '5', result: 'out', zone: 'shortLeft' }),
    tag({ id: '6', stroke: 'dink', result: 'fault' }),
  ]
  const counts = rallyStats(tags)
  assert.deepEqual(counts.all, { total: 6, kept: 1, winner: 2, errors: 3, net: 1, out: 1, fault: 1 })
  assert.equal(counts.strokes.get('drive')?.errors, 2)
  assert.equal(counts.strokes.get('dink')?.total, 2)
  assert.equal(counts.located, 2)
  assert.equal(counts.zones.get('shortLeft'), 2)
  assert.equal(counts.zones.has('midLeft'), false)
  const text = rallySummary(tags)
  assert.match(text, /6 拍，延續 1、致勝 2、失誤 3/)
  assert.match(text, /丁克球 2 拍，延續 0、致勝 1、失誤 1/)
  assert.match(text, /已記落點 2 拍（我方視角） 左短 2/)
  assert.match(text, /只統計已標記/)
})

test('no fabricated match totals or percentages when data is absent', () => {
  assert.equal(rallySummary([]), '尚無逐球標記')
  assert.equal(rallyStats([]).all.total, 0)
  assert.match(rallySummary([tag()]), /尚無落點紀錄/)
  assert.doesNotMatch(rallySummary([tag()]), /%|NaN|undefined/)
})

test('player, wing, rally, stroke, zone and error filters intersect without assigning absent labels', () => {
  const first = tag({ time: 4.2, actor: 'self', wing: 'backhand', stroke: 'return', result: 'net', rally: 3 })
  const records = [
    first,
    { ...first, id: '2', time: 8, result: 'out' as const, rally: 4 },
    { ...first, id: '3', time: 10, actor: 'partner' as const },
    { ...first, id: '4', time: 11, wing: 'forehand' as const },
    { ...first, id: '5', time: 12, result: 'kept' as const, zone: 'midLeft' as const },
    tag({ id: '6', time: 13, result: 'net', stroke: 'return' }),
  ]
  const filters = { actor: 'self', wing: 'backhand', stroke: 'return', result: 'error' } as const
  assert.deepEqual(
    filterRallies(records, filters).map((t) => t.id),
    ['1', '2'],
  )
  assert.deepEqual(filterRallies(records, { ...filters, rally: 3 }), [first])
  assert.equal(filterRallies(records, { ...filters, zone: 'midLeft' }).length, 0)
  assert.equal(filterRallies(records, { zone: 'midLeft' }).length, 1)
  assert.equal(filterRallies(records, {}).length, 6)
  const revised = putTag(records, { ...first, wing: 'forehand', rally: 5, time: 3 })
  assert.equal(filterRallies(revised, filters).length, 1)
  assert.match(rallySummary(revised), /已標 3 個不同回合編號/)
  assert.match(rallySummary(revised), /00:03.0　第 5 回合 · 本人 · 正手 · 接發球 · 掛網/)
})

test('invalid tags cannot be appended by the editor', () => {
  for (const time of [Infinity, -1, NaN]) assert.throws(() => putTag([], tag({ time })), RangeError)
  assert.throws(() => putTag([], tag({ id: '' })), TypeError)
  for (const rally of [0, -1, 1.5, NaN, Infinity, 10000])
    assert.throws(() => putTag([], tag({ rally })), RangeError)
  for (const key of ['stroke', 'result', 'zone', 'actor', 'wing']) {
    assert.throws(() => putTag([], { ...tag(), [key]: 'constructor' }), TypeError)
  }
})
