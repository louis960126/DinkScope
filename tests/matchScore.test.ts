import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  parseScoreboard,
  scoreText,
  maxScoreRows,
  scoreFromEnds,
  scoreMatch,
  type ScoreRules,
  type ScoreRally,
  type ScoreTeam,
  type ScoreOutcome,
} from '../src/matchScore'

const doubles: ScoreRules = { format: 'doubles', firstServe: 'A' }
const singles: ScoreRules = { format: 'singles', firstServe: 'A' }
const rallies = (...outcomes: ScoreOutcome[]): ScoreRally[] =>
  outcomes.map((winner, i) => ({ time: 2.5 * i, winner }))
const repeat = (team: ScoreTeam, n: number): ScoreTeam[] => Array.from({ length: n }, () => team)

test('saved scoreboard round-trips only inputs, preserving null outcomes, near markers and candidate provenance', () => {
  const ref = { format: 'doubles' as const, start: 10, end: 90 }
  const rules: ScoreRules = {
    ...doubles,
    firstNear: 'B',
    target: 15,
    cap: 17,
    winBy: 2,
    bestOf: 3,
    changeAt: null,
    switchEnds: true,
    scoring: 'sideout',
  }
  const board = {
    rules,
    rallies: [
      { time: 10, winner: 'A' },
      { time: 22, winner: null, candidate: 'B' },
      { time: 90, winner: 'B', candidate: null, near: 'B' },
    ],
  }
  const restored = parseScoreboard(
    {
      ...board,
      score: 'fake',
      rules: { ...rules, cached: 91 },
      rallies: board.rallies.map((r) => ({ ...r, points: { A: 3, B: 5 }, comment: 'hidden' })),
    },
    ref,
  )
  assert.deepEqual(restored, board)
  const out = scoreMatch(restored.rallies, restored.rules)
  assert.equal(out.blockedAt, 1)
  assert.deepEqual(out.state.points, { A: 1, B: 0 })
  const text = scoreText(restored)
  assert.match(text, /第 2 筆待確認/)
  assert.match(text, /封頂 17 分/)
  assert.match(text, /候選 B 勝/)
  assert.match(text, /指定近端 B/)
  assert.doesNotMatch(text, /hidden|fake|獲勝/)
})

test('reject malformed backups including duplicate, missing, out-of-window, foreign and unordered rallies', () => {
  const ref = { format: 'doubles' as const, start: 10, end: 90 }
  const valid = { time: 11, winner: 'B' }
  for (const row of [
    null,
    undefined,
    {},
    { ...valid, time: 9.99 },
    { ...valid, time: 90.01 },
    { ...valid, time: NaN },
    { ...valid, time: '10' },
    { ...valid, winner: undefined },
    { ...valid, winner: 'near' },
    { ...valid, candidate: 'replay' },
    { ...valid, near: null },
  ])
    assert.throws(() => parseScoreboard({ rules: doubles, rallies: [row] }, ref), /計分紀錄/)
  for (const list of [false, [valid, valid], [valid, { ...valid, time: 10 }], Array(maxScoreRows + 1)])
    assert.throws(() => parseScoreboard({ rules: doubles, rallies: list }, ref), /計分紀錄/)
  for (const rules of [
    null,
    [],
    singles,
    { ...doubles, firstServe: 'C' },
    { ...doubles, bestOf: true },
    { ...doubles, target: null },
    { ...doubles, cap: '14' },
    { ...doubles, changeAt: 0 },
    { ...doubles, winBy: 9 },
  ])
    assert.throws(() => parseScoreboard({ rules, rallies: [] }, ref), /計分紀錄/)
})

test('per-game score text retains the closing points even after the next opening rotation', () => {
  const out = scoreText({ rules: { ...doubles, bestOf: 3 }, rallies: rallies(...repeat('A', 23), 'replay') })
  assert.match(out, /第 1 局　A 11 比 0 B/)
  assert.match(out, /第 2 局　A 11 比 0 B/)
  assert.match(out, /A 隊獲勝/)
  assert.match(out, /完賽後的紀錄，未計入/)
})

test('doubles open 0-0-2, lose a serve without conceding points, then rotate partners', () => {
  const { initial, rows } = scoreMatch(rallies('B', 'B', 'B', 'A', 'A', 'A', 'B', 'B', 'B'), doubles)
  assert.equal(initial.call, '0-0-2')
  assert.deepEqual(
    rows.map((r) => [r.after.serving, r.after.call, r.after.side, r.point, r.sideOut]),
    [
      ['B', '0-0-1', 'right', null, true],
      ['B', '1-0-1', 'left', 'B', false],
      ['B', '2-0-1', 'right', 'B', false],
      ['B', '2-0-2', 'left', null, false],
      ['A', '0-2-1', 'right', null, true],
      ['A', '1-2-1', 'left', 'A', false],
      ['A', '1-2-2', 'right', null, false],
      ['B', '2-1-1', 'right', null, true],
      ['B', '3-1-1', 'left', 'B', false],
    ],
  )
})

test('singles switch possession after one loss and regain service at their own parity', () => {
  const { initial, rows } = scoreMatch(rallies('B', 'A', 'A', 'B', 'A', 'B', 'B'), {
    ...singles,
    firstServe: 'B',
  })
  assert.equal(initial.call, '0-0')
  assert.deepEqual(
    rows.map((r) => [r.after.serving, r.after.side, r.after.call]),
    [
      ['B', 'left', '1-0'],
      ['A', 'right', '0-1'],
      ['A', 'left', '1-1'],
      ['B', 'left', '1-1'],
      ['A', 'left', '1-1'],
      ['B', 'left', '1-1'],
      ['B', 'right', '2-1'],
    ],
  )
  assert.ok(rows.every((r) => r.after.server === 1))
})

test('replay preserves the server, service area, points and game count', () => {
  const { rows } = scoreMatch(rallies('A', 'replay', 'B', 'replay', 'A', 'replay'), doubles)
  for (const i of [1, 3, 5]) {
    assert.equal(rows[i].status, 'replay')
    assert.deepEqual(rows[i].after, rows[i - 1].after)
    assert.equal(rows[i].point, null)
    assert.equal(rows[i].sideOut, false)
    assert.equal(rows[i].changedEnds, false)
  }
})

test('unknown freezes even a no-point doubles service change, corrections recompute all following rallies', () => {
  const events = rallies('A', null, 'B', 'A', 'B', 'A')
  const before = structuredClone(events)
  const old = scoreMatch(events, doubles)
  assert.deepEqual(events, before)
  assert.equal(old.blockedAt, 1)
  assert.deepEqual(
    old.rows.map((r) => r.status),
    ['applied', 'unknown', 'blocked', 'blocked', 'blocked', 'blocked'],
  )
  assert.equal(old.state.call, '1-0-2')
  assert.ok(old.rows.slice(1).every((r) => r.point === null && !r.sideOut && r.before === r.after))
  events[1].winner = 'B'
  const fixed = scoreMatch(events, doubles)
  assert.equal(fixed.blockedAt, null)
  assert.deepEqual(fixed.state.points, { A: 1, B: 2 })
  assert.equal(fixed.state.serving, 'A')
  assert.equal(fixed.state.server, 1)
  events[1].winner = 'A'
  assert.deepEqual(scoreMatch(events, doubles).state.points, { A: 2, B: 1 })
  assert.deepEqual(old.state.points, { A: 1, B: 0 })
})

test('side-out singles require a two-point margin beyond target and do not count post-match footage', () => {
  const events = rallies(...repeat('A', 10), ...repeat('B', 12), ...repeat('A', 4), null, 'B')
  const { rows, games, state, blockedAt, winner } = scoreMatch(events, singles)
  assert.deepEqual(rows[21].points, { A: 10, B: 11 })
  assert.equal(rows[21].gameWinner, null)
  assert.deepEqual(rows[24].points, { A: 12, B: 11 })
  assert.equal(rows[24].gameWinner, null)
  assert.deepEqual(games, [{ game: 1, winner: 'A', points: { A: 13, B: 11 }, time: events[25].time }])
  assert.deepEqual(state.wins, { A: 1, B: 0 })
  assert.deepEqual(
    rows.slice(26).map((r) => r.status),
    ['finished', 'finished'],
  )
  assert.equal(state.call, '')
  assert.equal(blockedAt, null)
  assert.equal(winner, 'A')
})

test('best of three restarts doubles with alternating first service, swaps ends and reports the winning points before reset', () => {
  const { rows, state, games } = scoreMatch(
    rallies(...repeat('A', 11), ...repeat('B', 11), ...repeat('A', 11)),
    { ...doubles, bestOf: 3 },
  )
  assert.deepEqual(rows.map((r, i) => (r.changedEnds ? i + 1 : 0)).filter(Boolean), [11, 22, 28])
  assert.deepEqual(rows[10].points, { A: 11, B: 0 })
  assert.deepEqual(rows[10].after.points, { A: 0, B: 0 })
  assert.deepEqual(rows[10].after.wins, { A: 1, B: 0 })
  assert.deepEqual(
    [0, 11, 22].map((i) => [rows[i].before.serving, rows[i].before.near, rows[i].before.call]),
    [
      ['A', 'A', '0-0-2'],
      ['B', 'B', '0-0-2'],
      ['A', 'A', '0-0-2'],
    ],
  )
  assert.deepEqual(
    games.map((g) => g.winner),
    ['A', 'B', 'A'],
  )
  assert.deepEqual(state.wins, { A: 2, B: 1 })
  assert.equal(state.game, 3)
  assert.equal(state.winner, 'A')
  assert.equal(state.near, 'B')
})

test('best of five can finish early and alternates initial service irrespective of who won', () => {
  const { rows, state, games } = scoreMatch(rallies(...repeat('B', 35)), {
    ...doubles,
    firstServe: 'B',
    bestOf: 5,
  })
  assert.deepEqual(
    rows.filter((r) => r.gameWinner).map((r) => r.before.game),
    [1, 2, 3],
  )
  assert.deepEqual(rows.map((r, i) => (r.changedEnds ? i + 1 : 0)).filter(Boolean), [11, 23])
  assert.equal(rows[11].before.serving, 'A')
  assert.equal(rows[11].sideOut, true)
  assert.equal(rows[11].point, null)
  assert.equal(rows[34].status, 'finished')
  assert.deepEqual(
    games.map((g) => g.points),
    Array.from({ length: 3 }, () => ({ A: 0, B: 11 })),
  )
  assert.deepEqual(state.wins, { A: 0, B: 3 })
})

test('near/far changes once in the deciding game at 4, 6, 8 or 11 and never changes the server', () => {
  for (const [target, half] of [
    [7, 4],
    [11, 6],
    [15, 8],
    [21, 11],
  ]) {
    const { state, rows } = scoreFromEnds(
      Array.from({ length: target }, (_, time) => ({ time, winner: time < half ? 'far' : 'near' })),
      { ...doubles, target, firstNear: 'B' },
    )
    assert.ok(rows.every((r) => r.before.serving === 'A' && r.before.server === 2 && r.point === 'A'))
    assert.deepEqual(
      rows.filter((r) => r.changedEnds).map((r) => r.time),
      [half - 1],
    )
    assert.equal(state.near, 'A')
    assert.equal(state.winner, 'A')
  }
  const close = scoreMatch(rallies(...repeat('A', 6), ...repeat('B', 7)), doubles)
  assert.equal(close.rows.filter((r) => r.changedEnds).length, 1)
  assert.equal(close.state.near, 'B')
})

test('explicit end markers apply before mapping a rally, while incomplete coverage never guesses the next end', () => {
  const report = scoreFromEnds(
    [
      { time: 1, winner: 'near' },
      { time: 2, near: 'B', winner: 'far' },
      { time: 3, winner: 'near' },
      { time: 4, winner: null },
      { time: 5, winner: 'near' },
      { time: 6, near: 'A', winner: 'far' },
    ],
    { ...singles, switchEnds: false },
  )
  assert.deepEqual(
    report.rows.map((r) => r.winner),
    ['A', 'A', 'B', null, null, 'B'],
  )
  assert.equal(report.rows[1].before.near, 'B')
  assert.equal(report.state.near, 'B')
  assert.deepEqual(report.state.points, { A: 2, B: 0 })
  assert.equal(report.blockedAt, 3)
  assert.equal(report.winner, null)
})

test('disabling rotations does not disable a new opening serve, end threshold can be configured separately', () => {
  const events = rallies(...repeat('A', 11), ...repeat('B', 11), ...repeat('A', 11))
  const none = scoreMatch(events, { ...singles, bestOf: 3, switchEnds: false })
  assert.equal(none.rows[11].before.serving, 'B')
  assert.equal(none.rows[11].before.near, 'A')
  assert.ok(none.rows.every((r) => !r.changedEnds))
  const between = scoreMatch(events, { ...singles, bestOf: 3, changeAt: null })
  assert.deepEqual(
    between.rows.filter((r) => r.changedEnds).map((r) => r.before.game),
    [1, 2],
  )
  const early = scoreMatch(events, { ...singles, bestOf: 3, changeAt: 4 })
  assert.deepEqual(
    early.rows.filter((r) => r.changedEnds).map((r) => r.points),
    [
      { A: 11, B: 0 },
      { A: 0, B: 11 },
      { A: 4, B: 0 },
    ],
  )
})

test('rally doubles use only one server starting on right after side-out and score on a receiving win', () => {
  const rules: ScoreRules = { ...doubles, scoring: 'rally' }
  const { initial, rows } = scoreMatch(rallies('B', 'B', 'A', 'B', 'B'), rules)
  assert.equal(initial.call, '0-0')
  assert.deepEqual(
    rows.map((r) => [r.after.serving, r.after.call, r.after.side]),
    [
      ['B', '1-0', 'right'],
      ['B', '2-0', 'left'],
      ['A', '1-2', 'right'],
      ['B', '3-1', 'right'],
      ['B', '4-1', 'left'],
    ],
  )
  assert.ok(rows.every((r) => r.after.server === 1 && r.point === r.winner))
  const last = scoreMatch(rallies(...repeat('B', 10), 'A', 'B'), rules)
  assert.equal(last.rows.at(-1)?.before.serving, 'A')
  assert.equal(last.winner, 'B')
  assert.deepEqual(last.state.points, { A: 1, B: 11 })
})

test('rally singles serve by score parity, optional cap and win-by-one do not alter default deuce', () => {
  const rules: ScoreRules = { ...singles, scoring: 'rally' }
  const events = rallies(...repeat('B', 10), ...repeat('A', 11), 'B', 'A')
  const normal = scoreMatch(events, rules)
  assert.equal(normal.rows[0].after.side, 'left')
  assert.equal(normal.rows[10].after.side, 'left')
  assert.equal(normal.winner, null)
  assert.equal(scoreMatch(events, { ...rules, cap: 12 }).games[0].points.A, 12)
  assert.equal(scoreMatch(events, { ...rules, winBy: 1 }).games[0].points.A, 11)
  assert.equal(scoreMatch(events, { ...rules, cap: 11 }).games[0].points.A, 11)
})

test('reject invalid format, settings, times, team names and ambiguous mixed coordinate systems', () => {
  for (const rule of [
    { target: -1 },
    { target: NaN },
    { target: 2.5 },
    { changeAt: 0 },
    { changeAt: 13 },
    { cap: 10 },
    { bestOf: 2 },
    { winBy: 4 },
    { scoring: 'invalid' },
    { format: 'classic' },
    { switchEnds: 1 },
    { firstServe: '' },
    { firstNear: 'near' },
  ])
    assert.throws(() => scoreMatch([], { ...doubles, ...rule } as ScoreRules))
  for (const time of [-0.01, NaN, Infinity])
    assert.throws(() => scoreMatch([{ time, winner: null }], singles))
  assert.throws(() =>
    scoreMatch(
      [
        { time: 1, winner: 'A' },
        { time: 1, winner: 'A' },
      ],
      singles,
    ),
  )
  assert.throws(() =>
    scoreMatch(
      [
        { time: 1, winner: 'A' },
        { time: 0.9, winner: 'B' },
      ],
      singles,
    ),
  )
  assert.throws(() => scoreMatch([{ time: 1, winner: 'near' }] as unknown as ScoreRally[], singles))
  assert.throws(() => scoreFromEnds([{ time: 1, winner: 'A' as 'near' }], singles))
  assert.throws(() => scoreMatch([{ time: 1, winner: undefined }] as unknown as ScoreRally[], singles))
  assert.throws(() => scoreMatch([{ time: 1, winner: null, near: 'C' as 'A' }], singles))
})
