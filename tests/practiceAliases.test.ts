import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextDrill } from '../src/formPractice'
import { matchAbility } from '../src/matchAbility'
import type { MatchPlayer } from '../src/matchSkill'
import { samePractice } from '../src/practiceAliases'
import { parseBackup } from '../src/restore'
import { formNames, strokes } from '../src/strokeReference'

const fix = '慢練 5 次，專注同一個修正。'
const repeat = '慢練 5 次，試著讓每次的路徑一致。'
const oldDink = '正手丁克球。維持短\u5f15\u62cd，輕推後停一下再回到身前。' + repeat
const newDink = nextDrill('dink').detail

function equivalent(before: string, after: string) {
  assert.notEqual(before, after)
  assert.ok(samePractice(before, after), before)
  assert.ok(samePractice(after, before), after)
}

test('匯入第 1 版備份後能辨識相同的待練項目，保留原始內容與心得', () => {
  const date = '2026-12-19T12:00:00.000Z'
  const notes = '教練說「\u5f15\u62cd」這個字請照原文保留。'
  const input = {
    version: 1,
    exportedAt: date,
    player: { id: 'p1', name: '阿明', hand: 'right' },
    clips: [],
    grades: [],
    practice: [{ id: 'd1', player: 'p1', date, title: '正手丁克球・穩定練習', detail: oldDink, notes }],
  }
  const [drill] = parseBackup(JSON.stringify(input)).practice
  equivalent(drill.detail, newDink)
  assert.equal(drill.detail, oldDink)
  assert.equal(drill.notes, notes)
})

test('五種球路各自比對舊版動作修正，保留球種及修正項目', () => {
  for (const stroke of strokes) {
    const label = formNames[stroke] + '。'
    equivalent(
      label + '持拍手回到身前中間，停穩後才向側面\u5f15\u62cd。' + fix,
      nextDrill(stroke, 'centerHand').detail,
    )
    if (stroke === 'dink' || stroke === 'backDink') {
      equivalent(
        label + '縮小側向\u5f15\u62cd的幅度。想像球在身前，從近處輕推就好。' + fix,
        nextDrill(stroke, 'dinkSmall').detail,
      )
    }
  }
  equivalent(
    '正手抽球。這組只練低球。向持拍側\u5f15\u62cd，手放到腰部附近，再往前上方帶。' + fix,
    nextDrill('forehand', 'foreLow').detail,
  )
  equivalent(
    '單手反手抽球。從身體另一側的低處\u8d77\u52d5，往前上方展開，停一下再回位。' + fix,
    nextDrill('backhand', 'backLift').detail,
  )
  equivalent(
    '正手下手發球。先空揮。手從髖部附近\u8d77\u52d5，再往目標方向揮出，練完才加球。' + fix,
    nextDrill('serve', 'serveLow').detail,
  )
})

test('單手反手及發球的穩定練習接受先前的完整預設文案', () => {
  equivalent(
    '單手反手抽球。單手\u53cd\u62cd先越過中線，從另一側低處向前上方展開，每次送完再回位。' + repeat,
    nextDrill('backhand').detail,
  )
  equivalent(
    '正手下手發球。正手\u7a7a\u4e2d\u767c\u7403從髖部附近向前上方帶，每次回到身前停一下。' + repeat,
    nextDrill('serve').detail,
  )
})

test('正手上送拆成同一拍的兩步，丁克收拍保持在胸口下方', () => {
  const lift = nextDrill('forehand', 'foreLift')
  assert.equal(lift.focus, '同一拍分兩步練。先在正手邊放低，再往前上方送拍。')
  equivalent(
    '正手抽球。把正手拆成兩\u62cd口令。第一\u62cd在持拍側放低，第二\u62cd往前上方送。' + fix,
    lift.detail,
  )
  for (const stroke of ['dink', 'backDink'] as const) {
    const finish = nextDrill(stroke, 'dinkFinish')
    assert.equal(finish.focus, '往前上方輕推，手腕保持在胸口下方，再回到預備位置。')
    const before =
      formNames[stroke] + '。維持小幅度輕推，手腕到胸口下方就停，再回到\u9810\u5099\u5340。' + fix
    equivalent(before, finish.detail)
    assert.ok(!samePractice(before, nextDrill(stroke, 'dinkLift').detail))
    assert.ok(!samePractice(before + '手放鬆', finish.detail + '手放鬆'))
  }
})

test('反手丁克兩個舊版都能與新版互相比對，正手丁克仍為獨立練習', () => {
  const first = '單手反手丁克球。維持單手持\u62cd，往另一側短\u5f15\u62cd，輕推後回到身前。' + repeat
  const second = '單手反手丁克球。維持單手持\u62cd，往另一邊小幅拉拍，輕推後回到身前。' + repeat
  const current = nextDrill('backDink')
  assert.equal(current.focus, '單手握拍，往反手邊小幅拉拍，輕推後回到身前。')
  equivalent(first, second)
  equivalent(first, current.detail)
  equivalent(second, current.detail)
  assert.ok(!samePractice(second, newDink))
  assert.ok(!samePractice(second.replace('5', '8'), current.detail.replace('5', '8')))
})

test('各球種保留正反手方向和修正項目，兩版使用過的動作都可查重', () => {
  const drills = [
    ['forehand', 'foreSide', '先在持拍側停一下，確認手臂沒有越過身體中線，再向前送。'],
    ['serve', 'foreSide', '先在持拍側停一下，確認手臂沒有越過身體中線，再向前送。'],
    ['backhand', 'backSide', '轉肩時把持拍手帶到身體另一側，停一下再向外展開。'],
    ['forehand', 'foreLow', '這組只練低球。向持拍側拉拍，手放到腰部附近，再往前上方帶。'],
    ['backhand', 'backLow', '這組只練低球。先轉肩，手在另一側放低，再往前上方送。'],
    ['backhand', 'backLift', '從身體另一側的低處開始，往前上方展開，停一下再回位。'],
    ['dink', 'dinkSide', '先從身前往持拍側放低，再向前上方輕推。'],
    ['backDink', 'backDinkSide', '手往身體另一側帶一點，從身前低處輕推。'],
    ['dink', 'dinkLift', '先在低處接近想像中的球，輕輕往前上方推，停一下再回位。'],
    ['backDink', 'dinkLift', '先在低處接近想像中的球，輕輕往前上方推，停一下再回位。'],
    ['forehand', undefined, '正手從持拍側低處向前上方送，每次回到身前再開始。'],
    ['backhand', undefined, '單手反手先把拍子帶過身體中線，從另一側低處向前上方展開，每次送完再回位。'],
  ] as const
  for (const [stroke, cue, focus] of drills) {
    const old = formNames[stroke] + '。' + focus + (cue ? fix : repeat)
    const current = nextDrill(stroke, cue)
    equivalent(old, current.detail)
    if (cue !== 'dinkLift') assert.match(current.focus, stroke.startsWith('back') ? /反手邊/ : /正手邊/)
    for (const [other, issue] of drills) {
      assert.equal(samePractice(old, nextDrill(other, issue).detail), stroke === other && cue === issue)
    }
  }
})

test('分項能力練習不帶球員前綴，其他項目仍分開', () => {
  const player: MatchPlayer = {
    id: 1,
    hits: 0,
    rallies: 0,
    level: null,
    range: null,
    confidence: '不足',
    metrics: [],
    reasons: [],
    advice: '',
    evidence: [],
  }
  const before = '請搭檔左右交替送 10 球。以小幅\u5f15\u62cd擋回中路，記錄移位後仍落在場內的球數。'
  for (const row of matchAbility(player, 'doubles', false)) {
    if (row.id === 'pressure') equivalent(before, row.drill)
    else assert.ok(!samePractice(before, row.drill))
  }
})

test('比賽回顧須符合球員代碼、原名、全形空格與完整建議', () => {
  const before = '　先練短\u5f15\u62cd擋回快速來球，逐次比較出界與穩定回球。'
  const after = '　先練習小幅拉拍，把快球擋回去，逐次比較出界與穩定回球。'
  for (const name of ['A1', 'A2 阿明', 'B1 小　莉', 'B2 ' + '球'.repeat(24)]) {
    equivalent(name + before, name + after)
  }
  for (const other of ['', 'A 隊', 'C1', 'B3', 'A1 ' + '球'.repeat(25), '教練']) {
    assert.ok(!samePractice(other + before, other + after))
  }
  assert.ok(!samePractice('A1' + before, 'B1' + after))
  assert.ok(!samePractice('A1 小明' + before, 'A1 大明' + after))
  assert.ok(!samePractice('A1' + before.trim(), 'A1' + after.trim()))
  assert.ok(!samePractice('A1' + before + '\n', 'A1' + after + '\n'))
})

test('僅完整範本可跨版本比對，自訂內容、次數、空白或標點有差異就保留兩筆', () => {
  assert.ok(samePractice('我的\u5f15\u62cd練習', '我的\u5f15\u62cd練習'))
  assert.ok(!samePractice('我的\u5f15\u62cd練習', '我的拉拍練習'))
  for (const custom of [
    (s: string) => '自訂 ' + s,
    (s: string) => s + ' ',
    (s: string) => s + '\n',
    (s: string) => s + '請多練兩次。',
    (s: string) => s.replace('5', '6'),
    (s: string) => s.slice(0, -1),
  ]) {
    assert.ok(!samePractice(custom(oldDink), custom(newDink)))
    assert.ok(!samePractice(custom(oldDink), newDink))
  }
  assert.ok(!samePractice(oldDink, nextDrill('backDink').detail))
  assert.ok(!samePractice(oldDink, nextDrill('dink', 'dinkSmall').detail))
})
