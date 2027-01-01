import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportMatch, packMatch, unpackMatch, type MatchRecord } from '../src/matchArchive'
import { parseBackup } from '../src/restore'
import { analyzeMatch } from '../src/matchSkill'

function fixture(): MatchRecord {
  const feet = { x: 0.3210987356743872, y: 0.7892345678901234 }
  const p = { id: 1, feet, score: 0.8876567890987654, box: { x: 0.2, y: 0.45, w: 0.2, h: 0.36 } }
  const paddle = { x: 0.4, y: 0.64, score: 0.8 }
  const index = {
    player: 'p',
    id: 'match-1',
    date: '2026-12-01T00:00:00.000Z',
    name: '週末混雙',
    start: 12.1,
    end: 25,
    format: 'doubles' as const,
    source: 'original-2',
    labels: ['', '', '甲', '乙'],
    edits: 3,
  }
  return {
    index,
    result: {
      start: index.start,
      end: index.end,
      format: index.format,
      width: 1920,
      height: 1080,
      frames: 320,
      skipped: 9,
      suppressedHits: [20.08],
      sourceDuration: 125.76343,
      mode: '原片時間表',
      autoCourt: true,
      autoFormat: false,
      speed: true,
      corners: [
        { x: 0.3, y: 0.25 },
        { x: 0.7, y: 0.25 },
        { x: 0.9, y: 0.87 },
        { x: 0.1, y: 0.87 },
      ],
      lineups: [
        { time: 12.1, players: [] },
        {
          time: 12.3,
          players: [
            { ...p, id: 2, wrists: [] },
            { ...p, paddle, wrists: [feet, { x: 0.33, y: 0.41 }], court: { x: 3, y: 34 } },
            { ...p, id: 4, wrists: [feet] },
            { ...p, id: 3 },
          ],
        },
      ],
      points: Array.from({ length: 93 }, (_, i) => ({
        x: 0.35 + Math.sin(i) * 0.05,
        y: 0.4 + (0.4 * i) / 93,
        time: 12.3 + i / 29.97,
        score: 0.921,
        segment: i < 64 ? 1 : 2,
      })),
      events: [
        { kind: 'hit', x: paddle.x, y: paddle.y, time: 12.3, id: 1, score: 1, manual: true },
        {
          kind: 'bounce',
          x: 0.46,
          y: 0.27,
          time: 12.8,
          score: 0.85,
          manual: false,
          court: { x: 13.367, y: -0.2 },
        },
        { kind: 'hit', x: 0.62, y: 0.33, time: 13.25, score: 0.61 },
      ],
      speeds: [
        {
          start: 12.3,
          end: 12.8,
          kmh: 39.65,
          method: '球場校正與飛行模型估計段均速',
          score: 0.74,
          pixelsPerSecond: 812.35,
        },
        { start: 12.8, end: 13.23, score: 0.659, pixelsPerSecond: 954.812 },
      ],
    },
  }
}
function backup() {
  const r = fixture()
  return {
    version: 1,
    exportedAt: r.index.date,
    player: { id: r.index.player, name: '球員', hand: 'left' },
    clips: [],
    grades: [],
    practice: [],
    matches: [exportMatch(r.index, packMatch(r))],
  }
}
test('version 1 restores all tuple values, manual flags and labels, with new keys, but no media or cached rating', () => {
  const r = fixture()
  const before = structuredClone(r)
  const data = packMatch(r)
  assert.deepEqual(unpackMatch(r.index, data), r)
  assert.deepEqual(r, before)
  const b = backup()
  Object.assign(b.matches[0], { media: 'ignore', level: 5 })
  Object.assign(b.matches[0].data, { video: 'ignore', report: 'ignore' })
  const input = JSON.stringify(b)
  const restored = parseBackup(input)
  const a = restored.matches![0]
  assert.notEqual(a.index.player, r.index.player)
  assert.equal(a.index.player, restored.player.id)
  assert.notEqual(a.index.id, r.index.id)
  assert.deepEqual(a, { index: { ...r.index, player: a.index.player, id: a.index.id }, result: r.result })
  assert.deepEqual(analyzeMatch(a.result), analyzeMatch(r.result))
  assert.notEqual(parseBackup(input).matches![0].index.id, a.index.id)
  assert.deepEqual(parseBackup(JSON.stringify({ ...b, matches: undefined })).matches, [])
})
test('32-bit counts and Base64 chunk boundaries survive long streams with empty labels, absent IDs and untouched precision', () => {
  const r = fixture()
  r.index.labels = ['', '', '', '']
  r.result.frames = 70_000
  r.index.end = r.result.end = r.result.sourceDuration = 3_000
  const first = r.result.points[0]
  r.result.points = Array.from({ length: 68_000 }, (_, i) => ({
    ...first,
    x: (i + 0.12) / 68000,
    time: 12.3 + i / 29.97,
    segment: 1 + Math.floor(i / 10),
  }))
  const record = exportMatch(r.index, packMatch(r))
  const restored = parseBackup(JSON.stringify({ ...backup(), matches: [record] })).matches![0]
  assert.deepEqual(restored.result, r.result)
})
test('foreign, repeated or malformed indices and inconsistent metadata fail before import', () => {
  const reject = (edit: (raw: ReturnType<typeof backup>) => void) => {
    const b = backup()
    edit(b)
    assert.throws(() => parseBackup(JSON.stringify(b)))
  }
  reject((b) => b.matches.push(b.matches[0]))
  reject((b) => (b.matches[0].player = 'foreign'))
  reject((b) => b.matches[0].labels.pop())
  reject((b) => (b.matches[0].labels[0] = '人'.repeat(25)))
  reject((b) => (b.matches[0].name = '球'.repeat(81)))
  reject((b) => (b.matches[0].source = '../video'))
  reject((b) => b.matches[0].end++)
  reject((b) => (b.matches[0].data.frames = 99999))
  reject((b) => (b.matches[0].data.skipped = -1))
  reject((b) => b.matches[0].data.corners?.reverse())
  reject((b) => (b.matches[0].data.width = 0))
  reject((b) => (b.matches[0].data.methods = []))
  reject((b) => (b.matches[0].data.speed = false))
  reject((b) => (b.matches[0].data.version = 2))
})
test('tuple corruption or a damaged payload is rejected, including truncated, padded and shifted data', () => {
  const b = backup()
  const original = b.matches[0].data.bytes
  for (const damaged of [
    original.slice(4),
    original.slice(0, -4),
    original + 'AA==',
    '!!!!' + original.slice(4),
    'BBBB' + original.slice(4),
    '',
    null,
    42,
  ]) {
    Object.assign(b.matches[0].data, { bytes: damaged })
    assert.throws(() => parseBackup(JSON.stringify(b)), /整場比賽/)
  }
  const r = fixture()
  const data = packMatch(r)
  new Uint8Array(data.bytes)[3] ^= 128
  assert.throws(() => unpackMatch(r.index, data), /完整性/)
})
test('bad geometry, identity, timestamps and speed estimates cannot enter storage', () => {
  const reject = (edit: (raw: MatchRecord['result']) => void) => {
    const r = fixture()
    edit(r.result)
    assert.throws(() => packMatch(r))
  }
  reject((d) => (d.points[0].time = d.start - 1))
  reject((d) => (d.points[1].time = d.points[0].time))
  reject((d) => (d.points[4].segment = 0))
  reject((d) => (d.points[0].x = Infinity))
  reject((d) => d.lineups.reverse())
  reject((d) => (d.lineups[1].players[0].id = 3))
  reject((d) => (d.lineups[1].players[1].paddle!.score = 2))
  reject((d) => d.lineups[1].players[1].wrists!.push({ x: 0, y: 0 }))
  reject((d) => (d.lineups[1].players[2].feet.x = -0.01))
  reject((d) => (d.lineups[1].players[3].box.w = 1))
  reject((d) => (d.events[1].court!.y = 100))
  reject((d) => (d.suppressedHits = [d.end + 1]))
  reject((d) => (d.events[0].score = NaN))
  reject((d) => (d.events[1].id = 2))
  reject((d) => (d.events[2].id = 5))
  reject((d) => (d.speeds[0].kmh = 0))
  reject((d) => (d.speeds[0].kmh = 200))
  reject((d) => (d.speeds[1].pixelsPerSecond = -1))
  reject((d) => (d.speeds[1].start = 12.7))
  reject((d) => (d.speeds[0].end = d.end + 1))
  reject((d) => delete d.speeds[0].method)
  const r = fixture()
  r.index.format = r.result.format = 'singles'
  r.result.lineups[1].players = r.result.lineups[1].players.slice(0, 2)
  assert.throws(() => packMatch(r), /單打/)
})

test('restart boundaries persist, exclude cross-break speeds and cannot conceal retiming', () => {
  const m = fixture()
  m.result.resumedAt = [15, 20]
  assert.deepEqual(unpackMatch(m.index, packMatch(m)).result.resumedAt, [15, 20])
  m.result.resumedAt = [15, 14]
  assert.throws(() => packMatch(m), /續算時間/)
  m.result.resumedAt = [12.65]
  assert.throws(() => packMatch(m), /跨續算/)
  delete m.result.resumedAt
  m.result.retimed = true
  assert.throws(() => packMatch(m), /變速/)
  m.result.speed = false
  m.result.speeds = []
  assert.equal(unpackMatch(m.index, packMatch(m)).result.retimed, true)
})
test('camera samples and audio status survive packing without media', () => {
  const r = fixture()
  r.result.speed = false
  r.result.speeds = []
  r.result.audioStatus = 'read'
  r.result.impactCount = 12
  r.result.camera = [13, 14, 15].map((time) => ({ time, corners: r.result.corners! }))
  assert.deepEqual(unpackMatch(r.index, packMatch(r)), r)
  r.result.camera[1].time = 12
  assert.throws(() => packMatch(r), /鏡位/)
})
