import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBallTracker } from '../src/matchBall'
import { recoveryBuffer, type Spot } from '../src/matchRecovery'
import type { MatchConfig, Pixels } from '../src/matchTypes'

const diagonal: MatchConfig = {
  width: 640,
  height: 360,
  format: 'singles',
  corners: [
    { x: 0.07, y: 0.38 },
    { x: 0.34, y: 0.32 },
    { x: 0.83, y: 0.48 },
    { x: 0.28, y: 0.76 },
  ],
}
function ball(image: Pixels, x: number, y: number, color = [185, 235, 35], radius = 3) {
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue
      image.data.set([...color, 255], 4 * ((y + dy) * image.width + x + dx))
    }
}
function track(config: MatchConfig, n: number, draw: (frame: Pixels, i: number) => void) {
  const buffer = new Uint8ClampedArray(4 * config.width * config.height)
  const tracker = createBallTracker(config)
  for (let i = 0; i < n; i++) {
    buffer.fill(29)
    const frame = { width: config.width, height: config.height, data: buffer }
    draw(frame, i)
    tracker.push(i / 30, frame)
  }
  return tracker.finish([])
}

test('a high diagonal flight can leave the floor projection and re-enter after a return', () => {
  const x = (i: number) => 150 + 18 * (i <= 22 ? i : 44 - i)
  const result = track(diagonal, 45, (frame, i) => ball(frame, x(i), 78, undefined, x(i) > 400 ? 4 : 3))
  const outer = result.points.find((p) => Math.round(30 * p.time) === 22)
  assert.ok(outer && Math.abs(outer.x * 640 - x(22)) < 1)
  assert.ok(result.points.length >= 40)
  for (const p of result.points) {
    assert.ok(Math.abs(640 * p.x - x(Math.round(p.time * 30))) < 1)
    assert.equal(p.segment, outer.segment)
  }
})
test('a bright ball travelling only beyond the projected court cannot seed a trace', () => {
  const result = track(diagonal, 15, (frame, i) => ball(frame, 452 + 10 * i, 78))
  assert.deepEqual(result.points, [])
  const oversized = track(diagonal, 20, (frame, i) => ball(frame, 128 + 10 * i, 78, undefined, 4))
  assert.deepEqual(oversized.points, [])
})
test('occlusion does not make the tracker jump to a white marking or invent a missing point', () => {
  const result = track({ ...diagonal, corners: undefined }, 23, (frame, i) => {
    if (i >= 8 && i <= 10) ball(frame, 198 + 10 * i, 161, [249, 247, 244])
    else ball(frame, 190 + 10 * i, 120)
  })
  assert.ok(result.points.length >= 18)
  for (const p of result.points) {
    const i = Math.round(30 * p.time)
    assert.ok(i < 8 || i > 10)
    assert.ok(Math.abs(360 * p.y - 120) < 1)
  }
})

const point = (time: number, x: number, y = 130): Spot => ({
  time,
  x,
  y,
  score: 0.82,
  hue: 1,
  diameter: 9,
  vivid: true,
})
function reconnect(stored: Spot[], cut = false, reverse = false) {
  const history = recoveryBuffer(640)
  const last = point(0, 120)
  const incoming = [point(0.16, 280), point(0.2, reverse ? 240 : 320), point(0.24, reverse ? 200 : 360)]
  for (const s of stored) history.observe(s.time, [s], false)
  history.observe(0.16, [incoming[0]], cut)
  history.recover(last, incoming)
  return incoming
}
test('only original, aligned observations can be recovered behind a confirmed launch', () => {
  const seen = point(0.06, 181, 128)
  const result = reconnect([seen])
  assert.equal(result[0], seen)
  assert.deepEqual(
    result.map((p) => p.time),
    [0.06, 0.16, 0.2, 0.24],
  )
  assert.equal(reconnect([]).length, 3)
  assert.equal(reconnect([point(0.06, 181, 193)]).length, 3)
  assert.equal(reconnect([seen], false, true).length, 3)
  assert.equal(reconnect([seen], true).length, 3)
  assert.equal(reconnect([seen, point(0.06, 183, 132)]).length, 3)
  assert.equal(reconnect([{ ...seen, score: 0.25 }]).length, 3)
})
