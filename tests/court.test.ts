import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PoseFrame } from '../src/motion'
import {
  courtText,
  courtTrack,
  courtTransform,
  courtZone,
  maxBounces,
  parseCourt,
  type CourtData,
  type Point,
} from '../src/court.ts'

const pt = (x: number, y: number) => ({ x, y })
const data: CourtData = {
  corners: [pt(0.3, 0.2), pt(0.7, 0.2), pt(0.9, 0.8), pt(0.1, 0.8)],
  bounces: [],
}
const transform = courtTransform(data.corners)!
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, a + ' should be near ' + b)

test('inverse perspective places the net at the diagonal intersection and preserves both kitchen lines', () => {
  const { project, image } = transform
  const center = project(pt(0.5, 0.4))!
  near(center.x, 10)
  near(center.y, 22)
  // Independently parameterized trapezoid, distance on the image is not linear in depth.
  for (const y of [0, 7.5, 15, 22, 29, 36.5, 44]) {
    for (const x of [0, 5, 10, 15, 20]) {
      const scale = 1 / (1 - y / 88)
      const p = pt(0.5 + ((0.4 * x) / 20 - 0.2) * scale, 0.2 + ((0.3 * y) / 44) * scale)
      const mapped = project(p)!
      near(mapped.x, x)
      near(mapped.y, y)
      near(image(x, y).x, p.x)
      near(image(x, y).y, p.y)
    }
  }
  const tilted = courtTransform([pt(0.35, 0.11), pt(0.73, 0.26), pt(0.62, 0.84), pt(0.08, 0.67)])!
  const point = tilted.project(tilted.image(12, 31))!
  near(point.x, 12)
  near(point.y, 31)
  assert.equal(project(pt(0.5, 0)), undefined)
  assert.equal(project(pt(1.01, 0.3)), undefined)
})

test('reject repeated, collinear, self-crossing, reversed, concave, tiny and unstable quadrilaterals', () => {
  const [a, b, c, d] = data.corners
  for (const corners of [
    [],
    [a, b, c],
    [a, a, c, d],
    [a, pt(0.5, 0.2), b, d],
    [a, c, b, d],
    [a, d, c, b],
    [a, b, pt(0.45, 0.26), d],
    [pt(0.48, 0.1), pt(0.53, 0.1), pt(0.98, 0.9), pt(0.02, 0.9)],
    [pt(0, 0), pt(0.12, 0), pt(0.12, 0.12), pt(0, 0.12)],
    [pt(NaN, 0), b, c, d],
    [pt(-1, 0), b, c, d],
  ]) {
    assert.equal(courtTransform(corners), undefined)
    assert.throws(() => parseCourt({ corners, bounces: [] }, 5), /球場/)
  }
})

test('symmetric zones include lines and retain out-of-court positions', () => {
  for (const y of [15, 22, 29]) assert.equal(courtZone(pt(10, y)), 'kitchen')
  for (const y of [7.5, 14.9, 29.01, 36.5]) assert.equal(courtZone(pt(20, y)), 'middle')
  for (const y of [0, 7.4, 36.51, 44]) assert.equal(courtZone(pt(0, y)), 'deep')
  for (const p of [pt(-0.1, 25), pt(5, -1), pt(8, 44.1), pt(20.1, 1)]) assert.equal(courtZone(p), 'outside')
})

function frame(t: number, x = 10, y = 34, hide?: number): PoseFrame {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1, presence: 0.95 }))
  function place(i: number, p: Point) {
    Object.assign(points[i], p)
  }
  for (const i of [27, 28]) {
    const foot = x + (i === 27 ? -1 : 1)
    place(i, transform.image(foot, y - 1))
    place(i + 2, transform.image(foot, y + 0.45))
    place(i + 4, transform.image(foot, y - 0.45))
  }
  if (hide !== undefined) points[hide].visibility = 0.63
  return { time: t, landmarks: points }
}
const track = (frames: PoseFrame[]) => courtTrack(data, frames, 1280, 720)
const series = (t: number, n: number, x = 10, y = 34) =>
  Array.from({ length: n }, (_, i) => frame(t + i * 0.1, x + i * 0.2, y))

test('only reliable feet are projected, no interpolation across occlusion, jumps, or missing time', () => {
  for (let i = 27; i <= 32; i++) {
    const result = track([...series(15, 4), frame(15.4, 10, 34, i), ...series(15.5, 4)])
    assert.equal(result.paths.length, 2)
    assert.equal(result.points.length, 8)
    assert.equal(result.total, 9)
    assert.equal(result.zones.middle, 8)
    near(result.points[0].time, 15)
    near(result.points[0].x, 10)
    near(result.points[0].y, 34)
    assert.ok(!result.points.some((p) => p.time === 15.4))
  }
  const results = track([...series(1, 3), frame(1.3, 18), ...series(1.4, 3), ...series(2, 3)])
  assert.equal(results.paths.length, 3)
  assert.equal(results.points.length, 9)
  assert.equal(track([{ time: 1, landmarks: null }, frame(1.1), frame(1.2)]).points.length, 0)
  assert.equal(track([frame(0), frame(0.04), frame(0.08)]).points.length, 0)
  const swapped = track([...series(0, 3, 10, 21), ...series(0.3, 3, 10, 23)])
  assert.equal(swapped.paths.length, 2)
  assert.equal(swapped.bothSides, true)
  assert.equal(swapped.range, undefined)
})

test('low coverage, invalid confidence, zero size, and implausible foot geometry withhold statistics', () => {
  const frames = series(2, 8)
  for (const frame of frames) frame.landmarks![31].presence = 0.2
  assert.equal(track(frames).points.length, 0)
  for (const f of frames) {
    const points = f.landmarks!
    points[31].presence = 1
    points[31].x = points[29].x
    points[31].y = points[29].y
  }
  assert.equal(track(frames).points.length, 0)
  assert.equal(courtTrack(data, series(1, 8), 0, 720).points.length, 0)
  assert.equal(track([...series(1, 7), ...frames]).range, undefined)
  assert.equal(track(series(1, 5)).range, undefined)
  const valid = track(series(1, 11))
  assert.deepEqual(valid.range, { across: 8, along: 0 })
  assert.deepEqual(valid.zones, { deep: 0, middle: 11, kitchen: 0, outside: 0 })
})

test('round-trip normalized source coordinates without accepting derived values, report includes original time', () => {
  const p = transform.image(5, 41)
  const input = {
    ...data,
    bounces: [
      { ...p, time: 0, result: 'unknown' },
      { ...p, time: 17.333, result: 'success', note: '發球壓深' },
      { ...p, time: 18, result: 'error' },
    ],
  }
  const parsed = parseCourt(JSON.parse(JSON.stringify({ ...input, paths: ['fake'] })), 18)
  assert.deepEqual(parsed, input)
  assert.notEqual(parsed.corners, input.corners)
  const report = courtText(parsed, series(2, 8), 1280, 720)
  assert.match(report, /17\.333 秒 · 近端 · 左 · 後場 · 成功 · 發球壓深/)
  assert.match(report, /過渡區 100%/)
  assert.match(courtText(data, [], 1280, 720), /可用站位不足/)
  assert.match(courtText(data), /落點 0 筆/)
})

test('reject malformed, out-of-range, excessive, unsorted and duplicate bounces', () => {
  const b = { x: 0.5, y: 0.4, time: 1, result: 'success' }
  for (const item of [
    null,
    [],
    undefined,
    { ...b, result: 'constructor' },
    { ...b, x: Infinity },
    { ...b, y: -1 },
    { ...b, y: 0 },
    { ...b, time: -0.1 },
    { ...b, time: NaN },
    { ...b, time: 9.1 },
    { ...b, note: 'x'.repeat(65) },
    { ...b, note: 'line\nbreak' },
  ]) {
    assert.throws(() => parseCourt({ ...data, bounces: [item] }, 9))
  }
  for (const v of [
    null,
    {},
    [data],
    { ...data, bounces: 'none' },
    { ...data, bounces: [b, b] },
    { ...data, bounces: [b, { ...b, time: 0.5 }] },
  ])
    assert.throws(() => parseCourt(v, 9))
  assert.throws(() => parseCourt(data, NaN))
  const list = Array.from({ length: maxBounces + 1 }, (_, time) => ({ ...b, time }))
  assert.throws(() => parseCourt({ ...data, bounces: list }, maxBounces))
  assert.equal(parseCourt({ ...data, bounces: list.slice(1) }, maxBounces).bounces.length, maxBounces)
})
