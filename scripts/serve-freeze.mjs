// Run after tests/serve-scan.mjs s d holdout. No scores or reference times are read.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { guideHints, newGuide } from '../src/serveGuide.ts'
import { createServeCapture } from '../src/serveCapture.ts'

const folder = process.argv.includes('--record') ? 'docs/serve-audit/' : '.work/serve/check/'
mkdirSync(folder, { recursive: true })
const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
const files = ['s', 'd', 'holdout'].map((key) => {
  const input = read('.work/serve/' + key + '-chrome.json')
  assert.equal(key, input.key)
  assert.equal(
    input.digest,
    sha(key === 'holdout' ? '.work/holdout/test.mp4' : '.work/blind/' + key + '.mp4'),
  )
  const guide = newGuide(input.observations, input.format)
  if (key !== 'holdout') guide.settings.winBy = 1
  const { rows, board } = guideHints(guide)
  assert.ok(board.rallies.every((r) => r.winner === null))
  const audit = {
    input,
    guide,
    rows,
    board,
    alignment: { lead: 3, lag: 3, anchor: 'time', sameGame: key !== 'holdout' },
  }
  writeFileSync(folder + key + '.json', JSON.stringify(audit, null, 2) + '\n')
  console.log(key, rows.length, rows.filter((r) => r.candidate).length)
  return key + '.json'
})
const geom = read('.work/holdout/extra/meta.json')
assert.throws(() => createServeCapture(geom.corners, geom.format), /兩條底線/)
writeFileSync(
  folder + 'cropped.json',
  JSON.stringify({ corners: geom.corners, format: geom.format, duration: geom.duration }, null, 2) + '\n',
)
files.push('cropped.json')
const sources = [
  'serveCapture',
  'serveContinuous',
  'serveGuide',
  'serveIdentity',
  'serveVision',
  'serveWindows',
  'matchDecode',
  'matchCourt',
  'matchScore',
  'court',
].map((s) => 'src/' + s + '.ts')
sources.push('tests/serve-scan.mjs', 'scripts/serve-freeze.mjs')
const lock =
  [...files.map((f) => sha(folder + f) + '  ' + f), ...sources.map((f) => sha(f) + '  ../../' + f)].join(
    '\n',
  ) + '\n'
writeFileSync(folder + 'lock.sha256', lock)
if (folder.startsWith('.work/')) assert.equal(lock, readFileSync('docs/serve-audit/lock.sha256', 'utf8'))
console.log('Checked cropped camera and wrote', folder, sha(folder + 'lock.sha256'))
