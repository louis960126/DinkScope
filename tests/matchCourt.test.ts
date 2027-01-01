import { test } from 'node:test'
import assert from 'node:assert/strict'
import { courtLines, courtTransform, type Corners } from '../src/court'
import { findCourt, courtFit, fromKitchen } from '../src/matchCourt'
import { closest, lowerTime, revise, swapPartners } from '../src/matchReview'
import type { MatchResult } from '../src/matchRun'
const corners: Corners = [
  { x: 0.31, y: 0.2 },
  { x: 0.69, y: 0.2 },
  { x: 0.91, y: 0.91 },
  { x: 0.09, y: 0.91 },
]
function pitch(n: number) {
  const width = 640,
    height = 360
  const data = new Uint8ClampedArray(width * height * 4)
  const tr = courtTransform(corners)!
  for (const [x, y, u, v] of courtLines.slice(0, n)) {
    const a = tr.image(x, y),
      b = tr.image(u, v)
    for (let t = 0; t <= 1; t += 0.0005) {
      const i = Math.round((a.x + (b.x - a.x) * t) * width)
      const j = Math.round((a.y + (b.y - a.y) * t) * height)
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          data.fill(245, 4 * ((j + dy) * width + i + dx), 4 * ((j + dy) * width + i + dx + 1))
    }
  }
  return { data, width, height }
}
test('reconstruct a court in perspective with kitchen lines and interrupted service lines', () => {
  const c = findCourt(pitch(9))
  assert.ok(c)
  corners.forEach((p, i) => assert.ok(Math.hypot(p.x - c.corners[i].x, p.y - c.corners[i].y) < 0.019))
  assert.ok(c.score > 0.65)
})
test('faint far baseline needs projected service geometry and multiple-frame confirmation', () => {
  const img = pitch(9)
  for (let y = 69; y <= 75; y++)
    for (let x = 190; x < 450; x++) {
      const k = (y * img.width + x) * 4
      if (img.data[k] === 245) img.data.fill(85, k, k + 4)
    }
  const c = findCourt(img)
  assert.ok(c)
  assert.ok(c.score <= 0.76)
  assert.ok(c.corners.every((p, i) => Math.hypot(p.x - corners[i].x, p.y - corners[i].y) < 0.025))
})
test('near kitchen line recovers the missing baseline but ordinary court marks stay bounded', () => {
  const tr = courtTransform(corners)!
  const cut = 0.83
  const reduced = [...corners.slice(0, 2), tr.image(20, 29), tr.image(0, 29)].map((p) => ({
    x: p.x,
    y: p.y / cut,
  }))
  const expanded = fromKitchen(reduced)
  assert.ok(expanded)
  assert.equal(courtTransform(expanded), undefined)
  for (const i of [2, 3]) assert.ok(Math.abs(expanded[i].y * cut - corners[i].y) < 1e-6)
  const original = pitch(9),
    height = Math.floor(original.height * cut)
  const found = findCourt({ ...original, height, data: original.data.slice(0, height * original.width * 4) })
  assert.ok(found && found.corners[2].y > 1 && Math.abs(found.corners[3].y * cut - corners[3].y) < 0.05)
})

test('do not accept an empty scene or a mere outline as a court', () => {
  assert.equal(findCourt(pitch(0)), undefined)
  assert.equal(findCourt(pitch(4)), undefined)
  assert.equal(courtFit(pitch(4), corners), 0)
})
test('manual correction is local to the interval, does not mutate source, and preserves disabled speed', () => {
  const athlete = { id: 1, score: 1, feet: { x: 0.2, y: 0.8 }, box: { x: 0.15, y: 0.6, w: 0.1, h: 0.2 } }
  const d: MatchResult = {
    corners,
    start: 0,
    end: 5,
    sourceDuration: 5,
    width: 640,
    height: 360,
    format: 'doubles',
    frames: 150,
    skipped: 0,
    autoCourt: true,
    autoFormat: true,
    speed: false,
    mode: 'WebCodecs',
    speeds: [],
    points: [],
    lineups: [
      { time: 0.5, players: [athlete] },
      { time: 2, players: [athlete, { ...athlete, id: 2 }] },
    ],
    events: [
      { x: 0.4, y: 0.6, time: 0.5, kind: 'hit', score: 1, id: 1 },
      { x: 0.4, y: 0.6, time: 2, kind: 'hit', score: 0.8, id: 2 },
    ],
  }
  const m = swapPartners(d, 1, 1)
  assert.deepEqual(
    m.events.map((e) => e.id),
    [1, 1],
  )
  assert.deepEqual(
    m.lineups[1].players.map((p) => p.id),
    [2, 1],
  )
  assert.deepEqual(
    d.lineups[1].players.map((p) => p.id),
    [1, 2],
  )
  const bounce = revise(m, m.events[1], { ...m.events[1], id: undefined, kind: 'bounce' })
  assert.deepEqual(bounce.suppressedHits, [2])
  assert.ok(bounce.events[1].court)
  assert.throws(() => revise(bounce, undefined, bounce.events[1]))
  assert.throws(() => revise(bounce, undefined, { ...m.events[0], time: 6 }))
  assert.equal(closest(d.events, 1.995, 0.01)?.id, 2)
  assert.equal(closest(d.events, 1, 0.01), undefined)
  assert.equal(lowerTime(d.events, 2), 1)
  const corrected = revise(bounce, bounce.events[1], m.events[1])
  assert.deepEqual(corrected.suppressedHits, [])
  assert.equal(corrected.events[1].manual, true)
})
