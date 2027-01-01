// node --import tsx scripts/serve-train.mjs
// Game 1 alone supplies training targets. No game boundaries, clocks, reference
// labels or winners enter the decision function. Preserve both output rankings.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { align } from './score-audit.mjs'
import { check } from './serve-audit.mjs'
import { guideHints } from '../src/serveGuide.ts'
import { scoreMatch } from '../src/matchScore.ts'
import { fit, measureWindow, measureStill, review } from './serve-model.mjs'

const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const dest = '.work/serve-model/'
const save = (p, x) => writeFileSync(dest + p + '.json', JSON.stringify(x, null, 2) + '\n')
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
mkdirSync(dest, { recursive: true })
check()
const { guide } = read('docs/serve-audit/auto-s.json')
guide.settings.winBy = 1
const { digest, windows, frames } = read(dest + 'motion.json')
assert.equal(digest, read('docs/serve-audit/s.json').input.digest)
assert.deepEqual(
  windows.map((w) => [w.time, w.end]),
  guide.marks.map((w) => [w.time, w.end]),
)
const x = windows.map((w) => measureWindow(frames, w))
const still = windows.map((w) => measureStill(frames, w))
const match = (refs, items, byGame = false) =>
  align(
    refs.map((r) => ({ time: r.time, game: byGame ? r.game : undefined })),
    items.map((r) => ({ time: r.time, start: r.time, end: r.time, game: byGame ? r.game : undefined })),
    { lead: 3, lag: 3 },
  )
const train = read('docs/score-audit/singles-reference.json')
  .rallies.filter((r) => r.game === 1)
  .map((r) => ({ time: r.time, y: Number(r.server === r.near) }))
const joined = match(train, windows)
const samples = train.flatMap(({ y }, i) => {
  const j = joined.map[i]
  return j === null || !x[j] ? [] : [{ x: x[j], y }]
})
const model = fit(samples)
const staticSet = train.flatMap(({ y }, i) => {
  const j = joined.map[i]
  return j === null || !still[j] ? [] : [{ x: still[j], y }]
})
const snapshot = fit(staticSet, true)
save('weights', { motion: model, still: snapshot })
const output = structuredClone(guide)
const originalTrial = structuredClone(guide)
const decisions = output.marks.map((m, i) => {
  const initial = m.end
  const motion = review(model, x[i], initial, 'singles')
  originalTrial.marks[i].end = motion.end
  const result = x[i] ? motion : review(snapshot, still[i], initial, 'singles')
  if (initial !== result.end) m.uncertain = true
  m.end = result.end
  return { time: m.time, initial, method: x[i] ? 'motion' : 'still', ...result }
})
save('predictions', decisions)
const seal = {
  model: sha(dest + 'weights.json'),
  predictions: sha(dest + 'predictions.json'),
  motion: sha(dest + 'motion.json'),
  code: sha('scripts/serve-model.mjs'),
}
save('sha256', seal)

// Evaluate after writing predictions. Guide uses normal inferred turns; never
// reset to the reference score or official game at any point.
const refs = read('docs/score-audit/singles-reference.json').rallies
const assigned = match(refs, windows)
assert.deepEqual(assigned.map.slice(0, train.length), joined.map)
const hold = refs.flatMap((r, i) =>
  r.game !== 1 && assigned.map[i] !== null
    ? [{ j: assigned.map[i], label: r.server === r.near ? 'near' : 'far' }]
    : [],
)
assert(!hold.some((t) => joined.map.includes(t.j)))
function evaluate(g) {
  const { rows, board } = guideHints(g)
  assert(board.rallies.every((r) => r.winner === null))
  const report = scoreMatch(
    board.rallies.map((r) => ({ ...r, winner: r.candidate })),
    board.rules,
  )
  const matched = match(
    refs,
    rows.map((r) => ({ game: r.game, time: r.mark.time })),
    true,
  )
  const test = refs.map((r, i) => ({ ...r, j: matched.map[i] })).filter((r) => r.game !== 1)
  const paired = test.filter((r) => r.j !== null)
  const score = (f) => paired.filter((r) => f(r, rows[r.j], report.rows[r.j])).length
  const atEnd = (end) => {
    const part = hold.filter((t) => t.label === end)
    return [part.filter((t) => g.marks[t.j].end === end).length, part.length]
  }
  return {
    near: atEnd('near'),
    far: atEnd('far'),
    test: test.length,
    paired: paired.length,
    winnerCorrect: score((r, p) => r.winner === p.candidate),
    wrong: score((r, p) => p.candidate !== null && r.winner !== p.candidate),
    noSuggestion: score((r, p) => p.candidate === null),
    scoreCorrect: score(
      (r, p, s) =>
        s.status === 'applied' &&
        s.before.game === r.game &&
        s.points.A === r.scoreAfter[0] &&
        s.points.B === r.scoreAfter[1],
    ),
    suggestedTurns: rows.flatMap((r, i) => (r.turn ? [{ candidate: i + 1, kind: r.turn }] : [])),
    simulatedGames: report.games.map((g) => [g.points.A, g.points.B]),
  }
}
const stats = {
  train: samples.length,
  trainStill: staticSet.length,
  testStill: hold.filter((t) => !x[t.j]).length,
  test: hold.length,
  abstain: hold.filter((t) => decisions[t.j].abstain).length,
  fixed: hold.filter(({ j, label }) => decisions[j].initial !== label && decisions[j].end === label).length,
  regressions: hold.filter(({ j, label }) => decisions[j].initial === label && decisions[j].end !== label)
    .length,
  before: evaluate(guide),
  motionOnly: evaluate(originalTrial),
  after: evaluate(output),
}
save('metrics', stats)
console.log(JSON.stringify(stats))
console.log(decisions.flatMap((d, i) => (d.initial !== d.end ? [[i + 1, d.probability]] : [])))
