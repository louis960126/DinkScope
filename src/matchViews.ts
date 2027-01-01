import { matchTransform, type Corners } from './court'
export type CourtSample = { time: number; corners: Corners }
export type CourtSection = { start: number; end: number; samples: CourtSample[] }

// Compare lines that remain visible when the near baseline leaves the frame.
function marks(c: Corners) {
  const t = matchTransform(c)!
  return [c[0], c[1], t.image(20, 29), t.image(0, 29)]
}
function difference(a: Corners, b: Corners) {
  const x = marks(a),
    y = marks(b)
  const scale = Math.abs(Math.log((x[2].x - x[3].x) / (y[2].x - y[3].x)))
  const shift = x.reduce((sum, p, i) => sum + Math.hypot(p.x - y[i].x, p.y - y[i].y), 0) / 4
  return Math.max(scale, shift * 3)
}
export function cameraCut(a: CourtSample, b: CourtSample) {
  return difference(a.corners, b.corners) > 0.14
}
export function courtSections(rows: CourtSample[], start: number, end: number): CourtSection[] {
  const groups: CourtSample[][] = []
  for (const r of rows) {
    const last = groups.at(-1),
      prev = last?.at(-1)
    if (!prev || !last || cameraCut(prev, r) || r.time - prev.time > 3.2) groups.push([r])
    else last.push(r)
  }
  const runs: CourtSample[][] = []
  for (const group of groups) {
    if (group.length < 2 || group.at(-1)!.time - group[0].time < 0.6) continue
    const prev = runs.at(-1)
    if (prev && !cameraCut(prev.at(-1)!, group[0]) && group[0].time - prev.at(-1)!.time <= 3.2)
      prev.push(...group)
    else runs.push(group)
  }
  return runs
    .map((samples, i) => {
      const a = samples[0].time,
        b = samples.at(-1)!.time
      const before = runs[i - 1]?.at(-1)?.time,
        after = runs[i + 1]?.[0].time
      return {
        // Padding into an unverified transition can initialize the ball tracker
        // on a blur or a player from the previous shot. Stay inside both anchors.
        start: before === undefined && a - start < 2 ? start : a,
        end: after === undefined && end - b < 2 ? end : b,
        samples,
      }
    })
    .filter((r) => r.end - r.start >= 1)
}
export function zoomSamples(samples: CourtSample[]) {
  if (samples.length < 3) return
  // Demand sustained movement rather than following a single inaccurate fit.
  const first = samples.slice(0, 2),
    last = samples.slice(-2)
  const moved = first.every((a) => last.every((b) => difference(a.corners, b.corners) > 0.045))
  const mid = samples.slice(1, -1).filter((x) => difference(first[0].corners, x.corners) > 0.07)
  if (!moved && mid.length < 2) return
  return samples
}
export function courtAt(samples: CourtSample[] | undefined, time: number, fallback: Corners) {
  if (!samples?.length) return fallback
  const i = samples.findIndex((s) => s.time >= time)
  if (i < 0) return samples.at(-1)!.corners
  if (i === 0) return samples[0].corners
  const a = samples[i - 1],
    b = samples[i],
    r = (time - a.time) / (b.time - a.time)
  const result = a.corners.map((p, j) => ({
    x: p.x + r * (b.corners[j].x - p.x),
    y: p.y + r * (b.corners[j].y - p.y),
  })) as Corners
  return matchTransform(result) ? result : fallback
}
export class ChangedView extends Error {
  constructor(readonly sections: CourtSection[]) {
    super('偵測到鏡位變化。請選一段分析，避免混用不同鏡位的球場位置。')
  }
}
