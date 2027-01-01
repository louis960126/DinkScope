import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeBallPath, createBallTracker } from '../src/matchBall'
import type { BallPoint, Lineup, MatchConfig, Pixels } from '../src/matchTypes'

const lime = [208, 246, 28]
function image(width: number, height: number): Pixels {
  return { width, height, data: new Uint8ClampedArray(4 * width * height) }
}
function dot(frame: Pixels, x: number, y: number, rgb = lime, r = 3) {
  for (let i = -r; i <= r; i++)
    for (let j = -r; j <= r; j++) {
      if (i * i + j * j <= r * r)
        frame.data.set([...rgb, 255], 4 * ((Math.round(y) + j) * frame.width + Math.round(x) + i))
    }
}
const plain: MatchConfig = { width: 640, height: 360, format: 'singles' }
for (const [name, rgb] of Object.entries({ lime, orange: [249, 135, 18], white: [248, 250, 250] })) {
  test('tracks a moving ' + name + ' ball through missing frames without inventing observations', () => {
    const tracker = createBallTracker(plain)
    const frame = image(640, 360)
    const missing = [8, 9]
    for (let i = 0; i < 21; i++) {
      frame.data.fill(32)
      dot(frame, 124, 88)
      if (!missing.includes(i)) dot(frame, 115 + 10 * i, 145 + 2 * i, rgb)
      tracker.push(i / 30, frame)
    }
    const out = tracker.finish([])
    assert.ok(out.points.length >= 17)
    for (const p of out.points) {
      assert.ok(!missing.includes(Math.round(p.time * 30)))
      assert.ok(Math.abs(p.x * 640 - (115 + p.time * 300)) < 1)
      assert.ok(Math.abs(p.y * 360 - (145 + p.time * 60)) < 1)
      assert.equal(p.segment, 1)
    }
    assert.equal(out.events.length, 0)
    assert.equal(out.speeds.length, 1)
    assert.ok(Math.abs(out.speeds[0].pixelsPerSecond - Math.hypot(300, 60)) < 2)
    assert.equal(out.speeds[0].kmh, undefined)
  })
}

test('stationary spare balls, isolated flashes and hard cuts have no flights across them', () => {
  const tracker = createBallTracker(plain)
  const frame = image(640, 360)
  for (let i = 0; i < 16; i++) {
    frame.data.fill(i > 7 ? 130 : 24)
    dot(frame, 93, 76)
    if (i === 5 || i === 10) dot(frame, 120 + i * 15, 220)
    tracker.push(i / 30, frame)
  }
  assert.deepEqual(tracker.finish([]), { points: [], events: [], speeds: [] })
  assert.throws(() => tracker.push(0.5, frame), /遞增/)
  assert.throws(() => tracker.push(1, image(320, 180)), /尺寸/)
  assert.throws(() => tracker.push(1, { ...frame, data: new Uint8ClampedArray(7) }), /尺寸/)
})

test('a cut splits two visible paths even at the same apparent velocity', () => {
  const tracker = createBallTracker(plain)
  const frame = image(640, 360)
  for (let i = 0; i < 28; i++) {
    frame.data.fill(i < 14 ? 19 : 115)
    dot(frame, 95 + 12 * i, 145 + 2 * i)
    tracker.push(i / 30, frame)
  }
  const out = tracker.finish([])
  assert.equal(new Set(out.points.map((p) => p.segment)).size, 2)
  assert.equal(out.speeds.length, 2)
  assert.ok(out.speeds.every((s) => s.end < 14 / 30 || s.start > 14 / 30))
})

test('non-zero source timestamps and holes split tracks without losing original pixel scale', () => {
  const tracker = createBallTracker({ ...plain, width: 1280, height: 720 })
  const frame = image(640, 360)
  for (let i = 0; i < 39; i++) {
    if (i >= 15 && i <= 22) continue
    frame.data.fill(25)
    dot(frame, 80 + i * 10, 190)
    tracker.push(90 + i / 24, frame)
  }
  const out = tracker.finish([])
  assert.deepEqual(tracker.finish([]), out)
  assert.equal(out.points[0].time, 90)
  assert.equal(out.points.at(-1)?.time, 90 + 38 / 24)
  assert.equal(out.speeds.length, 2)
  assert.ok(out.speeds.every((s) => Math.abs(s.pixelsPerSecond - 480) < 2))
  assert.ok(out.speeds[0].end < out.speeds[1].start - 0.25)
  assert.ok(out.points.every((p, i) => !i || out.points[i - 1].time < p.time))
})

test('a racket reversal is attributed only for a unique contact, and edits are replayable', () => {
  const config: MatchConfig = { ...plain, format: 'doubles' }
  const points: BallPoint[] = Array.from({ length: 19 }, (_, i) => ({
    x: (390 - Math.abs(i - 9) * 14) / 640,
    y: (220 - Math.abs(i - 9) * 6) / 360,
    time: i / 30,
    score: 0.92,
    segment: 1,
  }))
  const player = {
    id: 1,
    score: 0.9,
    feet: { x: 375 / 640, y: 270 / 360 },
    box: { x: 340 / 640, y: 155 / 360, w: 75 / 640, h: 115 / 360 },
    paddle: { x: 390 / 640, y: 220 / 360, score: 0.85 },
  }
  const lineups = [{ time: 0.3, players: [player] }]
  const hit = analyzeBallPath(config, points, lineups)
  assert.equal(hit.events.length, 1)
  assert.equal(hit.events[0].kind, 'hit')
  assert.equal(hit.events[0].id, 1)
  assert.equal(hit.events[0].time, 0.3)
  assert.ok(hit.events[0].score > 0.7)
  assert.equal(hit.speeds.length, 2)
  const tie = analyzeBallPath(config, points, [{ time: 0.3, players: [player, { ...player, id: 2 }] }])
  assert.equal(tie.events[0].id, undefined)
  const swapped = analyzeBallPath(config, points, [{ time: 0.3, players: [{ ...player, id: 2 }] }])
  assert.equal(swapped.events[0].id, 2)
  assert.deepEqual(swapped.points, points)
  assert.deepEqual(analyzeBallPath(config, points, lineups, hit.events), hit)
  assert.equal(analyzeBallPath(config, points, lineups, []).events.length, 0)
  const edit = { ...hit.events[0], manual: true, x: hit.events[0].x + 0.01 }
  const replay = analyzeBallPath(config, points, lineups, [edit])
  assert.deepEqual(replay.events, [edit])
  assert.ok(replay.speeds[0].pixelsPerSecond > hit.speeds[0].pixelsPerSecond)
  assert.equal(replay.speeds[0].end, edit.time)
})

test('a single weak vertical glitch on an otherwise level path is not a bounce', () => {
  const points: BallPoint[] = Array.from({ length: 23 }, (_, i) => ({
    x: (380 - 4 * i) / 640,
    y: (145 + (i === 11 ? 6 : 0)) / 360,
    score: i === 11 ? 0.46 : 0.76,
    time: i / 30,
    segment: 1,
  }))
  assert.deepEqual(analyzeBallPath(plain, points, []).events, [])
})

test('an approaching ball can bounce before a second acceleration off the racket', () => {
  // A short, low apparent apex overlaps the hand before actual contact.
  const ys = [
    177, 189, 203, 216, 230, 244, 260, 276, 278, 274, 272, 269, 268, 269, 271, 273, 275, 277, 280, 272, 255,
    232, 210, 191, 174, 164,
  ]
  const points = ys.map((y, i) => ({
    x: (i <= 7 ? 279 - 2 * i : i <= 18 ? 264 + (i - 8) * 0.4 : 268 + 10 * (i - 18)) / 640,
    y: y / 360,
    score: 0.85,
    time: i / 30,
    segment: 1,
  }))
  const lineups = [0.25, 0.42, 0.6].map((time) => ({
    time,
    players: [
      {
        id: 1,
        score: 0.93,
        box: { x: 0.24, y: 0.57, w: 0.15, h: 0.4 },
        feet: { x: 0.32, y: 0.96 },
        wrists: [{ x: 0.395, y: 0.72 }],
      },
    ],
  }))
  const out = analyzeBallPath(plain, points, lineups)
  assert.deepEqual(
    out.events.map((e) => e.kind),
    ['bounce', 'hit'],
  )
  assert.equal(out.events[1].id, 1)
  assert.ok(Math.abs(out.events[0].time - 8 / 30) < 0.05)
  assert.ok(Math.abs(out.events[1].time - 18 / 30) < 0.07)
})

// An independent forward simulation. Integrate quadratic drag with 16 small
// steps per exposure, render only RGB pixels, then compare against distance
// accumulated from the simulator. No estimated court position enters the truth.
function simulatedFlight() {
  const width = 1024,
    height = 576,
    focal = 720
  function project(x: number, y: number, z = 0) {
    const t = ((20 - y) * 12 + (6 - z) * 6) / Math.hypot(12, 6)
    const v = ((6 - z) * 12 - (20 - y) * 6) / Math.hypot(12, 6)
    return { x: 0.5 + ((x - 3.048) * focal) / t / width, y: 0.5 + (v * focal) / t / height }
  }
  const config: MatchConfig = {
    width,
    height,
    format: 'singles',
    corners: [project(0, 0), project(6.096, 0), project(6.096, 13.4112), project(0, 13.4112)],
  }
  const tracker = createBallTracker(config)
  const lineups: Lineup[] = [
    {
      time: 0,
      players: [
        {
          id: 3,
          score: 0.9,
          feet: project(1, 3.25),
          box: { x: 0.38, y: 0.2, w: 0.07, h: 0.14 },
          paddle: { ...project(1, 3.25, 0.88), score: 0.95 },
        },
      ],
    },
  ]
  const frame = image(width, height)
  let x = 1,
    y = 3.25,
    z = 0.88,
    vx = 4.4,
    vy = 8.6,
    vz = 2.54
  let landing = { time: 0, x: 0, y: 0 },
    length = 0
  for (let i = 0; i < 39 * 16; i++) {
    if (i % 16 === 0) {
      const p = project(x, y, z)
      frame.data.fill(0)
      dot(frame, p.x * width, p.y * height)
      tracker.push(i / 480, frame)
    }
    const speed = Math.hypot(vx, vy, vz)
    if (!landing.time) length += speed / 480
    x += vx / 480
    y += vy / 480
    z += vz / 480
    const drag = 1 - (0.033 * speed) / 480
    vx *= drag
    vy *= drag
    vz = vz * drag - 9.81 / 480
    if (z < 0.037 && vz < 0) {
      if (!landing.time) landing = { x, y, time: (i + 1) / 480 }
      z = 0.037
      vx *= 0.8
      vy *= 0.8
      vz *= -0.86
    }
  }
  return { config, lineups, landing, truth: (length * 3.6) / landing.time, out: tracker.finish(lineups) }
}

test('a calibrated pinhole recording recovers bounce time, court coordinates and average 3D speed', () => {
  const { out, landing, truth, config, lineups } = simulatedFlight()
  assert.equal(out.points.length, 39)
  assert.deepEqual(
    out.events.map((e) => e.kind),
    ['hit', 'bounce'],
  )
  assert.equal(out.events[0].id, 3)
  const bounce = out.events[1]
  assert.ok(bounce.court)
  assert.ok(Math.abs(bounce.time - landing.time) < 1 / 30)
  assert.ok(Math.hypot(bounce.court.x * 0.3048 - landing.x, bounce.court.y * 0.3048 - landing.y) < 0.2)
  const flight = out.speeds[0]
  assert.ok(flight.kmh && Math.abs(flight.kmh - truth) / truth < 0.08)
  assert.match(flight.method!, /段均速/)
  assert.equal(analyzeBallPath(config, out.points, lineups, out.events).speeds[0].kmh, flight.kmh)
  for (const noCamera of [
    { ...config, corners: undefined },
    {
      ...config,
      corners: [
        { x: 0.1, y: 0.2 },
        { x: 0.9, y: 0.2 },
        { x: 0.9, y: 0.9 },
        { x: 0.1, y: 0.9 },
      ],
    } as MatchConfig,
  ]) {
    const unscaled = analyzeBallPath(noCamera, out.points, lineups)
    assert.ok(unscaled.speeds.length > 0)
    assert.ok(unscaled.speeds.every((s) => s.kmh === undefined && s.pixelsPerSecond > 0))
  }
  const short = out.points.filter((p) => Math.abs(p.time - bounce.time) < 0.21)
  assert.ok(analyzeBallPath(config, short, [], [bounce]).speeds.every((s) => s.kmh === undefined))
})
