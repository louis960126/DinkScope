import { test } from 'node:test'
import assert from 'node:assert/strict'
import { courtLines, croppedCourt, matchTransform, type Corners } from '../src/court'
import { findCourt, courtFit } from '../src/matchCourt'
import { findWideCourt } from '../src/wideCourt'

const full: Corners = [
  { x: 0.34, y: 0.48 },
  { x: 0.56, y: 0.49 },
  { x: 0.89, y: 0.85 },
  { x: 0.04, y: 0.83 },
]

// Artificial court painted on a neutral surface. A bowed near baseline, a
// clipped service area and a missing centre marking are independent cases.
function scene(corners: Corners, width = 640, omit: number[] = []) {
  const height = Math.round((width * 9) / 16)
  const data = new Uint8ClampedArray(width * height * 4)
  data.fill(64)
  const p = matchTransform(corners)!
  for (const [i, [x, y, u, v]] of courtLines.entries()) {
    if (i >= 8 || omit.includes(i)) continue
    const a = p.image(x, y),
      b = p.image(u, v)
    for (let j = 0; j <= 3000; j++) {
      const t = j / 3000
      const cx = Math.round((a.x + (b.x - a.x) * t) * width)
      const cy = Math.round((a.y + (b.y - a.y) * t + (i === 2 ? 0.11 * t * (1 - t) : 0)) * height)
      const r = i === 2 || i === 7 ? 1 : 0
      for (let yy = cy - r; yy <= cy + r; yy++)
        for (let xx = cx - r; xx <= cx + r; xx++) {
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
          const k = 4 * (yy * width + xx)
          data.fill(234, k, k + 4)
        }
    }
  }
  return { data, width, height }
}
test('wide camera distinguishes the near baseline from the non-volley zone despite a bowed line', () => {
  for (const w of [480, 640, 960]) {
    const image = scene(full, w)
    const c = findCourt(image)
    assert(c, 'wide-angle court at ' + w)
    assert(!croppedCourt(c.corners))
    for (const [i, p] of c.corners.entries())
      assert(Math.hypot(p.x - full[i].x, p.y - full[i].y) < 0.025, JSON.stringify(c))
    assert(courtFit(image, c.corners) > 0.4)
  }
})
test('cropped near end needs visible service markings, not just a cross-court stripe', () => {
  const clipped = full.map((p) => ({ ...p, y: p.y / 0.76 })) as Corners
  const found = findWideCourt(scene(clipped))
  assert(found && croppedCourt(found.corners))
  const a = matchTransform(clipped)!,
    b = matchTransform(found.corners)!
  for (const x of [0, 20]) {
    const p = a.image(x, 29),
      q = b.image(x, 29)
    assert(Math.hypot(p.x - q.x, p.y - q.y) < 0.025)
  }
  assert.equal(findWideCourt(scene(clipped, 640, [7])), undefined)
  assert.equal(findWideCourt(scene(clipped, 640, [4, 5])), undefined)
})
test('a zoomed view must still carry the same projected markings', () => {
  const zoom = full.map((p) => ({ x: (p.x - 0.5) * 1.046 + 0.5, y: (p.y - 0.5) * 1.046 + 0.5 })) as Corners
  assert(courtFit(scene(zoom), full) > 0.32)
  assert.equal(courtFit(scene(zoom, 640, [4, 5, 6, 7]), full), 0)
})
