import type { Hand } from './motion'
import type { FormStroke, Sample, SwingReport } from './strokeReference'

export type Comparison = {
  stroke: FormStroke
  hand: Hand
  report: SwingReport
  number: number
  source: 'clip' | 'live'
}
export type ComparisonProps = {
  comparison?: Comparison
  onCompare?: (value?: Comparison) => void
}

// A report is already assessed by inspectSwing. Only validate that both
// phases and their original time axes are intact, without grading it again.
function complete({ path, split, start, at }: SwingReport) {
  return (
    Number.isInteger(split) &&
    split >= 1 &&
    split <= path.length - 3 &&
    path[0].t === start &&
    path[path.length - 1].t === at &&
    path.every(
      (p, i) =>
        Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.t) && (!i || p.t > path[i - 1].t),
    )
  )
}

export function canCompare(report: SwingReport) {
  return !report.fix && report.checks.length > 0 && !report.checks.some((c) => c.fix) && complete(report)
}

export function sameSwing(current: SwingReport, reference: SwingReport) {
  // Ordinal numbers and timestamps may repeat in a different clip or session.
  return current === reference || current.path === reference.path
}

export function referenceFor(stroke: FormStroke, current: SwingReport, selected?: Comparison) {
  if (
    selected?.stroke === stroke &&
    !sameSwing(current, selected.report) &&
    canCompare(selected.report) &&
    complete(current)
  )
    return selected.report
}

const distance = (a: Sample, b: Sample) => Math.hypot(a.x - b.x, a.y - b.y)

// Preserve the chart's existing isolated-spike filter on each path separately.
// Keep the timestamp selectable but never interpolate through the missing point.
export function wristGaps(path: Sample[]) {
  const last = path.length - 1
  const skipped = path.map((p, i) => {
    if (!i || i === last) return false
    const jump = Math.min(distance(path[i - 1], p), distance(p, path[i + 1]))
    return jump > 0.42 && distance(path[i - 1], path[i + 1]) < 0.65 * jump
  })
  if (last > 1) {
    skipped[0] = !skipped[1] && distance(path[0], path[1]) > 0.95
    skipped[last] = !skipped[last - 1] && distance(path[last], path[last - 1]) > 0.95
  }
  return skipped
}

// Include the nearest recorded point and up to one neighbour on each side,
// even across the phase boundary. These are observed heights, not a statistical
// confidence interval. Never cross an omitted point to fill this window.
export type WristRange = { low: number; high: number }
function neighbourhood(path: Sample[], index: number, skipped: boolean[]): WristRange | undefined {
  let low = Infinity
  let high = -Infinity
  for (let i = Math.max(0, index - 1); i <= Math.min(index + 1, path.length - 1); i++) {
    if (skipped[i]) return
    const height = Math.round(100 * path[i].y)
    low = Math.min(low, height)
    high = Math.max(high, height)
  }
  return { low, high }
}

function timingContext(current?: WristRange, reference?: WristRange) {
  if (!current || !reference) return
  // If the observations move and the intervals overlap, varying the sampling
  // instant by a neighbouring frame can erase or reverse the displayed gap.
  const overlap = current.low <= reference.high && reference.low <= current.high
  const moving = current.low !== current.high || reference.low !== reference.high
  return { current, reference, sensitive: overlap && moving }
}

// A shared turn anchors the end of the takeback and the start of the send.
// Positions use torso lengths and positive x already denotes the paddle side.
// Apply the current hand's screen transform once to both paths when drawing.
export function compareAt(current: SwingReport, index: number, reference: SwingReport) {
  if (!current.path[index] || !complete(current) || !canCompare(reference) || sameSwing(current, reference))
    return
  const point = current.path[index]
  const loading = index <= current.split
  const turn = current.path[current.split].t
  const fraction = loading
    ? (point.t - current.start) / (turn - current.start)
    : (point.t - turn) / (current.at - turn)
  const { path, split } = reference
  const first = loading ? 0 : split
  const last = loading ? split : path.length - 1
  const t = path[first].t + fraction * (path[last].t - path[first].t)
  let right = first
  while (right < last && path[right].t < t - 1e-9) right++
  const left = right === first || Math.abs(path[right].t - t) < 1e-9 ? right : right - 1
  const skipped = wristGaps(path)
  const currentGaps = wristGaps(current.path)
  if (currentGaps[index] || skipped[left] || skipped[right]) return
  const a = path[left],
    b = path[right]
  const u = left === right ? 0 : (t - a.t) / (b.t - a.t)
  const x = a.x + (b.x - a.x) * u
  const y = a.y + (b.y - a.y) * u
  // Report the difference between the two displayed whole percentages.
  const difference = Math.round(point.y * 100) - Math.round(y * 100)
  // Preserve both synchronized positions, including the interpolated marker.
  // Only the surrounding context is based on the nearest recorded sample.
  const nearest = t - a.t <= b.t - t + 1e-9 ? left : right
  const timing = timingContext(
    neighbourhood(current.path, index, currentGaps),
    neighbourhood(path, nearest, skipped),
  )
  return { x, y, t, fraction, difference, timing }
}
