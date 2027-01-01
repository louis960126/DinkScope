import { test } from 'node:test'
import assert from 'node:assert/strict'
import { courtLines, courtTransform, type Corners, type Point } from '../src/court'
import { findCourt, courtFit } from '../src/matchCourt'
import { findObliqueCourt, obliqueFit } from '../src/obliqueCourt'

const geometry: Corners = [
  { x: 0.075, y: 0.335 },
  { x: 0.37, y: 0.311 },
  { x: 0.85, y: 0.49 },
  { x: 0.29, y: 0.84 },
]
const mirror = (corners: Corners) =>
  [1, 0, 3, 2].map((i) => ({ x: 1 - corners[i].x, y: corners[i].y })) as Corners
function fixture(corners: Corners, width = 640, omit: number[] = [], tape = false) {
  const height = Math.round((width * 9) / 16)
  const data = new Uint8ClampedArray(width * height * 4)
  data.fill(62)
  function draw(a: Point, b: Point, value: number, radius = 0) {
    const n = 2 * width
    for (let j = 0; j <= n; j++) {
      const x = Math.floor(width * (a.x + ((b.x - a.x) * j) / n)),
        y = Math.floor(height * (a.y + ((b.y - a.y) * j) / n))
      for (let k = -radius; k <= radius; k++)
        for (let l = -radius; l <= radius; l++) {
          if (x + k < 0 || x + k >= width || y + l < 0 || y + l >= height) continue
          const index = 4 * ((y + l) * width + x + k)
          data.fill(value, index, index + 4)
        }
    }
  }
  const tr = courtTransform(corners)!
  courtLines.slice(0, 8).forEach(([x, y, u, v], i) => {
    if (!omit.includes(i))
      draw(tr.image(x, y), tr.image(u, v), i === 0 || i === 4 || i === 6 ? 135 : 234, i === 2 ? 1 : 0)
  })
  if (tape) {
    // Top tape and an unrelated sideline behind the target court.
    draw({ x: 0.02, y: 0.29 }, { x: 0.9, y: 0.24 }, 201, 1)
    draw({ x: 0.44, y: 0.18 }, { x: 0.96, y: 0.3 }, 215)
    // Partial obstruction on the near service stripe.
    draw(tr.image(9, 34), tr.image(11, 35), 35, 4)
  }
  return { width, height, data }
}

test('oblique singles frame recovers the projected far baseline from either camera side', () => {
  for (const expected of [geometry, mirror(geometry)])
    for (const w of [480, 640, 960]) {
      const frame = fixture(expected, w, [], true)
      const snapshot = frame.data.slice()
      const result = findCourt(frame)
      assert(result, 'expected court at width ' + w)
      assert(result.score <= 0.76, 'requires consensus across frames')
      for (const [i, p] of result.corners.entries()) {
        const q = expected[i]
        assert(Math.hypot(p.x - q.x, p.y - q.y) < 0.028, JSON.stringify(result))
      }
      assert(courtFit(frame, result.corners) > 0.34)
      assert.deepEqual(frame.data, snapshot)
    }
})
test('a painted service box alone, a net or an outline cannot stand in for a complete court', () => {
  for (const missing of [[0, 4, 6], [7], [4, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7]]) {
    const frame = fixture(geometry, 640, missing, true)
    assert.equal(findObliqueCourt(frame), undefined, missing.join(','))
    assert.equal(obliqueFit(frame, geometry), 0)
  }
})
test('an oblique fit cannot be reused after a cut to the other side', () => {
  assert.equal(obliqueFit(fixture(geometry), mirror(geometry)), 0)
})

test('the net tape cannot replace far service markings or the near centre line', () => {
  const angles: Corners[] = [
    [
      { x: 0.14, y: 0.43 },
      { x: 0.46, y: 0.365 },
      { x: 0.92, y: 0.61 },
      { x: 0.42, y: 0.87 },
    ],
    [
      { x: 0.02, y: 0.3 },
      { x: 0.34, y: 0.27 },
      { x: 0.77, y: 0.42 },
      { x: 0.26, y: 0.63 },
    ],
  ]
  for (const angle of angles)
    for (const view of [angle, mirror(angle)]) {
      assert(findCourt(fixture(view, 640, [], true)))
      for (const missing of [[7], [0, 4, 6]]) {
        assert.equal(findCourt(fixture(view, 640, missing, true)), undefined)
      }
    }
})
