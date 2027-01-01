// Produce local preview pages only. Never transfers files to a host.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const cfg = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : {}
const official = Boolean(process.argv[2])
if (official) {
  for (const field of ['publisher', 'support', 'effective', 'sitePolicy', 'contactPolicy', 'updates']) {
    assert(typeof cfg[field] === 'string' && cfg[field].trim(), 'Fill in ' + field)
  }
  assert(/^[A-Za-z0-9_+.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(cfg.support), 'Invalid support email')
  assert(
    /^\d{4}-\d{2}-\d{2}$/.test(cfg.effective) &&
      new Date(cfg.effective).toISOString().startsWith(cfg.effective),
    'Invalid date',
  )
}
const folder = 'release/' + (official ? 'support-site' : 'support-draft')
mkdirSync(folder, { recursive: true })
const esc = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^)]+)\)/g, '<a rel="noreferrer" href="$2">$1</a>')
const source = readFileSync('docs/privacy.md', 'utf8').replaceAll('\r', '')
const section = source.split('## 給使用者的說明\n')[1]?.split('\n---\n')[0]
assert(section?.includes('### 估級用途') && !section.includes('內部附錄'))
const privacy = section
  .trim()
  .split(/\n\n+/)
  .map((block) => {
    if (block.startsWith('### ')) return '<h2>' + inline(block.slice(4)) + '</h2>'
    if (block.startsWith('|'))
      return (
        '<table>' +
        block
          .split('\n')
          .map((row, i) => {
            if (i === 1) return ''
            const cell = i ? 'td' : 'th'
            return (
              '<tr>' +
              row
                .split('|')
                .slice(1, -1)
                .map((c) => '<' + cell + '>' + inline(c.trim()) + '</' + cell + '>')
                .join('') +
              '</tr>'
            )
          })
          .join('') +
        '</table>'
      )
    if (block.startsWith('- '))
      return (
        '<ul>' +
        block
          .split('\n')
          .map((line) => '<li>' + inline(line.slice(2)) + '</li>')
          .join('') +
        '</ul>'
      )
    return '<p>' + inline(block) + '</p>'
  })
  .join('\n')
const css = `
:root{color-scheme:dark;font:17px/1.85 system-ui,"Microsoft JhengHei",sans-serif;background:#0b1014;color:#dce7ee}
*{box-sizing:border-box}body{max-width:810px;margin:auto;padding:0 clamp(18px,4vw,42px) 4em;overflow-wrap:anywhere}nav{display:flex;align-items:center;gap:1.3em;padding:24px 0;font-size:.9em}nav b{display:flex;align-items:center;gap:8px;margin-right:auto;color:white;font-size:1.32em}
a{color:#c2f85a;text-underline-offset:4px}nav a{text-decoration:none}h1,h2,strong,summary{color:white}h1{font-size:clamp(32px,6vw,48px);line-height:1.35;margin:32px 0 16px;letter-spacing:.02em}h2{margin:1.6em 0 .5em;font-size:1.32em}p{margin:.55em 0 1.1em}small,footer{color:#adbcc4}details,footer{border-top:1px solid #34404a;padding:16px 0}summary{font-weight:650;cursor:pointer}summary::marker{color:#c2f85a}details[open] summary{margin-bottom:12px}table{border-collapse:collapse;font-size:.93em}td,th{padding:14px 8px;border-bottom:1px solid #34404a;text-align:left;vertical-align:top}td:first-child{width:26%;font-weight:bold}th{background:#1c282f}aside{background:#2a341e;color:#ddfb9a;padding:.55em 1em;font-size:.9em;border-radius:9px}ul{padding-left:1.2em}li{margin-bottom:.65em}footer{margin-top:32px}a:focus-visible,summary:focus-visible{outline:2px solid #c2f85a;outline-offset:4px}
@media(max-width:430px){nav{gap:10px;font-size:13px}body{font-size:16px}td,th{padding:10px 6px}}
`
const contact = official
  ? '<a href="mailto:' + esc(cfg.support) + '">' + esc(cfg.support) + '</a>'
  : '客服信箱待發布者確認'
function page(file, title, body) {
  const header = official ? '' : '<aside>本機預覽草稿，尚未發布或生效</aside>'
  const html =
    '<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>' +
    title +
    '｜DinkScope</title><style>' +
    css +
    '</style></head><body><nav><b><svg viewBox="0 0 32 26" width="28" aria-hidden="true"><path d="M2 2h16a11 11 0 0 1 0 22H2l3-5h13a6 6 0 0 0 0-12H5Z" fill="#c2f85a"/><circle fill="#c2f85a" cx="17" cy="13" r="3"/></svg>DinkScope</b><a href="./index.html">使用支援</a><a href="./privacy.html">隱私權</a></nav>' +
    header +
    '<main><h1>' +
    title +
    '</h1>' +
    body +
    '</main><footer>' +
    (official ? esc(cfg.publisher) : '發布者待確認') +
    '　·　' +
    contact +
    '</footer></body></html>'
  writeFileSync(folder + '/' + file, html + '\n')
}
const faq = [
  [
    '如何從比賽影片查看每一位球員的表現？',
    '從首頁開啟「整場比賽分析」，選「匯入比賽影片」。盡量用固定鏡頭橫拍全場，保留原速、四角及完整回合。一次選取 1 秒至 90 分鐘，確認單雙打後按「開始整場分析」。報告會按球員編號列出可辨的擊球、站位及戰術。先核對換邊、交錯和遮擋處，再修正人選或事件。',
  ],
  [
    '能自動算出完整比分嗎？',
    '仍需逐球確認。匯入全場影片並選擇單打或雙打，按「快速找發球」。精華剪輯只適合找時間。連續拍攝、從開局起且採發球得分制的比賽可勾選顯示勝方建議。核對首發、分制、換邊與重播後匯入，按「開始逐球核對」。看不清可保留待確認，補齊後會從頭重算。按「儲存整場分析」保留紀錄。',
  ],
  [
    '為什麼只有估級區間或沒有等級？',
    '整場分析會依可辨球路、回球和站位逐人估級，不必填自評。某位球員的連續來回、落點或人選證據有限時，只提供初步區間或暫不估級。請回看資料分母和時間點，並保留失誤與短回合。估級供練習參考，尚未經教練盲評校準，不能當作 DUPR 或正式排名。',
  ],
  [
    '球速為什麼只顯示 px/s？拍面和落點可靠嗎？',
    'px/s 是畫面上的像素移動速度。原速、定鏡、球場定位與飛行證據都足夠時，才可能看到以 km/h 估算的段平均速度。慢動作、剪接或變速影片請關閉球速估算。拍面記號、擊球和彈跳都是候選，請從原片核對。不要用這些估計判線或計分。',
  ],
  [
    '怎麼跟著示範練揮拍？',
    '開啟「動作練習」。選正手抽球、單手反手抽球、正手下手發球（截擊式發球）或丁克球，再選持拍手。選「丁克球」後，可切換「正手丁克」和「單手反手丁克」。按播放鍵或逐步看示範，不必開相機。',
  ],
  [
    '練球要整個身體一起轉嗎？',
    '先按「聽轉身示範」，看藍綠色肩線和橘色髖線。正手抽球拉拍時，肩髖一起轉，沒拿拍的肩膀朝向來球。單手反手改成拿拍的肩膀朝向來球。想加強下手發球力量，可讓髖部帶動身體和揮拍。直線丁克保持平衡，從肩膀輕推，允許自然微轉。',
  ],
  [
    '怎麼確認我這一拍有沒有轉身？',
    '先看每拍的文字提醒。畫面夠清楚時，俯視圖會估計兩個階段的肩髖方向。下方朝向鏡頭，白圈標出比較靠前的肩膀。用影片比對時，點圖可回到該畫面。選另一拍做對照，可看兩組俯視圖。鏡位太側、速度太快或動作被遮擋時，可能只看得到手腕結果。單一鏡頭無法確定精準轉角、觸球或發力先後。',
  ],
  [
    '想先練五拍，怎麼開始？',
    '在「動作練習」選球種和持拍手，按「四拍跟練」。每組五次，共 30 秒。可以聽中文口令、聽數字或關閉聲音看畫面。',
  ],
  [
    '四拍會等我回位再開始下一次嗎？',
    '四拍跟練使用固定節奏，不偵測站位。需要休息時請按「停止四拍跟練」。',
  ],
  [
    '想知道我的動作哪裡需要修正，怎麼做？',
    '匯入練習影片後，系統會依球種比對持拍手腕的方向、高度與回位，也觀察肩髖轉向。結果供慢練參考，沒有官方認證，也不判斷觸球、違例或得分。',
  ],
  [
    '可以直接用自己的影片比對嗎？',
    '在「動作練習」選球種和持拍手，按「用練習影片比對」→「選擇練習影片」。選正面單人影片，片頭讓持拍手在身前停穩一秒，保留拉拍、送拍及回位。拖曳影片時間，按「設為開始」和「設為結束」選取 1 至 30 秒。面向鏡頭時，右手應在畫面左邊，若相反請勾選「還原自拍鏡像」。核對球種後按「開始影片比對」。這項功能不用開相機。',
  ],
  [
    '手腕路徑圖怎麼看？',
    '完成影片比對後，選一拍查看。青色圓點是拉拍，橙色方點是送拍，藍色區塊標示該球種的拉拍或起手參考。肩到髖的距離當作 100%，髖部高度為 0%。拖動滑桿或按左右鍵逐點看。若本拍需要調整，可按「聽修正提示」。用自備影片時還能按「慢放這一拍」。只顯示可比對的揮拍，最多回看最近 30 拍。',
  ],
  [
    '能拿上一組的其中一拍作對照嗎？',
    '從練習影片找一拍沒有修正提示的完整揮拍，按「選這拍做對照」。留在同一個動作練習頁面，再看同球種的另一拍。正手與反手丁克球分開比對。想換一拍可重新選擇，也可以按「清除對照」。離開動作練習頁面後，對照資料就會清除。',
  ],
  [
    '對照的虛線和腕高差怎麼看？',
    '虛線是你選的那一拍。拖動滑桿時，兩拍的拉拍和送拍會分別按進度對齊。例如把滑桿移到拉拍一半，就能比較兩拍在各自拉拍一半時的手腕高度。持拍手不同時會左右翻轉對照路徑。手選的對照只供觀察，內建教學範圍維持不變。',
  ],
  [
    '動作練習需要麥克風嗎？會留下影片或紀錄嗎？',
    '不用麥克風。按「耳機試音」可試聽隨附的台灣華語口令，想安靜練習可把四拍口令設為「關閉」。練習不開啟相機。肩髖、手腕路徑與結果只供當次查看。按「加入訓練計畫」只會另存練習文字，不附影片或手腕座標。影片比對不會把原片加入紀錄庫。iPhone 或 iPad 播放時可能暫存完整影片，關閉影片時會嘗試清除。',
  ],
  [
    '怎麼使用即時構圖檢查？',
    '開啟「拍攝指南」→「開啟即時構圖檢查」，選好鏡頭後按「啟用相機檢查」。確認畫面穩定、場角和全身是否入鏡。預覽只在本機處理，不收音或錄影。按停止、關閉或切到背景會停止相機。可用系統相機錄好再匯入。若裝置不支援或拒絕權限，仍能選取影片。',
  ],
  [
    '怎麼在影片時間點留下語音？',
    '單段分析中展開「語音註記」，先取得在場者同意，按「在目前時間錄音」並允許使用麥克風。每筆分析最多 4 則，每則最多 30 秒。停止後請儲存紀錄。要刪除時，移除該則語音後再儲存。拒絕權限時仍能使用文字筆記。Windows 版需在本機主畫面明確選「允許這一次」。',
  ],
  [
    '如何請教練看報告並回覆？',
    '儲存整場分析後，選好球員，展開「請教教練」，填寫問題並建立 14 天邀請。匯出邀請檔後自行交給教練。教練在「紀錄庫 → 教練回覆球員」讀取邀請，寫完後匯出回覆檔交還。回到原場次按「匯入教練回覆」，核對內容和對方身分再接受。App 不會代為聯絡或傳送檔案。',
  ],
  [
    '教練交流檔案包含什麼？',
    '邀請含問題、場內代號、賽制、起訖時間及邀請資料，預設另附觀察指標和整場摘要。可改為只附問題或額外附上個人估級。檔案不會自動附加暱稱、原片、錄音或追蹤座標。回覆檔含教練暱稱、文字、建議練習及選填時間。每份邀請只接受一份回覆。邀請碼只能比對檔案，不能驗證寄件人。檔案未加密，到期或移除邀請都無法撤回已交付的副本。',
  ],
  [
    '影片匯不進來，怎麼處理？',
    '先在相簿中下載完整原片，確認可正常播放。若仍無法載入，改用 H.264 編碼的 MP4。單段動作分析每次 1 至 30 秒，請保留一個完整動作和前後準備。長比賽可改用「整場比賽分析」，超過 90 分鐘時分段處理。要分次完成，請在追蹤開始後按「暫停分析 → 儲存進度並離開」。再次匯入同一支原片後可從暫存處接續。',
  ],
  [
    '如何從整場影片挑出多個片段？',
    '匯入後選「多段分析」，框選一人或指定掃描時間，再按「掃描動作」。請先預覽再勾選，因為鏡頭移動和撿球也會入選。批次分析會逐段保存骨架與報告。支援編碼的裝置還能匯出最多 90 秒的無聲精華，畫面包含框選以外的人。',
  ],
  [
    '拍到了球員，為什麼看不到手腕數據？',
    '讓持拍手靠近鏡頭，手腕、手肘、雙肩和雙腳都留在畫面內。多人入鏡時，框選一位球員的活動範圍。短暫遮擋也可能影響連續性，請點時間標記確認骨架。涵蓋率是可用取樣的比例。',
  ],
  [
    '雙打時怎麼只看一個人？',
    '先在播放器下方框選一人的活動範圍。若人員交錯，可試用「多人追蹤」，每張最多四人。點選編號後核對軌跡，尤其是換邊與遮擋處。問號人選只能逐張指定。請略過無法辨別的畫面。保存的原片仍包含所有人。',
  ],
  [
    '怎麼逐格回看？',
    '開啟原片，暫停後展開「原片逐格」。部分 MP4、MOV 可依影片的時間表移動。顯示「已定位」表示解碼時間相符。時間表不支援時，可以用「前一取樣／後一取樣」，每一步由取樣頻率決定。',
  ],
  [
    '球場定位需要什麼畫面？',
    '固定機位與焦距，拍到四個外角。在單段報告展開「球場定位」，從近端看向遠端，依序點遠左、遠右、近右、近左。核對參考線後可查看雙腳中點估算的站位，並手動標記落點。不能據此判線。',
  ],
  [
    '如何另做自評或教練評估？',
    '從「球員分級」選擇賽制和觀察方式，完成八項技能，再依條件選填五組十球結果。估級 2.0 到 5.0 僅供安排訓練。單支影片或單個角度不足以反映整體程度。',
  ],
  [
    '為什麼只有骨架，沒有原片？',
    '單段分析預設不另存原片。要雙片同步回放，兩份分析都要在儲存時勾選保留原片。勾選會另存整支影片。整場分析會保存追蹤位置和事件，不另存原片。重新開啟時請選取同一支原始影片，轉檔或裁切可能無法比對。',
  ],
  [
    '如何換機或備份？',
    '在「球員管理」選「匯出球員資料」。語音預設排除，勾選「一併匯出錄製的語音註記」才會包含錄音。比賽也可單獨選「匯出單場備份」。兩種備份都包含所選比賽的追蹤資料和已存教練問答，不含原片。Android 可選「另存檔案」。到新裝置選「從球員備份還原」，核對內容再確認。支援 32 MiB 以內且格式及項目數符合限制的第 1 版 JSON。每次還原建立一位獨立球員。備份未加密，請妥善保管。',
  ],
  [
    '如何刪除資料？',
    '可在紀錄庫移除指定單段分析、整場比賽或評估。刪除單段會移除其中的語音，刪除整場會移除相關追蹤與已存問答。另行加入的練習需獨立移除。在球員管理也能刪除整位球員與其紀錄。已分享或備份的檔案、相簿原件與另行還原的副本需分開處理。',
  ],
]
page(
  'index.html',
  '使用支援',
  '<p>匹克球比賽與動作分析　·　DinkScope ' +
    esc(version) +
    '</p>' +
    faq
      .map(
        ([q, a], i) =>
          '<details' + (i === 0 ? ' open' : '') + '><summary>' + q + '</summary>' + a + '</details>',
      )
      .join('') +
    '<h2>聯絡客服</h2><p>請附上裝置型號、系統與程式版本、出錯步驟及畫面提示。請勿提供密碼、私人聯絡資料、球員備份、教練交流檔或未獲授權的影像與錄音。</p><p>' +
    contact +
    '</p>',
)
page(
  'privacy.html',
  '隱私權政策',
  '<small>' +
    (official ? '生效日　' + esc(cfg.effective) : '生效日待確認') +
    '</small>' +
    privacy +
    '<h2>網站與客服資料</h2>' +
    (official
      ? [cfg.sitePolicy, cfg.contactPolicy, cfg.updates].map((s) => '<p>' + esc(s) + '</p>').join('')
      : '<p>網站紀錄、客服資料、保存期限及政策更新方式待發布者確認。</p>') +
    '<p>隱私問題或資料權利相關詢問，請聯絡發布者。' +
    contact +
    '</p>',
)
console.log('Local files only:', folder)
