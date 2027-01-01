import assert from 'node:assert/strict'
import test from 'node:test'
import type { Athlete, MatchData } from '../src/matchTypes'
import { playerFrame, playerTrail } from '../src/playerTracks'

function person(x: number, height = 0.3, id = 1, score = 0.91): Athlete {
  return {
    id,
    score,
    box: { x: x - 0.04, y: 0.52 - height / 2, w: 0.08, h: height },
    feet: { x, y: 0.52 + height / 2 },
    court: { x: 20 * x, y: id < 3 ? 7 : 33 },
  }
}
function clip(rows: Athlete[][], times = rows.map((_, i) => i / 5)): MatchData {
  return {
    width: 1280,
    height: 720,
    format: 'doubles',
    start: 0,
    end: times.at(-1)!,
    events: [],
    points: [],
    speeds: [],
    lineups: rows.map((players, i) => ({ time: times[i], players })),
  }
}
const at = (m: MatchData, t: number) => playerFrame(m, t).find((p) => p.id === 1)
const center = (p: Athlete) => p.box.x + p.box.w / 2

test('constant speed survives irregular samples, seeks and cache boundaries, without altering a report', () => {
  const times = Array.from({ length: 69 }, (_, i) => i * 0.2 + (i % 3 === 1 ? 0.024 : 0))
  const data = clip(
    times.map((t) => [person(0.12 + 0.046 * t)]),
    times,
  )
  const before = structuredClone(data)
  for (const t of [0, 4, 3.98, 11.074, 0.047, 1, 9.2, 3.98, 13.6]) {
    const p = at(data, t)!
    assert.ok(Math.abs(center(p) - (0.12 + 0.046 * t)) < 1e-6)
    assert.equal(p.opacity, 1)
    const trail = playerTrail(data, t, 1, 0)
    assert.deepEqual({ x: trail.at(-1)!.x, y: trail.at(-1)!.y }, p.court)
  }
  assert.deepEqual(data, before)
  assert.equal(playerFrame(data, -1).length, 0)
  assert.equal(playerFrame(data, NaN).length, 0)
  assert.equal(playerFrame(data, 15).length, 0)
  assert.equal(center(playerFrame(data, 0.07, false)[0]), center(data.lineups[0].players[0]))
})
test('a low confidence shape spike cannot abruptly shrink or drag the box', () => {
  const m = clip(
    Array.from({ length: 9 }, (_, i) => (i === 4 ? [person(0.432, 0.16, 1, 0.44)] : [person(0.4)])),
  )
  const p = at(m, 0.8)!
  assert.ok(p.box.h > 0.28)
  assert.ok(Math.abs(center(p) - 0.4) < 0.009)
  assert.equal(playerFrame(m, 0.8, false)[0].box.h, 0.16)
  assert.ok(Math.abs(p.feet.y - 0.67) < 0.006)
})
test('temporary occlusion can bridge one missing ID but never an empty row, a break, or a partner', () => {
  const teammate = person(0.7, 0.3, 2)
  const complete = [person(0.35), teammate]
  const m = clip([complete, [teammate], complete])
  const p = at(m, 0.2)!
  assert.ok(p.interpolated && p.score < 0.6)
  assert.equal(playerFrame(m, 0.2, false).length, 1)
  assert.equal(at(clip([complete, [], complete]), 0.2), undefined)
  assert.equal(at(clip([complete, [person(0.35, 0.3, 2)], complete]), 0.2), undefined)
  assert.equal(at(clip([complete, [teammate], [teammate], complete]), 0.3), undefined)
  assert.equal(at({ ...m, resumedAt: [0] }, 0.2), undefined)
  assert.equal(at(clip([complete, complete], [0, 0.89]), 0.35), undefined)
})
test('each 30 fps frame nearest a missing 6 Hz observation has a dashed box and no borrowed paddle', () => {
  const mate = person(0.72, 0.3, 2)
  const left = { ...person(0.35), paddle: { x: 0.32, y: 0.42, score: 0.85 } }
  const right = { ...person(0.38), paddle: { x: 0.43, y: 0.46, score: 0.9 } }
  const data = clip([[left, mate], [mate], [right, mate]], [86.166667, 86.333333, 86.5])
  const before = structuredClone(data)
  for (let frame = 2585; frame <= 2595; frame++) {
    const t = frame / 30
    const raw = playerFrame(data, t, false).find((p) => p.id === 1)
    const p = at(data, t)
    const missing = frame >= 2588 && frame <= 2592
    assert.equal(!raw, missing)
    assert.ok(p && p.opacity > 0.99999)
    assert.ok(center(p) >= 0.35 - 1e-6 && center(p) <= 0.38 + 1e-6)
    assert.equal(p.interpolated, missing, String(frame))
    assert.equal(p.score < 0.6, missing)
    assert.deepEqual(p.paddle, raw?.paddle)
  }
  assert.deepEqual(data, before)
})
test('short and uneven sampling gaps use the nearest lineup, including the midpoint tie', () => {
  const mate = person(0.72, 0.3, 2)
  const player = { ...person(0.35), paddle: { x: 0.3, y: 0.54, score: 0.85 } }
  const data = clip([[player, mate], [mate], [player, mate]], [0, 0.125, 0.1875])
  for (const t of [0, 0.06, 0.0625, 0.1, 0.125, 0.15, 0.15625, 0.18, 0.1875]) {
    const missing = t >= 0.0625 && t < 0.15625
    assert.equal(at(data, t)?.interpolated, missing)
    assert.deepEqual(at(data, t)?.paddle, missing ? undefined : player.paddle)
  }
})
test('a delay between adjacent lineups keeps the moving box but marks the unsupported interval', () => {
  const data = clip([[person(0.35)], [person(0.38)]], [40.04, 40.356983])
  for (const t of [40.04, 40.165, 40.173333, 40.206667, 40.24, 40.356983]) {
    const raw = playerFrame(data, t, false)
    const p = at(data, t)
    assert.ok(p && p.opacity === 1)
    assert.equal(p.interpolated, !raw.length)
    assert.equal(p.score < 0.6, !raw.length)
  }
  assert.equal(at(data, 40.04 - 0.13), undefined)
})
test('one wrong location is rejected and never sweeps over to the other player', () => {
  const m = clip([0.2, 0.215, 0.87, 0.24, 0.25].map((x) => [person(x), person(0.76, 0.3, 2)]))
  assert.ok(center(playerFrame(m, 0.4, false)[0]) > 0.8)
  for (let i = 0; i <= 20; i++) assert.ok(center(at(m, i / 25)!) < 0.26)
  assert.ok(at(m, 0.4)!.interpolated)
})
test('separate runs fade before large jumps and court trails stop at a restart', () => {
  const m = clip([0.2, 0.2, 0.8, 0.8].map((x) => [person(x)]))
  assert.equal(at(m, 0.3), undefined)
  assert.ok(at(m, 0.26)!.opacity < 1)
  assert.ok(at(m, 0.34)!.opacity < 1)
  assert.equal(playerTrail(m, 0.4, 1, 0).length, 1)
  const resumed = { ...clip([0.2, 0.2, 0.21, 0.21].map((x) => [person(x)])), resumedAt: [0.2] }
  assert.equal(at(resumed, 0.3), undefined)
  assert.equal(playerTrail(resumed, 0.4, 1, 0).length, 1)
})
test('IDs follow their own observations regardless of detector array order', () => {
  const first = person(0.31),
    second = person(0.71, 0.32, 2)
  const m = clip([
    [first, second],
    [second, first],
    [first, second],
  ])
  for (const t of [0, 0.1, 0.2, 0.3, 0.4]) {
    const [a, b] = playerFrame(m, t)
    assert.equal(a.id, 1)
    assert.equal(b.id, 2)
    assert.ok(Math.abs(center(a) - 0.31) < 1e-6 && Math.abs(center(b) - 0.71) < 1e-6)
  }
})
