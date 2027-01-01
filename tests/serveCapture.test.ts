import assert from 'node:assert/strict'
import { test } from 'node:test'
import { courtLines, matchTransform, type Corners } from '../src/court'
import type { Pixels } from '../src/matchTypes'
import { createServeCapture, looksRepeated } from '../src/serveCapture'
import { newGuide, readGuide } from '../src/serveGuide'
import type { ServeFrame } from '../src/serveVision'
import { serveWindows } from '../src/serveWindows'

const burst = { baseMotion: 4900, backMotion: 570, frontMotion: 820 }
function samples(length: number, change: (i: number) => Partial<ServeFrame>): ServeFrame[] {
  return Array.from({ length }, (_, i) => ({
    time: i / 6,
    center: 2200,
    front: 50,
    base: 2300,
    baseMotion: 0,
    backMotion: 0,
    frontMotion: 0,
    centerMotion: 0,
    ball: 0,
    ballX: 0,
    ballY: 0,
    signature: Array.from({ length: 12 }, (_, j) => (j === i % 12 ? 2900 : 90)),
    ...change(i),
  }))
}

test('正常、半速和四分之一倍速重播可在較長片段中對齊，允許少數遺失樣本', () => {
  const source = samples(60, (i) => ({ ...burst, baseMotion: 1900 + 80 * i }))
  for (const speed of [1, 0.5, 0.25]) {
    const replay = samples(32, (i) => ({
      ...source[11 + Math.round(i * speed)],
      time: 120 + i / 6,
    }))
    replay[5] = { ...replay[5], signature: Array(12).fill(0) }
    assert.equal(looksRepeated(source, replay), true, 'speed ' + speed)
  }
})

test('相同場地、靜止前景、短樣本、動作不同或僅開頭相似，皆不算重播', () => {
  const moving = samples(36, () => burst)
  const still = samples(36, () => ({}))
  const noChange = samples(36, () => ({ ...burst, signature: Array(12).fill(200) }))
  assert.equal(looksRepeated(noChange, noChange), false)
  assert.equal(looksRepeated(still, still), false)
  assert.equal(looksRepeated(moving.slice(0, 10), moving), false)
  assert.equal(looksRepeated(moving, moving.slice(0, 10)), false)
  assert.equal(
    looksRepeated(
      moving,
      samples(36, () => ({ baseMotion: 900 })),
    ),
    false,
  )
  const similar = moving.map((f, i) => (i < 12 ? f : { ...f, signature: [...f.signature].reverse() }))
  assert.equal(looksRepeated(moving, similar), false)
})

test('空白、走動、短暫切入與網前對打不會憑空產生一次發球', () => {
  for (const format of ['singles', 'doubles'] as const) {
    for (const frames of [
      [],
      samples(32, () => ({})),
      samples(7, () => burst),
      samples(38, (i) => (i < 17 ? { baseMotion: 1200, backMotion: 50 } : {})),
      samples(24, () => ({ ...burst, front: 1300 })),
    ])
      assert.deepEqual(serveWindows(frames, format), [])
  }
})

test('同一鏡頭內兩個發球動作按時間分開，單雙打能區分發球場端', () => {
  for (const format of ['singles', 'doubles'] as const) {
    for (const end of ['near', 'far'] as const) {
      const frames = samples(92, (i) => ({
        ...(end === 'far' ? { center: 120, front: format === 'doubles' ? 430 : 50 } : {}),
        ...((i >= 10 && i <= 26) || i >= 63 ? burst : {}),
      }))
      const found = serveWindows(frames, format)
      assert.deepEqual(
        found.map((x) => x.end),
        [end, end],
      )
      assert.ok(found[0].stop < found[1].start)
      for (const [i, shot] of found.entries()) {
        assert.ok(Math.abs(shot.time - [10 / 6, 63 / 6][i]) < 0.7)
        assert.ok(shot.start <= shot.time && shot.time <= shot.stop)
        assert.equal(shot.sideView, false)
      }
    }
  }
})

test('雙打連續兩次準備但中間沒有交手，只保留後一次', () => {
  const frames = samples(92, (i) =>
    (i >= 10 && i <= 26) || i >= 63 ? { baseMotion: 4900, backMotion: 320 } : {},
  )
  const found = serveWindows(frames, 'doubles')
  assert.equal(found.length, 1)
  assert.ok(Math.abs(found[0].time - 63 / 6) < 0.7)
})

test('短暫切鏡後同一段網前交手合併並提醒核對，遠處重新開球分段', () => {
  const frames = [
    ...samples(20, () => burst),
    ...samples(20, (i) => ({ ...burst, front: 1300, time: 5.5 + i / 6 })),
    ...samples(20, (i) => ({ ...burst, front: 550, time: 18 + i / 6 })),
  ]
  const found = serveWindows(frames, 'doubles')
  assert.equal(found.length, 2)
  assert.equal(found[0].end, 'near')
  assert.equal(found[0].stop, frames[39].time)
  assert.ok(found[0].uncertain)
  assert.equal(found[1].end, 'far')
  assert.equal(found[1].start, 18)
})

test('最後一幀仍在持球，估計時間不得越過原片範圍或妨礙備份還原', () => {
  const frames = samples(15, () => ({ ...burst, ball: 125, ballY: 621 }))
  const end = frames.at(-1)!.time
  const found = serveWindows(frames, 'doubles')
  assert.equal(found.length, 1)
  assert.ok(found[0].time <= found[0].stop && found[0].stop <= end)
  const saved = newGuide(
    found.map((f) => ({ ...f, relation: 0 })),
    'doubles',
  )
  assert.deepEqual(readGuide(saved, { start: 0, end, format: 'doubles' }), saved)
})

const corners: Corners = [
  { x: 0.25, y: 0.2 },
  { x: 0.75, y: 0.2 },
  { x: 0.875, y: 0.8 },
  { x: 0.125, y: 0.8 },
]

// Rasterize the calibrated court in memory. No external imagery or recordings.
function courtFrame(): Pixels {
  const width = 320,
    height = 240
  const data = new Uint8ClampedArray(width * height * 4).fill(145)
  const court = matchTransform(corners)!
  for (const [x, y, u, v] of courtLines) {
    for (let i = 0; i <= 512; i++) {
      const p = court.image(x + ((u - x) * i) / 512, y + ((v - y) * i) / 512)
      const pixel = 4 * (Math.floor(p.x * width) + Math.floor(p.y * height) * width)
      data.fill(255, pixel, pixel + 4)
    }
  }
  return { width, height, data }
}

test('拒絕投影底線遭裁切與四角退化的場地，不把場外切鏡或靜止球場當成發球', () => {
  const [a, b, c, d] = corners
  assert.throws(() => createServeCapture([a, b, { ...c, y: 1.1 }, d], 'singles'), /底線/)
  assert.throws(() => createServeCapture([a, b, b, d], 'doubles'), /四角/)
  const still = courtFrame()
  const blank = { ...still, data: new Uint8ClampedArray(still.data.length) }
  const capture = createServeCapture(corners, 'doubles')
  for (let i = 0; i < 30; i++) capture.sample(i / 6, i < 10 ? blank : still)
  assert.equal(capture.visible, 20)
  assert.deepEqual(capture.finish(), { frames: 30, visible: 20, observations: [] })
})

test('相同移動圖案再次出現才標為重播，過期片段不再比對', () => {
  const still = courtFrame()
  for (const format of ['singles', 'doubles'] as const) {
    const scan = createServeCapture(corners, format)
    for (const start of [0, 20, 180]) {
      for (let i = 0; i < 25; i++) {
        const data = still.data.slice()
        const draw = (x: number, y: number, w: number, h: number) => {
          for (let j = y; j < y + h; j++) {
            const k = (j * still.width + x) * 4
            data.fill(25, k, k + 4 * w)
          }
        }
        draw(i % 2 ? 110 : 171, 159, 29, 49)
        draw(i % 2 ? 125 : 174, 21, 21, 30)
        scan.sample(start + i / 6, { ...still, data })
      }
    }
    const out = scan.finish()
    assert.equal(out.frames, 75)
    assert.equal(out.visible, 75)
    assert.deepEqual(
      out.observations.map((x) => !!x.repeat),
      [false, true, false],
    )
    assert.ok(out.observations.every((r) => Number.isFinite(r.relation) && Math.abs(r.relation) <= 1))
    assert.deepEqual(scan.finish(), out)
    const guide = newGuide(out.observations, format)
    assert.deepEqual(
      guide.marks.map((m) => !!m.skip),
      [false, true, false],
    )
  }
})
