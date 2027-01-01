import { test } from 'node:test'
import assert from 'node:assert/strict'
import { courtTransform, type Corners } from '../src/court'
import type { MatchData, BallPoint, BallEvent, Athlete } from '../src/matchTypes'
import { reviewReturns, spike } from '../src/matchReturns'
import { analyzeMatch } from '../src/matchSkill'

const corners: Corners = [
  { x: 0.2, y: 0.2 },
  { x: 0.8, y: 0.2 },
  { x: 0.9, y: 0.9 },
  { x: 0.1, y: 0.9 },
]
const court = courtTransform(corners)!
const point = (time: number, x: number, segment = 1): BallPoint => ({
  time,
  x,
  y: 0.64,
  segment,
  score: 0.91,
})
const athlete: Athlete = {
  id: 1,
  score: 0.91,
  feet: { x: 0.75, y: 0.79 },
  court: { x: 15, y: 42 },
  box: { x: 0.68, y: 0.51, w: 0.14, h: 0.28 },
  wrists: [{ x: 0.75, y: 0.64 }],
}
const bounce: BallEvent = { kind: 'bounce', time: 1, x: 0.65, y: 0.64, court: { x: 15, y: 37 }, score: 0.85 }
function track(hidden = false) {
  const points = Array.from({ length: 19 }, (_, i) =>
    point(1 + i * 0.04, 0.75 - 0.02 * Math.abs(i - 5), hidden && i > 5 ? 2 : 1),
  ).filter((_, i) => !hidden || i <= 3 || i >= 7)
  const lineups = [
    { time: 1.17, players: [athlete] },
    { time: 1.25, players: [athlete] },
  ]
  const data: MatchData = {
    width: 1000,
    height: 600,
    points,
    lineups,
    corners,
    events: [bounce],
    speeds: [],
    start: 0,
    end: 3,
    format: 'singles',
  }
  return { data, points, lineups, court, breaks: [] as { time: number }[] }
}
test('sustained reversal after a bounce provides a single reviewable contact at a measured wrist', () => {
  const m = track()
  const [land, hit] = reviewReturns(m, [bounce])
  assert.equal(land, bounce)
  assert.equal(hit.time, 1.2)
  assert.equal(hit.assigned, true)
  assert.equal(hit.added, true)
  assert.equal(hit.id, 1)
  const already: BallEvent = { kind: 'hit', time: 1.2, x: 0.75, y: 0.64, score: 0.65 }
  assert.deepEqual(reviewReturns(m, [bounce, already]), [bounce, { ...already, id: 1, assigned: true }])
  const manual = { ...already, id: 3, manual: true }
  assert.deepEqual(reviewReturns(m, [bounce, manual]), [bounce, manual])
  assert.equal(m.data.events.length, 1)
})
test('interruption, suppressed hit, doubles, missing player or conflicting observations leave no extra stroke', () => {
  for (const hidden of [true, false]) {
    const m = track(hidden)
    const review = () => reviewReturns(m, [bounce]).length
    m.data.suppressedHits = [1.23]
    assert.equal(review(), 1)
    m.data.suppressedHits = []
    m.breaks.push({ time: 1.13 })
    assert.equal(review(), 1)
    m.breaks = []
    m.data.format = 'doubles'
    assert.equal(review(), 1)
    m.data.format = 'singles'
    for (const row of m.lineups) row.players.push({ ...athlete, id: 3 })
    assert.equal(review(), 1)
    m.lineups = []
    assert.equal(review(), 1)
  }
})
test('a hidden reversal is a review marker, never a fabricated path, measured speed or scored exchange', () => {
  const m = track(true)
  const original = structuredClone(m.data)
  const [land, hit] = reviewReturns(m, [bounce])
  assert.equal(land, bounce)
  assert.ok(Math.abs(hit.time - 1.2) < 0.001)
  assert.equal(hit.bridged, true)
  const report = analyzeMatch(m.data)
  assert.equal(report.shots.length, 1)
  assert.equal(report.shots[0].hidden, true)
  assert.equal(report.shots[0].recovered, true)
  assert.equal(report.rallies.length, 0)
  assert.equal(report.shots[0].result, '未判定')
  assert.deepEqual(m.data, original)
})
test('a straight flight or a gap without compatible tangents cannot suggest a second hit', () => {
  const m = track()
  m.points.forEach((p, i) => (p.x = 0.65 + 0.015 * i))
  assert.deepEqual(reviewReturns(m, [bounce]), [bounce])
  const gap = track(true)
  gap.points.filter((p) => p.segment === 2).forEach((p) => (p.y -= 0.19))
  assert.deepEqual(reviewReturns(gap, [bounce]), [bounce])
})
test('isolated displacement is rejected while a sustained high velocity survives', () => {
  const ps = [point(0, 0.4), point(0.04, 0.47), point(0.08, 0.54)]
  assert.equal(spike(ps, 0, 2, 1000, 600), false)
  ps[1].x = 0.401
  assert.equal(spike(ps, 0, 2, 1000, 600), true)
})
