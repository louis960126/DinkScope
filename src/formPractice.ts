import { coachCues, type CueId } from './coachCues'
import { formNames, type FormStroke } from './strokeReference'
import type { FormStats } from './strokeCoach'

const corrections: Partial<Record<CueId, string>> = {
  turnTogether: '手先留在身前。拉拍時肩膀和髖部一起轉，再往前上方送拍。',
  turnFore: '先核對持拍手。往正手邊拉拍，讓沒拿拍的肩膀朝向來球。',
  turnBack: '先核對持拍手。往反手邊拉拍，讓拿拍的肩膀朝向來球。',
  turnHip: '放鬆站穩，拉拍時讓髖部跟著肩膀自然轉動，不必勉強轉到底。',
  turnDink: '在身前輕推直線丁克，保持平衡，轉身和拉拍幅度都小一點。',
  feetReady: '面向鏡頭，雙腳打開到比肩膀略寬，站穩再開始。',
  feetNarrow: '雙腳稍微往內收，站得比肩膀略寬，輕推後回到原位。',
  feetFront: '先面向鏡頭，雙腳大致平行，站穩再輕推。',
  feetFrame: '調整手機位置，從肩膀到雙腳都要拍到。近拍時可關閉站距檢查。',
  readyLow: '先把持拍手從腿旁抬到腰和胸口之間，停穩後再出手。',
  readyHigh: '讓肩膀放鬆，持拍手降到胸口下方，停穩後再出手。',
  centerHand: '持拍手回到身前中間，停穩後才向側面拉拍。',
  foreSide: '拉拍時讓手留在正手邊，別跨過身體中線，再往前上方送拍。',
  backSide: '先轉肩，把握拍的手帶過身體中線，從反手邊往前上方送拍。',
  foreLow: '往正手邊拉拍，把手放低到腰部附近，再往前上方送拍。',
  backLow: '先轉肩，往反手邊拉拍。手放低後再往前上方送拍。',
  foreLift: '同一拍分兩步練。先在正手邊放低，再往前上方送拍。',
  backLift: '從反手邊的低處往前上方送拍，停一下再回位。',
  serveLow: '先空揮。手從髖部附近開始，再往目標方向揮出，練完才加球。',
  serveLift: '先找低起點，把揮拍方向從平推改成往前上方帶，送完再回位。',
  dinkSide: '手在身前放低，往正手邊帶一點，再往前上方輕推。',
  backDinkSide: '手在身前放低，往反手邊帶一點，再往前上方輕推。',
  dinkSmall: '縮小側向拉拍的幅度。想像球在身前，從近處輕推就好。',
  dinkFinish: '往前上方輕推，手腕保持在胸口下方，再回到預備位置。',
  dinkLift: '想像球就在身前，從低處往前上方輕推，停一下再回位。',
}
const reinforce: Record<FormStroke, string> = {
  forehand: '從正手邊的低處往前上方送拍，每次都讓手回到身前再開始。',
  backhand: '單手握拍，先把拍子帶過身體中線，從反手邊的低處往前上方送拍，再回位。',
  serve: '正手下手發球，球不落地就打。手從髖部附近往前上方帶，每次回到身前停一下。',
  dink: '小幅拉拍，輕推後停一下再回到身前。',
  backDink: '單手握拍，往反手邊小幅拉拍，輕推後回到身前。',
}
export function nextDrill(stroke: FormStroke, fix?: CueId) {
  const focus = (fix && corrections[fix]) || reinforce[stroke]
  const label = formNames[stroke]
  const repeat = fix ? '慢練 5 次，專注同一個修正。' : '慢練 5 次，試著讓每次的路徑一致。'
  return {
    title: label + (fix ? '・動作修正' : '・穩定練習'),
    focus,
    repeat,
    detail: label + '。' + focus + repeat,
  }
}
export function focusList(data: FormStats) {
  return (Object.keys(data.errors) as CueId[])
    .filter((key) => (data.errors[key] ?? 0) > 0)
    .sort((a, b) => data.errors[b]! - data.errors[a]!)
    .map((key) => ({
      key,
      label: coachCues[key],
      count: data.errors[key]!,
      index: data.recent.map((r) => r.fix).lastIndexOf(key),
    }))
}
