import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  crossedInkTime,
  inkAngle,
  inkSummary,
  inkTime,
  MAX_INK,
  MAX_INK_TEXT,
  parseInk,
  type InkMark,
} from '../src/ink.ts'

const a = { x: 0, y: 0 },
  b = { x: 0.5, y: 0 },
  c = { x: 1, y: 1 }
const line: InkMark = { time: 4, kind: 'line', color: 'lime', points: [a, c] }
const arrow: InkMark = { time: 3.125, kind: 'arrow', color: 'orange', points: [c, a] }
const angle: InkMark = { time: 1, kind: 'angle', color: 'blue', points: [a, b, c] }
const note: InkMark = { time: 0, kind: 'text', color: 'orange', points: [b], text: '收拍後回位' }

test('annotation backup preserves source coordinates and timestamps without forwarding extra attributes', () => {
  assert.deepEqual(parseInk(undefined, 4), [])
  const original = [line, arrow, angle, note]
  const values = original.map((m) => ({
    ...m,
    className: 'override',
    html: '<script>',
    points: m.points.map((p) => ({ ...p, id: 1 })),
  }))
  const restored = parseInk(values, 4)
  assert.deepEqual(restored, original)
  assert.notEqual(restored[0].points[0], values[0].points[0])
  assert.deepEqual(parseInk([{ ...note, text: '  收拍後回位   ' }], 4), [note])
  assert.equal(parseInk(Array(MAX_INK).fill(note), 4).length, MAX_INK)
})

test('invalid input cannot insert unknown tools, styles, bad timestamps or degenerate geometry', () => {
  for (const data of [null, true, 'bad', {}, new Array(2), [null], Array(MAX_INK + 1).fill(note)]) {
    assert.throws(() => parseInk(data, 4))
  }
  for (const change of [
    { kind: 'toString' },
    { kind: 'angle' },
    { color: 'url(#ink)' },
    { color: 'constructor' },
    { time: -1 },
    { time: '1' },
    { time: 4.1 },
    { time: NaN },
    { time: Infinity },
    { points: [] },
    { points: [a, a] },
    { points: [a, b, c] },
    { points: [null, c] },
    { points: [{ x: 0, y: -0.001 }, c] },
    { points: [a, { x: 1.001, y: 0 }] },
    { points: [a, { x: true, y: 0 }] },
    { points: [a, { x: 0, y: NaN }] },
    { kind: 'angle', points: [a, b, b] },
  ]) {
    assert.throws(() => parseInk([{ ...line, ...change }], 4))
  }
  assert.throws(() => parseInk([note], NaN))
})

test('notes are bounded, single line and cannot contain URLs or hidden direction changes', () => {
  for (const text of [
    false,
    undefined,
    ' ',
    '註'.repeat(MAX_INK_TEXT + 1),
    '切\n換',
    '拍\u202e向',
    'https://example.org',
    'file:///input',
  ]) {
    assert.throws(() => parseInk([{ ...note, text }], 4))
  }
  const n = { ...note, text: '註'.repeat(MAX_INK_TEXT) }
  assert.deepEqual(parseInk([n], 4), [n])
})

test('manual angle uses pixel aspect and is invariant to proportional resizing or reversed endpoints', () => {
  assert.equal(inkAngle([a, b, { x: b.x, y: 1 }], 1920, 1080), 90)
  assert.equal(inkAngle([a, b, c], 200, 100), 135)
  assert.equal(inkAngle([c, b, a], 1000, 500), 135)
  assert.equal(inkAngle([b, a, c], 200, 200), 45)
  assert.equal(inkAngle([a, b, { x: 1, y: 0 }], 100, 200), 180)
  assert.throws(() => inkAngle([a, b, b], 1, 1))
  assert.throws(() => inkAngle([a, b, c], 0, 100))
})

test('reports show source time and placement in order without mutating the user edit stack', () => {
  assert.equal(inkTime(59.9999), '01:00.000')
  assert.equal(inkTime(123.456), '02:03.456')
  assert.equal(inkSummary([], 1280, 720), '')
  const values = [line, arrow, angle, note]
  const report = inkSummary(values, 200, 100)
  assert.match(report, /00:00\.000　收拍後回位　\(50\.0%, 0\.0%\)/)
  assert.match(report, /00:01\.000　夾角 135°/)
  assert.match(report, /00:03\.125　箭頭/)
  assert.ok(report.indexOf('夾角') < report.indexOf('直線'))
  assert.deepEqual(values, [line, arrow, angle, note])
})

test('pause on the earliest crossed annotation even if the last slow-motion sample was only 1 ms away', () => {
  const values = [line, arrow, angle, note]
  assert.equal(crossedInkTime(values, 0.999, 1.002), 1)
  assert.equal(crossedInkTime(values, 1 - 1e-7, 1.1), undefined)
  assert.equal(crossedInkTime(values, 1, 4.01), 3.125)
  assert.equal(crossedInkTime(values, 4, 0), undefined)
  assert.equal(crossedInkTime(values, 0, 0.5), undefined)
})
