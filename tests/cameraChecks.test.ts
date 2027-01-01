import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cameraError, checkBodies, createGuide } from '../src/cameraChecks'
import { courtLines, courtTransform, type Corners } from '../src/court'
import type { Landmark } from '../src/motion'

const box = { x: 0.38, y: 0.08, w: 0.22, h: 0.82, score: 0.93 }
function body() {
  const p: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.54, visibility: 0.92 }))
  p[0].y = 0.16
  for (let i = 27; i <= 32; i++) p[i].y = 0.87
  return p
}
test('head, shoulders, hips, knees, ankles and visible foot points have usable margins', () => {
  const people = [body()]
  assert.equal(checkBodies({ people, boxes: [box] }).body.status, 'good')
  assert.equal(checkBodies({ people: [...people, body()], boxes: [box, { ...box, x: 0.15 }] }).complete, 2)
  for (const i of [0, 11, 12, 23, 24, 25, 26, 27, 28]) {
    const cropped = body()
    cropped[i].visibility = 0.18
    assert.equal(checkBodies({ people: [cropped], boxes: [box] }).body.status, 'adjust')
  }
  people[0][30].y = 0.99
  assert.equal(checkBodies({ people, boxes: [box] }).complete, 0)
  assert.equal(checkBodies({ people: [body()], boxes: [box, { ...box, x: 0 }] }).body.status, 'adjust')
  assert.equal(checkBodies({ people: [body()], boxes: [box, box] }).body.status, 'adjust')
  assert.equal(checkBodies(null).body.status, 'wait')
  assert.equal(checkBodies(undefined).body.status, 'wait')
  assert.equal(checkBodies({ people: [], boxes: [] }).body.status, 'wait')
})
function frame(dx = 0, dy = 0, draw = true) {
  const width = 640,
    height = 360
  const data = new Uint8ClampedArray(width * height * 4)
  if (!draw) return { data, width, height }
  const corners: Corners = [
    { x: 0.31, y: 0.2 },
    { x: 0.69, y: 0.2 },
    { x: 0.91, y: 0.91 },
    { x: 0.09, y: 0.91 },
  ]
  const tr = courtTransform(corners)!
  for (const [a, b, c, d] of courtLines) {
    const p = tr.image(a, b),
      q = tr.image(c, d)
    for (let k = 0; k <= 1200; k++) {
      const x = Math.round(width * (p.x + ((q.x - p.x) * k) / 1200)) + dx
      const y = Math.round(height * (p.y + ((q.y - p.y) * k) / 1200)) + dy
      for (let u = -1; u <= 1; u++) {
        const at = ((y + u) * width + x) * 4
        data.fill(235, at - 4, at + 8)
      }
    }
  }
  return { data, width, height }
}
test('requires repeated alignment and resets on pan, cadence loss and blank frames', () => {
  const inspect = createGuide()
  const a = frame()
  assert.equal(inspect(a, 0).court.status, 'wait')
  assert.equal(inspect(a, 0.5).court.status, 'good')
  assert.equal(inspect(a, 1).steady.status, 'wait')
  assert.equal(inspect(a, 1.5).steady.status, 'good')
  assert.equal(inspect(frame(23), 2).steady.status, 'adjust')
  assert.equal(inspect(a, 5).steady.status, 'wait')
  const blank = frame(0, 0, false)
  for (let k = 0; k < 6; k++) {
    const r = inspect(blank, 6 + k * 0.5)
    assert.notEqual(r.steady.status, 'good')
    assert.equal(r.court.status, 'adjust')
    assert.equal(r.corners, undefined)
  }
})
test('textured background can establish stability independently of court lines, with local motion tolerated', () => {
  const inspect = createGuide()
  const img = frame(0, 0, false)
  // A stationary textured wall. Moving a small patch must not move the camera.
  for (let i = 0; i < img.data.length; i += 4) {
    const shade = 83 + Math.round(52 * Math.sin(i * 0.412) + 26 * Math.cos(i * 0.00112))
    img.data.fill(shade, i, i + 3)
  }
  for (let i = 0; i < 4; i++) inspect(img, i * 0.5)
  img.data.fill(0, 0, img.width * 12 * 4)
  const r = inspect(img, 2)
  assert.equal(r.steady.status, 'good')
  assert.equal(r.court.status, 'adjust')
})
test('unsupported, denied, missing and busy cameras offer useful non-sensitive explanations', () => {
  assert.match(cameraError({ name: 'NotAllowedError' }), /權限/)
  assert.match(cameraError({ name: 'NotFoundError' }), /找不到/)
  assert.match(cameraError({ name: 'NotReadableError' }), /其他程式/)
  assert.doesNotMatch(cameraError(new Error('device-id-private')), /private/)
})
