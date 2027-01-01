import { readFileSync, writeFileSync } from 'node:fs'
import { verify, audit } from './score-audit.mjs'
verify()
const data = ['singles', 'doubles'].map(audit)
const prefix = 'release/DinkScope-1.2.0-score-test'
const template = readFileSync('scripts/score-report.html', 'utf8')
writeFileSync(
  prefix + '.html',
  template.replace('/*DATA*/null', () => JSON.stringify(data).replaceAll('<', '\\u003c')),
)
const header = [
  '場次',
  '全場序號',
  '局',
  '參考發球秒數',
  '發球隊',
  '發球序',
  '回合勝方',
  '得分隊',
  'A分',
  'B分',
  '站位法發球隊',
  '站位法勝方',
  '站位法局',
  '站位法A分',
  '站位法B分',
  '盲審時刻',
  '時間配對',
  '盲審發球隊',
  '盲審勝方',
  '盲審A分',
  '盲審B分',
  '盲審勝方核對',
  '盲審比分核對',
]
const lines = [header]
for (const [i, match] of data.entries())
  for (const r of match.rows) {
    const a = r.automatic,
      h = r.ordinal
    lines.push([
      i ? '雙打' : '單打',
      r.n,
      r.game,
      r.time,
      r.server,
      r.serverNumber,
      r.winner,
      r.point ?? '無',
      ...r.scoreAfter,
      a?.server ?? '缺',
      a?.winner ?? '未知',
      a?.score ? a.game : '',
      ...(a?.score ?? ['', '']),
      h.time,
      r.assisted ? '成功' : '超窗',
      h.server,
      h.winner,
      ...h.score,
      h.winnerCorrect ? '一致' : '不同',
      h.scoreCorrect ? '一致' : '不同',
    ])
  }
if (!lines.every((r) => r.length === header.length)) throw Error('CSV row size')
writeFileSync(prefix + '.csv', '\uFEFF' + lines.map((r) => r.join(',')).join('\r\n') + '\r\n')
