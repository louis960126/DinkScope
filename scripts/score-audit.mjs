// node --import tsx scripts/score-audit.mjs
// The alignment only has access to game numbers and times. Unmatched rows stay unmatched.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { scoreMatch } from '../src/matchScore.ts'
import { pathToFileURL } from 'node:url'
const base = 'docs/score-audit/'
const json = (name) => JSON.parse(readFileSync(base + name + '.json', 'utf8'))
const hash = (file) =>
  createHash('sha256')
    .update(readFileSync(base + file))
    .digest('hex')
const vector = (x) => [x.A, x.B]
const same = (x, y) => x[0] === y[0] && x[1] === y[1]
export function verify() {
  assert.equal(hash('lock.sha256'), 'd8147410e34277abec990b530dac101e2017f8347048516700de773b10d8199f')
  assert.equal(
    hash('singles-reference.json'),
    'e6391c91eb9dd99c7c3f0473f9b4714f42b55c0ff7c32478b33f0b2d8e4c0649',
  )
  assert.equal(
    hash('doubles-reference.json'),
    '93119043a70c509a749c5322a1dea87390e416272d4cade4b703ca421a9552a6',
  )
  assert.equal(hash('d-human.json'), '2b351ff062339c3d0bb9008d06252053a602424c3fa47923c50db4c307fc83b3')
  for (const line of readFileSync(base + 'lock.sha256', 'utf8')
    .trim()
    .split('\n')) {
    const [h, n] = line.split('  ')
    assert.equal(hash(n), h, n)
  }
}
export function align(ref, obs, { lead, lag }) {
  const dp = Array.from({ length: ref.length + 1 }, () => Array(obs.length + 1))
  for (let i = 0; i <= ref.length; i++)
    for (let j = 0; j <= obs.length; j++) {
      const choices = []
      if (!i && !j) choices.push({ n: 0, d: 0 })
      if (i) choices.push({ ...dp[i - 1][j], move: 'miss' })
      if (j) choices.push({ ...dp[i][j - 1], move: 'extra' })
      if (i && j) {
        const a = ref[i - 1],
          b = obs[j - 1]
        if (a.game === b.game && a.time >= b.start - lead && a.time <= b.end + lag) {
          const prev = dp[i - 1][j - 1]
          choices.push({ n: prev.n + 1, d: prev.d + Math.abs(a.time - b.time), move: 'match' })
        }
      }
      dp[i][j] = choices.sort((a, b) => b.n - a.n || a.d - b.d)[0]
    }
  let i = ref.length,
    j = obs.length
  const map = Array(i).fill(null),
    extra = []
  while (i || j) {
    const { move } = dp[i][j]
    if (move === 'match') map[--i] = --j
    else if (move === 'miss') i--
    else extra.push(--j)
  }
  return { map, extra: extra.reverse() }
}
function run(observations, rules) {
  // No reference score, server, near or game reset ever enters this calculation.
  return scoreMatch(
    observations.map(({ time, winner }) => ({ time, winner })),
    rules,
  )
}
function compare(truth, estimates, rules, matching) {
  const { map, extra } = matching
  const pred = run(estimates, rules)
  const rows = truth.rallies.map((t, i) => {
    const j = map[i]
    if (j === null) return null
    const e = estimates[j],
      r = pred.rows[j]
    const score = r.status === 'applied' ? vector(r.points) : null
    return {
      index: j + 1,
      time: e.time,
      server: e.server,
      winner: e.winner,
      basis: e.basis,
      player: e.player,
      game: r.before.game,
      score,
      serverCorrect: e.server === t.server,
      winnerCorrect: e.winner === null ? null : e.winner === t.winner,
      scoreCorrect: score ? r.before.game === t.game && same(score, t.scoreAfter) : null,
    }
  })
  const seen = rows.filter(Boolean)
  const count = (k) => seen.filter((r) => r[k] === true).length
  const stats = {
    observations: estimates.length,
    paired: seen.length,
    extra: extra.length,
    missed: rows.length - seen.length,
    serverCorrect: count('serverCorrect'),
    decided: seen.filter((r) => r.winner !== null).length,
    winnerCorrect: count('winnerCorrect'),
    scoreCorrect: count('scoreCorrect'),
    scored: seen.filter((r) => r.score).length,
    stop: pred.blockedAt === null ? null : pred.blockedAt + 1,
    final: pred.games.map((g) => vector(g.points)),
    winner: pred.winner,
    state: vector(pred.state.points),
    game: pred.state.game,
  }
  return { stats, rows, extra: extra.map((i) => estimates[i]) }
}
export function audit(format) {
  const p = json(format + '-predictions'),
    t = json(format + '-reference')
  const truth = t.rallies
  const replay = run(truth, p.rules)
  assert.equal(replay.rows.length, truth.length)
  assert.equal(replay.blockedAt, null)
  for (const [i, r] of replay.rows.entries()) {
    const q = truth[i]
    assert.equal(r.status, 'applied')
    assert.deepEqual(
      [
        r.before.game,
        r.before.serving,
        r.before.server,
        r.before.near,
        vector(r.before.points),
        vector(r.points),
      ],
      [q.game, q.server, q.serverNumber, q.near, q.scoreBefore, q.scoreAfter],
      format + ' ' + (i + 1),
    )
  }
  assert.deepEqual(
    replay.games.map((g) => vector(g.points)),
    t.games.map((g) => g.score),
  )
  assert.equal(replay.winner, t.games.at(-1).winner)
  const timed = (kind) => compare(t, p[kind], p.rules, align(truth, p[kind], p.alignment))
  const automatic = timed('automatic'),
    assisted = timed('assisted')
  // Secondary diagnostic fixed by ordinal only, no searching for a more favourable alignment.
  assert.equal(truth.length, p.assisted.length)
  assert(truth.every((r, i) => p.assisted[i].game === r.game))
  const ordinal = compare(t, p.assisted, p.rules, { map: truth.map((_, i) => i), extra: [] })
  assert.equal(p.mask.frames, p.mask.verifiedFrames)
  assert.equal(p.mask.scoreAreaPeak, 0)
  assert.equal(p.baseline.rallies.length, 0)
  const sum = (k) => replay.rows.filter((r) => r[k]).length
  const verified = {
    replayed: truth.length,
    scoring: sum('point'),
    sideouts: sum('sideOut'),
    changes: sum('changedEnds'),
  }
  const rows = truth.map((r, i) => ({
    ...r,
    n: i + 1,
    point: replay.rows[i].point,
    sideOut: replay.rows[i].sideOut,
    automatic: automatic.rows[i],
    assisted: assisted.rows[i],
    ordinal: ordinal.rows[i],
  }))
  return {
    format,
    reference: t.source,
    mask: p.mask,
    baseline: p.baseline,
    games: t.games,
    verified,
    rows,
    automatic: automatic.stats,
    assisted: assisted.stats,
    ordinal: ordinal.stats,
    extra: automatic.extra,
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  verify()
  for (const f of ['singles', 'doubles']) {
    const { verified, automatic, assisted, ordinal, rows, extra } = audit(f)
    console.log(f, JSON.stringify({ verified, automatic, assisted, ordinal }))
    console.log(
      'missed',
      rows.filter((r) => !r.automatic).map((r) => r.n),
      'extra',
      extra.map((r) => r.window),
    )
    console.log(
      'timing',
      rows.filter((r) => !r.assisted).map((r) => r.n),
      'winner errors',
      rows.filter((r) => !r.ordinal.winnerCorrect).map((r) => r.n),
    )
  }
}
