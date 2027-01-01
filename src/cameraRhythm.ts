import type { CueId } from './coachCues'
import type { FormStroke } from './strokeReference'
import { beatOffsets, rhythmSchedule, type BeatKey, type RhythmMode } from './swingRhythm'

export type CameraBeat = {
  phase: 'count' | 'swing' | 'return' | 'feedback' | 'retry'
  step: number
  message?: CueId
}

// One cycle at a time. A delayed frame or a long voice prompt can stretch a
// cycle, but cannot bunch up cues or start another swing on a timer.
export function createCameraRhythm(stroke: FormStroke, mode: RhythmMode) {
  const keys = rhythmSchedule(stroke, mode)
    .slice(0, 4)
    .map(({ key }) => key)
  let state: CameraBeat | undefined
  let due = Infinity
  const spacing = beatOffsets[1] - beatOffsets[0]
  return {
    get current() {
      return state
    },
    get guiding() {
      return state?.phase === 'count' || state?.phase === 'swing'
    },
    begin(now: number, message: CueId) {
      state = { phase: 'count', step: 0, message }
      due = now + beatOffsets[0]
    },
    tick(now: number, playing: boolean): BeatKey | undefined {
      if (!state || playing || now + 1e-6 < due) return
      if (state.step === 4) {
        state = { phase: 'return', step: 0 }
        due = Infinity
        return
      }
      const step = state.step + 1
      state = { phase: 'swing', step }
      due = now + spacing
      return keys[step - 1]
    },
    interrupt() {
      if (this.guiding) {
        state = { phase: 'return', step: 0 }
        due = Infinity
      }
    },
    respond(message: CueId) {
      state = { phase: message === 'againPace' ? 'retry' : 'feedback', step: 0, message }
      due = Infinity
    },
  }
}
