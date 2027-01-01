// Build a self-contained, offline listening sheet from the exact app waveforms.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { coachCues } from '../src/coachCues.ts'

const sections = [
  ['正反手', 'foreStart foreSide foreLow foreLift backStart backSide backLow backLift matchLow'],
  ['肩髖轉身', 'turnTogether turnFore turnBack turnHip turnServe turnThrough turnDink quietDink'],
  ['發球', 'serveStart serveLow serveLift'],
  [
    '丁克球',
    'dinkStart dinkSide backDinkStart backDinkSide dinkSmall dinkLift dinkFinish stanceStart stanceFive feetReady feetNarrow feetFrame feetFront',
  ],
  [
    '預備與回位',
    'startForm ready go holdStill readyHigh readyLow centerHand resetHand raise lower bend rise wider narrow good niceSwing slowSwing recovered',
  ],
  [
    '五拍帶練',
    'guidedStart guidedFull fiveStart oneFore oneBack oneServe oneDink oneReverse countTwo countThree countFour countFive lastTip fiveClean fiveDone remindPace againPace timedOut end',
  ],
  ['取景與試音', 'test single upper leg feet closer front side lost bothHips lostSwing slowCamera'],
]
const rows = [
  ['引拍', '拉拍', '正手往正手邊準備。練丁克球時，只要在身前小幅拉拍。', 'foreLow'],
  ['另一邊', '反手邊', '用自己的方向看。右手握拍，反手邊就在左邊。左手握拍則相反。', 'backSide'],
  [
    '中線',
    '身體中線',
    '練單手反手抽球時，手往反手邊帶過身體中央。這裡指的是人的位置，和球場中線無關。',
    'backStart',
  ],
  ['短引拍', '小幅拉拍', '丁克球把左右擺幅縮小，手留在身前輕輕往前上方推。', 'dinkSmall'],
  [
    '收拍再短一點',
    '收拍別太高',
    '這項比對看的是手腕高度。輕推後手腕留在胸口下方，再回到身前。',
    'dinkFinish',
  ],
  [
    '空中發球',
    '截擊式發球',
    '在球落地前打出去。這組練正手下手發球，球先落地再打的落地式發球不適用。',
    'serveLift',
  ],
  ['發球線後方', '底線後方', '球員站在底線後方發球。相機要拍得到整段揮拍和回位。'],
  ['底線後半區', '對方場內靠近底線的深區', '練深球的目標仍在界內。練發球時，則瞄準對角發球區。'],
  [
    '兩次落地規則',
    '雙彈地規則',
    '接發方先讓發球落地一次再回球。發球方也要等回球落地一次才能打。接下來才可以截擊。',
  ],
  ['非截擊線', '非截擊區線', '口語常說廚房線。線也算在非截擊區內，截擊時不能踩線。'],
]
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const sets = sections.map(([title, items]) => [title, items.split(' ')])
const ids = sets.flatMap(([, ids]) => ids)
assert.deepEqual([...ids].sort(), Object.keys(coachCues).sort())
const sounds = {}
const labels = {}
const times = {}
for (const id of ids) {
  const wav = readFileSync('public/coach/' + id + '.wav')
  assert.equal(wav.toString('ascii', 36, 40), 'data')
  times[id] = (wav.readUInt32LE(40) / 48000).toFixed(1)
  sounds[id] = 'data:audio/wav;base64,' + wav.toString('base64')
  labels[id] = coachCues[id]
}
const items = rows
  .map(([past, current, note, id]) => {
    if (id) assert(id in labels)
    return (
      '<article><div><span class="was">' +
      past +
      '</span><h3>' +
      current +
      '</h3></div><div><p>' +
      note +
      '</p>' +
      (id ? '<button type="button" data-cue="' + id + '"><i></i>' + labels[id] + '</button>' : '') +
      '</div></article>'
    )
  })
  .join('')
const out = readFileSync('scripts/terms.html', 'utf8')
  .replace('@@LOGO@@', readFileSync('public/mark.svg', 'utf8').trim())
  .replace('@@VERSION@@', version)
  .replace('@@CHANGES@@', items)
  .replace('@@DATA@@', JSON.stringify({ sets, labels, times, sounds }).replaceAll('<', '\\u003c'))
assert(!out.includes('@@'))
writeFileSync('release/DinkScope-' + version + '-terms.html', out)
console.log(version, rows.length, 'terms', ids.length, 'recordings')
