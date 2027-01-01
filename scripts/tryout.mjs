// Local preview for a fully staged internal release. Never include player
// recordings, staging paths or remote endpoints. Opening this page is offline.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { coachCues } from '../src/coachCues.ts'
import { actionKeys, beatWords, rhythmSchedule, secondsPerSwing, swingsPerSet } from '../src/swingRhythm.ts'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
assert.match(version, /^\d+\.\d+\.\d+$/)
const name = 'DinkScope-' + version
const files = [
  ['rotation', '肩髖怎麼轉', '看 AI 教練示範五種動作，再回看發球'],
  ['coach', '逐拍帶練', '戴耳機練一組，聽教練報數與回饋'],
  ['review', '動作比對', '影片與示範並排，對照拉拍和送拍'],
  ['spot-tw', '球場上的 30 秒', '看骨架、球路與球員分項'],
  ['pair-tw', '半場雙人', '同一段影片，輪流分析兩人'],
  ['tour-tw', '完整操作導覽', '從球賽影片到訓練計畫'],
]
// Index into the actual subtitle files so revised cuts need no hand-timed jumps.
const topics = {
  rotation: [
    ['正手', 2],
    ['反手', 4],
    ['發球', 6],
    ['丁克球', 8],
    ['架手機', 10],
    ['肩髖回看', 13],
  ],
  coach: [
    ['耳機試音', 3],
    ['第一拍', 5],
    ['聽回饋', 6],
    ['第五拍', 11],
  ],
  review: [
    ['拉拍修正', 2],
    ['並排示範', 5],
    ['發球', 7],
    ['丁克站距', 10],
  ],
  'spot-tw': [
    ['骨架', 2],
    ['追球路', 3],
    ['看落點', 4],
    ['分項評分', 5],
  ],
  'pair-tw': [
    ['匯入影片', 2],
    ['左邊球員', 3],
    ['換搭檔', 6],
    ['兩份報告', 9],
  ],
  'tour-tw': [
    ['側拍', 3],
    ['半場雙人', 9],
    ['動作對照', 14],
    ['球路追蹤', 18],
    ['核對比分', 21],
    ['分項評分', 23],
    ['訓練計畫', 29],
    ['球友與 LINE', 33],
  ],
}
function seconds(timestamp) {
  const [h, m, s, ms] = timestamp.split(/[:,]/).map(Number)
  assert(m < 60 && s < 60 && ms < 1000, timestamp)
  return 3600 * h + 60 * m + s + ms / 1000
}
const root = resolve('release')
const at = (file) => resolve(root, file)
const movieBase = (id) =>
  existsSync(at(name + '-' + id + '.mp4')) ? name + '-' + id : 'DinkScope-1.11.0-' + id
function readCaptions(base) {
  const srt = readFileSync(at(base + '.zh-TW.srt'), 'utf8')
    .replace(/^\uFEFF/, '')
    .trim()
  const captions = srt.split(/\r?\n\s*\r?\n/).map((chunk) => {
    const [, start, end, txt] = chunk.match(/^\d+\s+([\d:,]+) --> ([\d:,]+)\s+([\s\S]+)$/) ?? []
    assert(start && end && txt && seconds(start) < seconds(end), chunk)
    return [seconds(start), txt, seconds(end)]
  })
  return captions
}
const media = { words: name + '-earphone', numbers: name + '-earphone-count' }
const cues = readCaptions(media.words)
const counts = readCaptions(media.numbers)
assert.equal(counts.length, cues.length)
for (const base of Object.values(media)) assert(existsSync(at(base + '.mp3')), base)
const routine = [
  ['正手抽球・開放式', 'turnFore', 'oneFore', 'forehand'],
  ['正手抽球・跨步式', 'foreStart', 'oneFore', 'forehand'],
  ['單手反手', 'turnBack', 'oneBack', 'backhand'],
  ['下手發球', 'serveStart', 'oneServe', 'serve'],
  ['正手丁克', 'dinkSide', 'oneDink', 'dink'],
  ['反手丁克', 'backDinkSide', 'oneReverse', 'backDink'],
]
const steps = new Map()
const sets = routine.map(([label, open, first, stroke]) => {
  const lines = [open, first, 'countTwo', 'countThree', 'countFour', 'countFive']
  const begin = cues.findIndex(([, text]) => text === coachCues[open])
  assert(begin >= 0, label)
  let idx = begin
  const stamps = lines.map((id) => {
    const found = cues.findIndex(([, text], i) => i >= idx && text === coachCues[id])
    assert(found >= 0, id)
    idx = found + 1
    return cues[found][0]
  })
  const [start, ...beats] = stamps
  assert.equal(beats.length, swingsPerSet)
  for (let i = 1; i < beats.length; i++) assert.equal(beats[i] - beats[i - 1], secondsPerSwing, label)
  const actions = actionKeys(stroke).map((key) => beatWords[key])
  const numbers = rhythmSchedule(stroke, 'numbers')
  const timing = rhythmSchedule(stroke, 'words').map(({ at, key }, i) => {
    const time = Math.round((beats[0] + at) * 1000) / 1000
    assert.equal(at, numbers[i].at)
    assert(!steps.has(time))
    steps.set(time, [beatWords[key], beatWords[numbers[i].key]])
    return time
  })
  return {
    label,
    start: Math.max(0, start - 0.25),
    beats,
    actions,
    timing,
    end: beats.at(-1) + secondsPerSwing,
  }
})
for (const [i, row] of sets.entries()) assert(row.end < (sets[i + 1]?.start ?? cues.at(-1)[2]))
for (const [i, [start, line, end]] of cues.entries()) {
  assert(i === 0 || start >= cues[i - 1][2])
  const [otherStart, count, otherEnd] = counts[i]
  assert.equal(start, otherStart)
  assert.equal(end, otherEnd)
  if (steps.has(start)) {
    assert.deepEqual([line, count], steps.get(start), 'Incorrect swing cue at ' + start)
    steps.delete(start)
  } else {
    assert(Object.values(coachCues).includes(line), line)
    assert.equal(line, count)
  }
}
assert.equal(steps.size, 0, 'Missing timed swing cues')
const practice = { sets, media, cues: { words: cues, numbers: counts } }
const data = files
  .filter(([id]) => existsSync(at(movieBase(id) + '.mp4')))
  .map(([id, title, detail]) => {
    const base = movieBase(id)
    const captions = readCaptions(base)
    const chapters = topics[id].map(([topic, n], i, rows) => {
      const next = rows[i + 1]?.[1] ?? captions.length + 1
      assert(Number.isInteger(n) && n >= 1 && n < next && next <= captions.length + 1, topic)
      return [topic, Math.max(0, captions[n - 1][0] - 0.1), captions[next - 2][2]]
    })
    return { title, detail, base, captions, chapters }
  })
assert(
  data.length === files.length && data.slice(0, 3).every(({ base }) => base.startsWith(name + '-')),
  'Prepare all six demonstration videos first',
)
const txt = (f) => readFileSync(f, 'utf8')
const html = txt('scripts/tryout.html')
  .replaceAll('@@VERSION@@', version)
  .replaceAll('@@NAME@@', name)
  .replace('@@PLAYER@@', () => txt('scripts/tryout-player.js'))
  .replace('/* videos */ []', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
  .replace('/* practice */ {}', () => JSON.stringify(practice).replaceAll('<', '\\u003c'))
  .replace('@@ICON@@', txt('public/mark.svg').trim())
const firstRead = '00-START-' + name + '.txt'
const basics = [
  'DinkScope ' + version + '　｜　匹克球陪練　｜　內部試用',
  '',
  '請先完整解壓。用電腦版 Chrome 開啟 ' + name + '-start.html。',
  '檔案位置請保持不變。所有影片、口令和分析均可離線使用。',
  '',
  '先看 AI 動作分解圖',
  '  選「跟練五拍」，依照慣用手看預備、拉拍、擊球與送拍。教練面向你，反手仍用同一隻手拿拍。',
  '  正手可選開放式或跨步式，停在擊球那格就能切換比較。兩種站姿都算正手抽球。',
  '  右手總覽  ' + name + '-poses-right.png',
  '  左手總覽  ' + name + '-poses-left.png',
  '  這組圖由 GPT 預先繪製，供跟練示意。即時修正仍使用相機拍到的關節變化。',
  '  抽球和丁克球預備時，持拍手比圖中再抬高一點，放在腰和胸口之間。',
  '',
  '第一次想看自己的動作如何比對',
  '  選「免安裝試三拍 → 用範例試三拍 → 開始影片比對」。',
  '  點第 3 拍的「拉拍」與「送拍」俯視圖，藍綠色看肩膀，橘色看髖部。',
  '  內附範例是同一次發球重播。試自己的影片時，請單人正面入鏡，先站穩一秒。',
  '',
  '想戴耳機空揮，免用相機',
  '  電腦可從「跟練五拍」選球路與持拍手，再按「跟練五拍」。',
  '  iPhone 或 Android 可直接播放下列媒體。請依自己平常拿拍的手選擇。',
  '  右手版  ' + name + '-shadow-right.mp4',
  '  左手版  ' + name + '-shadow-left.mp4',
  '  中文口令  ' + media.words + '.mp3',
  '  數字口令  ' + media.numbers + '.mp3',
  '  每組揮 5 拍。每拍先聽報數，再跟著四個口令做動作。可在「耳機帶練」隨時切換口令。',
  '  一、二、三、四對應拉拍、擊球、送拍、回位。發球先放低，丁克球小幅拉拍，第三步輕推。',
  '  正手開放式 0:00　正手跨步式 0:50　單手反手 1:37　發球 2:24　正手丁克 3:11　反手丁克 3:58',
  '  影片與 MP3 固定每拍 6 秒，不會偵測或評分。先確認耳機音量，再開始練習。',
  '',
  '需要即時修正時',
  '  試用頁選「免安裝試三拍 → 即時陪練 → 球種標準」，選球種及持拍手。',
  '  開啟相機後正面拍到手腕、雙肩及髖部。站距檢查需拍到雙腳。',
  '  判讀只供單人慢練參考，無法精準確認角度、拍面、觸球時刻或發球違例。',
  '',
  '完整 App',
  '  Android 測試版放在 android 資料夾。先備份再安裝，簽章衝突先保留舊版。',
  '  Windows x64 請再完整解壓 windows-x64.zip，執行裡面的 DinkScope.exe。',
  '  Android 使用測試簽章，Windows 未簽章，iPhone 目前沒有安裝檔。',
  '  這一份試用素材供內部檢視，請勿公開散布。',
  '',
]
const trial = new Set([firstRead, name + '-start.html', name + '-turn-tw.mp3'])
for (const base of Object.values(media)) {
  trial.add(base + '.mp3')
  trial.add(base + '.zh-TW.srt')
}
for (const movie of data) {
  trial.add(movie.base + '.mp4')
  trial.add(movie.base + '.zh-TW.srt')
}
assert(!html.includes('@@') && !html.includes('/* videos */ []') && !html.includes('/* practice */ {}'))
for (const url of html.matchAll(/(?:href|src)="((?!#)[^"]+)"/g)) {
  const path = url[1]
  assert(!path.includes('..') && !path.includes(':'), path)
  if (!path.endsWith('windows-x64.zip')) assert(existsSync(at(path)), path)
  trial.add(path)
}
export const trialFiles = [...trial]
writeFileSync(at(name + '-start.html'), html)
writeFileSync(at(firstRead), '\uFEFF' + basics.join('\r\n'))
console.log(
  name,
  data.map((m) => m.captions.length),
  'captioned demonstrations',
)
