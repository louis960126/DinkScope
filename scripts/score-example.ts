// Build a standalone example only from the two masked benchmark recordings.
// The confirmed winners come from the independent ledgers, never from the tracker.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { exportMatch, packMatch, type MatchIndex, type MatchRecord } from '../src/matchArchive'
import type { MatchResult } from '../src/matchRun'
import { scoreMatch, type ScoreBoardData, type ScoreTeam } from '../src/matchScore'
import { parseBackup } from '../src/restore'
import { groupForMovie } from '../src/sequence'

type Reference = {
  games: { game: number; score: number[]; winner: ScoreTeam }[]
  rallies: {
    time: number
    game: number
    winner: ScoreTeam
    server: ScoreTeam
    serverNumber?: number
    scoreBefore: number[]
    scoreAfter: number[]
  }[]
}
const load = (name: string) => JSON.parse(readFileSync(name, 'utf8'))
const player = { id: 'score-example', name: '官方計分核對', hand: 'right' }

async function example(key: 's' | 'd') {
  const single = key === 's'
  const prefix = '.work/blind/' + key
  const tracking = prefix + '.tracking.json'
  const result: MatchResult = load(tracking).result
  const truth: Reference = load('.work/source-' + (single ? 'a' : 'b') + '/truth/rallies.json')
  const format = single ? 'singles' : 'doubles'
  const mask = load(prefix + '.mask.json')
  const movie = readFileSync(prefix + '.mp4')
  assert.equal(createHash('sha256').update(movie).digest('hex'), mask.sha256)
  assert.equal(result.format, format)
  assert.equal(result.start, 0)
  assert.equal(result.frames, mask.frames)
  assert.equal(result.end, result.sourceDuration)
  assert.ok(!result.retimed && !result.events.some((e) => e.manual))
  const source = await groupForMovie(new Blob([movie]), 'match')
  assert.match(source, /^[0-9a-f]{64}$/)

  const scoreboard: ScoreBoardData = {
    rules: { format, firstServe: single ? 'A' : 'B', target: 11, bestOf: 3, winBy: 1, scoring: 'sideout' },
    rallies: truth.rallies.map(({ time, winner }) => ({ time, winner })),
  }
  const index: MatchIndex = {
    id: 'score-' + format,
    player: player.id,
    date: statSync(tracking).mtime.toISOString(),
    name: (single ? '單打' : '雙打') + ' · 官方校對 · 依賽事逐球紀錄計分',
    start: result.start,
    end: result.end,
    format,
    source,
    labels: ['', '', '', ''],
    edits: 0,
    scoreboard,
  }
  return { archived: exportMatch(index, packMatch({ index, result })), result, truth }
}

const examples = [await example('s'), await example('d')]
const matches = examples.map(({ archived }) => archived)
const json = JSON.stringify({
  version: 1,
  exportedAt: matches
    .map((m) => m.date)
    .sort()
    .at(-1),
  player,
  clips: [],
  matches,
  grades: [],
  practice: [],
})
const restored = parseBackup(json)
assert.equal(restored.player.name, player.name)
assert.ok(restored.matches)
assert.equal(restored.matches.length, examples.length)
for (const [i, { truth, result }] of examples.entries()) {
  const record: MatchRecord = restored.matches[i]
  assert.deepEqual(record.result, result)
  const board = record.index.scoreboard
  assert.ok(board)
  assert.deepEqual(board, matches[i].scoreboard)
  const report = scoreMatch(board.rallies, board.rules)
  assert.equal(report.blockedAt, null)
  assert.equal(report.winner, truth.games.at(-1)!.winner)
  assert.equal(report.games.length, truth.games.length)
  for (const [j, game] of report.games.entries()) {
    const ref = truth.games[j]
    assert.equal(game.game, ref.game)
    assert.equal(game.winner, ref.winner)
    assert.deepEqual([game.points.A, game.points.B], ref.score)
  }
  assert.equal(report.rows.length, truth.rallies.length)
  for (const [j, row] of report.rows.entries()) {
    const ref = truth.rallies[j]
    assert.equal(row.status, 'applied')
    assert.equal(row.time, ref.time)
    assert.equal(row.winner, ref.winner)
    assert.equal(row.before.game, ref.game)
    assert.equal(row.before.serving, ref.server)
    if (ref.serverNumber !== undefined) assert.equal(row.before.server, ref.serverNumber)
    assert.deepEqual([row.before.points.A, row.before.points.B], ref.scoreBefore)
    assert.deepEqual([row.points.A, row.points.B], ref.scoreAfter)
  }
}
const path = 'release/DinkScope-1.2.0-score-example.json'
writeFileSync(path, json)
console.log('PASS masked tracking, official score replay and backup round trip', path)
