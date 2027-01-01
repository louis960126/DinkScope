import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  canCompare,
  compareAt,
  referenceFor,
  sameSwing,
  wristGaps,
  type Comparison,
} from '../src/formComparison'
import { inspectSwing, type SwingReport } from '../src/strokeReference'

function currentSwing(): SwingReport {
  return inspectSwing(
    'forehand',
    [
      { t: 12, x: 0.5, y: 0.4 },
      { t: 12.1, x: 0.6, y: 0.3 },
      { t: 12.4, x: 0.7, y: 0.2 },
      { t: 12.6, x: 0.45, y: 0.45 },
      { t: 12.8, x: 0.2, y: 0.7 },
      { t: 13.2, x: -0.08, y: 0.9 },
    ],
    2,
  )!
}

function clip(): Comparison {
  const report = inspectSwing(
    'forehand',
    [
      { t: 3, x: 0.4, y: 0.45 },
      { t: 3.5, x: 0.6, y: 0.35 },
      { t: 4, x: 0.65, y: 0.2 },
      { t: 4.3, x: 0.45, y: 0.5 },
      { t: 4.5, x: 0.1, y: 0.8 },
      { t: 4.6, x: -0.1, y: 0.9 },
    ],
    2,
  )!
  return { stroke: 'forehand', hand: 'left', report, number: 1, source: 'clip' }
}
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b)

test('only manually selected complete swings without corrections qualify, but a corrected swing can be reviewed', () => {
  const good = currentSwing()
  assert.equal(canCompare(good), true)
  assert.equal(referenceFor('forehand', good), undefined)
  const fixed: SwingReport = { ...good, fix: 'foreLow' }
  assert.equal(canCompare(fixed), false)
  const selected = clip()
  assert.equal(referenceFor('forehand', fixed, selected), selected.report)
  assert.equal(referenceFor('forehand', selected.report, { ...selected, report: fixed }), undefined)
  assert.equal(canCompare({ ...good, checks: [{ ...good.checks[0], fix: 'foreSide' }] }), false)
  assert.equal(canCompare({ ...good, checks: [] }), false)
  assert.equal(canCompare({ ...good, split: 0 }), false)
  assert.equal(canCompare({ ...good, split: good.path.length - 2 }), false)
  assert.equal(canCompare({ ...good, start: 1 }), false)
  assert.equal(canCompare({ ...good, path: [] }), false)
})

test('same paths are suppressed, repeated timestamps or numbers in different sessions are independent', () => {
  const chosen = clip()
  const other = clip()
  assert.equal(sameSwing(chosen.report, { ...chosen.report }), true)
  assert.equal(referenceFor('forehand', chosen.report, chosen), undefined)
  assert.equal(sameSwing(chosen.report, other.report), false)
  assert.equal(referenceFor('forehand', other.report, chosen), chosen.report)
  assert.equal(referenceFor('backhand', other.report, chosen), undefined)
  assert.equal(referenceFor('dink', other.report, { ...chosen, stroke: 'backDink' }), undefined)
})

test('time interpolation aligns each phase separately including unequal lengths, the turn and endpoints', () => {
  const ref = clip().report
  const swing = currentSwing()
  const original = structuredClone([swing, ref])
  const first = compareAt(swing, 0, ref)!
  const load = compareAt(swing, 1, ref)!
  const split = compareAt(swing, 2, ref)!
  const send = compareAt(swing, 3, ref)!
  const last = compareAt(swing, 5, ref)!
  close(first.t, 3)
  close(load.fraction, 0.25)
  close(load.t, 3.25)
  close(load.x, 0.5)
  close(load.y, 0.4)
  assert.equal(load.difference, -10)
  close(split.t, 4)
  assert.equal(split.difference, 0)
  close(send.fraction, 0.25)
  close(send.t, 4.15)
  close(send.y, 0.35)
  assert.equal(send.difference, 10)
  close(last.t, ref.at)
  close(last.x, -0.1)
  assert.deepEqual([swing, ref], original)
})

test('left and right hands share paddle-side x and no extra mirroring is applied', () => {
  const current = currentSwing()
  const left = clip()
  const right = { ...left, hand: 'right' as const, source: 'live' as const }
  for (const choice of [left, right]) {
    const match = referenceFor('forehand', current, choice)!
    close(compareAt(current, 1, match)!.x, 0.5)
    close(compareAt(current, 5, match)!.x, -0.1)
  }
})

test('suspect spikes suppress the local comparison and prevent interpolation across the gap', () => {
  const current = currentSwing()
  const ref = clip().report
  ref.path[1].y = 2.3
  assert.deepEqual(wristGaps(ref.path), [false, true, false, false, false, false])
  assert.equal(compareAt(current, 1, ref), undefined)
  close(compareAt(current, 2, ref)!.t, 4)
  current.path[3].y = -2
  assert.equal(compareAt(current, 3, ref), undefined)
  assert.equal(compareAt(current, -1, ref), undefined)
  assert.equal(compareAt(current, 99, ref), undefined)
})

test('non-monotonic time or invalid coordinates cannot create a synced cursor', () => {
  for (const changes of [{ t: 3 }, { t: 2.9 }, { t: Infinity }, { x: NaN }, { y: Infinity }]) {
    const ref = clip().report
    Object.assign(ref.path[1], changes)
    assert.equal(canCompare(ref), false)
    assert.equal(compareAt(currentSwing(), 1, ref), undefined)
  }
})

// 15 Hz reconstruction. The split and following point are the rounded values
// shown on Android. Additional rows just supply a full two-phase test path.
function serveCase(base: number, second: boolean): SwingReport {
  const path = [
    { t: base - 2 / 15, x: 1.03, y: 0.35 },
    { t: base - 1 / 15, x: 1.08, y: second ? 0.28 : 0.27 },
    { t: base, x: second ? 1.08 : 0.91, y: second ? 0.3 : 0.1 },
    { t: base + 1 / 15, x: second ? 0.68 : 0.69, y: second ? -0.04 : -0.05 },
    { t: base + 2 / 15, x: 0.22, y: 0 },
    { t: base + 10 / 15, x: 0, y: 0.7 },
  ]
  return { ...currentSwing(), path, start: path[0].t, at: path.at(-1)!.t, split: 2 }
}

test('15 Hz Android replay keeps both heights but flags the +20 then +1 point comparisons as timing-sensitive', () => {
  const a = serveCase(3, false)
  const b = serveCase(7, true)
  const split = compareAt(b, 2, a)!
  close(split.y, 0.1)
  assert.equal(split.difference, 20)
  assert.deepEqual(split.timing, {
    current: { low: -4, high: 30 },
    reference: { low: -5, high: 27 },
    sensitive: true,
  })
  const next = compareAt(b, 3, a)!
  close(next.y, -0.05)
  assert.equal(next.difference, 1)
  assert.equal(next.timing?.sensitive, true)
})

test('a persistent offset survives even with similar path geometry and equal sample spacing', () => {
  const current = currentSwing()
  const reference = currentSwing()
  for (const p of current.path) p.y += 0.7
  for (const i of [0, 1, 2, 3, 4, 5]) {
    const result = compareAt(current, i, reference)!
    assert.equal(result.difference, 70)
    assert.equal(result.timing?.sensitive, false)
  }
  const first = compareAt(current, 0, reference)!
  assert.deepEqual(first.timing?.reference, { low: 30, high: 40 })
  const last = compareAt(current, 5, reference)!
  assert.deepEqual(last.timing?.reference, { low: 70, high: 90 })
})

test('interpolated cursor uses the nearest measured neighbourhood, with no range through a spike', () => {
  const current = currentSwing()
  const ref = clip().report
  const interpolated = compareAt(current, 1, ref)!
  close(interpolated.t, 3.25)
  assert.deepEqual(interpolated.timing?.reference, { low: 35, high: 45 })
  ref.path[1].y = 3
  const intact = compareAt(current, 2, ref)!
  close(intact.y, 0.2)
  assert.equal(intact.timing, undefined)
  assert.equal(compareAt(current, 1, ref), undefined)
})

test('equal steady heights do not trigger a false warning', () => {
  const a = currentSwing(),
    b = currentSwing()
  for (const report of [a, b]) for (const p of report.path) p.y = 0.25
  assert.equal(compareAt(a, 2, b)?.timing?.sensitive, false)
})
