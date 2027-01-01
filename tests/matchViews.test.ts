import test from 'node:test'
import assert from 'node:assert/strict'
import { courtAt, courtSections, zoomSamples } from '../src/matchViews.ts'
import { inMatchArea } from '../src/matchArea.ts'
import type { Corners } from '../src/court.ts'
const frame = (time: number, scale = 1) => ({
  time,
  corners: [
    { x: 0.38, y: 0.35 },
    { x: 0.62, y: 0.35 },
    { x: 0.93, y: 0.91 },
    { x: 0.07, y: 0.91 },
  ].map((p) => ({ x: 0.5 + (p.x - 0.5) * scale, y: 0.5 + (p.y - 0.5) * scale })) as Corners,
})
test('gradual zoom including a cropped baseline stays continuous while a cut gets a fresh court', () => {
  const rows = [frame(0), frame(1, 1.1), frame(2, 1.2), frame(3, 0.8), frame(4, 0.81), frame(5, 0.82)]
  const sections = courtSections(rows, 0, 5.5)
  assert.equal(sections.length, 2)
  assert.ok(sections[0].end < sections[1].start)
  assert.equal(sections[0].end, 2)
  assert.equal(sections[1].start, 3)
  assert.ok(zoomSamples(rows.slice(0, 4).map((_, i) => frame(i, 1 + 0.06 * i))))
  assert.equal(zoomSamples(sections[1].samples), undefined)
  const positions = courtAt(sections[0].samples, 1.5, rows[0].corners)
  assert.ok(Math.abs(positions[2].x - (0.5 + 0.43 * 1.15)) < 1e-6)
})
test('an isolated mistaken fit cannot create a new court', () => {
  const rows = [frame(0), frame(1), frame(2, 0.65), frame(3), frame(4)]
  const x = courtSections(rows, 0, 5)
  assert.equal(x.length, 1)
  assert.equal(x[0].samples.length, 4)
  assert.equal(zoomSamples(x[0].samples), undefined)
})
test('upper corner insets and adjacent players cannot take a fresh court slot', () => {
  assert.equal(inMatchArea({ x: 5, y: 0 }, { x: 0.85, y: 0.25 }), false)
  assert.equal(inMatchArea({ x: 23.5, y: 10 }, { x: 0.65, y: 0.6 }), false)
  assert.equal(inMatchArea({ x: 22, y: 4 }, { x: 0.65, y: 0.6 }, true), false)
  assert.equal(inMatchArea({ x: 22, y: 4 }, { x: 0.65, y: 0.6 }), true)
  assert.equal(inMatchArea({ x: 18, y: 48 }, { x: 0.9, y: 0.95 }, true), true)
})
