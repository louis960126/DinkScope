import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportMatch, matchIndex, packMatch, unpackMatch, type MatchRecord } from '../src/matchArchive'
import { scoreMatch } from '../src/matchScore'
import { parseBackup } from '../src/restore'
import { guideHints, newGuide, readGuide, type ServeGuide, type ServeMark } from '../src/serveGuide'

// N and F specify camera ends, not team identities. Relation belongs to
// the later service motion and refers to the preceding server at that end.
function motions(ends: string, relations: number[] = []): ServeMark[] {
  return Array.from(ends, (end, i) => ({
    time: 10 + 5 * i,
    end: end === 'N' ? 'near' : 'far',
    relation: relations[i] ?? 0,
  }))
}

test('開局近端可為 B，單打續發和換發只產生建議，未確認不計分', () => {
  const guide = newGuide(motions('NNFFN'), 'singles')
  guide.settings.firstNear = 'B'
  const { rows, board } = guideHints(guide)
  assert.deepEqual(
    rows.map((r) => r.server),
    ['B', 'B', 'A', 'A', 'B'],
  )
  assert.deepEqual(
    board.rallies.map((r) => r.candidate),
    ['B', 'A', 'A', 'B', null],
  )
  assert.equal(board.rules.firstServe, 'B')
  assert.equal(board.rules.scoring, 'sideout')
  assert.ok(board.rallies.every((r) => r.winner === null))
  const raw = scoreMatch(board.rallies, board.rules)
  assert.equal(raw.blockedAt, 0)
  assert.deepEqual(raw.state.points, { A: 0, B: 0 })
  // A later confirmation cannot resolve an earlier gap.
  board.rallies[0].winner = 'B'
  board.rallies[2].winner = 'A'
  const partial = scoreMatch(board.rallies, board.rules)
  assert.equal(partial.blockedAt, 1)
  assert.equal(partial.rows[2].status, 'blocked')
  assert.deepEqual(partial.state.points, { A: 0, B: 1 })
  assert.equal(rows.at(-1)?.check, true)
})

test('雙打從遠端開球，開局二發、搭檔接手和換隊後的發球順序一致', () => {
  const guide = newGuide(motions('FFNNNNF', [0, 0.8, 0, 0.71, -0.66, 0.52, 0]), 'doubles')
  const { rows, board } = guideHints(guide)
  assert.equal(board.rules.firstServe, 'B')
  assert.deepEqual(
    rows.map((r) => r.candidate),
    ['B', 'A', 'A', 'B', 'A', 'B', null],
  )
  assert.match(rows[3].reason, /搭檔/)
  const accepted = board.rallies.map((r) => ({ time: r.time, winner: r.candidate ?? null }))
  const scored = scoreMatch(accepted, board.rules)
  assert.deepEqual(
    scored.rows.map((r) => r.before.serving),
    rows.map((r) => r.server),
  )
  assert.deepEqual(
    scored.rows.map((r) => r.before.server),
    [2, 2, 1, 1, 2, 2, 1],
  )
  assert.deepEqual(scored.state.points, { A: 2, B: 1 })
  assert.equal(scored.blockedAt, 6)
})

test('同隊連發但換人時刻不明或多次換人，保留待確認', () => {
  for (const relation of [
    [0, 0, 0, 0],
    [0, 0, 0.9, 0.8],
    [0, 0, -0.72, -0.82],
  ]) {
    const { rows } = guideHints(newGuide(motions('NFFFN', relation), 'doubles'))
    assert.deepEqual(
      rows.slice(1, 3).map((r) => r.candidate),
      [null, null],
    )
    assert.ok(rows.slice(1, 3).every((r) => r.check))
    assert.equal(rows[3].candidate, 'A')
  }
  const short = guideHints(newGuide(motions('NFFN'), 'doubles'))
  assert.equal(short.rows[1].candidate, 'A')
  assert.equal(short.rows[1].check, true)
  const missing = guideHints(newGuide(motions('NFN'), 'doubles'))
  assert.equal(missing.rows[1].check, true)
})

test('跳過疑似重播與手動排除的發球，保留來源索引和重新納入的選擇', () => {
  const marks = motions('NFNFN')
  marks[1].repeat = true
  marks[2].uncertain = true
  const guide = newGuide(marks, 'singles')
  assert.equal(guide.marks[1].skip, true)
  assert.equal(marks[1].skip, undefined)
  guide.marks[3].skip = true
  const before = structuredClone(guide)
  const { rows, board } = guideHints(guide)
  assert.deepEqual(
    rows.map((r) => r.index),
    [0, 2, 4],
  )
  assert.deepEqual(
    board.rallies.map((r) => r.time),
    [10, 20, 30],
  )
  assert.ok(rows.every((r) => r.check))
  assert.deepEqual(guide, before)
  guide.marks[1].skip = false
  assert.deepEqual(
    guideHints(guide).rows.map((r) => r.index),
    [0, 1, 2, 4],
  )
  for (const m of guide.marks) m.skip = true
  assert.deepEqual(guideHints(guide).board.rallies, [])
  assert.deepEqual(guideHints(newGuide([], 'singles')).rows, [])
})

test('達標且分差足夠才從長空檔推測下一局，手動沿用可撤銷推測', () => {
  // Six points on each service run, followed by a side-out. One additional
  // point makes the provisional tally 7–6, sufficient only with winBy = 1.
  const guide = newGuide(motions('NNNNNNNFFFFFFFNN'), 'singles')
  guide.settings.target = 7
  const next = guide.marks.at(-1)!
  next.time += 45
  assert.equal(guideHints(guide).rows.at(-1)?.game, 1)
  guide.settings.winBy = 1
  const { rows, board } = guideHints(guide)
  assert.equal(rows.at(-2)?.candidate, 'A')
  assert.equal(rows.at(-2)?.check, true)
  assert.equal(rows.at(-1)?.turn, 'game')
  assert.equal(rows.at(-1)?.game, 2)
  assert.equal(rows.at(-1)?.server, 'B')
  assert.equal(board.rallies.at(-1)?.near, 'B')
  assert.equal(board.rallies.at(-1)?.winner, null)
  next.turn = 'same'
  assert.equal(guideHints(guide).rows.at(-1)?.game, 1)
  assert.equal(guideHints(guide).board.rallies.at(-1)?.near, undefined)
  delete next.turn
  next.time -= 45
  assert.equal(guideHints(guide).rows.at(-1)?.game, 1)
  next.turn = 'game'
  assert.equal(guideHints(guide).rows.at(-1)?.game, 2)
})

test('局末推測扣除雙打換發球員的回合，局末建議仍須確認', () => {
  const guide = newGuide(motions('NFFFFFFF', [0, 0, 0.5, -0.2, 0.8, 0.8, 0.8, 0.8]), 'doubles')
  guide.settings.target = 7
  assert.equal(guideHints(guide).rows[2].candidate, 'A')
  assert.equal(guideHints(guide).rows.at(-1)?.candidate, null)
  guide.marks[3].player = 'same'
  assert.equal(guideHints(guide).rows.at(-1)?.candidate, 'B')
  guide.marks[3].player = 'partner'
  guide.marks.push({ time: 50, end: 'far', relation: 0.65 })
  const { rows, board } = guideHints(guide)
  assert.equal(rows.at(-1)?.candidate, 'B')
  assert.equal(rows.at(-1)?.check, true)
  assert.equal(board.rallies.at(-1)?.winner, null)
})

test('人工指定同一人或搭檔，取代畫面關聯的判斷，不改其他列或舊標記', () => {
  const guide = newGuide(motions('NFFFN', [0, 0, -0.8, 0.8, 0]), 'doubles')
  const first = guideHints(guide)
  assert.deepEqual(
    first.rows.map((r) => r.candidate),
    ['B', 'A', 'B', 'A', null],
  )
  guide.marks[2].player = 'same'
  guide.marks[3].player = 'partner'
  const changed = guideHints(guide)
  assert.deepEqual(
    changed.rows.map((r) => r.candidate),
    ['B', 'B', 'A', 'A', null],
  )
  assert.deepEqual(
    guide.marks.map((m) => m.relation),
    [0, 0, -0.8, 0.8, 0],
  )
  assert.ok(changed.board.rallies.every((r) => r.winner === null))
})

test('人工標記與雙打輪次衝突時不強行判給任何隊伍', () => {
  const opening = newGuide(motions('NNF'), 'doubles')
  opening.marks[1].player = 'partner'
  const two = newGuide(motions('NFFN'), 'doubles')
  two.marks[2].player = 'same'
  for (const row of [guideHints(opening).rows[0], guideHints(two).rows[1]]) {
    assert.equal(row.candidate, null)
    assert.equal(row.check, true)
    assert.match(row.reason, /不連續/)
  }
})

test('單局半局長空檔換邊仍由原隊續發，手動換邊不另開新局', () => {
  const guide = newGuide(motions('NNNNFF'), 'singles')
  guide.settings.target = 7
  guide.marks[4].time += 50
  guide.marks[5].time += 50
  assert.equal(guideHints(guide).rows[4].turn, undefined)
  guide.settings.bestOf = 1
  const { rows, board } = guideHints(guide)
  assert.equal(rows[4].turn, 'swap')
  assert.equal(rows[3].check, true)
  assert.ok(rows.every((r) => r.server === 'A' && r.game === 1))
  assert.deepEqual(
    board.rallies.filter((r) => r.near).map((r) => r.near),
    ['B'],
  )
  guide.marks[4].turn = 'same'
  assert.equal(guideHints(guide).rows[4].server, 'B')
  guide.marks[4].turn = 'swap'
  guide.marks[4].time = 30
  assert.equal(guideHints(guide).rows[4].server, 'A')
})

const interval = { start: 10, end: 40, format: 'doubles' as const }
function archive(): MatchRecord {
  return {
    index: {
      ...interval,
      player: 'p',
      id: 'm',
      date: '2026-12-01T00:00:00.000Z',
      name: '測試雙打',
      source: 'src',
      labels: ['', '', '', ''],
      edits: 0,
    },
    result: {
      ...interval,
      width: 640,
      height: 360,
      frames: 180,
      skipped: 0,
      sourceDuration: 45,
      mode: '測試',
      autoCourt: false,
      autoFormat: false,
      speed: false,
      lineups: [],
      events: [],
      speeds: [],
      points: [],
    },
  }
}
function savedGuide(): ServeGuide {
  return {
    settings: { format: interval.format, target: 15, firstNear: 'B', bestOf: 5, winBy: 1 },
    marks: [
      { time: 10, end: 'far', relation: 0 },
      { time: 15.125, end: 'near', relation: -1, repeat: true, skip: true },
      { time: 20, end: 'near', relation: 0.25, turn: 'swap', uncertain: true, player: 'same' },
      { time: 34.5, end: 'near', relation: 1, turn: 'same', repeat: true, player: 'partner' },
      { time: 40, end: 'far', relation: 0, turn: 'game' },
    ],
  }
}

test('新版發球紀錄、獨立計分表與舊版無選填資料的備份皆可往返', () => {
  const guide = savedGuide()
  const { board: scoreboard } = guideHints(guide)
  scoreboard.rallies[0].winner = 'replay'
  for (const extra of [{}, { scoreboard }, { guide }, { guide, scoreboard }]) {
    const r = archive()
    Object.assign(r.index, extra)
    const packed = packMatch(r)
    assert.deepEqual(unpackMatch(r.index, packed), r)
    const data = {
      version: 1,
      exportedAt: r.index.date,
      player: { id: 'p', name: '測試', hand: 'left' },
      clips: [],
      grades: [],
      practice: [],
      matches: [exportMatch(r.index, packed)],
    }
    const restored = parseBackup(JSON.stringify(data)).matches![0]
    assert.deepEqual(restored, {
      ...r,
      index: { ...r.index, player: restored.index.player, id: restored.index.id },
    })
    if (restored.index.guide) {
      const hints = guideHints(restored.index.guide)
      assert.deepEqual(
        hints.rows.map((row) => row.index),
        [0, 2, 3, 4],
      )
      assert.ok(hints.board.rallies.every((r) => r.winner === null))
    }
  }
})

test('還原時僅保留原始設定和發球資訊，不信任快取判斷或多餘欄位', () => {
  const guide = savedGuide()
  const unsafe = {
    ...guide,
    winner: 'A',
    settings: { ...guide.settings, final: [11, 0] },
    marks: guide.marks.map((m) => ({ ...m, server: 'B', candidate: 'B', image: 'extra' })),
  }
  assert.deepEqual(readGuide(unsafe, interval), guide)
  assert.deepEqual(matchIndex({ ...archive().index, guide: unsafe }).guide, guide)
})

test('限制還原時的發球密度，合法上限可讀，多一筆即拒絕', () => {
  const guide = savedGuide()
  guide.marks = motions('N'.repeat(61)).map((mark, i) => ({ ...mark, time: 10 + i / 2 }))
  assert.deepEqual(readGuide(guide, interval), guide)
  guide.marks.splice(1, 0, { time: 10.25, end: 'far', relation: 0 })
  assert.throws(() => readGuide(guide, interval), /發球候選/)
})

test('其他比賽欄位都合法時，損壞的發球紀錄仍會阻止整份備份還原', () => {
  const r = archive()
  r.index.guide = savedGuide()
  const exported = exportMatch(r.index, packMatch(r))
  exported.guide!.marks[1].time = exported.guide!.marks[0].time
  const json = JSON.stringify({
    version: 1,
    exportedAt: r.index.date,
    player: { id: 'p', name: '測試', hand: 'left' },
    clips: [],
    grades: [],
    practice: [],
    matches: [exported],
  })
  assert.throws(() => parseBackup(json), /發球候選/)
})

test('拒絕時間越界、重複或倒序、無效場端、非有限關聯值、錯誤註記及不相容賽制', () => {
  const guide = savedGuide()
  const mark = guide.marks[0]
  const invalid: unknown[] = [null, [], undefined, 0, {}, { ...guide, settings: null }]
  for (const patch of [
    { format: 'singles' },
    { firstNear: 'near' },
    { target: 9 },
    { target: '11' },
    { winBy: 0 },
    { bestOf: 4 },
  ])
    invalid.push({ ...guide, settings: { ...guide.settings, ...patch } })
  for (const marks of [
    null,
    {},
    [null],
    [mark, mark],
    [guide.marks[1], mark],
    Array(62),
    ...[
      { time: 9.99 },
      { time: 40.01 },
      { time: Infinity },
      { time: '10' },
      { end: 'A' },
      { relation: -1.1 },
      { relation: 1.1 },
      { relation: NaN },
      { relation: undefined },
      { turn: 'change' },
      { player: 'opponent' },
      { repeat: 1 },
      { skip: 'yes' },
      { uncertain: null },
    ].map((patch) => [{ ...mark, ...patch }]),
  ])
    invalid.push({ ...guide, marks })
  for (const raw of invalid) {
    assert.throws(() => readGuide(raw, interval), /發球候選/)
    if (raw !== undefined) assert.throws(() => matchIndex({ ...archive().index, guide: raw }), /發球候選/)
  }
})
