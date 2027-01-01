import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeBallPath, createBallTracker } from '../src/matchBall'
import type { BallData, BallPoint, MatchConfig } from '../src/matchTypes'

const config: MatchConfig = { width: 640, height: 360, format: 'singles' }
const at = (i: number) => 150 + i / 30
type Tracker = ReturnType<typeof createBallTracker>

// Reuse the same input buffer, as the decoder does. The checkpoint may
// outlive both this array and the live detector that created it.
function feed(tracker: Tracker, start: number, stop: number, reverse = false) {
  const { width, height } = config
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = start; i < stop; i++) {
    data.fill(28)
    const cx = reverse ? 80 + 8 * (36 - i) : 80 + 8 * i
    for (let y = -3; y <= 3; y++)
      for (let x = -3; x <= 3; x++) {
        if (x * x + y * y <= 9) data.set([210, 247, 27, 255], 4 * ((153 + y) * width + cx + x))
      }
    tracker.push(at(i), { width, height, data })
  }
}

function assertSplit(out: BallData, boundary: number) {
  const before = out.points.filter((p) => p.time < boundary)
  const after = out.points.filter((p) => p.time >= boundary)
  assert.ok(before.length >= 8 && after.length >= 8)
  assert.ok(before.at(-1)!.segment < after[0].segment)
  assert.ok(out.speeds.some((s) => s.end < boundary))
  assert.ok(out.speeds.some((s) => s.start >= boundary))
  assert.ok(out.speeds.every((s) => s.end < boundary || s.start >= boundary))
  assert.ok(out.points.every((p, i) => !i || p.time > out.points[i - 1].time))
}

test('checkpoint is a detached, observations-only snapshot and does not flush the pending exposure', () => {
  const live = createBallTracker(config)
  assert.deepEqual(live.checkpoint(), [])
  feed(live, 0, 20)
  const saved = live.checkpoint()
  assert.ok(saved.length >= 16)
  assert.equal(saved.at(-1)?.time, at(18))
  for (const p of saved) assert.deepEqual(Object.keys(p).sort(), ['score', 'segment', 'time', 'x', 'y'])
  const original = structuredClone(saved)
  saved[0].time = -1
  saved.pop()
  assert.deepEqual(live.checkpoint(), original)
  feed(live, 20, 44)
  const result = live.finish([])
  const baseline = createBallTracker(config)
  feed(baseline, 0, 44)
  assert.deepEqual(result, baseline.finish([]))
  assert.equal(result.points.length, 44)
  assert.equal(result.speeds.length, 1)
  assert.equal(live.checkpoint().at(-1)?.time, at(43))
  const emptyPrefix = createBallTracker(config, [])
  feed(emptyPrefix, 0, 44)
  assert.deepEqual(emptyPrefix.finish([]), result)
})

test('a resume starts a new flight even at adjacent timestamps and keeps the split through edits', () => {
  const first = createBallTracker(config)
  feed(first, 0, 20)
  const saved = first.checkpoint()
  const passed = saved.map((p) => ({ ...p, hue: 1, diameter: 5, data: new Uint8Array(12) }))
  const resumed = createBallTracker(config, passed)
  passed[0].score = 0
  passed.pop()
  assert.deepEqual(resumed.checkpoint(), saved)
  assert.throws(() => feed(resumed, 18, 19), /遞增/)
  feed(resumed, 19, 37, true)
  const out = resumed.finish([])
  assert.deepEqual(out.points.slice(0, saved.length), saved)
  assert.equal(out.points[saved.length].time, at(19))
  assert.equal(out.events.length, 0, 'a reversal across the resume boundary is not an observed contact')
  assertSplit(out, at(19))
  assertSplit(analyzeBallPath(config, out.points, []), at(19))
  const manual = {
    kind: 'hit' as const,
    id: 1,
    time: at(27),
    x: out.points[27].x,
    y: out.points[27].y,
    score: 1,
    manual: true,
  }
  const corrected = analyzeBallPath(config, out.points, [], [manual])
  assert.deepEqual(corrected.events, [manual])
  assertSplit(corrected, at(19))
})

test('repeated resumes retain all earlier segments, even when no more frames arrive', () => {
  const first = createBallTracker(config)
  feed(first, 0, 19)
  const second = createBallTracker(config, structuredClone(first.checkpoint()))
  feed(second, 19, 38)
  const saved = second.checkpoint()
  const complete = createBallTracker(config, saved).finish([])
  assert.deepEqual(complete.points, saved)
  assertSplit(complete, at(19))
  const last = createBallTracker(config, saved)
  feed(last, 38, 57)
  const out = last.finish([])
  assertSplit(out, at(19))
  assertSplit(out, at(38))
  assert.deepEqual([...new Set(out.points.map((p) => p.segment))], [1, 2, 3])
  assert.equal(out.speeds.length, 3)
  assert.deepEqual(out.points.slice(0, saved.length), saved)
})

test('invalid checkpoint data fails before a new frame is decoded', () => {
  const p: BallPoint = { x: 0.4, y: 0.3, score: 0.75, time: 5, segment: 2 }
  for (const changes of [
    { x: NaN },
    { y: -1 },
    { score: 2 },
    { time: 5 },
    { time: Infinity },
    { segment: 1 },
    { segment: 2.5 },
  ]) {
    assert.throws(() => createBallTracker(config, [p, { ...p, time: 6, ...changes }]), /進度格式/)
  }
})
