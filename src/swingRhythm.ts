import type { FormStroke } from './strokeReference'

export type RhythmMode = 'words' | 'numbers' | 'off'
export const beatWords = {
  draw: '拉拍',
  low: '放低',
  hit: '擊球',
  send: '送拍',
  soft: '輕推',
  reset: '回位',
  one: '一',
  two: '二',
  three: '三',
  four: '四',
} as const
export type BeatKey = keyof typeof beatWords

// The ready drawing is shared with recovery. It is not a counted fifth beat.
export const beatFrames = [1, 2, 3, 0] as const
export const secondsPerSwing = 6
export const swingsPerSet = 5
export const beatOffsets = [1.8, 2.8, 3.8, 4.8] as const
const countKeys = ['one', 'two', 'three', 'four'] as const
export function actionKeys(stroke: FormStroke) {
  return [
    stroke === 'serve' ? 'low' : 'draw',
    'hit',
    stroke === 'dink' || stroke === 'backDink' ? 'soft' : 'send',
    'reset',
  ] as const
}

export function rhythmAt(seconds: number) {
  // Integer milliseconds keep a seek to e.g. 16.8 exactly on the spoken step.
  const elapsed = Math.round(seconds * 1000)
  if (elapsed < 0 || elapsed >= swingsPerSet * secondsPerSwing * 1000) return { swing: 0, step: 0, frame: 0 }
  const swing = Math.floor(elapsed / (secondsPerSwing * 1000)) + 1
  const phase = elapsed % (secondsPerSwing * 1000)
  const step = beatOffsets.filter((at) => phase >= Math.round(at * 1000)).length
  return { swing, step, frame: step ? beatFrames[step - 1] : 0 }
}

export function rhythmSchedule(stroke: FormStroke, mode: RhythmMode) {
  const cues: { at: number; key: BeatKey }[] = []
  if (mode === 'off') return cues
  const keys = mode === 'numbers' ? countKeys : actionKeys(stroke)
  for (let i = 0; i < swingsPerSet; i++)
    keys.forEach((key, j) => cues.push({ at: i * secondsPerSwing + beatOffsets[j], key }))
  return cues
}
