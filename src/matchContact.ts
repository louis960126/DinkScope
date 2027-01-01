import type { Athlete, BallPoint, MatchConfig } from './matchTypes'

/** A short impact measured in source seconds. Strength is normalized to [0,1].
 * No audio samples are retained, and a peak alone can never create a contact. */
export type HitPeak = { time: number; strength: number }

export function localImpact(peaks?: readonly HitPeak[]) {
  const valid = (peaks ?? [])
    .filter((p) => Number.isFinite(p.time) && p.time >= 0 && p.strength > 0 && p.strength <= 1)
    .sort((a, b) => a.time - b.time)
  return (t: number) => {
    let lo = 0,
      hi = valid.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (valid[mid].time < t - 0.1) lo = mid + 1
      else hi = mid
    }
    // A single maximum prevents echoes or a rapid cluster of unrelated
    // impacts from accumulating votes. Allow for modest sound travel time.
    let best = 0
    for (let k = lo; k < valid.length && valid[k].time <= t + 0.125; k++) {
      const p = valid[k]
      const lag = Math.abs(p.time - t - 0.015)
      best = Math.max(best, p.strength * Math.max(0, 1 - lag / 0.11))
    }
    return best
  }
}

/** A short tangent can curve slightly, but cannot teleport to a different
 * bright object and back. Account for pixel quantization on distant balls. */
export function coherentLeg(config: MatchConfig, path: BallPoint[], a: number, b: number) {
  const { width: w, height: h } = config
  const size = Math.max(w, h)
  const length = (p: BallPoint, q: BallPoint) => Math.hypot((p.x - q.x) * w, (p.y - q.y) * h)
  let travel = 0
  for (let i = a + 1; i <= b; i++) {
    const p = path[i - 1],
      q = path[i]
    const dt = q.time - p.time
    const step = length(p, q)
    if (dt <= 0 || dt > 0.15 || p.segment !== q.segment || step > 2.4 * dt * size) return false
    travel += step
  }
  return travel <= length(path[a], path[b]) * 1.4 + Math.max(size * 0.004, 2)
}

// A ball can become visible only after leaving a player's silhouette.
// Does the observed launch tangent lead back to a measured wrist or paddle?
// Use this ray only as evidence, never to insert synthetic ball positions.
export function leavesHand(config: MatchConfig, a: BallPoint, b: BallPoint, player: Athlete) {
  const { width: w, height: h } = config
  const dx = (b.x - a.x) * w,
    dy = (b.y - a.y) * h
  const len = Math.hypot(dx, dy)
  const height = player.box.h * h
  if (len < Math.max(4, 0.2 * height) || b.time - a.time < 0.06) return false
  const near = (p: { x: number; y: number }, reach: number) => {
    const x = (a.x - p.x) * w,
      y = (a.y - p.y) * h
    const behind = (dx * x + dy * y) / len
    return (
      behind > 0 &&
      behind < height * 0.68 &&
      behind * (b.time - a.time) < len * 0.2 &&
      Math.abs(dx * y - dy * x) < len * height * reach
    )
  }
  return !!(
    (player.paddle && player.paddle.score >= 0.6 && near(player.paddle, 0.13)) ||
    player.wrists?.some((p) => near(p, 0.2))
  )
}

/** A rising return can point "behind" the hitter for the first few frames.
 * Require a sustained, same-track arc travelling into the other half. */
export function directedFlight(config: MatchConfig, path: BallPoint[], start: number, far: boolean) {
  const p = path[start]
  let good = 0
  for (let i = start + 1; i < path.length; i++) {
    const q = path[i],
      prev = path[i - 1]
    const dt = q.time - p.time
    if (dt > 0.95 || !coherentLeg(config, path, i - 1, i)) break
    if (q.score >= 0.6) good++
    if (dt <= 0.18 && !coherentLeg(config, path, start, i)) return false
    if (dt < (far ? 0.34 : 0.2) || good < 6) continue
    if ((q.y - p.y) * (far ? 1 : -1) < 0.035 || (q.y - prev.y) * (far ? 1 : -1) < 0) continue
    if (
      Math.hypot((q.x - p.x) * config.width, (q.y - p.y) * config.height) >
      0.105 * Math.max(config.width, config.height)
    )
      return true
  }
  return false
}
