import type { CueId } from './coachCues'
import type { FormStats } from './strokeCoach'
import type { FormStroke } from './strokeReference'

const first: Record<FormStroke, CueId> = {
  forehand: 'oneFore',
  backhand: 'oneBack',
  serve: 'oneServe',
  dink: 'oneDink',
  backDink: 'oneReverse',
}
const later: CueId[] = ['countTwo', 'countThree', 'countFour', 'countFive']
export function countCue(stroke: FormStroke, completed: number): CueId | undefined {
  if (completed === 0) return first[stroke]
  return later[completed - 1]
}

// Close with one actionable cue, prioritising the last attempt. A recurring
// issue that was just corrected on the final attempt needs no repeat.
export function guidedClosing(stats: FormStats, spoken?: CueId): CueId[] {
  if (stats.attempts !== 5) return ['timedOut']
  if (stats.clean === 5) return ['fiveClean']
  const recent = stats.recent.slice(-5)
  const last = recent.at(-1)?.fix
  if (last) return last === spoken ? ['fiveDone'] : [last, 'fiveDone']
  const repeated = recent
    .slice(0, -2)
    .map((r) => r.fix)
    .filter((k): k is CueId => !!k && k !== recent.at(-2)?.fix)
  const most = repeated
    .filter((k) => (stats.errors[k] ?? 0) >= 2)
    .sort((a, b) => (stats.errors[b] ?? 0) - (stats.errors[a] ?? 0))[0]
  return most ? ['fiveDone', 'lastTip', most] : ['fiveDone']
}

export function guidedExamples(stroke: FormStroke, full: boolean): CueId[] {
  return [full ? 'guidedFull' : 'guidedStart', first[stroke], ...later, 'fiveDone']
}
