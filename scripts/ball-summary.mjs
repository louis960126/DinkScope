import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'

const groups = JSON.parse(readFileSync('docs/ball-results.json', 'utf8'))
const checks = readFileSync('docs/ball-checks.csv', 'utf8')
const rows = checks
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => line.split(','))
const hash = createHash('sha256').update(readFileSync('src/ballWeights.json')).digest('hex')
assert.equal(hash, '8aa09e23fe1fd84726900dc1e5a08dd71e4bc90660f8a681af9da6a9461878b6')
assert.equal(new Set(rows.map(([id, key]) => id + ':' + key)).size, rows.length)
const keys = ['base', 'guess', 'assisted']
const names = {
  aopc: '亞洲公開賽單打，跨場地抽查',
  ppa: '職業單打，開發檢查',
  ppa2: '職業單打，另三段',
  ppa2full: '同三段，含計分板',
  doubles: '室內直式雙打',
  fiesta40: '戶外男雙 4.0',
  tustin35: '戶外雙打 3.5',
  944593: '喬治亞州雙打',
  1032572: '夏威夷雙打',
  d11: '雙打組 11，分散影格',
}
for (const g of groups) {
  const samples = rows.filter((row) => row[0] === g.group)
  assert.equal(samples.length, g.visible + g.unknown)
  for (const [i, key] of keys.entries()) {
    if (!g[key]) continue
    const count = (c) => samples.filter((row) => row[i + 2] === c).length
    assert.deepEqual(g[key], {
      correct: count('T'),
      wrong: count('F'),
      miss: count('M'),
      markersOnUnknown: count('U+'),
    })
    assert.equal(count('U+') + count('U'), g.unknown)
    assert.equal(count('T') + count('M') + count('F'), g.visible)
  }
  for (const [, , old, model, both] of samples)
    if (old) assert.equal(both, old === 'M' || old === 'U' ? model : old)
}
assert.equal(groups.length, 10)
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : '—')
const focus = groups.find((g) => g.group === 'ppa2')
const chart = (title, key) => {
  const g = focus[key]
  const denom = key === 'base' ? '原追蹤' : '開啟 AI 找球'
  const ratio = title === '球心命中率' ? pct(g.correct, focus.visible) : pct(g.correct, g.correct + g.wrong)
  return (
    '<div class="metric"><span>' +
    denom +
    '</span><b>' +
    ratio +
    '</b></div><div class="track"><div class="' +
    key +
    '" style="width:' +
    ratio +
    '"></div></div>'
  )
}
const link = (url, label) => '<a rel="noreferrer" href="' + url + '">' + label + '</a>'
const output = 'release/DinkScope-1.4.0-ball'
const section = groups
  .map((g) => {
    const line = (k, label) => {
      const x = g[k]
      if (!x) return ''
      return (
        '<tr><td>' +
        label +
        '</td><td>' +
        x.correct +
        '</td><td>' +
        x.wrong +
        '</td><td>' +
        x.miss +
        '</td><td>' +
        pct(x.correct, g.visible) +
        '</td><td>' +
        pct(x.correct, x.correct + x.wrong) +
        '</td><td>' +
        x.markersOnUnknown +
        '</td></tr>'
      )
    }
    return (
      '<details ' +
      (g.group === 'ppa2' ? 'open' : '') +
      '><summary>' +
      names[g.group] +
      '　<small>' +
      g.visible +
      ' 格可評，' +
      g.unknown +
      ' 格未定' +
      (g.omitted ? '，排除 ' + g.omitted + ' 格遮罩' : '') +
      '</small></summary><div class="scroll"><table><thead><tr><th>方法</th><th>正確</th><th>誤標</th><th>漏標</th><th>命中率</th><th>精確率</th><th>未定格有標記</th></tr></thead><tbody>' +
      line('base', '原追蹤') +
      line('guess', '僅用模型') +
      line('assisted', '原追蹤加補點') +
      '</tbody></table></div></details>'
    )
  })
  .join('')
const html = `<!doctype html><html lang="zh-Hant"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DinkScope 1.4 球位驗證</title>
<style>*{box-sizing:border-box}body{background:#f6f8f6;color:#172d30;font:16px/1.7 system-ui,"Microsoft JhengHei",sans-serif;margin:0}main,header>div{max-width:960px;margin:auto;padding:32px clamp(16px,4vw,42px)}header{background:#11282b;color:white}header b{color:#bdf461}h1{font-size:clamp(26px,4vw,38px);line-height:1.35;margin:.4em 0}header p{max-width:44em;color:#daece6}h2{font-size:21px;margin:30px 0 10px}h3{margin:0 0 14px}.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:18px}.chart,details{background:white;border:1px solid #d9e3e1;border-radius:14px;padding:16px}.metric{display:flex;justify-content:space-between;align-items:baseline}.metric b{font-size:22px}.track{background:#edf2ef;border-radius:4px;margin:5px 0 12px;overflow:hidden}.base,.assisted{height:10px;background:#879a9e}.assisted{background:#007769}details{margin-bottom:9px}summary{cursor:pointer;font-weight:700}small{font-weight:400;color:#4e6566}.scroll{overflow:auto}table{border-collapse:collapse;font-variant-numeric:tabular-nums;width:100%;white-space:nowrap;font-size:14px;text-align:right}td,th{padding:10px;border-bottom:1px solid #e7eded}th:first-child,td:first-child{text-align:left}a{color:#00655d}code{word-break:break-all;font-size:13px}footer{margin-top:20px;color:#486268;font-size:14px}p{margin:10px 0}</style>
<header><div><b>DinkScope　1.4.0　模型驗證</b><h1>單打暫停回看，多標對 469 格</h1><p>同一場職業單打保留三段畫面，2,557 格有可比較的球心。開啟補點後，正確標記由 1,509 增至 1,978，誤標仍為 265。另有 852 格缺少可判定的球心，其中顯示標記的格數由 194 增至 202。</p></div></header>
<main><div class="pair">${['球心命中率', '標記精確率'].map((t) => '<div class="chart"><h3>' + t + '</h3>' + chart(t, 'base') + chart(t, 'assisted') + '</div>').join('')}</div>
<p>命中率以可評格數為分母，精確率以其中有標記的格數為分母。縮至長邊 640 像素後，標記中心距離參考球心不超過 8 像素才算正確。無法判定球心的格數另列，未計入百分比。</p>
<h2>哪些情況會顯示提示</h2><p>選擇單打後開啟「AI 找球」，暫停、前進或後退。已有球路標記時保留原位置。若沒有，模型才嘗試用青色虛線圈出可能的黃綠球。它不改動勝負、球速、落點或估級。第一格用來排除靜態背景。</p>
<h2>逐組比較</h2><p>展開各組可比較三種方法。「同三段，含計分板」只用來檢查遮罩的影響，不重複計數。雙打 4.0 與喬治亞州兩組各多誤標兩次，未增加命中，因此雙打維持原追蹤。</p>
${section}
<h2>結果可以用在哪裡</h2><p>訓練用 7,401 格轉播樣本及 144 格兩人練習，另用 1,202 格校準。定位模型包含 85 棵小型決策樹。初次發現固定背景誤標後，加入與第一格比對的條件，再測同場未用於調整的三段。相鄰影格高度相關，無法把數千格視為數千場比賽。</p>
<p>單打取自 ${link('https://www.kaggle.com/datasets/nduongctu/pickleball-p2', 'PPA 男單影格資料')}，按每秒 30 格重建時間，並提供球場四角。主比較遮住左上角，落在遮罩內的球心排除。原影片幀率未提供。雙打取自 ${link('https://www.kaggle.com/datasets/vinodpolinati/pickleball-statslane', '室內場')}、${link('https://archive.org/details/youtube-psgZSb53Fi0', 'Tustin 3.5')}、${link('https://archive.org/details/sf17ut-Mens_4.0_Pickleball_Tournament_Fiesta_Days_Heat_Seeker_July_13_2019', 'Fiesta Days 4.0')} 與兩支戶外比賽。以取樣點前後各 18 格跑原追蹤，最多每秒 30 格，沒有提供四角。部分畫面包含手持球或死球。3.5 另挑近端可辨球，各組取樣方式不同，請勿比較球員實力。</p>
<p>另以${link('https://archive.org/details/full-ly-hoa-ng-nam-vs-phu-c-huy-nh-asia-open-pickleball-championship-2026', '亞洲公開賽單打')}的低解析度遮罩版做跨場抽查，從第 458 格起每 915 格取樣一次。此片曾用於開發發球功能。使用已知四角與每點前後 18 格的局部片段，無法辨認球心或全黑遮罩的影格都列為未定。</p>
<p>所有影片都只用於本機研究。這份比較無法推論新場地的準確度。正式發行前仍須核清轉播、肖像及訓練權利，並以台灣未參與開發的場館測試。</p>
<footer>2026 年 12 月 20 日　DS-Ball-1<br>模型 SHA-256　<code>${hash}</code><p>同名 CSV 逐格記錄 T 正確、F 誤標、M 漏標、U 未定且無標記、U+ 未定但有標記。雙打組 11 為分散影格，只評估模型單獨找球。</p></footer>
</main></html>`
writeFileSync(output + '.html', html)
writeFileSync(output + '.csv', checks)
console.log('Verified', rows.length, 'rows including the repeated comparison without a mask.')
