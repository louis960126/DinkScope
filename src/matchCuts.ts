import type { MatchReport } from './matchSkill'

type Range = { start: number; end: number }
export type MatchCut = Range & { rally: number; hits: number; label: string }

export function matchCuts(
  report: Pick<MatchReport, 'rallies' | 'shots'>,
  data: Range & { sourceDuration: number },
  player = 0,
): MatchCut[] {
  const involved = new Set<number>()
  if (player) for (const s of report.shots) if (s.id === player && s.rally > 0) involved.add(s.rally)
  const first = Math.max(0, data.start)
  const last = Math.min(data.end, data.sourceDuration)
  const cuts: MatchCut[] = []
  report.rallies.forEach((r, i) => {
    const rally = i + 1
    if (
      (player && !involved.has(rally)) ||
      r.hits < 2 ||
      !(first <= r.start && r.start < r.end && r.end <= last)
    )
      return
    const start = Math.max(first, r.start - 0.5)
    const end = Math.min(last, r.end + 0.5)
    if (end - start >= 0.25) cuts.push({ start, end, rally, hits: r.hits, label: r.label })
  })
  return cuts.sort((a, b) => a.start - b.start || a.rally - b.rally)
}

// Input is the ordered output of matchCuts. Auto-pick only complete exchanges.
// Explicit selections never get silently trimmed or dropped.
export function planCuts(cuts: readonly MatchCut[], selection?: ReadonlySet<number>) {
  const ranges: Range[] = []
  const selected = new Set<number>()
  let length = 0
  for (const { start, end, rally } of cuts) {
    if (selection && !selection.has(rally)) continue
    const prev = ranges.at(-1)
    const extra = Math.max(0, end - Math.max(start, prev?.end ?? start))
    if (!selection && length + extra > 90.000001) continue
    selected.add(rally)
    length += extra
    if (prev && prev.end >= start) prev.end = Math.max(prev.end, end)
    else ranges.push({ start, end })
  }
  return { ranges, selected, length, tooLong: length > 90.000001 }
}
