import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ActivityDetector, scanActivity, type ActivityScan } from '../src/segment.ts'
import type { Area } from '../src/data.ts'

const still = (level = 32) => new Uint8Array(96 * 64).fill(level)
function moving(i: number, x = 10, size = 12, background = 32) {
  const frame = still(background)
  const left = x + (i % 2) * size
  for (let y = 20; y < 20 + size; y++) frame.fill(255 - background, y * 96 + left, y * 96 + left + size)
  return frame
}

function collect(n: number, frame: (i: number) => Uint8Array, area?: Area, offset = 0) {
  const detector = new ActivityDetector(offset, offset + n / 3, area)
  for (let i = 0; i <= n; i++) detector.push(offset + i / 3, frame(i))
  const scan = detector.finish()
  assert.equal(scan.samples, n + 1)
  check(scan, offset, offset + n / 3)
  return scan
}

function check({ segments }: ActivityScan, start: number, end: number) {
  let last = start
  for (const s of segments) {
    assert(s.start >= last && s.end <= end)
    assert(s.peak >= s.start && s.peak <= s.end)
    assert(s.strength > 0 && s.strength <= 1)
    assert(s.end - s.start >= Math.min(2, end - start) - 1e-6)
    assert(s.end - s.start <= 12)
    last = s.end
  }
}

test('still frames, low-level noise and one-frame local flashes have no candidates', () => {
  for (const fn of [
    () => still(),
    (i: number) => still(i % 2 ? 45 : 30),
    (i: number) => (i === 6 ? moving(i) : still()),
    (i: number) => moving(i, 10, 2),
  ])
    assert.deepEqual(collect(30, fn).segments, [])
})

test('moving areas form two separate clips in source coordinates; stronger motion ranks higher', () => {
  const { segments } = collect(
    45,
    (i) => (i >= 6 && i < 16 ? moving(i, 8, 6) : i >= 26 && i < 39 ? moving(i, 55, 18) : still()),
    undefined,
    315.75,
  )
  assert.equal(segments.length, 2)
  const [a, b] = segments
  assert(a.peak >= 317.75 && a.peak < 321.1)
  assert(b.peak >= 324 && b.peak < 329)
  assert(a.strength < b.strength)
  assert(a.end < b.start)
})

test('an area excludes movement outside the box without losing global cut detection', () => {
  const area = { x: 0.5, y: 0, w: 0.5, h: 1 }
  const { segments, cuts } = collect(45, (i) => (i < 21 ? moving(i) : moving(i, 60, 12, 220)), area)
  assert.equal(cuts, 1)
  assert.equal(segments.length, 1)
  assert(segments[0].start >= 7)
})

test('padding cannot bridge a hard cut, a camera jump or an unsampled gap', () => {
  const scan = collect(36, (i) => moving(i, 12, 10, i < 18 ? 20 : 225))
  assert.equal(scan.cuts, 1)
  assert.equal(scan.segments.length, 2)
  assert(scan.segments[0].end <= 17 / 3)
  assert(scan.segments[1].start >= 6)
  const detector = new ActivityDetector(0, 105)
  for (let i = 0; i < 12; i++) detector.push(i / 3, moving(i))
  for (let i = 0; i < 12; i++) detector.push(100 + i / 3, moving(i))
  const split = detector.finish()
  check(split, 0, 105)
  assert.equal(split.segments.length, 2)
  assert(split.segments[0].end < 4 && split.segments[1].start >= 100)
})

test('camera translation and broad flicker do not turn into local movement', () => {
  const pan = (i: number) =>
    Uint8Array.from(still(), (_, p) => {
      const x = (p % 96) + (i % 2) * 3,
        y = Math.floor(p / 96)
      return ((x * 173 + y * 211) ^ (x * y * 17)) & 255
    })
  const scan = collect(36, pan, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 })
  assert.deepEqual(scan.segments, [])
  assert.equal(scan.cuts, 0)
  assert.deepEqual(collect(18, (i) => still(i % 2 ? 40 : 65)).segments, [])
})

test('single short scans stay within the requested duration', () => {
  assert.equal(collect(2, (i) => moving(i)).segments.length, 0)
  for (const n of [3, 4, 5, 6, 9]) {
    const { segments } = collect(n, (i) => moving(i), undefined, 22.5)
    assert.equal(segments.length, 1)
    assert.equal(segments[0].start, 22.5)
    assert.equal(segments[0].end, 22.5 + n / 3)
  }
})

test('an hour of sustained activity is split into small ordered clips; input buffer is reusable', () => {
  const detector = new ActivityDetector(0, 3600)
  const buffer = still(),
    alternating = [moving(0), moving(1)]
  for (let i = 0; i <= 3600; i++) {
    buffer.set(alternating[i % 2])
    detector.push(i, buffer)
  }
  const scan = detector.finish()
  assert.equal(scan.samples, 3601)
  check(scan, 0, 3600)
  assert.equal(scan.segments[0].start, 0)
  assert.equal(scan.segments.at(-1)?.end, 3600)
  for (let i = 1; i < scan.segments.length; i++)
    assert.equal(scan.segments[i - 1].end, scan.segments[i].start)
})

test('invalid regions, time order, and malformed thumbnails are rejected before storage', () => {
  for (const [a, b] of [
    [-1, 0],
    [1, 1],
    [8, 3],
    [NaN, 3],
    [0, Infinity],
  ])
    assert.throws(() => new ActivityDetector(a, b))
  for (const [x, y, w, h] of [
    [0, 0, 0, 1],
    [0, 0, 1, Infinity],
    [-1, 0, 1, 1],
    [0.5, 0, 0.51, 1],
    [0, 0.8, 1, 0.21],
  ])
    assert.throws(() => new ActivityDetector(0, 5, { x, y, w, h }))
  const d = new ActivityDetector(1, 3)
  d.push(1, still())
  assert.throws(() => d.push(1, still()))
  assert.throws(() => d.push(2, new Uint8Array(6000)))
  assert.throws(() => d.push(4, still()))
  assert.throws(() => d.push(NaN, still()))
})

test('pre-cancelled scans and invalid video metadata never reach canvas creation', async () => {
  const video = { duration: 12, videoWidth: 1920, videoHeight: 1080 } as HTMLVideoElement
  const unused = () => assert.fail('progress callback should not run')
  const controller = new AbortController()
  await assert.rejects(scanActivity(video, 0, 13, undefined, controller.signal, unused), /超過片長/)
  await assert.rejects(scanActivity(video, 0, NaN, undefined, controller.signal, unused), /區間無效/)
  controller.abort()
  await assert.rejects(scanActivity(video, 0, 3, undefined, controller.signal, unused), {
    name: 'AbortError',
  })
})
