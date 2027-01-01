import test from 'node:test'
import assert from 'node:assert/strict'
import { findBall, displayedBall } from '../src/ballAssist'
import { patchCandidates } from '../src/ballPatch'

function scene(spot = true) {
  const width = 640,
    height = 360,
    data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = 4 * (y * width + x)
      // Blend the edges so the spot resembles a downsampled optical image.
      const signal = spot ? Math.exp(-((x - 390) ** 2 + (y - 160) ** 2) / 8) : 0
      data[p] = 41 + 164 * signal
      data[p + 1] = 95 + 144 * signal
      data[p + 2] = 138 - 102 * signal
      data[p + 3] = 255
    }
  return { width, height, data }
}
test('ball cue respects the exact display window and uses the newest point', () => {
  const a = { time: 0.89 },
    b = { time: 1 },
    c = { time: 1.028 }
  assert.equal(displayedBall([a, b, c], 1), b)
  assert.equal(displayedBall([a], 1), undefined)
  assert.equal(displayedBall([c], 1), undefined)
  assert.equal(displayedBall([], 1), undefined)
})
test('training and runtime use normalized pixel centres and 39 finite features', () => {
  const [p] = patchCandidates(scene())
  assert.equal(p.x, 390.5 / 640)
  assert.equal(p.y, 160.5 / 360)
  assert.equal(p.f.length, 39)
  assert.ok(p.f.every(Number.isFinite))
})
test('blank frames, stationary patches and mismatched references never add a cue', () => {
  const img = scene()
  assert.equal(findBall(scene(false)), undefined)
  assert.equal(findBall(img, img), undefined)
  assert.equal(findBall(img, { ...img, width: 1 }), undefined)
  assert.deepEqual(findBall(img, scene(false)), { x: 390.5 / 640, y: 160.5 / 360 })
})
