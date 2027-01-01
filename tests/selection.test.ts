import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linkPeople, type TrackedFrame, type TrackedPerson } from '../src/people.ts'
import {
  listTracks,
  nextIssue,
  parseTrack,
  pickPerson,
  projectPerson,
  selectedRuns,
  trackText,
} from '../src/selection.ts'

const width = 1280,
  height = 720
const person = (id: number, x = 0.3, uncertain = false): TrackedPerson => ({
  id,
  uncertain,
  landmarks: Array.from({ length: 33 }, (_, i) => ({ x, y: i < 23 ? 0.3 : 0.6, visibility: 0.95 })),
})
const scene = (...frames: TrackedPerson[][]): TrackedFrame[] =>
  frames.map((people, i) => ({ time: 12.5 + i / 10, people }))

function overlap() {
  const a = person(1),
    b = person(2, 0.72)
  return scene([b, a], [a, b], [], [b], [a, b], [b, a], [a])
}

test('track browser skips uncertain people and orders ties by first appearance then ID', () => {
  const rows = overlap()
  rows[0].people.push(person(3, 0.5, true))
  rows[1].people.push(person(5))
  rows[6].people.push(person(4))
  assert.deepEqual(listTracks(rows), [
    { id: 1, first: 0, last: 6, count: 5 },
    { id: 2, first: 0, last: 5, count: 5 },
    { id: 5, first: 1, last: 1, count: 1 },
    { id: 4, first: 6, last: 6, count: 1 },
  ])
  assert.deepEqual(listTracks(scene([], [person(1, 0.5, true)])), [])
})

test('whole-track, tail and frame choices preserve gaps and count only actual replacements', () => {
  const rows = overlap()
  const ids = [2, 0, 0, 2, 2, 1, 0]
  const original = structuredClone({ rows, ids })
  const whole = pickPerson(rows, ids, 4, 1, 'track')
  assert.deepEqual(whole, { next: [1, 1, 0, 2, 1, 1, 1], conflict: 2 })
  assert.deepEqual(pickPerson(rows, ids, 4, 1, 'tail'), { next: [2, 0, 0, 2, 1, 1, 1], conflict: 1 })
  assert.deepEqual(pickPerson(rows, ids, 4, 1, 'frame'), { next: [2, 0, 0, 2, 1, 1, 0], conflict: 1 })
  assert.deepEqual(pickPerson(rows, whole.next, 0, 1, 'track'), { next: whole.next, conflict: 0 })
  assert.deepEqual({ rows, ids }, original)
  assert.notEqual(whole.next, ids)
})

test('an uncertain person always requires an explicit choice on that frame', () => {
  // Even if a caller were to reuse the ID, neither direction may bulk-select it.
  const rows = scene([person(1)], [person(1, 0.3, true), person(2)], [person(1)])
  for (const mode of ['track', 'tail', 'frame'] as const)
    assert.deepEqual(pickPerson(rows, [0, 2, 0], 1, 1, mode), { next: [0, 1, 0], conflict: 1 })
  assert.deepEqual(pickPerson(rows, [0, 2, 0], 0, 1, 'track'), { next: [1, 2, 1], conflict: 0 })
})

test('selection rejects stale indices, missing people, empty choices and mismatched lengths', () => {
  const rows = overlap()
  const ids = [1, 1, 0, 2, 0, 0, 1]
  for (const i of [-1, 2, 3, rows.length]) assert.throws(() => pickPerson(rows, ids, i, 1, 'track'))
  for (const stale of [ids.slice(1), [...ids, 1]]) {
    assert.throws(() => pickPerson(rows, stale, 0, 1, 'track'))
    assert.throws(() => projectPerson(rows, stale, width, height))
  }
  assert.throws(
    () =>
      projectPerson(
        rows,
        ids.map(() => 0),
        width,
        height,
      ),
    /選擇球員/,
  )
  assert.throws(() => projectPerson(rows, [1, 1, 1, 2, 0, 0, 1], width, height), /確認球員/)
})

test('next gap jumps between run starts, wraps and never targets the current frame', () => {
  const rows = overlap()
  const ids = [0, 0, 0, 2, 0, 0, 1]
  assert.equal(nextIssue(rows, ids, 0, 'gap'), 4)
  assert.equal(nextIssue(rows, ids, 1, 'gap'), 4)
  assert.equal(nextIssue(rows, ids, 3, 'gap'), 4)
  assert.equal(nextIssue(rows, ids, 4, 'gap'), 0)
  assert.equal(nextIssue(rows, ids, 6, 'gap'), 0)
  assert.equal(nextIssue(rows, [1, 1, 0, 2, 1, 1, 1], 2, 'gap'), -1)
  assert.equal(
    nextIssue(
      rows,
      ids.map(() => 0),
      0,
      'gap',
    ),
    -1,
  )
})

test('review visits every adjacent uncertain frame and wraps independently of choices', () => {
  const rows = scene(
    [person(1, 0.2, true)],
    [person(2, 0.25, true)],
    [person(3)],
    [person(3), person(4, 0.6, true)],
  )
  const ids = [1, 0, 3, 3]
  assert.deepEqual(
    rows.map((_, i) => nextIssue(rows, ids, i, 'review')),
    [1, 3, 3, 0],
  )
  assert.equal(nextIssue(rows, ids, 0, 'gap'), 1)
  assert.equal(nextIssue(scene([person(1, 0.3, true)], [person(2)]), [0, 2], 0, 'review'), -1)
  for (const mode of ['gap', 'review'] as const) {
    assert.equal(nextIssue([], [], 0, mode), -1)
    assert.equal(nextIssue(scene([person(1)]), [1], 0, mode), -1)
  }
})

test('selected ranges break on both a missing selection and a changed ID', () => {
  assert.deepEqual(selectedRuns([2, 2, 0, 2, 1, 1, 0, 0, 4]), [
    { id: 2, first: 0, last: 1 },
    { id: 2, first: 3, last: 3 },
    { id: 1, first: 4, last: 5 },
    { id: 4, first: 8, last: 8 },
  ])
  assert.deepEqual(selectedRuns([0, 0]), [])
  assert.deepEqual(selectedRuns([]), [])
})

test('projecting a chosen player keeps timestamps and excludes bystanders, rejected candidates and scene data', () => {
  const a = person(1)
  const bystander = person(2, 0.812347)
  const rows = scene(
    [a, bystander],
    [bystander, person(3, 0.86, true)],
    [a],
    [],
    [person(4, 0.3, true)],
    [a, bystander],
  )
  const ids = [1, 0, 1, 0, 4, 1]
  const original = structuredClone(rows)
  const projected = projectPerson(rows, ids, width, height)
  const { frames, track } = projected
  assert.deepEqual(Object.keys(projected).sort(), ['frames', 'track'])
  assert.deepEqual(track, { ids, multi: [0, 1, 5], uncertain: [4] })
  assert.notEqual(track.ids, ids)
  assert.deepEqual(
    frames.map((f) => f.time),
    rows.map((row) => row.time),
  )
  assert.deepEqual(
    frames.map((f) => f.landmarks?.[11].x ?? null),
    [0.3, null, 0.3, null, 0.3, 0.3],
  )
  assert.deepEqual(rows, original)
  assert.notEqual(frames[0].landmarks, a.landmarks)
  assert.notEqual(frames[0].landmarks![11], a.landmarks[11])
  assert.doesNotMatch(JSON.stringify(projected), /0\.812347|0\.86|"people"|"rows"/)
  assert.match(trackText(track), /已選 4／6 張.*2 組編號.*多人同框 3 張.*1 張不確定/)
  assert.deepEqual(parseTrack(JSON.parse(JSON.stringify(track)), frames), track)
})

test('single-player projection remains compatible with filtering a one-frame trunk jump', () => {
  const rows = scene([person(1)], [person(2, 0.78, true)], [person(1)])
  const { frames, track } = projectPerson(rows, [1, 2, 1], width, height)
  assert.equal(frames[1].landmarks, null)
  assert.equal(frames[0].landmarks![16].visibility, 0)
  assert.equal(rows[0].people[0].landmarks[16].visibility, 0.95)
  assert.deepEqual(track, { ids: [1, 2, 1], multi: [], uncertain: [1] })
  // An explicit selection can still be withheld by stableTracks.
  assert.deepEqual(parseTrack(track, frames), track)
})

test('linking and selecting after detector reorder keeps a bystander out of the pose sequence', () => {
  const input = Array.from({ length: 9 }, (_, i) => {
    const a = person(1, 0.25 + i / 200).landmarks
    const b = person(2, 0.78 - i / 200).landmarks
    return { time: 8 + i / 12, people: i === 4 ? [b] : i % 2 ? [b, a] : [a, b] }
  })
  const rows = linkPeople(input, width, height)
  const { next, conflict } = pickPerson(
    rows,
    rows.map(() => 0),
    5,
    1,
    'track',
  )
  assert.equal(conflict, 0)
  assert.deepEqual(next, [1, 1, 1, 1, 0, 1, 1, 1, 1])
  const { frames, track } = projectPerson(rows, next, width, height)
  assert.deepEqual(
    frames.map((f) => f.landmarks?.[11].x ?? null),
    input.map((_, i) => (i === 4 ? null : 0.25 + i / 200)),
  )
  assert.deepEqual(track.multi, [0, 1, 2, 3, 5, 6, 7, 8])
  assert.deepEqual(parseTrack(track, frames), track)
})

test('parseTrack allows only detached arrays of valid choices and sorted sample indices', () => {
  const rows = scene([], [person(1)], [person(1), person(2, 0.72)])
  const { frames, track } = projectPerson(rows, [0, 1, 1], width, height)
  const parsed = parseTrack({ ...track, people: rows, preview: 'blob:private' }, frames)
  assert.deepEqual(parsed, track)
  for (const key of ['ids', 'multi', 'uncertain'] as const) assert.notEqual(parsed[key], track[key])
  for (const bad of [
    null,
    {},
    [],
    1,
    '1',
    { ...track, ids: [0, 1] },
    { ...track, ids: [0, 0, 0] },
    { ...track, ids: [0, 0, 1] },
    { ...track, uncertain: [0] },
    { ...track, uncertain: [1] },
  ])
    assert.throws(() => parseTrack(bad, frames), /多人選取/)
  for (const id of [-1, 1.2, 13, NaN, Infinity, null, '1', true])
    assert.throws(() => parseTrack({ ...track, ids: [0, 1, id] }, frames), /多人選取/)
  for (const key of ['multi', 'uncertain']) {
    for (const list of [null, '2', [2, 1], [1, 1], [3], [-1], [1.5], ['2'], [NaN]])
      assert.throws(() => parseTrack({ ...track, [key]: list }, frames), /多人選取/)
  }
})
