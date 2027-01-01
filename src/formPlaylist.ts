// Each entry contains an app cue id, the situation it addresses and a pose index.
import type { CueId } from './coachCues'
import type { FormStroke } from './strokeReference'
import { guidedExamples } from './guidedSet.ts'
export type CoachLine = [CueId, string, 0 | 1 | 2]
// The spoken sequence has three cues. Contact is a separate, silent visual step.
export function cueStage(phase: CoachLine[2]) {
  return phase === 2 ? 3 : phase
}
const rhythm: CoachLine = ['niceSwing', '符合揮拍參考', 2]
export const motion: Record<FormStroke, CoachLine[]> = {
  forehand: [
    ['foreStart', '開始練正手', 0],
    ['foreSide', '拉拍方向偏了', 1],
    ['foreLow', '拉拍過高', 1],
    ['foreLift', '往上送拍不足', 2],
    ['turnTogether', '肩髖轉動不明顯', 1],
    ['turnFore', '正手轉身方向', 1],
    ['turnHip', '看見轉肩，髖部變化小', 1],
    ['turnThrough', '送拍後回位', 2],
    rhythm,
  ],
  backhand: [
    ['backStart', '開始練反手', 0],
    ['backSide', '拉拍沒過身體中線', 1],
    ['backLow', '拉拍過高', 1],
    ['backLift', '往上送拍不足', 2],
    ['turnTogether', '肩髖轉動不明顯', 1],
    ['turnBack', '反手轉身方向', 1],
    ['turnHip', '看見轉肩，髖部變化小', 1],
    ['turnThrough', '送拍後回位', 2],
    rhythm,
  ],
  serve: [
    ['serveStart', '開始練發球', 0],
    ['foreSide', '拉拍跨到另一側', 1],
    ['serveLow', '起手過高', 1],
    ['serveLift', '上揮幅度不足', 2],
    ['turnServe', '想加強發球力量時', 2],
    ['resetHand', '揮完沒回位', 0],
    rhythm,
  ],
  dink: [
    ['dinkStart', '開始練丁克球', 0],
    ['dinkSide', '拉拍跨到另一側', 1],
    ['dinkSmall', '拉拍太大', 1],
    ['dinkLift', '輕推幅度不足', 2],
    ['dinkFinish', '收拍過高', 2],
    ['turnDink', '轉身幅度較大', 1],
    ['quietDink', '穩住重心', 2],
    rhythm,
  ],
  backDink: [
    ['backDinkStart', '開始練反手丁克', 0],
    ['backDinkSide', '從正手邊開始', 1],
    ['dinkSmall', '拉拍太大', 1],
    ['dinkLift', '輕推幅度不足', 2],
    ['dinkFinish', '收拍過高', 2],
    ['turnDink', '轉身幅度較大', 1],
    ['quietDink', '穩住重心', 2],
    rhythm,
  ],
}
// Keep each introductory cue with the pose it describes, including while seeking.
type IntroCue = [CueId, 1 | 2]
export const followIntro: Record<FormStroke, readonly [IntroCue, IntroCue]> = {
  forehand: [
    ['turnFore', 1],
    ['turnTogether', 1],
  ],
  backhand: [
    ['turnBack', 1],
    ['turnTogether', 1],
  ],
  serve: [
    ['serveStart', 1],
    ['turnServe', 2],
  ],
  dink: [
    ['dinkSide', 1],
    ['quietDink', 2],
  ],
  backDink: [
    ['backDinkSide', 1],
    ['quietDink', 2],
  ],
}
// The preview is independent of the live correction queue and uses only local clips.
export const turnPreview: Record<FormStroke, readonly [CueId, 1 | 2][]> = {
  forehand: [followIntro.forehand[1], followIntro.forehand[0], ['turnThrough', 2]],
  backhand: [followIntro.backhand[1], followIntro.backhand[0], ['turnThrough', 2]],
  serve: followIntro.serve,
  dink: [['dinkStart', 1], followIntro.dink[1]],
  backDink: [['backDinkStart', 1], followIntro.backDink[1]],
}
export const setup: CoachLine[] = [
  ['startForm', '開始前', 0],
  ['readyLow', '持拍手太低', 0],
  ['readyHigh', '持拍手太高', 0],
  ['centerHand', '持拍手偏向一側', 0],
  ['resetHand', '揮完沒回位', 0],
]
export const stanceLines: CoachLine[] = [
  ['feetReady', '雙腳靠太近', 0],
  ['feetNarrow', '站距太寬', 0],
  ['feetFrame', '雙腳沒入鏡', 0],
  ['feetFront', '站位偏斜', 0],
]
export const framing: CoachLine[] = [
  ['front', '身體朝向不對', 0],
  ['single', '畫面中有其他人', 0],
  ['closer', '站得太遠', 0],
  ['bothHips', '肩或腰沒拍全', 0],
  ['upper', '持拍手看不清楚', 0],
]
export function guidedList(stroke: FormStroke): CoachLine[] {
  const labels = ['開練提醒', '第一拍', '第二拍', '第三拍', '第四拍', '第五拍', '收操']
  return guidedExamples(stroke, false).map((key, i) => [key, labels[i], i === 6 ? 2 : 0])
}
export const playlists = [
  ...Object.values(motion),
  setup,
  framing,
  stanceLines,
  ...(Object.keys(motion) as FormStroke[]).map(guidedList),
]
