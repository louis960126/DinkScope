// Rebuild the guide-only example from masked scans. Set FFPROBE_PATH if
// ffprobe is not on PATH. No score ledger, result labels or video are exported.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { exportMatch, packMatch, type MatchIndex } from '../src/matchArchive'
import type { MatchResult } from '../src/matchRun'
import { parseBackup } from '../src/restore'
import { groupForMovie } from '../src/sequence'
import type { ServeGuide } from '../src/serveGuide'

type Scan = {
  key: string
  format: MatchResult['format']
  corners: MatchResult['corners']
  digest: string
  frames: number
  visible: number
  duration: number
  mode: string
}
const player = { id: 'serve-example', name: '發球練習簿', hand: 'right' }

async function example(key: 's' | 'd') {
  const single = key === 's'
  const format = single ? 'singles' : 'doubles'
  const audit = 'docs/serve-audit/' + key + '.json'
  const { input, guide }: { input: Scan; guide: ServeGuide } = JSON.parse(readFileSync(audit, 'utf8'))
  assert.equal(input.key, key)
  assert.equal(input.format, format)
  assert.equal(guide.settings.format, format)
  assert.equal(guide.marks.length, single ? 101 : 66)
  assert.ok(guide.marks.every((m) => !m.player && !m.turn && !m.skip))

  const path = '.work/blind/' + key + '.mp4'
  const movie = readFileSync(path)
  assert.equal(createHash('sha256').update(movie).digest('hex'), input.digest)
  const metadata = execFileSync(
    process.env.FFPROBE_PATH || 'ffprobe',
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height,duration',
      '-of',
      'json',
      path,
    ],
    { encoding: 'utf8', windowsHide: true },
  )
  const [{ width, height, duration }] = JSON.parse(metadata).streams
  assert.equal(width, 640)
  assert.equal(height, 360)
  assert.ok(Math.abs(Number(duration) - input.duration) < 0.001)
  const source = await groupForMovie(new Blob([movie]), 'match')
  assert.match(source, /^[0-9a-f]{64}$/)
  const result: MatchResult = {
    format,
    corners: input.corners,
    start: 0,
    end: input.duration,
    sourceDuration: input.duration,
    width,
    height,
    mode: '發球掃描 · ' + input.mode,
    frames: input.frames,
    skipped: input.frames - input.visible,
    autoCourt: false,
    autoFormat: false,
    speed: false,
    points: [],
    events: [],
    speeds: [],
    lineups: [],
  }
  const index: MatchIndex = {
    id: 'serve-' + format,
    player: player.id,
    date: statSync(audit).mtime.toISOString(),
    name: single ? '單打 · 101 球待核對' : '雙打 · 66 球待核對',
    start: result.start,
    end: result.end,
    format,
    source,
    labels: ['', '', '', ''],
    edits: 0,
    guide,
  }
  return { index, result }
}

const examples = [await example('s'), await example('d')]
const matches = examples.map((record) => exportMatch(record.index, packMatch(record)))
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
assert.deepEqual(restored.clips, [])
assert.ok(restored.matches)
assert.equal(restored.matches.length, examples.length)
for (const [i, expected] of examples.entries()) {
  const { index, result } = restored.matches[i]
  assert.equal(index.name, expected.index.name)
  assert.equal(index.source, expected.index.source)
  assert.equal(index.scoreboard, undefined)
  assert.deepEqual(index.guide, expected.index.guide)
  assert.deepEqual(result, expected.result)
}
const output = 'release/DinkScope-1.3.0-serve-example.json'
writeFileSync(output, json)
console.log('PASS masked video metadata and backup round trip for 101 + 66 pending serves', output)
