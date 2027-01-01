// Run only after sealing both blind predictions. Keep the factual event labels, no media.
import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const dir = 'docs/score-audit/'
assert.equal(
  createHash('sha256')
    .update(readFileSync(dir + 'lock.sha256'))
    .digest('hex'),
  'd8147410e34277abec990b530dac101e2017f8347048516700de773b10d8199f',
)
for (const [key, format, hash] of [
  ['a', 'singles', '81ed5e0132558a271681749e34a8a6449371b4585d3a0dacd496352b66abef66'],
  ['b', 'doubles', '30249679e067c778575d1e51bcc0b86ab5c4ce3d3ae24f21f501f5b065999053'],
]) {
  const input = readFileSync('.work/source-' + key + '/truth/rallies.json')
  assert.equal(createHash('sha256').update(input).digest('hex'), hash)
  const truth = JSON.parse(input)
  const data = {
    format,
    source: truth.reference ?? truth.sources.match,
    referenceSHA256: hash,
    games: truth.games.map(({ game, score, winner, rallies }) => ({ game, score, winner, rallies })),
    rallies: truth.rallies.map((r) => ({
      game: r.game,
      time: r.time,
      timeConfidence: r.timeConfidence ?? r.confidence,
      server: r.server,
      serverNumber: r.serverNumber ?? 1,
      near: r.near ?? truth.games[r.game - 1].nearTeam,
      winner: r.winner,
      scoreBefore: r.scoreBefore,
      scoreAfter: r.scoreAfter,
    })),
  }
  writeFileSync(dir + format + '-reference.json', JSON.stringify(data, null, 2) + '\n')
}
