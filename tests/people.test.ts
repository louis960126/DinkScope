import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linkPeople, type SceneFrame, type TrackedFrame } from '../src/people.ts'
import type { Landmark } from '../src/motion.ts'

const W = 960,
  H = 540
// Deliberately identical limb lengths. No player label is encoded into any point.
function body(x: number, y = 245, scale = 100, width = W, height = H): Landmark[] {
  const points = Array.from({ length: 33 }, () => ({
    x: x / width,
    y: (y - scale * 0.8) / height,
    visibility: 0.98,
    presence: 0.99,
  }))
  for (const [k, dx, dy] of [
    [11, 0.32, -0.5],
    [13, 0.43, -0.08],
    [15, 0.56, 0.1],
    [23, 0.2, 0.5],
    [25, 0.24, 1.15],
    [27, 0.32, 1.9],
  ]) {
    for (let side = 0; side < 2; side++) {
      points[k + side].x = (x + (side ? 1 : -1) * scale * dx) / width
      points[k + side].y = (y + scale * dy) / height
    }
  }
  return points
}
const frame = (time: number, ...people: Landmark[][]): SceneFrame => ({ time, people })
const ids = (frames: TrackedFrame[]) => frames.map((f) => f.people.map((p) => p.id))
function run(input: SceneFrame[], width = W, height = H) {
  const before = structuredClone(input)
  const output = linkPeople(input, width, height)
  assert.deepEqual(input, before)
  assert.deepEqual(
    output.map((f) => f.time),
    input.map((f) => f.time),
  )
  const counts = new Map<number, number>()
  for (const [i, { people }] of output.entries()) {
    assert.equal(people.length, input[i].people.length)
    assert.equal(new Set(people.map((p) => p.id)).size, people.length)
    for (const [j, p] of people.entries()) {
      assert.equal(p.landmarks, input[i].people[j])
      assert(Number.isInteger(p.id) && p.id > 0)
      counts.set(p.id, (counts.get(p.id) ?? 0) + 1)
    }
  }
  for (const { people } of output) for (const p of people) if (p.uncertain) assert.equal(counts.get(p.id), 1)
  return output
}

test('empty timestamps and scene boundaries are preserved without adding people', () => {
  assert.deepEqual(run([]), [])
  const result = run([frame(4), frame(4.05, body(400)), frame(4.1), frame(4.15, body(418)), frame(4.2)])
  assert.deepEqual(ids(result), [[], [1], [], [1], []])
})

for (const hz of [8, 12, 20, 30]) {
  test('four paths with changing detector order and separated depth at ' + hz + ' Hz', () => {
    const expected: number[][] = []
    const frames = Array.from({ length: hz + 1 }, (_, i) => {
      const t = i / hz
      const order = [
        [1, 2, 3, 4],
        [4, 3, 2, 1],
        [2, 4, 1, 3],
        [3, 1, 4, 2],
      ][i % 4]
      expected.push(order)
      return frame(
        25 + t,
        ...order.map((id) => {
          const x = id % 2 ? 230 + 500 * t : 730 - 500 * t
          return body(x, 78 + 92 * (id - 1), 76 + id * 3 + 2 * t)
        }),
      )
    })
    const result = run(frames)
    assert.deepEqual(ids(result), expected)
    assert(result.every((f) => f.people.every((p) => !p.uncertain)))
  })
}

test('velocity handles a pass between samples even when the nearest prior center is wrong', () => {
  const result = run([
    frame(1, body(300), body(501)),
    frame(1.125, body(431), body(370)),
    frame(1.25, body(361), body(440)),
    frame(1.31, body(474), body(327)),
  ])
  assert.deepEqual(ids(result), [
    [1, 2],
    [2, 1],
    [2, 1],
    [1, 2],
  ])
})

test('global allocation avoids taking the only feasible track of a second person', () => {
  for (const reverse of [false, true]) {
    const next = [body(334), body(273)]
    const result = run([frame(0, body(300), body(385)), frame(0.1, ...(reverse ? next.reverse() : next))])
    assert.deepEqual(ids(result)[1], reverse ? [1, 2] : [2, 1])
    assert(result[1].people.every((p) => !p.uncertain))
  }
})

test('a visible collision isolates the pair while the third player continues', () => {
  const result = run([
    frame(0, body(290), body(510), body(750)),
    frame(0.1, body(350), body(450), body(753)),
    frame(0.2, body(406), body(755), body(394)),
    frame(0.3, body(343), body(756), body(457)),
    frame(0.4, body(515), body(757), body(285)),
  ])
  assert.deepEqual(
    result[2].people.map((p) => p.uncertain),
    [true, false, true],
  )
  assert.deepEqual(ids(result), [
    [1, 2, 3],
    [1, 2, 3],
    [4, 3, 5],
    [6, 3, 7],
    [7, 3, 6],
  ])
})

test('merging into a single indistinguishable detection ends both trajectories', () => {
  const result = run([
    frame(0, body(360), body(440)),
    frame(0.1, body(403)),
    frame(0.2, body(330), body(470)),
  ])
  assert.deepEqual(ids(result), [[1, 2], [3], [4, 5]])
  assert(result[1].people[0].uncertain)
})

test('two equally plausible successors receive manual-only IDs regardless of order', () => {
  const result = run([
    frame(0, body(400)),
    frame(0.1, body(360), body(440)),
    frame(0.2, body(490), body(310)),
  ])
  assert.deepEqual(ids(result), [[1], [2, 3], [4, 5]])
  assert(result[1].people.every((p) => p.uncertain))
})

test('a missing frame during a predicted crossing cannot rejoin either prior ID', () => {
  const result = run([
    frame(0, body(270), body(530)),
    frame(0.1, body(345), body(455)),
    frame(0.2),
    frame(0.3, body(305), body(495)),
  ])
  assert.deepEqual(ids(result), [[1, 2], [1, 2], [], [3, 4]])
})

test('a clearly separated missing player can return after a brief gap, not a long absence', () => {
  const result = run([
    frame(0, body(220), body(640)),
    frame(0.06, body(226), body(635)),
    frame(0.15, body(630)),
    frame(0.23, body(621), body(243)),
    frame(0.38, body(613)),
    frame(0.54, body(603), body(274)),
  ])
  assert.deepEqual(ids(result), [[1, 2], [1, 2], [2], [2, 1], [2], [2, 3]])
})

test('an exit near the edge, a teleport or a dramatic scale change starts a new track', () => {
  const result = run([
    frame(0, body(75)),
    frame(0.08, body(42)),
    frame(0.16),
    frame(0.22, body(42)),
    frame(0.28, body(625)),
    frame(0.36, body(625, 245, 50)),
  ])
  assert.deepEqual(ids(result), [[1], [1], [], [2], [3], [4]])
})

test('unreliable trunk evidence never claims an ID, even at a matching position', () => {
  for (const bad of [
    { visibility: 0.59 },
    { visibility: undefined },
    { visibility: 1.1 },
    { presence: 0.1 },
    { presence: NaN },
    { x: Infinity },
    { y: -0.02 },
  ]) {
    const points = body(301)
    Object.assign(points[23], bad)
    const result = run([frame(0, body(300)), frame(0.1, points), frame(0.2, body(302))])
    assert(result[1].people[0].uncertain)
    assert.deepEqual(ids(result), [[1], [2], [3]])
  }
})

test('a hidden wrist has no effect on an otherwise reliable track', () => {
  const observed = body(350)
  observed[16] = { x: 0.95, y: 0.95, visibility: 0.05 }
  assert.deepEqual(ids(run([frame(0, body(330)), frame(0.1, observed)])), [[1], [1]])
})

test('visible joint geometry and trunk size help distinguish competing candidates', () => {
  const other = body(390)
  const moved = [13, 14, 15, 16, 25, 26, 27, 28]
  for (const i of moved) other[i].y -= 100 / H
  const track = (second: Landmark[]) => run([frame(0, body(300), second), frame(0.1, body(345))])[1].people[0]
  assert.equal(track(other).id, 1)
  for (const i of moved) other[i].visibility = 0.2
  assert(track(other).uncertain)
  assert.equal(track(body(390, 245, 70)).id, 1)
})

test('separate confident IDs cannot bridge an overlap hidden by a single merged pose', () => {
  const result = run([
    frame(0, body(240), body(520), body(740)),
    frame(0.1, body(307), body(449), body(740)),
    frame(0.2, body(395), body(740)),
    frame(0.3, body(460), body(325), body(740)),
  ])
  assert(result[2].people[0].uncertain)
  assert.deepEqual(ids(result), [
    [1, 2, 3],
    [1, 2, 3],
    [4, 3],
    [5, 6, 3],
  ])
})

test('missing detections use elapsed seconds rather than the number of empty frames', () => {
  const scene = (end: number) => [
    frame(0, body(430)),
    ...Array.from({ length: 5 }, (_, i) => frame((i + 1) / 30)),
    frame(end, body(430)),
  ]
  assert.equal(run(scene(0.28)).at(-1)?.people[0].id, 1)
  assert.equal(run(scene(0.281)).at(-1)?.people[0].id, 2)
})

test('portrait coordinates are measured on the source pixel grid', () => {
  const w = 540,
    h = 960
  const result = run([frame(0, body(150, 450, 100, w, h)), frame(0.1, body(215, 450, 100, w, h))], w, h)
  assert.deepEqual(ids(result), [[1], [1]])
})

test('invalid dimensions, timestamps or more than four detections retain data and require review', () => {
  const sample = [frame(1, body(350))]
  assert(run(sample, 0)[0].people[0].uncertain)
  const result = run([
    frame(1, body(350)),
    frame(1, body(350)),
    frame(0.5, body(350)),
    frame(NaN, body(350)),
    frame(2, []),
    frame(2.1, body(110), body(260), body(410), body(560), body(710)),
    frame(2.2, body(350)),
  ])
  assert(result.slice(1, -1).every((f) => f.people.every((p) => p.uncertain)))
  assert.equal(result.at(-1)?.people[0].id, 11)
})
