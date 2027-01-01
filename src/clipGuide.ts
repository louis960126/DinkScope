import type { SwingReport } from './strokeReference'

export type GuideFrame = {
  report: SwingReport
  number: number
  stage: 0 | 1 | 2
  activeStep: 0 | 1 | 2 | undefined
  progress: number
  phase: '拉拍' | '轉折' | '送拍' | '結束' | '片段外'
  inside: boolean
  turn: number
}

// Sync only the two measured phases. The reference is an illustration,
// never a source of landmarks, a contact timestamp, or a personal baseline.
export function guideFrame(
  recent: readonly SwingReport[],
  total: number,
  time: number,
): GuideFrame | undefined {
  if (!Number.isFinite(time)) return
  let best = Infinity
  let winner: GuideFrame | undefined
  for (const [index, report] of recent.entries()) {
    const { start, at, split, path } = report
    const turn = path[split]?.t
    if (!(Number.isFinite(start) && Number.isFinite(at) && start < turn && turn < at)) continue
    const distance = Math.max(start - time, time - at, 0)
    if (distance >= best) continue
    best = distance
    // Seek times in a video can differ at the sub-millisecond scale.
    const eps = 0.001
    const inside = distance <= eps
    let stage: 0 | 1 | 2, progress: number, phase: GuideFrame['phase']
    if (time < turn - eps) {
      stage = 0
      progress = Math.max(0, (time - start) / (turn - start))
      phase = '拉拍'
    } else if (time < at - eps) {
      stage = 1
      progress = Math.max(0, (time - turn) / (at - turn))
      phase = time <= turn + eps ? '轉折' : '送拍'
    } else {
      stage = 2
      progress = 1
      phase = '結束'
    }
    winner = {
      report,
      number: total - recent.length + index + 1,
      turn,
      inside,
      activeStep: !inside ? undefined : stage === 0 ? 0 : time <= turn + eps && stage === 1 ? 1 : 2,
      stage,
      progress,
      phase: inside ? phase : '片段外',
    }
    if (!distance) break
  }
  return winner
}

// A middle illustration makes the stroke readable, even if ball contact
// cannot be detected in the player's clip. The three seek points and
// measured wrist phases stay unchanged.
export function demonstrationPose({ stage, progress }: Pick<GuideFrame, 'stage' | 'progress'>) {
  if (stage === 0) return progress < 0.5 ? 0 : 1
  if (stage === 2) return 3
  return progress < 0.25 ? 1 : progress < 0.7 ? 2 : 3
}
