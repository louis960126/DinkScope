// Scoreboard-free estimates only. Never reads observed scores or reference rallies.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const root = '.work/blind/'
const output = process.argv[2] ?? '.work/predictions'
const read = (name) => JSON.parse(readFileSync(root + name, 'utf8'))
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const other = (s) => (s === 'A' ? 'B' : 'A')
const both = ['A', 'B']
// Human observations of server end only. N near, F far, X no clear new rally.
// Windows 41 and 81 show interruptions. 76 shows a player leaving court.
// 74 is a low-confidence inference from surrounding service boxes, not a visible toss.
const ends = [
  'NNNNNFNNNN',
  'NFFNFFNFFN',
  'NNFNFFFNFN',
  'FNFNNFNNNN',
  'XNFNFNNNFN',
  'NNFFNNFNNF',
  'NFFNFNNNFF',
  'NFNFFXFFNF',
  'XNFFNNFNNN',
  'FNFNFNFFNF',
  'FN',
].join('')
function singles(rows) {
  assert.equal(rows.length, ends.length)
  return rows.flatMap(({ window: w, start, end, near, game }) => {
    const label = ends[w - 1]
    if (label === 'X') return []
    const server = label === 'N' ? near : other(near)
    const times = { 1: [34.8], 9: [187], 56: [1591, 1605.5], 68: [2057], 74: [2176], 82: [2445.7, 2456.7] }[
      w
    ] ?? [+(start + 0.4).toFixed(3)]
    return times.map((time, i) => ({
      window: w,
      game,
      near,
      server,
      time,
      start: i ? time - 1 : Math.min(time, start),
      end: times[i + 1] ? times[i + 1] - 1 : end,
      ...(w === 74 ? { note: '發球被切走，依前後站位推測，信心低' } : {}),
    }))
  })
}
function doubles(raw) {
  return raw.map((r) => {
    assert(both.includes(r.server))
    assert(Number.isFinite(r.time))
    const game = r.time < 1150 ? 1 : 2
    return { ...r, game, near: game === 1 ? 'A' : 'B', start: r.time, end: r.time }
  })
}
function infer(rows, format) {
  return rows.map((r, i) => {
    const next = rows[i + 1]?.game === r.game ? rows[i + 1] : undefined
    const prev = rows[i - 1]?.game === r.game ? rows[i - 1] : undefined
    const next2 = rows[i + 2]?.game === r.game ? rows[i + 2] : undefined
    // The last filmed rally of a game is assumed to be a deciding point.
    let winner = null,
      basis = 'unknown'
    if (!next) {
      winner = r.server
      basis = 'assumed-final'
    } else if (r.server !== next.server) {
      winner = next.server
      basis = 'sideout'
    } else if (format === 'singles' || !prev) {
      winner = r.server
      basis = 'retained'
    } else if (r.player && next.player) {
      winner = r.player === next.player ? r.server : other(r.server)
      basis = 'identity'
    } else if (prev.server !== r.server && next2 && next2.server !== r.server) {
      // Both service turns lost, with no intervening points.
      winner = other(r.server)
      basis = 'two-turns'
    }
    if (both.includes(r.winner)) {
      winner = r.winner
      basis = 'observed'
    }
    return { ...r, winner, basis }
  })
}
mkdirSync(output, { recursive: true })
const files = [
  'scripts/score-predict.mjs',
  'scripts/mask-broadcast.py',
  'scripts/observe-serves.py',
  'tests/score-blind.mjs',
  'src/matchScore.ts',
  'src/matchSkill.ts',
  'src/matchPose.ts',
  'src/matchPlayers.ts',
  'src/matchDecode.ts',
  'src/matchBall.ts',
  'models/pose_landmarker_lite.task',
  'models/efficientdet_lite0.tflite',
]
const out = []
for (const key of ['s', 'd']) {
  const format = key === 's' ? 'singles' : 'doubles'
  const { windows, ...mask } = read(key + '.mask.json')
  const baseline = read(key + '.baseline.json')
  const { rotations, rows } = read(key + '.observed.json')
  assert.equal(mask.sha256, baseline.source)
  assert.equal(sha(root + key + '.mp4'), mask.sha256)
  const assisted = infer(key === 's' ? singles(rows) : doubles(read('d-human.json')), format)
  const automatic = infer(
    rows.map((r) => ({ ...r, time: +(r.start + 0.4).toFixed(3) })),
    format,
  )
  const prediction = {
    format,
    mask,
    baseline,
    trackingSHA256: sha(root + key + '.tracking.json'),
    rules: {
      format,
      scoring: 'sideout',
      bestOf: 3,
      target: 11,
      winBy: 1,
      firstServe: key === 's' ? 'A' : 'B',
    },
    alignment: {
      lead: 3,
      lag: 2,
      kind: 'monotone one-to-one, same game, maximize count then minimize time distance',
    },
    rotations,
    automatic,
    assisted,
  }
  for (const rr of [automatic, assisted]) {
    assert(rr.every((r, i) => !i || rr[i - 1].time < r.time))
    console.log(format, rr.length, rr.filter((r) => r.winner).length)
  }
  const file = format + '-predictions.json'
  const data = JSON.stringify(prediction, null, 2) + '\n'
  if (existsSync(output + '/' + file)) assert.equal(readFileSync(output + '/' + file, 'utf8'), data)
  else writeFileSync(output + '/' + file, data, { flag: 'wx' })
  out.push(sha(output + '/' + file) + '  ' + file)
}
const ledger = out.concat(files.map((f) => sha(f) + '  ../../' + f)).join('\n') + '\n'
const lock = output + '/lock.sha256'
if (existsSync(lock)) assert.equal(readFileSync(lock, 'utf8'), ledger)
else writeFileSync(lock, ledger, { flag: 'wx' })
console.log(out, sha(lock))
