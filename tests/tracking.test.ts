import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stableTracks, armCoverage } from '../src/tracking.ts'
const fixture = () =>
  Array.from({ length: 18 }, (_, i) => ({
    time: i / 12,
    landmarks: Array.from({ length: 33 }, (_, k) => ({
      x: 0.3 + i / 100,
      y: k < 23 ? 0.3 : 0.6,
      visibility: 0.99,
    })),
  }))
test('rejects an isolated but confident wrist until an elbow-visible run supports it', () => {
  const frames = fixture()
  frames[4].landmarks[14].visibility = 0.4
  const fixed = stableTracks(frames, 1280, 720)
  assert.equal(armCoverage(fixed, 'right'), 13)
  assert.equal(armCoverage(fixed, 'left'), 18)
  assert.equal(armCoverage(frames, 'right'), 18)
  assert.deepEqual(stableTracks(fixed, 1280, 720), fixed)
})
test('torso switch is excluded without smoothing motion or bridging a missing frame', () => {
  const frames = fixture()
  for (const p of frames[9].landmarks) p.x += 0.3
  const out = stableTracks(frames, 1280, 720)
  assert.equal(out[9].landmarks, null)
  assert.equal(armCoverage(out, 'right'), 17)
  assert.deepEqual(out[8], frames[8])
  assert.deepEqual(out[10], frames[10])
})
test('long gaps do not create a continuous arm track', () => {
  const frames = fixture()
  const out = stableTracks(
    frames.map((f, i) => ({ ...f, time: i * 0.2 })),
    1280,
    720,
  )
  assert.equal(armCoverage(out, 'left'), 0)
})
