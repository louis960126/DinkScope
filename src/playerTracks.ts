import type { Athlete, MatchData } from './matchTypes'
import type { Point } from './court'
import { closest, lowerTime } from './matchReview'

// Playback has measurements on both sides of the playhead. Fit the tracks in
// source time, so a seek, slow motion and normal playback yield the same frame.
// No smoothed or interpolated observation enters the saved report or the scorer.
export type DisplayPlayer = Athlete & { opacity: number; interpolated: boolean }
type Sample = { time: number; index: number; p: Athlete }
type Knot = Sample & { run: number; box: Athlete['box']; feet: Point; court?: Point; confidence: number }
type Track = Knot[]
type Frame = { players: DisplayPlayer[]; trails: Map<number, (Point & { time: number })[]> }
type Segment = { block: number; tracks: Track[]; time: number; frame?: Frame }
const cache = new WeakMap<MatchData, Segment>()
const observationWindow = 0.125
const limit = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const centerX = (p: Athlete) => p.box.x + p.box.w * 0.5
const centerY = (p: Athlete) => p.box.y + p.box.h * 0.5
const point = (x: number, y: number) => ({ x, y })
const range = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
const distance = (a: Athlete, b: Athlete, aspect: number) =>
  Math.hypot((centerX(a) - centerX(b)) * aspect, centerY(a) - centerY(b)) /
  Math.max(0.001, (a.box.h + b.box.h) * 0.5)
const crossing = (a: Athlete, b: Athlete) => a.court && b.court && a.court.y >= 22 !== b.court.y >= 22
function interrupted(data: MatchData, a: Sample, b: Sample) {
  if (data.resumedAt?.some((t) => a.time <= t && b.time > t)) return true
  for (let i = a.index + 1; i < b.index; i++) if (!data.lineups[i].players.length) return true
  return false
}
function linked(data: MatchData, a: Sample, b: Sample, aspect: number) {
  const dt = b.time - a.time
  if (dt <= 0 || dt > 0.43 || b.index - a.index > 2 || crossing(a.p, b.p) || interrupted(data, a, b))
    return false
  const skip = b.index > a.index + 1
  const travel = distance(a.p, b.p, aspect)
  if (travel > 0.24 + 1.95 * dt || Math.abs(Math.log(b.p.box.h / a.p.box.h)) > 0.86) return false
  if (!skip) return true
  // Bridge just one missing player, only when the other people provide
  // continuity and the same ID is reliably located at BOTH ends.
  if (
    Math.min(a.p.score, b.p.score) < 0.55 ||
    travel > 0.54 ||
    Math.abs(Math.log(b.p.box.h / a.p.box.h)) > 0.55
  )
    return false
  if (a.p.court && b.p.court && range(a.p.court, b.p.court) > 0.8 + 20 * dt) return false
  const mid = data.lineups[a.index + 1]
  return !mid.players.some(
    (p) =>
      p.id !== a.p.id &&
      p.id <= 2 === a.p.id <= 2 &&
      Math.hypot(
        (centerX(p) - (centerX(a.p) + centerX(b.p)) * 0.5) * aspect,
        centerY(p) - (centerY(a.p) + centerY(b.p)) * 0.5,
      ) <
        0.32 * p.box.h,
  )
}

// After losing a player, a weak reacquisition on top of their partner can
// teleport an ID. Require sustained evidence before displaying that new run.
// Never silently swap the roster or change who was credited with a hit.
function ambiguousReturn(data: MatchData, prev: Sample, row: Sample, aspect: number) {
  const dt = row.time - prev.time
  if (
    data.format !== 'doubles' ||
    dt > 1.15 ||
    dt < 0.26 ||
    row.p.score >= 0.64 ||
    distance(prev.p, row.p, aspect) < 1.14 ||
    crossing(prev.p, row.p) ||
    interrupted(data, prev, row)
  )
    return false
  const mate = row.p.id + (row.p.id % 2 ? 1 : -1)
  for (let i = prev.index; i >= 0 && prev.time - data.lineups[i].time <= 0.46; i--) {
    const person = data.lineups[i].players.find((p) => p.id === mate)
    if (person) return distance(person, row.p, aspect) < 0.86
  }
  return false
}

function shape(x: number, y: number, w: number, h: number) {
  w = limit(w, 0, 1)
  h = limit(h, 0, 1)
  return { x: limit(x - w / 2, 0, 1 - w), y: limit(y - h / 2, 0, 1 - h), w, h }
}

// Confidence-weighted local linear fit. The slope term preserves translation
// at constant speed, even when the sampling times are irregular or asymmetric.
function smooth(run: Sample[], i: number, serial: number): Knot {
  const current = run[i],
    p = current.p
  let lo = i,
    hi = i
  while (lo > 0 && i - lo < 8 && current.time - run[lo - 1].time <= 0.65) lo--
  while (hi + 1 < run.length && hi - i < 8 && run[hi + 1].time - current.time <= 0.65) hi++
  const near = run.slice(lo, hi + 1)
  const heights = near.map((s) => s.p.box.h).sort((a, b) => a - b)
  const hRef = heights[Math.floor(0.7 * (heights.length - 1) + 0.5)]
  let weight = 0,
    x = 0,
    y = 0,
    xt = 0,
    yt = 0,
    st = 0,
    stt = 0
  let shapeW = 0,
    w = 0,
    h = 0,
    quality = 0,
    feetW = 0,
    fx = 0,
    fy = 0,
    courtW = 0,
    cx = 0,
    cy = 0
  for (const s of near) {
    const r = s.p,
      t = s.time - current.time
    const confidence = limit(r.score, 0.3, 1) ** 2
    // A net or cropped ankle often reduces the estimated height by half.
    // Such frames still help follow the torso, but poorly constrain the feet.
    const support = limit(r.box.h / Math.max(0.001, hRef), 0.35, 1)
    const a = Math.exp(-0.5 * (t / 0.182) ** 2) * confidence * (0.5 + 0.5 * support)
    const b = Math.exp(-0.5 * (t / 0.31) ** 2) * confidence * support
    weight += a
    st += a * t
    stt += a * t * t
    x += a * centerX(r)
    y += a * centerY(r)
    xt += t * a * centerX(r)
    yt += t * a * centerY(r)
    quality += a * r.score
    shapeW += b
    w += b * r.box.w
    h += b * r.box.h
    const f = Math.exp(-0.5 * (t / 0.18) ** 2) * confidence * support ** 4
    feetW += f
    fx += f * r.feet.x
    fy += f * r.feet.y
    if (r.court) {
      courtW += f
      cx += f * r.court.x
      cy += f * r.court.y
    }
  }
  const det = weight * stt - st * st
  function fit(sum: number, moment: number, raw: number) {
    const fitted = det > 1e-9 ? (sum * stt - moment * st) / det : sum / weight
    // Retain a little of a well-supported sudden turn; downweight low-quality spikes.
    const gain = limit((p.score - 0.55) * 0.58, 0, 0.25)
    return fitted + gain * (raw - fitted)
  }
  const box = shape(fit(x, xt, centerX(p)), fit(y, yt, centerY(p)), w / shapeW, h / shapeW)
  return {
    ...current,
    run: serial,
    box,
    feet: point(fx / feetW, fy / feetW),
    confidence: quality / weight,
    court: p.court && courtW ? point(cx / courtW, cy / courtW) : undefined,
  }
}

function makeTrack(data: MatchData, measurements: Sample[]): Track {
  const aspect = data.width / data.height
  const knots: Track = []
  let serial = 0,
    run: Sample[] = []
  function finish() {
    if (run.length) {
      for (let i = 0; i < run.length; i++) knots.push(smooth(run, i, serial))
      serial++
      run = []
    }
  }
  let waitUntil = -Infinity
  for (let i = 0; i < measurements.length; i++) {
    const row = measurements[i],
      prev = measurements[i - 1],
      next = measurements[i + 1]
    if (prev && ambiguousReturn(data, prev, row, aspect)) waitUntil = row.time + 0.5
    if (row.time < waitUntil) continue
    // Reject a single discontinuous detection. Never sweep a box across the
    // frame to join it, even if the detector attached the same number.
    if (
      prev &&
      next &&
      next.time - prev.time <= 0.43 &&
      distance(prev.p, next.p, aspect) < 0.33 &&
      Math.min(distance(prev.p, row.p, aspect), distance(next.p, row.p, aspect)) > 0.58
    )
      continue
    const prior = run.at(-1)
    if (prior && !linked(data, prior, row, aspect)) finish()
    if (row.p.score < 0.61 && !run.length && (!next || !linked(data, row, next, aspect))) continue
    if (row.p.score < 0.5 && prior && prior.p.score < 0.55 && (!next || !linked(data, row, next, aspect)))
      continue
    run.push(row)
  }
  finish()
  return knots
}

function segment(data: MatchData, time: number) {
  // A bounded cache, even for a 90-minute match. Margins cover the 1.3 s
  // history, filter kernel, resumption and reacquisition checks.
  const block = Math.floor(time / 4)
  const old = cache.get(data)
  if (old?.block === block) return old
  const buckets: Sample[][] = [[], [], [], []]
  const first = lowerTime(data.lineups, 4 * block - 4)
  const after = lowerTime(data.lineups, 4 * block + 6)
  for (let i = first; i < after; i++) {
    const row = data.lineups[i]
    for (const p of row.players) buckets[p.id - 1].push({ p, index: i, time: row.time })
  }
  const result: Segment = { block, tracks: buckets.map((list) => makeTrack(data, list)), time: -Infinity }
  cache.set(data, result)
  return result
}

// Monotone Hermite interpolation keeps the velocity continuous without
// overshooting a change of direction. Never interpolate across a track break.
function sample(data: MatchData, track: Track, time: number) {
  const j = lowerTime(track, time)
  const a = track[j - 1],
    b = track[j]
  const pair = a && b && a.run === b.run
  const nearest = !a ? b : !b || time - a.time < b.time - time ? a : b
  if (!nearest) return
  const dt = Math.abs(time - nearest.time)
  if (!pair && dt > observationWindow) return
  if (!pair && dt > 1e-8) {
    const at = closest(data.lineups, time, observationWindow)
    if (
      !at ||
      at !== data.lineups[nearest.index] ||
      data.resumedAt?.some((t) => Math.min(time, nearest.time) <= t && Math.max(time, nearest.time) > t)
    )
      return
  }
  const left = pair ? a : nearest,
    right = pair ? b : nearest
  const len = right.time - left.time
  const u = len ? (time - left.time) / len : 0
  function value(get: (k: Knot) => number) {
    const l = get(left)
    if (!len) return l
    const r = get(right)
    const before = track[j - 2],
      after = track[j + 1]
    const slope = (r - l) / len
    const tangent = (v: number) => (v * slope <= 0 ? 0 : (2 * v * slope) / (v + slope))
    const ml = before?.run === left.run ? tangent((l - get(before)) / (left.time - before.time)) : slope
    const mr = after?.run === right.run ? tangent((get(after) - r) / (after.time - right.time)) : slope
    return l + (r - l) * u * u * (3 - 2 * u) + len * u * (1 - u) * ((1 - u) * ml - u * mr)
  }
  const box = shape(
    value((k) => k.box.x + k.box.w / 2),
    value((k) => k.box.y + k.box.h / 2),
    value((k) => k.box.w),
    value((k) => k.box.h),
  )
  // Slow decoding can leave a time gap even between consecutive lineups.
  // A skipped lineup can also be closest within 100 ms of a good endpoint.
  // Use the same time and tie rule as raw playback throughout the gap.
  const bridge =
    pair &&
    (dt > observationWindow ||
      (b.index - a.index > 1 &&
        (dt > 0.1 || closest(data.lineups, time, observationWindow) !== data.lineups[nearest.index])))
  const fade = a && b ? Math.min(0.12, (b.time - a.time) * 0.45) : 0.12
  const opacity = pair ? 1 : limit(1 - (dt / fade) ** 2, 0, 1)
  if (opacity <= 0) return
  const player: DisplayPlayer = {
    id: nearest.p.id,
    score: bridge ? Math.min(0.59, nearest.confidence) : nearest.confidence,
    opacity,
    interpolated: !!bridge,
    box,
    feet: point(
      value((k) => k.feet.x),
      value((k) => k.feet.y),
    ),
  }
  if (left.court && right.court)
    player.court = point(
      value((k) => k.court?.x ?? left.court!.x),
      value((k) => k.court?.y ?? left.court!.y),
    )
  else if (nearest.court && dt < 0.1) player.court = nearest.court
  if (!bridge && nearest.p.paddle && dt <= 0.105) player.paddle = nearest.p.paddle
  return { player, index: pair ? j - 1 : nearest === a ? j - 1 : j, run: nearest.run }
}

function atTime(data: MatchData, time: number) {
  const window = segment(data, time)
  if (window.frame && window.time === time) return window.frame
  const frame: Frame = { players: [], trails: new Map() }
  for (const track of window.tracks) {
    const here = sample(data, track, time)
    if (!here) continue
    const { player, index, run } = here
    frame.players.push(player)
    if (!player.court) continue
    const path = [{ ...player.court, time }]
    for (let i = index; i >= 0; i--) {
      const k = track[i]
      if (k.run !== run || time - k.time > 1.3 || !k.court) break
      if (k.time < time - 1e-7) path.push({ ...k.court, time: k.time })
    }
    frame.trails.set(player.id, path.reverse())
  }
  window.frame = frame
  window.time = time
  return frame
}

export function playerFrame(data: MatchData, time: number, stable = true): DisplayPlayer[] {
  if (!Number.isFinite(time) || time < data.start || time > data.end) return []
  if (!stable)
    return (closest(data.lineups, time, observationWindow)?.players ?? []).map((p) => ({
      ...p,
      opacity: 1,
      interpolated: false,
    }))
  return atTime(data, time).players
}

export function playerTrail(
  data: MatchData,
  time: number,
  id: number,
  since: number,
  stable = true,
): Point[] {
  if (stable) return (atTime(data, time).trails.get(id) ?? []).filter((p) => p.time >= since)
  const row = closest(data.lineups, time, observationWindow)
  if (!row) return []
  const path: Point[] = []
  const end = lowerTime(data.lineups, row.time)
  for (let i = end; i >= 0 && i >= end - 12; i--) {
    const r = data.lineups[i],
      p = r.players.find((a) => a.id === id)?.court
    if (r.time < since || !p || (i < end && data.lineups[i + 1].time - r.time > 0.28)) break
    if (path.length && range(path.at(-1)!, p) > 0.65 + 24 * (data.lineups[i + 1].time - r.time)) break
    path.push(p)
  }
  return path.reverse()
}
