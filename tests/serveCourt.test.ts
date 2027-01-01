import { test } from 'node:test'
import assert from 'node:assert/strict'
import { courtLines, courtTransform, type Corners } from '../src/court'
import { agreeServeCourt, serveCourtCandidate } from '../src/serveCourt'

const corners: Corners = [
  { x: 0.34, y: 0.24 },
  { x: 0.66, y: 0.24 },
  { x: 0.86, y: 0.88 },
  { x: 0.14, y: 0.88 },
]
function surface(visible: boolean) {
  const width = 480,
    height = 270
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([64, 186, 240, 255], i)
  const court = courtTransform(corners)!
  for (const [x, y, u, v] of visible ? courtLines : courtLines.slice(0, 4)) {
    const a = court.image(x, y),
      b = court.image(u, v)
    for (let i = 0; i <= 1000; i++) {
      const px = Math.round(width * (a.x + ((b.x - a.x) * i) / 1000))
      const py = Math.round(height * (a.y + ((b.y - a.y) * i) / 1000))
      data.set([149, 226, 250, 255], 4 * (py * width + px))
    }
  }
  return { width, height, data }
}

test('thin pale lines on saturated courts retain their geometry without changing the source', () => {
  const image = surface(true)
  const original = image.data.slice()
  const found = serveCourtCandidate(image)
  assert.ok(found)
  assert.ok(agreeServeCourt([corners], found.corners))
  assert.deepEqual(image.data, original)
})
test('court consensus rejects a lone observation and a camera cut', () => {
  assert.equal(agreeServeCourt([], corners), false)
  const moved = corners.map(({ x, y }) => ({ x: x + 0.06, y })) as Corners
  assert.equal(agreeServeCourt([corners], moved), false)
  assert.equal(serveCourtCandidate(surface(false)), undefined)
})
