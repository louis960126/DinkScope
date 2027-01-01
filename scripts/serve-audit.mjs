// All reference matching is monotone, one-to-one, and blind to team labels.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { align, verify } from './score-audit.mjs'
import { guideHints } from '../src/serveGuide.ts'
import { scoreMatch } from '../src/matchScore.ts'
import { createServeCapture } from '../src/serveCapture.ts'
const root = 'docs/serve-audit/'
const bytes = (f) => readFileSync(root + f)
const read = (f) => JSON.parse(bytes(f + '.json'))
const hash = (f) => createHash('sha256').update(bytes(f)).digest('hex')
const truthHash = '733de828493879ec89ecd0751a396a603f75cde86f9285185147cb1b9782ae81'
const lockHash = 'ee16cf4b6aa79b5a4feea479dd4a70f2c3c144a9424397b2f75883b1e144e095'
export function check() {
  verify()
  assert.equal(hash('lock.sha256'), lockHash)
  for (const line of String(bytes('lock.sha256')).trim().split(/\r?\n/)) {
    const [digest, f] = line.split('  ')
    assert.equal(hash(f), digest, f)
  }
  assert.equal(hash('holdout-reference.json'), truthHash)
  const crop = read('cropped')
  assert.throws(() => createServeCapture(crop.corners, crop.format), /兩條底線/)
}
const tally = (board) =>
  scoreMatch(
    board.rallies.map((r) => ({ ...r, winner: r.candidate })),
    board.rules,
  )
const equalScore = (r, t) =>
  r.status === 'applied' &&
  r.before.game === t.game &&
  r.points.A === t.scoreAfter[0] &&
  r.points.B === t.scoreAfter[1]
export function inspect(key, auto = false) {
  const dev = key !== 'holdout'
  const { input, guide: fixed, rows: pristine, board: blank, alignment } = read(key)
  const guide = auto ? read('auto-' + key).guide : fixed
  if (auto) guide.settings.winBy = 1
  const { rows, board } = auto ? guideHints(guide) : { rows: pristine, board: blank }
  if (!auto) assert.deepEqual(JSON.parse(JSON.stringify(guideHints(guide))), { rows, board })
  else
    assert.equal(
      hash('auto-' + key + '.json'),
      key === 'd'
        ? '6c7faa0ea50a2d2fe1d099ef222a9ade96d8647e4ca2765fd8e2bbfcb676139a'
        : 'f2a6962fbb2ffdeac095d80dc9a8c57a9b4fec350504fd827201d960e1a21dcd',
    )
  assert(board.rallies.every((r) => r.winner === null))
  const ledger = dev ? read('../score-audit/' + input.format + '-reference') : null
  const refs = dev ? ledger.rallies : read('holdout-reference')
  const trial = dev ? tally(board) : null
  const obs = rows.map((r) => ({
    game: dev ? r.game : undefined,
    time: r.mark.time,
    start: r.mark.time,
    end: r.mark.time,
    server: dev ? r.server : r.mark.end,
    winner: dev ? r.candidate : !r.candidate ? null : r.candidate === r.near ? 'near' : 'far',
    reason: r.reason,
    check: r.check,
  }))
  const { map, extra } = align(refs, obs, alignment)
  const lines = refs.map((ref, i) => {
    const j = map[i],
      item = obs[j]
    const valid = item != null && ref.winner != null && item.winner != null
    return {
      n: i + 1,
      ref: ref.time,
      game: ref.game,
      server: ref.server,
      winner: ref.winner,
      estimated: j === null ? null : j + 1,
      time: item?.time ?? null,
      end: item?.server ?? null,
      proposal: item?.winner ?? null,
      delta: item ? +(item.time - ref.time).toFixed(3) : null,
      ok: valid ? item.winner === ref.winner : null,
      side: item && ref.server ? ref.server === item.server : null,
      reason: item?.reason ?? null,
      check: item?.check ?? null,
      cumulative: dev && item && trial.rows[j].status === 'applied' ? equalScore(trial.rows[j], ref) : null,
    }
  })
  const count = (fn) => lines.filter(fn).length
  const stats = {
    refs: refs.length,
    detected: obs.length,
    paired: count((x) => x.time !== null),
    missed: count((x) => x.time === null),
    extra: extra.length,
    serverLabels: count((x) => !!x.server),
    serverOK: count((x) => x.side),
    winnerLabels: count((x) => !!x.winner),
    decided: count((x) => x.ok !== null),
    winnerOK: count((x) => x.ok),
    wrong: count((x) => x.ok === false),
    baselineNear: count((x) => x.ok !== null && x.winner === 'near'),
    cumulative: count((x) => x.cumulative),
  }
  if (dev) {
    const ungrouped = align(
      refs.map((r) => ({ ...r, game: 1 })),
      obs.map((r) => ({ ...r, game: 1 })),
      alignment,
    )
    stats.timeOnly = ungrouped.map.filter((i) => i !== null).length
    stats.endOK = ungrouped.map.filter(
      (j, i) => j !== null && rows[j].mark.end === (refs[i].server === refs[i].near ? 'near' : 'far'),
    ).length
    stats.blocked = trial.blockedAt === null ? null : trial.blockedAt + 1
  }
  if (dev && !auto) {
    assert.equal(obs.length, refs.length)
    assert(obs.every((o, i) => o.game === refs[i].game))
    stats.ordinal = obs.filter((o, i) => o.winner === refs[i].winner).length
    stats.unknown = obs.filter((o) => !o.winner).length
    stats.serverOrdinal = obs.filter((o, i) => o.server === refs[i].server).length
    stats.games = trial.games.map((g) => [g.points.A, g.points.B])
  }
  // Post-hoc intervention only. Never feed these comparisons back to the detector.
  if (dev) {
    const revised = structuredClone(guide)
    if (auto && key === 's') {
      assert.equal(revised.marks[46].end, 'far')
      revised.marks[46].end = 'near'
    } else if (auto) {
      assert.equal(revised.marks[11].time, 390.25)
      revised.marks[11].skip = true
      for (const i of [11, 12]) Object.assign(revised.marks[i], { relation: 0, uncertain: true })
    } else if (key === 'd') {
      assert.equal(refs[11].serverNumber, 2)
      revised.marks[11].player = 'partner'
    }
    const corrected = tally(guideHints(revised).board)
    assert.equal(corrected.rows.length, refs.length)
    assert(corrected.rows.every((r, i) => equalScore(r, refs[i]) && r.winner === refs[i].winner))
    assert.deepEqual(
      corrected.games.map((g) => [g.points.A, g.points.B]),
      ledger.games.map((g) => g.score),
    )
    stats.verifiedGames = ledger.games.map((g) => g.score)
  }
  return {
    key: auto ? 'auto-' + key : key,
    stats,
    lines,
    extra: extra.map((i) => obs[i]),
    source: ledger?.source,
  }
}
export function measure() {
  check()
  return ['s', 'd', 'holdout'].map((k) => inspect(k)).concat(['s', 'd'].map((k) => inspect(k, true)))
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  for (const { key, stats, extra } of measure())
    console.log(
      key,
      stats,
      extra.map((x) => x.time),
    )
