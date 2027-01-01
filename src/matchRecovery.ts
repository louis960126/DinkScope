import type { Point } from './court'

/** A measured cluster, in working-image pixels. These flags do not cross a
 * checkpoint and are never written into the normalized ball trace. */
export type Spot = Point & {
  time: number
  score: number
  diameter: number
  hue: number
  vivid?: boolean
  guarded?: boolean
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const maxGap = 0.15
const minColorScore = 0.48

export function confirmedRun(fresh: Spot[]) {
  const [a, b, c] = fresh
  return (
    !!c &&
    !!a.vivid &&
    !!b.vivid &&
    !!c.vivid &&
    Math.min(a.score, b.score, c.score) >= minColorScore &&
    c.time - a.time <= 0.18 &&
    distance(a, c) >= a.diameter * 1.5
  )
}

// A ball above the floor can project past the line at its image row,
// especially from the side. Don't seed a track out there. Allow a brief
// excursion from a measured in-court run, or a consistent run back into it.
export function supportedRun(
  tail: Spot[],
  fresh: Spot[],
  last: Spot | undefined,
  anchor: number,
  size: number,
  confirmed: boolean,
) {
  const first = fresh[0]
  const delay = last ? first.time - last.time : Infinity
  if (
    last?.vivid &&
    delay <= maxGap &&
    !confirmed &&
    (first.hue !== last.hue ||
      (first.score < 0.65 && Math.abs(Math.log(first.diameter / last.diameter)) > 0.7))
  )
    return false
  if (!fresh.some((p) => p.guarded)) return true
  if (confirmed && fresh.filter((p) => !p.guarded && p.vivid).length >= 2) return true
  if (
    !last ||
    last.hue !== 1 ||
    fresh.at(-1)!.time - anchor > 0.48 ||
    delay > maxGap ||
    distance(last, first) >= size * delay * 2.4 ||
    Math.abs(Math.log(first.diameter / last.diameter)) >= 0.7
  )
    return false
  return tail.includes(last) || confirmed || tail.slice(-3).every((p) => p.hue === 1 && p.score >= 0.6)
}

/** Preserve only actual, uncommitted sightings. Once an outgoing flight has
 * been confirmed, it can disambiguate a few earlier detections that were too
 * fast or partially hidden. Neither a position nor a time is interpolated. */
export function recoveryBuffer(size: number) {
  let recent: Spot[] = []
  function observe(time: number, spots: Spot[], cut: boolean) {
    if (cut) recent = []
    else recent = recent.filter((p) => time - p.time <= 0.4)
    for (const p of spots) if (p.vivid && p.score >= minColorScore) recent.push(p)
  }
  function recover(last: Spot, incoming: Spot[]) {
    const [q, next] = incoming
    if (!last.vivid || !q.vivid || incoming.length < 3) return
    const dt = q.time - last.time
    const chord = distance(last, q)
    if (dt <= 0.05 || dt > 0.22 || chord <= last.diameter * 3 || chord > size * dt * 2.4) return
    const ux = q.x - last.x,
      uy = q.y - last.y
    const vx = next.x - q.x,
      vy = next.y - q.y
    if (ux * vx + uy * vy <= 0.85 * chord * distance(q, next)) return
    const support = recent.filter((p) => {
      if (p.time <= last.time || p.time >= q.time || Math.abs(Math.log(p.diameter / last.diameter)) > 0.5)
        return false
      const k = (p.time - last.time) / dt
      return (
        distance(last, p) < size * (p.time - last.time) * 2.4 &&
        distance(q, p) < size * (q.time - p.time) * 2.4 &&
        Math.hypot(p.x - last.x - k * ux, p.y - last.y - k * uy) <
          Math.max(last.diameter * 0.82, chord * 0.11)
      )
    })
    if (!support.length || support.length > 4) return
    // Competing candidates on one frame, backwards movement, or a gap
    // between actual observations beyond the tracker limit all veto the join.
    let prev = last
    for (const p of support) {
      const gap = p.time - prev.time
      const step = distance(prev, p)
      if (
        gap <= 0 ||
        gap > maxGap ||
        step <= (0.45 * gap * chord) / dt ||
        step > size * gap * 2.4 ||
        (p.x - prev.x) * ux + (p.y - prev.y) * uy <= step * chord * 0.9
      )
        return
      prev = p
    }
    if (q.time - prev.time <= maxGap) incoming.unshift(...support)
  }
  return { observe, recover }
}
