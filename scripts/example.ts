// Produce a portable, footage-free report from the public 320 second QA match.
// Deliberately refuse other sources, edits or reviews. Never copy the player library.
import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { exportMatch, packMatch, restoreMatch } from '../src/matchArchive'
import { parseBackup } from '../src/restore'
import { code, reportText } from '../src/matchReview'
import { analyzeMatch, type MatchMetric } from '../src/matchSkill'
import { matchAbility } from '../src/matchAbility'

const prefix = 'release/DinkScope-' + JSON.parse(readFileSync('package.json', 'utf8')).version + '-demo'
const raw = JSON.parse(readFileSync(process.argv[2], 'utf8')).matches[0]
const { result: d, index } = restoreMatch(raw, raw)
assert.equal(index.source, '3c42b7f0314b474e7e3b2fa4bf8f542987437a6e0682f2c25a60f7c25289ac73')
assert.equal(index.edits, 0)
assert.equal(index.review, undefined)
assert.equal(d.start, 0)
assert.equal(d.end, 320)
assert.equal(d.format, 'doubles')
assert.ok(!d.retimed && d.autoCourt && d.autoFormat)
Object.assign(index, {
  name: '雙打示範 · 5 分 20 秒',
  id: 'example-game',
  player: 'example',
  labels: ['', '', '', ''],
})
const json = JSON.stringify({
  version: 1,
  exportedAt: index.date,
  player: { id: index.player, name: '雙打示範', hand: 'right' },
  clips: [],
  matches: [exportMatch(index, packMatch({ index, result: d }))],
  grades: [],
  practice: [],
})
const checked = parseBackup(json).matches![0].result
const r = analyzeMatch(d)
assert.deepEqual(analyzeMatch(checked), r)
const url =
  'https://github.com/avilaroman/pickleball/tree/42828d998bc4f9396af5d786a7fa121e5928b447/VideoInput'
const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const fmt = (t: number) =>
  String(Math.floor(t / 60)).padStart(2, '0') + '∶' + (t % 60).toFixed(2).padStart(5, '0')
const b = d.events.filter((e) => e.kind === 'bounce')
const speeds = d.speeds.filter((s) => s.kmh != null)
const vals = speeds.map((s) => s.kmh!).sort((a, b) => a - b)
const median = vals.length ? ((vals[(vals.length - 1) >> 1] + vals[vals.length >> 1]) / 2).toFixed(1) : '—'
const metric = (m: MatchMetric) =>
  '<div class="stat"><span>' +
  esc(m.label) +
  '</span><b>' +
  esc(m.value) +
  '</b><small>' +
  esc(m.detail) +
  (m.time != null ? '　' + fmt(m.time) : '') +
  '</small></div>'
const players = r.players.map((p) => {
  const scores = matchAbility(p, d.format, !!d.retimed)
  const panel =
    '<article><h3>' +
    code(p.id) +
    '　' +
    scores.filter((s) => s.score !== null).length +
    ' / 4 項</h3>' +
    scores
      .map(
        (s) =>
          `<details class="ab"><summary>${esc(s.label)}<b>${s.score === null ? '待觀察' : s.score + ' 分'}</b>${s.n ? '<small>符合 ' + s.yes + ' / ' + s.n + ' 拍</small>' : ''}</summary><p>${esc(s.detail)}</p>${s.reason ? '<p>' + esc(s.reason) + '</p>' : ''}<small>練習　${esc(s.drill)}</small></details>`,
      )
      .join('') +
    '</article>'
  const chosen = d.lineups.flatMap((l) => l.players.filter((v) => v.id === p.id))
  const name = code(p.id)
  const range = p.level?.toFixed(1) ?? p.range?.map((v) => v.toFixed(1)).join('–') ?? '待補資料'
  const count = chosen.filter((v) => v.paddle).length
  const tile =
    '<article><b class="identity">' +
    name +
    '</b>　' +
    p.confidence +
    '<strong>' +
    range +
    '</strong>' +
    p.hits +
    ' 拍 · ' +
    p.rallies +
    ' 段交換<small>拍面候選 ' +
    count +
    ' 格</small></article>'
  const detail =
    '<details><summary>' +
    name +
    '　' +
    range +
    '　查看依據與練習</summary><p>' +
    esc(p.advice) +
    '</p><p>' +
    p.reasons.map(esc).join('<br>') +
    '</p><div class="grid">' +
    p.metrics
      .filter((m) => m.value !== '缺測')
      .map(metric)
      .join('') +
    '</div></details>'
  return { tile, detail, panel, name, range, count, hits: p.hits, rallies: p.rallies }
})
const css = `
.ab{padding:11px 12px;background:#0d161b}.ab summary b{float:right;color:#7be4ca;font-weight:600}.ab small{padding-top:3px}.ab p{font-size:14px}
*{box-sizing:border-box}body{margin:0;background:#0b1015;color:#eaf0f4;font:16px/1.65 system-ui,"Microsoft JhengHei",sans-serif}
main{max-width:1060px;margin:auto;padding:30px 4% 60px}header,summary{font-weight:700;letter-spacing:.035em}header{display:flex;justify-content:space-between;gap:10px;align-items:center;border-bottom:1px solid #2a373f;padding-bottom:18px;color:#c0f65a;font-size:19px}
h1{font-size:clamp(27px,5vw,46px);letter-spacing:.01em;line-height:1.25;margin:30px 0 10px}h2{font-size:21px;margin:30px 0 12px}h3{margin:0 0 10px;color:#c0f65a}
p,small,footer{color:#bac8d2}small{display:block;font-size:13px;line-height:1.6}a{color:#9bdbff}.grid,.tiles{display:grid;grid-template-columns:1fr 1fr;gap:12px}.tiles{grid-template-columns:repeat(4,1fr)}
article,details,.stat,.court{padding:18px;border:1px solid #28363f;border-radius:15px;background:#141c22;min-width:0}
article{color:#c1d0d9}strong,.identity{display:block;color:#c0f65a;font-size:clamp(23px,3.3vw,32px);font-variant-numeric:tabular-nums}.identity{display:inline;font-size:18px}.tiles article:nth-child(n+3) strong,.tiles article:nth-child(n+3) .identity{color:#80cbff}
details{margin:10px 0}summary{cursor:pointer}details[open] summary{color:#c0f65a}.stat{display:grid;grid-template-columns:1fr auto;align-items:center;gap:4px 10px;background:#10181e;border-radius:9px;padding:12px}.stat small{grid-column:1/-1}.stat b{color:#e8f6d5;font-variant-numeric:tabular-nums}
.court{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:20px;align-items:center}svg{display:block;width:100%}footer{font-size:14px;border-top:1px solid #2a373f;padding-top:18px;margin-top:36px}
table{width:100%;border-collapse:collapse;text-align:left;font-size:14px;font-variant-numeric:tabular-nums}th,td{padding:9px 5px;border-bottom:1px solid #28363f}td:last-child{text-align:right}td i{display:block;height:4px;background:#b6e168;border-radius:6px}p{margin:10px 0}
@media(max-width:720px){.tiles{grid-template-columns:1fr 1fr;gap:8px}.grid,.court{grid-template-columns:1fr}article,details,.court{padding:13px}body{font-size:14px}header small{font-size:12px}.stat{grid-template-columns:1fr}.stat small{grid-column:auto}}@media print{body,article,.stat,details,.court{background:white}body,article,summary,small,strong,header,h3,.identity,p,.tiles article:nth-child(n+3) strong,.tiles article:nth-child(n+3) .identity,.stat b,footer,a{color:#122433}.grid{display:block}.stat,article,svg{break-inside:avoid}}
`
const court =
  '<svg role="img" aria-label="近端在左、遠端在右，圓點表示自動辨識的彈跳" viewBox="0 0 600 320"><rect x="80" y="60" width="440" height="200" fill="#164342"/><rect x="230" y="60" width="140" height="200" fill="#20655e"/><path d="M80 60H520V260H80Z M230 60V260M370 60V260M80 160H230M370 160H520" fill="none" stroke="#b2dbce" stroke-width="2.1"/><path d="M300 48V272" stroke="#fff" stroke-dasharray="6 4" stroke-width="4"/><g fill="#c2d2d9" font-size="18"><text x="92" y="35">近端</text><text x="470" y="35">遠端</text></g>' +
  b
    .map((e) =>
      e.court
        ? '<circle cx="' +
          (520 - 10 * e.court.y) +
          '" cy="' +
          (60 + 10 * e.court.x) +
          '" r="6" stroke="#121919" stroke-width="1" fill="#fae570"><title>' +
          fmt(e.time) +
          '</title></circle>'
        : '',
    )
    .join('') +
  '</svg>'
const html = `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><title>雙打分析範例 · DinkScope</title><style>${css}</style>
<main><header>DinkScope <small>實拍範例　05∶20　雙打</small></header>
<h1>四位球員的比賽表現</h1><p>${esc(r.summary)}</p><div class="tiles">${players.map((p) => p.tile).join('')}</div>
<p>每人只達初步估計門檻。數字反映這支影片能看清的動作，區間可能重疊。請勿用於排名或認證等級。球員代號依開場位置指定，交錯後可能換號。</p>
<h2 id="abilities">實戰分項評分</h2><p>分數等於這段影片中符合條件的拍數百分比。請搭配樣本數判讀，兩拍都符合也會顯示 100 分。展開分項即可查看條件和練習方式。</p>
<div class="grid">${players.map((p) => p.panel).join('')}</div>
<h2>落點與球速</h2><div class="court"><div>${court}<small>黃點標示 ${b.filter((v) => v.court).length} 個有場地座標的彈跳候選。無法用來判線。</small></div>
<div><small>可估算球路的段均速中位數</small><strong>${median} km/h</strong><p>${vals.length} 段可估速，範圍約 ${vals[0]} 至 ${vals.at(-1)} km/h。</p><small>由場地與飛行模型推算，未與雷達校對。沒有足夠連續球路時，App 只顯示畫面移動速度。</small></div></div>
<details><summary>逐段球速與時間</summary><table><thead><tr><th>時間</th><th>相對段均速</th><th>km/h</th></tr></thead><tbody>${speeds.map((s) => '<tr><td>' + fmt(s.start) + ' – ' + fmt(s.end) + '</td><td><i style="width:' + (100 * s.kmh!) / vals.at(-1)! + '%"></i></td><td>' + s.kmh + '</td></tr>').join('')}</tbody></table></details>
<h2>雙打站位與配合</h2><div class="grid">${r.teams.map((t) => '<article><h3>' + t.team + ' 隊</h3>' + t.metrics.map(metric).join('') + '<p>' + esc(t.advice) + '</p></article>').join('')}</div>
<h2>個人判讀</h2>${players.map((p) => p.detail).join('')}
<footer>使用公開的 <a rel="noreferrer" href="${url}">bestreset.mp4</a> 前 320 秒作開發測試。共取樣 ${d.frames} 格，略過 ${d.skipped} 格，記錄 ${d.points.length} 個球點。拍面只標示辨識到的中心候選，會有漏測與誤判。此頁未內嵌原片或任何錄音。<p>要操作球場時間軸，可在 DinkScope「球員管理 → 從球員備份還原」選同版 demo.json。還原會建立獨立的「雙打示範」球員。</p></footer></main></html>`
writeFileSync(prefix + '.json', json)
writeFileSync(prefix + '.html', html)
writeFileSync(prefix + '.txt', 'DinkScope　實拍範例　' + url + '\n\n' + reportText(index, d, r))
console.log({
  summary: r.summary,
  points: d.points.length,
  frames: d.frames,
  skipped: d.skipped,
  events: d.events.length,
  bounces: b.length,
  speeds: vals,
  median,
  players: players.map(({ name, range, count, hits, rallies }) => [name, range, count, hits, rallies]),
})
