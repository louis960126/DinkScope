// Frozen wording pairs for pending exercises only. Never rewrite a stored note
// or apply a word substitution to arbitrary text from a player or coach.
const aliases = new Map<string, string>()
const correction = '慢練 5 次，專注同一個修正。'
const reinforce = '慢練 5 次，試著讓每次的路徑一致。'
function drill(stroke: string, before: string | string[], after: string, repeat = correction) {
  // Point every historical version directly at the same complete template.
  for (const focus of Array.isArray(before) ? before : [before]) {
    aliases.set(stroke + '。' + focus + repeat, stroke + '。' + after + repeat)
  }
}

// Keep retired terms out of the displayed vocabulary, including minified builds.
const retired = (...points: number[]) => String.fromCodePoint(...points)
const load = retired(0x5f15, 0x62cd)
const start = retired(0x8d77, 0x52d5)
const backhand = retired(0x53cd, 0x62cd)
const serve = retired(0x7a7a, 0x4e2d, 0x767c, 0x7403)
const beat = retired(0x62cd)
const zone = retired(0x9810, 0x5099, 0x5340)
for (const name of ['正手抽球', '單手反手抽球', '正手下手發球', '正手丁克球', '單手反手丁克球']) {
  drill(name, '持拍手回到身前中間，停穩後才向側面' + load + '。', '持拍手回到身前中間，停穩後才向側面拉拍。')
}
for (const name of ['正手抽球', '正手下手發球']) {
  drill(
    name,
    '先在持拍側停一下，確認手臂沒有越過身體中線，再向前送。',
    '拉拍時讓手留在正手邊，別跨過身體中線，再往前上方送拍。',
  )
}
drill(
  '單手反手抽球',
  '轉肩時把持拍手帶到身體另一側，停一下再向外展開。',
  '先轉肩，把握拍的手帶過身體中線，從反手邊往前上方送拍。',
)
drill(
  '正手抽球',
  [load, '拉拍'].map((word) => '這組只練低球。向持拍側' + word + '，手放到腰部附近，再往前上方帶。'),
  '往正手邊拉拍，把手放低到腰部附近，再往前上方送拍。',
)
drill(
  '單手反手抽球',
  '這組只練低球。先轉肩，手在另一側放低，再往前上方送。',
  '先轉肩，往反手邊拉拍。手放低後再往前上方送拍。',
)
drill(
  '正手抽球',
  '把正手拆成兩' + beat + '口令。第一' + beat + '在持拍側放低，第二' + beat + '往前上方送。',
  '同一拍分兩步練。先在正手邊放低，再往前上方送拍。',
)
drill(
  '單手反手抽球',
  [start, '開始'].map((word) => '從身體另一側的低處' + word + '，往前上方展開，停一下再回位。'),
  '從反手邊的低處往前上方送拍，停一下再回位。',
)
drill(
  '正手下手發球',
  '先空揮。手從髖部附近' + start + '，再往目標方向揮出，練完才加球。',
  '先空揮。手從髖部附近開始，再往目標方向揮出，練完才加球。',
)
drill(
  '正手丁克球',
  '先從身前往持拍側放低，再向前上方輕推。',
  '手在身前放低，往正手邊帶一點，再往前上方輕推。',
)
drill(
  '單手反手丁克球',
  '手往身體另一側帶一點，從身前低處輕推。',
  '手在身前放低，往反手邊帶一點，再往前上方輕推。',
)
for (const name of ['正手丁克球', '單手反手丁克球']) {
  drill(
    name,
    '縮小側向' + load + '的幅度。想像球在身前，從近處輕推就好。',
    '縮小側向拉拍的幅度。想像球在身前，從近處輕推就好。',
  )
  drill(
    name,
    '維持小幅度輕推，手腕到胸口下方就停，再回到' + zone + '。',
    '往前上方輕推，手腕保持在胸口下方，再回到預備位置。',
  )
  drill(
    name,
    '先在低處接近想像中的球，輕輕往前上方推，停一下再回位。',
    '想像球就在身前，從低處往前上方輕推，停一下再回位。',
  )
}
drill(
  '正手抽球',
  '正手從持拍側低處向前上方送，每次回到身前再開始。',
  '從正手邊的低處往前上方送拍，每次都讓手回到身前再開始。',
  reinforce,
)
drill(
  '單手反手抽球',
  [
    '單手' + backhand + '先越過中線，從另一側低處向前上方展開，每次送完再回位。',
    '單手反手先把拍子帶過身體中線，從另一側低處向前上方展開，每次送完再回位。',
  ],
  '單手握拍，先把拍子帶過身體中線，從反手邊的低處往前上方送拍，再回位。',
  reinforce,
)
drill(
  '正手下手發球',
  '正手' + serve + '從髖部附近向前上方帶，每次回到身前停一下。',
  '正手下手發球，球不落地就打。手從髖部附近往前上方帶，每次回到身前停一下。',
  reinforce,
)
drill(
  '正手丁克球',
  '維持短' + load + '，輕推後停一下再回到身前。',
  '小幅拉拍，輕推後停一下再回到身前。',
  reinforce,
)
drill(
  '單手反手丁克球',
  [
    '維持單手持' + beat + '，往另一側短' + load + '，輕推後回到身前。',
    '維持單手持' + beat + '，往另一邊小幅拉拍，輕推後回到身前。',
  ],
  '單手握拍，往反手邊小幅拉拍，輕推後回到身前。',
  reinforce,
)
aliases.set(
  '請搭檔左右交替送 10 球。以小幅' + load + '擋回中路，記錄移位後仍落在場內的球數。',
  '請搭檔左右交替送 10 球。以小幅拉拍擋回中路，記錄移位後仍落在場內的球數。',
)

// MatchSummary adds nameFor() and a full-width space. Keep both the player
// code and the optional 24-character name verbatim, even if it contains spaces.
const oldAdvice = '　先練短' + load + '擋回快速來球，逐次比較出界與穩定回球。'
const advice = '　先練習小幅拉拍，把快球擋回去，逐次比較出界與穩定回球。'
function key(detail: string) {
  if (detail.endsWith(oldAdvice)) {
    const name = detail.slice(0, -oldAdvice.length)
    if (/^[AB][12](?: .{1,24})?$/.test(name)) return name + advice
  }
  return aliases.get(detail) ?? detail
}

export function samePractice(a: string, b: string): boolean {
  return a === b || key(a) === key(b)
}
