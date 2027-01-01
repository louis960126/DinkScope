import type { Point, CourtTransform } from './court'
import type { Athlete, BallEvent, BallPoint, Lineup, MatchData } from './matchTypes'
import { coherentLeg } from './matchContact'

// A single long step after several almost stationary samples is a jump to
// another object, even if the aggregate tangent has the speed of a real shot.
export function spike(ps: BallPoint[], a: number, b: number, w: number, h: number) {
  if (b - a < 2) return false
  let fastest = 0,
    sumSpeed = 0,
    longest = 0
  for (let i = a + 1; i <= b; i++) {
    const p = ps[i],
      q = ps[i - 1]
    const len = Math.hypot((p.x - q.x) * w, (p.y - q.y) * h)
    const speed = len / (p.time - q.time)
    sumSpeed += speed
    fastest = Math.max(fastest, speed)
    longest = Math.max(longest, len)
  }
  return longest > 0.045 * Math.max(w, h) && fastest > (5 * (sumSpeed - fastest)) / (b - a - 1)
}
type Track = {
  data: MatchData
  points: BallPoint[]
  lineups: Lineup[]
  court?: CourtTransform
  breaks: { time: number }[]
}
export type Response = BallEvent & { bridged?: boolean; assigned?: boolean; added?: boolean }
function lower(items: { time: number }[], t: number) {
  let a = 0,
    b = items.length
  while (a < b) {
    const m = (a + b) >>> 1
    if (items[m].time < t) a = m + 1
    else b = m
  }
  return a
}
const far = (p: Point) => p.y < 22
const depth = (p: Point) => Math.min(p.y, 44 - p.y)
const len = (m: Track, a: Point, b: Point) =>
  Math.hypot((a.x - b.x) * m.data.width, (a.y - b.y) * m.data.height)
const interrupted = (m: Track, a: number, b: number) => {
  const pause = m.breaks[lower(m.breaks, a)]
  return !!pause && pause.time < b
}
// Use actual observations only. A projected landing identifies the receiving
// half, never an individual when two partners could have reached the ball.
function receiver(m: Track, ground: Point, hit: Point, t: number) {
  const ids = new Map<number, { player: Athlete; count: number; hand: boolean }>()
  for (let i = lower(m.lineups, t - 0.18); i < m.lineups.length && m.lineups[i].time <= t + 0.18; i++) {
    const row = m.lineups[i]
    if (interrupted(m, Math.min(t, row.time), Math.max(t, row.time))) continue
    for (const p of row.players) {
      if (p.score < 0.55 || row.players.some((x) => x !== p && x.id === p.id)) continue
      const g = p.court ?? m.court?.project(p.feet)
      if (!g || far(g) !== far(ground) || Math.abs(ground.x - g.x) > 7.5 || Math.abs(ground.y - g.y) > 16)
        continue
      const h = p.box.h * m.data.height
      const level = (p.feet.y - hit.y) / p.box.h
      if (h < 16 || level < 0.13 || level > 1.18 || Math.abs(p.feet.x - hit.x) * m.data.width > 0.78 * h)
        continue
      const hand = !!(
        (p.paddle && p.paddle.score >= 0.55 && len(m, p.paddle, hit) < 0.25 * h) ||
        p.wrists?.some((w) => len(m, w, hit) < 0.36 * h)
      )
      const prev = ids.get(p.id)
      ids.set(p.id, { player: p, count: (prev?.count ?? 0) + 1, hand: hand || !!prev?.hand })
    }
  }
  const one = [...ids.values()][0]
  if (ids.size !== 1 || (!one.hand && one.count < 2)) return
  return one.player.id
}

function visible(m: Track, land: BallEvent, ground: Point) {
  const ps = m.points,
    w = m.data.width
  // A distant paddle can be too small to resolve. Look after a supported
  // bounce for a sustained lateral reversal at a unique player's torso.
  for (let i = lower(ps, land.time + 0.125); i + 3 < ps.length && ps[i].time < land.time + 0.62; i++) {
    const p = ps[i]
    if (i < 2 || p.score < 0.52 || p.time - ps[i - 2].time > 0.235) continue
    const a = ps[i - 2],
      b = ps[i + 3]
    if (
      a.time < land.time - 0.015 ||
      b.time - p.time > 0.25 ||
      !coherentLeg(m.data, ps, i - 2, i) ||
      !coherentLeg(m.data, ps, i, i + 3)
    )
      continue
    const dx = p.x - a.x,
      turn = b.x - p.x
    if (dx * turn >= 0 || Math.abs(dx) < 0.004 || Math.abs(turn) < 0.009) continue
    if ((p.x - ps[i - 1].x) * dx < 0 || (ps[i + 1].x - p.x) * turn < 0) continue
    const j = lower(ps, p.time + 0.32)
    if (!ps[j] || ps[j].time - p.time > 0.45 || !coherentLeg(m.data, ps, i, j)) continue
    if ((ps[j].x - p.x) * Math.sign(turn) < 0.042 || Math.abs(ps[j].x - p.x) * w < m.data.height * 0.07)
      continue
    if (interrupted(m, land.time, ps[j].time)) continue
    const id = receiver(m, ground, p, p.time)
    if (id === undefined) continue
    return { kind: 'hit' as const, score: 0.59, id, time: p.time, x: p.x, y: p.y, assigned: true }
  }
}

// Estimate a hidden reversal from the incoming and outgoing tangents. The
// midpoint of the closest approach is a review marker only. It never fills
// pixels or the underlying trajectory, nor authorizes speed or rally scoring.
function hidden(m: Track, bounce: BallEvent, ground: Point, oppositeBounce: boolean) {
  const ps = m.points,
    w = m.data.width,
    h = m.data.height
  const size = Math.max(w, h)
  const i0 = lower(ps, bounce.time - 0.01)
  for (let k = i0 + 2; k + 3 < ps.length && ps[k].time <= bounce.time + 0.6; k++) {
    const b = ps[k]
    if (b.score < 0.6 || b.time - bounce.time < 0.075) continue
    let j = k + 1
    while (j < ps.length && ps[j].score < 0.57 && j - k <= 3) j++
    const c = ps[j]
    if (!c || j + 2 >= ps.length || b.segment === c.segment || c.score < 0.6) continue
    const gap = c.time - b.time
    if (gap < 0.085 || gap > 0.61 || c.time - bounce.time > 1) continue
    const a = ps[k - 2],
      d = ps[j + 2]
    const left = b.time - a.time,
      right = d.time - c.time
    if (Math.min(left, right) < 0.045 || Math.max(left, right) > 0.18 || interrupted(m, bounce.time, d.time))
      continue
    if (!coherentLeg(m.data, ps, k - 2, k) || !coherentLeg(m.data, ps, j, j + 2)) continue
    const u = { x: ((b.x - a.x) * w) / left, y: ((b.y - a.y) * h) / left },
      v = { x: ((d.x - c.x) * w) / right, y: ((d.y - c.y) * h) / right }
    const incoming = Math.hypot(u.x, u.y),
      outgoing = Math.hypot(v.x, v.y)
    if (
      Math.min(incoming, outgoing) < 0.15 * size ||
      Math.max(incoming, outgoing) > 2.25 * size ||
      Math.max(incoming, outgoing) > 3.5 * Math.min(incoming, outgoing) ||
      u.x * v.x + u.y * v.y > -0.45 * incoming * outgoing
    )
      continue
    const dx = u.x - v.x,
      dy = u.y - v.y
    const dt = ((w * (c.x - b.x) - v.x * gap) * dx + (h * (c.y - b.y) - v.y * gap) * dy) / (dx * dx + dy * dy)
    if (dt < -0.02 || dt > gap + 0.02 || Math.max(dt, gap - dt) > 0.43) continue
    const t = b.time + Math.max(0, Math.min(gap, dt))
    if (t - bounce.time < 0.13 || t - bounce.time > 0.71) continue
    const q = { x: b.x + (u.x * dt) / w, y: b.y + (u.y * dt) / h },
      r = { x: c.x + (v.x * (dt - gap)) / w, y: c.y + (v.y * (dt - gap)) / h }
    const hit = { x: (q.x + r.x) / 2, y: (q.y + r.y) / 2 }
    const error = len(m, q, r)
    if (error > size * (0.02 + 0.095 * gap) || hit.x < 0 || hit.x > 1 || hit.y < 0 || hit.y > 1) continue
    const id = receiver(m, ground, hit, t)
    // Without the receiver in frame, insist on two opposite deep landings
    // connected by long clean, opposed legs. Leave the identity unresolved.
    if (
      !id &&
      (!oppositeBounce ||
        depth(ground) > 14.5 ||
        error > 0.05 * size ||
        Math.min(incoming, outgoing) < 0.43 * size ||
        Math.abs(hit.x - bounce.x) < 0.13 ||
        Math.abs(u.x) < 0.55 * incoming ||
        Math.abs(v.x) < 0.55 * outgoing)
    )
      continue
    const end = lower(ps, c.time + 0.15)
    if (!ps[end] || !coherentLeg(m.data, ps, j, end) || len(m, c, ps[end]) < 0.04 * size) continue
    return { kind: 'hit' as const, time: t, ...hit, id, score: 0.56, bridged: true }
  }
}

export function reviewReturns(m: Track, src: Response[]) {
  if (!m.court || !m.points.length || m.data.format !== 'singles') return src
  const removed = (m.data.suppressedHits ?? []).map((time) => ({ time })).sort((a, b) => a.time - b.time)
  const out: Response[] = []
  for (let i = 0; i < src.length; i++) {
    const land = src[i]
    out.push(land)
    if (land.kind !== 'bounce' || land.score < 0.65) continue
    const g = land.court ?? m.court.project(land)
    if (!g || depth(g) < -0.25 || depth(g) > 18.5 || g.x < 0 || g.x > 20) continue
    const after = src[i + 1],
      prior = src[i - 1]
    const nextGround = after?.kind === 'bounce' ? (after.court ?? m.court.project(after)) : undefined
    const observed = after?.kind === 'hit' && after.time - land.time < 0.83
    if (observed && (after.id || after.manual || after.bridged)) continue
    if (after && after.time - land.time < 0.13) continue
    const visibleHit = visible(m, land, g)
    if (observed) {
      if (
        visibleHit &&
        Math.abs(visibleHit.time - after.time) < 0.13 &&
        receiver(m, g, after, after.time) === visibleHit.id
      ) {
        out.push({ ...after, id: visibleHit.id, assigned: true })
        i++
      }
      continue
    }
    const opposite =
      !!nextGround &&
      far(g) !== far(nextGround) &&
      depth(nextGround) >= 0 &&
      depth(nextGround) < 15 &&
      after.score > 0.64 &&
      after.time - land.time < 1.65 &&
      after.time - land.time > 0.5 &&
      !!prior &&
      prior.kind === 'hit' &&
      !!prior.id &&
      land.time - prior.time < 1.4 &&
      land.time - prior.time > 0.25 &&
      !interrupted(m, prior.time, after.time)
    const candidate = visibleHit ?? hidden(m, land, g, opposite)
    if (!candidate || (after && after.time - candidate.time < 0.24)) continue
    const deleted = removed[lower(removed, candidate.time - 0.16)]
    if (deleted && deleted.time <= candidate.time + 0.16) continue
    out.push({ ...candidate, added: true })
  }
  return out
}
