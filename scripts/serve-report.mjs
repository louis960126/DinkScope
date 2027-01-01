// Render the self-contained review and the per-reference export from verified data.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { measure } from './serve-audit.mjs'
const data = measure()
const root = 'release/DinkScope-1.3.0-serve-test'
assert.deepEqual(
  data.map((c) => [c.stats.paired, c.stats.winnerOK, c.stats.wrong]),
  [
    [100, 100, 0],
    [63, 60, 0],
    [13, 6, 5],
    [91, 67, 23],
    [63, 63, 0],
  ],
)
const html = readFileSync('scripts/serve-template.html', 'utf8').replace(
  '__SCAN_DATA__',
  JSON.stringify(data).replaceAll('<', '\\u003c'),
)
assert(html.includes('auto-d'))
writeFileSync(root + '.html', html)
const column = [
  '場次',
  '定位',
  '參考序號',
  '局別',
  '參考秒',
  '參考發球',
  '參考勝方',
  '候選序號',
  '候選秒',
  '誤差秒',
  '推測發球',
  '推測勝方',
  '勝方相符',
  '發球相符',
  '判斷依據',
  '模擬累計比分相符',
]
const rows = [column]
const word = (x) =>
  x === true ? '是' : x === false ? '否' : x === 'near' ? '近端' : x === 'far' ? '遠端' : (x ?? '')
for (const { key, lines } of data)
  for (const r of lines)
    rows.push(
      [
        key === 'holdout' ? '混雙剪輯' : key.endsWith('s') ? '單打' : '雙打',
        key.startsWith('auto-') ? '自動' : '四角',
        r.n,
        r.game,
        r.ref,
        r.server,
        r.winner,
        r.estimated,
        r.time == null ? null : +r.time.toFixed(3),
        r.delta,
        r.end,
        r.proposal,
        r.ok,
        r.side,
        r.reason,
        r.cumulative,
      ].map(word),
    )
assert.equal(rows.length, 351)
writeFileSync(
  root + '.csv',
  '\ufeff' +
    rows.map((row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(',')).join('\r\n') +
    '\r\n',
)
console.log('Verified five scans and', rows.length - 1, 'rows in', root)
