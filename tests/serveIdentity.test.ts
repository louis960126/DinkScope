import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchTransform, type Corners } from '../src/court'
import { identityFrame, compareServers, type IdentityFrame } from '../src/serveIdentity'
import type { Pixels } from '../src/matchTypes'

const corners: Corners = [
  { x: 0.28, y: 0.22 },
  { x: 0.72, y: 0.22 },
  { x: 0.8, y: 0.74 },
  { x: 0.2, y: 0.74 },
]
type End = 'near' | 'far'
const red = [208, 42, 45],
  blue = [35, 48, 210]
const grey = [58, 58, 58]
function clip(end: End, server: 0 | 1, colors = [red, blue], positions = [0.26, 0.74], resolution = 480) {
  const w = resolution,
    h = resolution * 0.75
  const img: Pixels = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  const court = matchTransform(corners)!
  const near = end === 'near',
    l = corners[near ? 3 : 0],
    r = corners[near ? 2 : 1],
    size = (r.x - l.x) * w
  function rect(cx: number, cy: number, rx: number, ry: number, color: number[]) {
    for (let y = Math.max(0, Math.round(cy - ry)); y < Math.min(h, Math.round(cy + ry)); y++)
      for (let x = Math.max(0, Math.round(cx - rx)); x < Math.min(w, Math.round(cx + rx)); x++) {
        img.data.set(color, 4 * (w * y + x))
      }
  }
  const sequence: IdentityFrame[] = []
  for (let k = 0; k < 7; k++) {
    img.data.fill(175)
    for (const [i, position] of positions.entries()) {
      const delta = i === server ? [-0.05, -0.02, 0.04, 0.08, 0.02, -0.015, -0.02][k] : 0.009 * (k % 2)
      const x = l.x * w + (position + delta) * size,
        y = l.y * h - (near ? 0.11 : 0.205) * size
      rect(x, y, 0.058 * size, 0.095 * size, colors[i])
      rect(x, y + 0.113 * size, 0.047 * size, 0.022 * size, grey)
    }
    const front = court.image(positions[server] > 0.5 ? 14 : 6, near ? 15 : 29)
    rect(w * front.x, h * front.y - size * 0.04, 0.024 * size, 0.06 * size, grey)
    const frame = identityFrame(img, corners)
    assert.ok(frame.byteLength > 0 && frame.byteLength <= 1024)
    sequence.push(frame)
  }
  return sequence
}
for (const end of ['near', 'far'] as const) {
  test(end + ' 端同一發球者左右換位，依兩人的不同衣著接回', () => {
    const left = clip(end, 0)
    const same = clip(end, 1, [blue, red])
    const changed = clip(end, 1)
    const a = compareServers(left, same, end)
    const b = compareServers(left, changed, end)
    assert.ok(a > 0 && a <= 1)
    assert.ok(b < 0 && b >= -1)
    assert.equal(compareServers(same, left, end), a)
    assert.equal(compareServers(changed, left, end), b)
  })
  test(end + ' 端同色球衣疊站，用搭檔相對位置與當下動作比較', () => {
    const left = clip(end, 0, [grey, grey])
    const stacked = clip(end, 0, [grey, grey], [0.6, 0.96], 640)
    const changed = clip(end, 1, [grey, grey])
    assert.ok(compareServers(left, stacked, end) > 0)
    assert.ok(compareServers(left, changed, end) < 0)
  })
}
test('缺幀、只有靜止背景、缺少搭檔或鏡頭無效時不判定', () => {
  const frames = clip('near', 0)
  const invalid = identityFrame({ width: 80, height: 60, data: new Uint8ClampedArray() }, corners)
  const single = clip('near', 0, [red], [0.27])
  const empty = identityFrame(
    { width: 160, height: 120, data: new Uint8ClampedArray(160 * 120 * 4) },
    corners,
  )
  for (const other of [
    [],
    frames.slice(0, 2),
    [frames[0], frames[0], frames[0]],
    single,
    [invalid, empty, invalid],
  ]) {
    assert.equal(compareServers(frames, other, 'near'), 0)
  }
})
