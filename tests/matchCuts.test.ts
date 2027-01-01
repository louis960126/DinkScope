import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchCuts, planCuts } from '../src/matchCuts'

function rally(start: number, end: number, hits = 2) {
  return { start, end, hits, winner: null, reason: '', label: '短交換' }
}
function shot(rally: number, id: number | null) {
  return { rally, id, time: 21, kind: '擊球', result: '', inferred: false }
}

test('reel sorts by time, clips margins to the analysis and filters by one-based rally membership', () => {
  const data = { start: 19, end: 34, sourceDuration: 34.2 }
  const report = {
    rallies: [rally(33, 33.9), rally(19.2, 21), rally(21.8, 23), rally(25, 26, 1), rally(32, 39)],
    shots: [shot(0, 1), shot(1, 2), shot(2, 1), shot(2, 1), shot(3, null)],
  }
  const cuts = matchCuts(report, data)
  assert.deepEqual(
    cuts.map((c) => c.rally),
    [2, 3, 1],
  )
  assert.deepEqual(planCuts(cuts).ranges, [
    { start: 19, end: 23.5 },
    { start: 32.5, end: 34 },
  ])
  assert.deepEqual(matchCuts(report, data, 1), [cuts[0]])
  assert.deepEqual(matchCuts(report, data, 3), [])
  assert.deepEqual(planCuts(cuts, new Set()).ranges, [])
})

test('only merged duration counts, auto-pick skips oversized ranges and explicit overages are flagged', () => {
  const cuts = matchCuts(
    { rallies: [rally(0, 79.5), rally(1, 5), rally(79, 91), rally(100.5, 109.5)], shots: [] },
    { start: 0, end: 120, sourceDuration: 120 },
  )
  const auto = planCuts(cuts)
  assert.deepEqual([...auto.selected], [1, 2, 4])
  assert.equal(auto.length, 90)
  assert.equal(auto.tooLong, false)
  const all = planCuts(cuts, new Set([1, 2, 3, 4]))
  assert.equal(all.tooLong, true)
  assert.equal(all.length, 101.5)
  assert.equal(all.selected.size, 4)
})
