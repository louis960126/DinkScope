import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeBallPath, createBallTracker, type HitPeak } from '../src/matchBall'
import { coherentLeg, leavesHand, localImpact } from '../src/matchContact'
import type { Athlete, BallPoint, MatchConfig } from '../src/matchTypes'

const config: MatchConfig = { width: 960, height: 540, format: 'doubles' }
const at = (x: number, y: number) => ({ x: x / config.width, y: y / config.height })
const actor: Athlete = {
  id: 3,
  score: 0.9,
  box: { ...at(610, 155), w: 60 / 960, h: 110 / 540 },
  feet: at(640, 265),
  court: { x: 15, y: 12 },
}
const poses = (...players: Athlete[]) => [0, 0.1, 0.2].map((t) => ({ time: 18 + t, players }))
const noise: HitPeak[] = [
  { time: 18.017, strength: 0.98 },
  { time: 18.02, strength: 0.99 },
]

// A high return travels up the image from the far player before falling
// toward the near player. Mirroring must not change the assignment.
function arc(direction = 1) {
  return Array.from({ length: 31 }, (_, i): BallPoint => {
    const t = i / 30
    return {
      ...at(640 - direction * t * 306, 216 - t * 258 + t * t * 432),
      time: 18 + t,
      score: 0.83,
      segment: 1,
    }
  })
}

test('a high outgoing arc needs a unique, stable player before it can override a rising tangent', () => {
  for (const sign of [-1, 1]) {
    const points = arc(sign)
    const lineups = poses(actor)
    const silent = analyzeBallPath(config, points, lineups)
    const lookup = (players: typeof lineups) =>
      analyzeBallPath(config, points, players, undefined, noise).events.filter((e) => e.kind === 'hit')
    const hits = silent.events.filter((e) => e.kind === 'hit')
    assert.equal(hits.length, 1)
    assert.equal(hits[0].id, 3)
    assert.equal(hits[0].time, 18)
    assert.deepEqual(silent, analyzeBallPath(config, points, lineups, undefined, []))
    assert.deepEqual(silent, createBallTracker(config, points).finish(lineups))
    const backed = lookup(lineups)
    assert.equal(backed.length, 1)
    assert.ok(backed[0].score > hits[0].score && backed[0].score < 0.7)
    assert.deepEqual(lookup(lineups.slice(0, 1)), [])
    assert.deepEqual(lookup(poses(actor, { ...actor, id: 4 })), [])
    assert.deepEqual(lookup(poses(actor, { ...actor })), [])
    const split = points.map((p, i) => ({ ...p, segment: i < 13 ? 1 : 2 }))
    assert.ok(!analyzeBallPath(config, split, lineups, undefined, noise).events.some((e) => e.time === 18))
  }
})

test('impacts cannot create hits from a straight flight, change manual edits, or accumulate echoes', () => {
  const points = arc().map((p, i) => ({ ...p, ...at(525 + 8 * i, 213) }))
  const lineups = poses(actor)
  assert.deepEqual(analyzeBallPath(config, points, lineups, undefined, noise).events, [])
  assert.deepEqual(analyzeBallPath(config, arc(), lineups, [], noise).events, [])
  assert.deepEqual(analyzeBallPath(config, arc(), [], undefined, noise).events, [])
  assert.equal(localImpact(noise)(18), Math.max(...noise.map((p) => localImpact([p])(18))))
  assert.equal(localImpact([{ time: NaN, strength: 1 }, { time: 18, strength: 3 }, ...noise])(18.5), 0)
  assert.equal(
    localImpact([
      { time: NaN, strength: 1 },
      { time: 18, strength: 3 },
    ])(18),
    0,
  )
})

test('the launch ray has to leave a visible paddle or wrist, never travel towards it', () => {
  const a = arc()[0],
    b = arc()[4]
  const behind = at(670, 239)
  assert.equal(leavesHand(config, a, b, { ...actor, wrists: [behind] }), true)
  assert.equal(leavesHand(config, a, b, { ...actor, paddle: { ...behind, score: 0.88 } }), true)
  assert.equal(leavesHand(config, a, b, { ...actor, paddle: { ...behind, score: 0.35 } }), false)
  assert.equal(leavesHand(config, a, b, { ...actor, wrists: [at(622, 205)] }), false)
  assert.equal(leavesHand(config, a, b, { ...actor, wrists: [at(670, 174)] }), false)
})

test('one supported paddle can distinguish overlapping wrists but two equal paddles remain ambiguous', () => {
  const points = Array.from({ length: 19 }, (_, i) => ({
    ...at(640 - 12 * Math.abs(i - 9), 216 - 4 * Math.abs(i - 9)),
    score: 0.9,
    time: 18 + (i - 9) / 30,
    segment: 1,
  }))
  const paddle = { ...at(640, 216), score: 0.91 }
  const hitter = { ...actor, wrists: [at(651, 213)], paddle }
  const other = { ...actor, id: 4, wrists: [at(640, 216)] }
  const hits = (partner: Athlete) =>
    analyzeBallPath(config, points, poses(hitter, partner), undefined, noise).events.filter(
      (e) => e.kind === 'hit',
    )
  const supported = hits(other)
  assert.equal(supported.length, 1)
  assert.equal(supported[0].id, hitter.id)
  const tie = hits({ ...other, paddle })
  assert.equal(tie.length, 1)
  assert.equal(tie[0].id, undefined)
})

test('an occluded departure needs a measured hand on its ray and an observed opponent', () => {
  const points = arc().map((p, i) => ({ ...p, ...at(579 - i * 11, 220 + i * 0.2) }))
  const near = { ...actor, id: 1, feet: at(270, 270), court: { x: 4, y: 33 } }
  const follow = (origin: Athlete, receiver: Athlete) => [
    ...poses(origin),
    { time: 18.9, players: [receiver] },
  ]
  const withHand = { ...actor, wrists: [at(635, 216)] }
  const hits = (origin: Athlete, receiver: Athlete) =>
    analyzeBallPath(config, points, follow(origin, receiver), undefined, noise).events.filter(
      (e) => e.kind === 'hit',
    )
  assert.equal(hits(withHand, near)[0]?.id, actor.id)
  assert.deepEqual(hits(actor, near), [])
  assert.deepEqual(hits(withHand, { ...near, id: 4 }), [])
})

test('a detour onto a moving shoe is not a measured reversal, even with an impact', () => {
  const points = arc()
    .slice(0, 13)
    .map((p, i) => ({ ...p, ...at(572 + i * 9, 190 + i), score: 0.65 }))
  points[6] = { ...points[6], ...at(628, 261) }
  assert.ok(!coherentLeg(config, points, 4, 9))
  const r = analyzeBallPath(config, points, poses(actor), undefined, [{ time: 18.2, strength: 1 }])
  assert.ok(!r.events.some((e) => e.kind === 'hit' && Math.abs(e.time - 18.2) < 0.11))
})
