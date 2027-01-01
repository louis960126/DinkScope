import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Clip, Evaluation, Player, Practice } from '../src/data'
import { grade, skills } from '../src/grading'
import { analyzeMotion, type Landmark, type MotionOptions, type PoseFrame } from '../src/motion'
import { MAX_BACKUP_BYTES, parseBackup } from '../src/restore'

const exportedAt = '2026-12-19T15:49:13.110Z'
const reference = '影片重點　https://example.org/a?b=1&c=2\n第二拍 \t 站位 < 20% 🎾'

function sample(i: number): Landmark[] {
  const points = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }))
  function set(n: number, x: number, y: number) {
    points[n] = { x: x / 1280, y: y / 720, visibility: 0.95 }
  }
  set(11, 580, 140)
  set(12, 600, 140)
  set(23, 580, 340)
  set(24, 600, 340)
  set(14, 600, 240)
  set(16, 700, 240 - i * 6)
  set(26, 600 + i * 4, 480)
  set(28, 600, 620)
  return points
}

// Mirror data.exportFor's JSON layout. In particular, frames are an additional
// property on the serialized Clip, not a sibling of a nested clip property.
function fixture() {
  const player: Player = { id: 'player-1', hand: 'left', name: '球員甲' }
  const base = { player: player.id, date: exportedAt }
  const options: MotionOptions = { width: 1280, height: 720, stroke: 'dink', view: 'side', hand: 'right' }
  const start = 20.15,
    rate = 8
  const frames: PoseFrame[] = Array.from({ length: 16 }, (_, i) => ({
    time: start + i / rate,
    landmarks: i === 0 ? null : sample(i),
  }))
  const clip: Clip = {
    ...base,
    id: 'clip-1',
    options,
    start,
    end: start + 2,
    duration: 47.12,
    rate,
    hasVideo: true,
    report: analyzeMotion(frames, options),
    ambiguous: 1,
    area: { x: 0.25, y: 0.1, w: 0.6, h: 0.8 },
    name: '丁克球',
    notes: reference,
    hits: [1.5, 20.9, 42.75],
    tags: [
      { id: 'tag-1', time: 1.5, stroke: 'dink', result: 'net', actor: 'partner', wing: 'backhand', rally: 1 },
      { id: 'tag-2', time: 42.75, stroke: 'return', result: 'kept', zone: 'deepLeft' },
    ],
  }
  const assessment: Evaluation = {
    ...base,
    id: 'grade-1',
    videoId: clip.id,
    observer: 'coach',
    games: 3,
    ratings: Object.fromEntries(skills.map((s) => [s.id, 3.5])),
    tests: { serve: 7, volleyBackhand: 10 },
    notes: reference,
  }
  const practice: Practice = {
    ...base,
    id: 'drill-1',
    title: '接發',
    detail: '正反手各十球',
    score: 0,
    done: exportedAt,
    notes: reference,
  }
  return {
    version: 1,
    exportedAt,
    player,
    clips: [{ ...clip, frames }],
    grades: [assessment],
    practice: [practice],
  }
}

function parse(value: unknown) {
  return parseBackup(JSON.stringify(value))
}

function reviewedFixture() {
  const data = fixture()
  const c = data.clips[0]!
  c.ambiguous = 0
  const track = { ids: [0, ...Array(15).fill(2)], multi: [0, 1, 5, 8, 15], uncertain: [] }
  const court: NonNullable<Clip['court']> = {
    corners: [
      { x: 0.3, y: 0.2 },
      { x: 0.7, y: 0.2 },
      { x: 0.9, y: 0.8 },
      { x: 0.1, y: 0.8 },
    ],
    bounces: [
      { time: 0, x: 0.5, y: 0.4, result: 'unknown' },
      { time: 21.5, x: 0.45, y: 0.55, result: 'success', note: '第三拍' },
      { time: c.duration, x: 0.7, y: 0.72, result: 'error' },
    ],
  }
  return { data, c, track, court }
}

test('track and court data are independent optional additions to legacy v1 clips', () => {
  const legacy = parse(fixture()).clips[0]!.clip
  assert.equal(legacy.track, undefined)
  assert.equal(legacy.court, undefined)
  assert.equal(legacy.ambiguous, 1)
  assert.match(legacy.report.warnings[0]!, /1 個.*多人/)
  const { data, c, track, court } = reviewedFixture()
  for (const extra of [{ track }, { court }, { track, court }]) {
    const records = parse({ ...data, clips: [{ ...c, ...extra }] })
    const { clip, frames } = records.clips[0]!
    assert.deepEqual(clip.track, 'track' in extra ? track : undefined)
    assert.deepEqual(clip.court, 'court' in extra ? court : undefined)
    assert.equal(clip.ambiguous, 0)
    assert.equal(clip.hasVideo, false)
    assert.deepEqual(frames, c.frames)
    assert.deepEqual(clip.report, analyzeMotion(c.frames, c.options))
    assert.equal(records.grades[0]!.videoId, clip.id)
    assert.notEqual(clip.id, c.id)
  }
})

test('restore keeps only selected poses and source court coordinates, dropping other people and derived overlays', () => {
  const { data, c, track, court } = reviewedFixture()
  const privateField = 'unselected-pose-data'
  const backup = {
    ...c,
    scene: { rows: [privateField] },
    frames: c.frames.map((f) => ({ ...f, people: [privateField] })),
    track: { ...track, rows: [privateField], video: 'blob:' + privateField },
    court: {
      ...court,
      paths: [privateField],
      zones: { deep: 999 },
      corners: court.corners.map((p) => ({ ...p, player: privateField })),
      bounces: court.bounces.map((b) => ({ ...b, projected: privateField })),
    },
  }
  const restored = parse({ ...data, clips: [backup] })
  const { clip, frames } = restored.clips[0]!
  assert.deepEqual(clip.track, track)
  assert.deepEqual(clip.court, court)
  assert.deepEqual(frames, c.frames)
  assert(!JSON.stringify(restored).includes(privateField))
})

test('restore rejects contradictory track selections and legacy skipped-person counters', () => {
  const { data, c, track, court } = reviewedFixture()
  const read = (review: unknown, ambiguous = 0) =>
    parse({ ...data, clips: [{ ...c, track: review, court, ambiguous }] })
  assert.throws(() => read(track, 1), /多人選取/)
  for (const invalid of [
    null,
    [],
    {},
    { ...track, ids: track.ids.slice(1) },
    { ...track, ids: [0, 0, ...track.ids.slice(2)] },
    { ...track, ids: [0, 65, ...track.ids.slice(2)] },
    { ...track, multi: [0, 0] },
    { ...track, multi: [16] },
    { ...track, multi: [3, 1] },
    { ...track, uncertain: [0] },
    { ...track, uncertain: ['1'] },
  ])
    assert.throws(() => read(invalid), /多人選取/)
})

test('restore rejects malformed courts and bounces even alongside a valid track', () => {
  const { data, c, track, court } = reviewedFixture()
  const read = (value: unknown) => parse({ ...data, clips: [{ ...c, track, court: value }] })
  const [farLeft, farRight, nearRight, nearLeft] = court.corners
  const first = court.bounces[0]!
  for (const bad of [
    null,
    [],
    {},
    { ...court, corners: [farLeft, farRight, nearRight] },
    { ...court, corners: [farLeft, nearRight, farRight, nearLeft] },
    { ...court, bounces: [first, first] },
    { ...court, bounces: court.bounces.toReversed() },
    { ...court, bounces: [{ ...first, time: c.duration + 0.01 }] },
    { ...court, bounces: [{ ...first, y: 0 }] },
    { ...court, bounces: [{ ...first, result: 'forged' }] },
    { ...court, bounces: [{ ...first, note: '球'.repeat(65) }] },
  ])
    assert.throws(() => read(bad), /球場/)
})

test('backup groups clips by video without reusing an identifier across restored libraries', () => {
  const b = fixture()
  const clips = ['movie1', 'movie1', 'movie2'].map((sourceId, i) => ({
    ...b.clips[0],
    id: 'take-' + i,
    tags: [],
    sourceId,
  }))
  const file = { ...b, grades: [], clips }
  const a = parse(file).clips.map((x) => x.clip.sourceId)
  assert(a[0] && a[0] !== 'movie1')
  assert.equal(a[0], a[1])
  assert.notEqual(a[0], a[2])
  assert.notEqual(a[0], parse(file).clips[0].clip.sourceId)
  assert.throws(() => parse({ ...file, clips: [{ ...clips[0], sourceId: '../other' }] }), /識別碼/)
  assert.equal(parse(b).clips[0].clip.sourceId, undefined)
})

test('v1 restores unlabelled assessments, separates match formats, and retains linked videos', () => {
  const data = fixture()
  const old = data.grades[0]!
  const records = parse({
    ...data,
    grades: [
      old,
      { ...old, id: 'single', format: 'singles' },
      { ...old, id: 'pair', format: 'doubles' },
      { ...old, id: 'unknown', format: 'unspecified' },
    ],
  })
  assert.deepEqual(
    records.grades.map((a) => a.format),
    ['unspecified', 'singles', 'doubles', 'unspecified'],
  )
  for (const a of records.grades) {
    assert.equal(a.videoId, records.clips[0]!.clip.id)
    assert.deepEqual(grade(a), grade(old))
  }
  for (const format of [null, 2, ['singles'], 'mixed', 'all', 'constructor', '__proto__']) {
    assert.throws(() => parse({ ...data, grades: [{ ...old, format }] }), /評估賽制/)
  }
})

test('practice conditions are optional and validated before restore', () => {
  const data = fixture()
  const read = (conditions?: unknown) =>
    parse({ ...data, practice: [{ ...data.practice[0], conditions }] }).practice[0]!.conditions
  assert.equal(read(), undefined)
  for (const value of ['', '反手、斜線、室內', '球'.repeat(64)]) assert.equal(read(value), value)
  for (const value of [null, 2, ['室內'], '球'.repeat(65), 'x\u0000y']) {
    assert.throws(() => read(value), /練習條件/)
  }
})

test('the export shape restores into a separate player with fresh IDs and mapped links on each import', () => {
  const data = fixture()
  const a = parse(data),
    b = parse(data)
  const clip = a.clips[0]!.clip
  const allIds = (records: typeof a) => [
    records.player.id,
    records.clips[0]!.clip.id,
    ...records.clips[0]!.clip.tags.map((t) => t.id),
    records.grades[0]!.id,
    records.practice[0]!.id,
  ]
  const ids = [...allIds(a), ...allIds(b)]
  assert.equal(ids.length, 12)
  assert.equal(new Set(ids).size, ids.length)
  assert(ids.every((id) => /^[a-f\d-]{36}$/.test(id)))
  for (const v of [a, b]) {
    assert.equal(v.player.name, data.player.name)
    for (const entry of [v.clips[0]!.clip, v.grades[0]!, v.practice[0]!]) {
      assert.equal(entry.player, v.player.id)
      assert.equal(entry.notes, reference)
    }
    assert.equal(v.grades[0]!.videoId, v.clips[0]!.clip.id)
  }
  assert.equal(clip.hasVideo, false)
  assert.equal(clip.options.hand, 'right')
  assert.equal(a.player.hand, 'left')
  assert.deepEqual(clip.area, data.clips[0]!.area)
  assert.deepEqual(clip.hits, data.clips[0]!.hits)
  assert.deepEqual(
    clip.tags.map((t, i) => ({ ...t, id: data.clips[0]!.tags[i]!.id })),
    data.clips[0]!.tags,
  )
  assert.deepEqual(a.clips[0]!.frames, data.clips[0]!.frames)
  assert.deepEqual(grade(a.grades[0]!), grade(data.grades[0]!))
  assert.equal(a.practice[0]!.score, 0)
})

test('never trusts a serialized measurement, source file, unknown field or object prototype', () => {
  const data = fixture()
  const c = data.clips[0]!
  assert(c.report.metrics.length > 0)
  const real = structuredClone(c.report)
  c.report.metrics[0]!.value = 9999
  c.report.warnings = ['fake']
  Object.assign(c, { file: 'blob:other', url: 'https://example.org/other' })
  Object.assign(data.grades[0]!.ratings, { extra: 5 })
  const file = JSON.stringify(data).replace('"player":{', '"player":{"__proto__":{"invalid":true},')
  const restored = parseBackup(file)
  const { clip } = restored.clips[0]!
  assert.deepEqual(clip.report.metrics, real.metrics)
  assert.match(clip.report.warnings[0]!, /1 個.*多人/)
  assert(!clip.report.warnings.includes('fake'))
  assert(!('file' in clip || 'url' in clip || 'extra' in restored.grades[0]!.ratings))
  assert(!('invalid' in restored.player))
  assert.equal(Object.getPrototypeOf(restored.player), Object.prototype)
  assert(!Object.hasOwn(restored.player, '__proto__'))
})

test('empty library, incomplete skills and a zero test result survive without becoming estimates', () => {
  const data = fixture()
  data.clips = []
  data.practice = []
  const g = data.grades[0]!
  delete g.videoId
  delete g.notes
  g.ratings = { serve: 2 }
  g.tests = { serve: 0 }
  const restored = parse(data)
  assert.equal(restored.clips.length, 0)
  assert.deepEqual(restored.grades[0]!.tests, { serve: 0 })
  assert.equal(grade(restored.grades[0]!).level, null)
  assert.equal(restored.grades[0]!.videoId, undefined)
  assert.deepEqual(parse({ ...data, grades: [] }).grades, [])
})

test('null frames remain missing and invisible, off-canvas detections cannot create measurements', () => {
  const data = fixture()
  const c = data.clips[0]!
  for (const frame of c.frames) {
    if (frame.landmarks) for (const p of frame.landmarks) Object.assign(p, { x: -0.1, y: 1.1, visibility: 0 })
  }
  const { clip, frames } = parse(data).clips[0]!
  assert.equal(clip.report.status, 'insufficient')
  assert.deepEqual(clip.report.metrics, [])
  assert.equal(frames[0]!.landmarks, null)
  assert.deepEqual(frames[1]!.landmarks![0], { x: 0, y: 1, visibility: 0 })
})

test('drawing metadata is optional, typed, time-bound and independent of display size', () => {
  const f = fixture()
  const clip = f.clips[0]!
  assert.deepEqual(parse(f).clips[0]!.clip.ink, [])
  const ink = [
    {
      kind: 'arrow',
      color: 'lime',
      time: 22,
      points: [
        { x: 0.2, y: 0.4 },
        { x: 0.8, y: 0.7 },
      ],
    },
    { kind: 'text', color: 'blue', time: 1, points: [{ x: 0.3, y: 0.7 }], text: '確認站位' },
  ]
  const read = (marks: unknown) => parse({ ...f, clips: [{ ...clip, ink: marks }] }).clips[0]!.clip.ink
  assert.deepEqual(read(ink), ink)
  for (const edit of [{ time: 123 }, { points: [{ x: -1, y: 2 }] }, { kind: 'svg' }]) {
    assert.throws(() => read([{ ...ink[1], ...edit }]), /註記/)
  }
})

test('rejects broken references, duplicate IDs, mixed players and unexpected record types', () => {
  const f = fixture()
  const c = f.clips[0]!,
    g = f.grades[0]!,
    p = f.practice[0]!
  const cases = [
    { version: 2 },
    { exportedAt: '2026-02-31T00:00:00.000Z' },
    { player: [] },
    { player: { ...f.player, name: ' '.repeat(3) } },
    { player: { ...f.player, hand: 'constructor' } },
    { clips: [c, c] },
    { clips: { [c.id]: c } },
    { grades: [{ ...g, videoId: 'missing' }] },
    { grades: [{ ...g, player: 'other' }] },
    { grades: [{ ...g, id: p.id }] },
    { practice: [{ ...p, id: c.tags[0]!.id }] },
    { practice: [{ ...p, player: 'other' }] },
    { practice: [{ ...p, id: 'file:///path' }] },
    { clips: [{ ...c, player: 'other' }] },
  ]
  for (const correction of cases) assert.throws(() => parse({ ...f, ...correction }), /備份|影片/)
  for (const text of ['', '{', 'null', '[]', 'true', '0']) assert.throws(() => parseBackup(text), /備份|JSON/)
})

test('rejects impossible sampling timelines, hidden malformed points, bad crop and inconsistent counters', () => {
  const f = fixture()
  const c = f.clips[0]!
  const frames = c.frames
  const point = frames[1]!.landmarks![0]!
  const edits = [
    { start: -1 },
    { end: 99 },
    { rate: 9 },
    { duration: 0 },
    { hasVideo: 1 },
    { ambiguous: 2 },
    { frames: frames.slice(1) },
    { frames: frames.toReversed() },
    { frames: frames.map((row, i) => (i === 1 ? { ...row, time: row.time + 0.02 } : row)) },
    { frames: frames.map((row, i) => (i === 1 ? { ...row, landmarks: [point] } : row)) },
    { area: { ...c.area, x: 0.91 } },
    { options: { ...c.options, stroke: '__proto__' } },
    { options: { ...c.options, width: 1e10 } },
    { options: { ...c.options, height: '720' } },
    { options: { ...c.options, view: 'north' } },
  ]
  for (const edit of edits) assert.throws(() => parse({ ...f, clips: [{ ...c, ...edit }] }), /備份/)
  const copy = { ...point }
  for (const bad of [{ x: null }, { visibility: -1 }, { x: 2, visibility: 1 }, { presence: 1.2 }]) {
    Object.assign(point, copy, bad)
    assert.throws(() => parse(f), /備份/)
  }
})

test('full-clip tags and hits must respect time, order, kind and outcome constraints', () => {
  const f = fixture()
  const c = f.clips[0]!,
    t = c.tags[0]!
  for (const bad of [
    { time: 48 },
    { time: -1 },
    { time: 42.74 },
    { time: 45 },
    { zone: 'deepLeft' },
    { wing: 'other' },
    { actor: 'other' },
    { result: 'toString' },
    { rally: 0 },
    { rally: 1.5 },
  ]) {
    assert.throws(() => parse({ ...f, clips: [{ ...c, tags: [{ ...t, ...bad }, c.tags[1]] }] }), /備份/)
  }
  for (const hits of [[0, 0.01], [1, 0], [-0.1], [90], ['2']]) {
    assert.throws(() => parse({ ...f, clips: [{ ...c, hits }] }), /備份/)
  }
})

test('ratings, test denominators, practice counts and string limits are enforced', () => {
  const f = fixture()
  const g = f.grades[0]!,
    p = f.practice[0]!
  for (const patch of [
    { ratings: { serve: 3.2 } },
    { ratings: { strategy: '4' } },
    { observer: 'robot' },
    { games: 0.5 },
    { games: -1 },
    { tests: { returnBackhand: 11 } },
    { notes: 'a'.repeat(3001) },
  ])
    assert.throws(() => parse({ ...f, grades: [{ ...g, ...patch }] }), /備份/)
  for (const patch of [{ score: -1 }, { score: 3.1 }, { notes: 'b'.repeat(1501) }, { title: 'x\u0000y' }]) {
    assert.throws(() => parse({ ...f, practice: [{ ...p, ...patch }] }), /備份/)
  }
  assert.throws(() => parse({ ...f, player: { ...f.player, name: '球'.repeat(25) } }), /球員名稱/)
  assert.throws(() => parse({ ...f, clips: Array(513).fill(null) }), /影片分析清單/)
})

test('rejects oversize ASCII and UTF-8 content before JSON decoding', () => {
  assert.throws(() => parseBackup('x'.repeat(MAX_BACKUP_BYTES + 1)), /32 MiB/)
  assert.throws(() => parseBackup('球'.repeat(Math.floor(MAX_BACKUP_BYTES / 3) + 1)), /32 MiB/)
})
