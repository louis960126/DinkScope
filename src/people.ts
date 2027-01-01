import type { Landmark } from './motion'

export type SceneFrame = { time: number; people: Landmark[][] }
export type TrackedPerson = { id: number; landmarks: Landmark[]; uncertain: boolean }
export type TrackedFrame = { time: number; people: TrackedPerson[] }

type Point = { x: number; y: number }
type Body = {
  center: Point
  scale: number
  joints: (Point | undefined)[]
  trusted: boolean
}
type Track = { id: number; time: number; body: Body; velocity?: Point; missed: boolean }

const MAX_GAP = 0.28
const NEW_TRACK = 1
const MARGIN = 0.14
// Shoulders and hips carry more weight than the rapidly moving racket arm.
const joints = [11, 12, 23, 24, 25, 26, 27, 28, 13, 14, 15, 16]
const weights = [2, 2, 2, 2, 1, 1, 0.7, 0.7, 0.7, 0.7, 0.4, 0.4]
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const confident = (value?: number) => typeof value === 'number' && value >= 0.6 && value <= 1
const inFrame = (v: number) => Number.isFinite(v) && v >= 0 && v <= 1

function describe(points: Landmark[], width: number, height: number): Body | undefined {
  if (points.length !== 33) return
  const coords = joints.map((i) => {
    const p = points[i]
    if (p && inFrame(p.x) && inFrame(p.y)) return { x: p.x * width, y: p.y * height }
  })
  const [ls, rs, lh, rh] = coords
  if (!ls || !rs || !lh || !rh) return
  const top = middle(ls, rs),
    bottom = middle(lh, rh)
  const scale = distance(top, bottom)
  if (scale < Math.max(12, 0.025 * Math.min(width, height)) || bottom.y - top.y < 0.2 * scale) return
  const center = middle(top, bottom)
  const relative = coords.map((p, i) => {
    const joint = points[joints[i]]
    if (p && confident(joint.visibility) && (joint.presence === undefined || confident(joint.presence)))
      return { x: (p.x - center.x) / scale, y: (p.y - center.y) / scale }
  })
  // Low confidence positions may warn about overlap, never establish identity.
  const trusted =
    relative.slice(0, 4).every(Boolean) && distance(ls, rs) <= 1.8 * scale && distance(lh, rh) <= 1.5 * scale
  return { center, scale, joints: relative, trusted }
}

function predict(track: Track, time: number) {
  const { center } = track.body
  const dt = time - track.time
  if (!track.velocity) return center
  return { x: center.x + track.velocity.x * dt, y: center.y + track.velocity.y * dt }
}

function cost(track: Track, candidate: Body, time: number) {
  const previous = track.body
  const dt = time - track.time
  const scale = (candidate.scale + previous.scale) / 2
  const resize = Math.abs(Math.log(candidate.scale / previous.scale))
  const travel = distance(candidate.center, previous.center) / (scale * (0.26 + 7 * dt))
  const residual = track.velocity
    ? distance(candidate.center, predict(track, time)) / (scale * (0.34 + 4.5 * dt))
    : travel
  if (resize > 0.42 || travel > 1 || residual > 1 || (track.missed && residual > 0.65)) return Infinity
  let shape = 0,
    total = 0
  for (let i = 0; i < joints.length; i++) {
    const a = previous.joints[i],
      b = candidate.joints[i]
    if (!a || !b) continue
    shape += Math.min(distance(a, b), 1) * weights[i]
    total += weights[i]
  }
  return (
    0.83 * (0.8 * residual + 0.2 * travel) + 0.85 * resize + (0.5 * shape) / total + (track.missed ? 0.08 : 0)
  )
}

// At most 209 partial one-to-one assignments for a four-by-four scene.
// Retain competing whole-scene scores within the margin, including "no match".
function assign(rows: number[][], tracks: number) {
  const scores = rows.map(() => Array<number>(tracks + 1).fill(Infinity))
  const path: number[] = []
  let best: number[] = [],
    minimum = Infinity
  function visit(row: number, used: number, score: number) {
    if (score > minimum + MARGIN) return
    if (row === rows.length) {
      if (score < minimum) {
        minimum = score
        best = path.slice()
      }
      for (let i = 0; i < row; i++) {
        const option = path[i] + 1
        scores[i][option] = Math.min(scores[i][option], score)
      }
      return
    }
    for (let j = 0; j < tracks; j++) {
      if (used & (1 << j) || !Number.isFinite(rows[row][j])) continue
      path[row] = j
      visit(row + 1, used | (1 << j), score + rows[row][j])
    }
    path[row] = -1
    visit(row + 1, used, score + NEW_TRACK)
  }
  visit(0, 0, 0)
  const ambiguous = scores.map((row, i) => row.some((v, j) => j !== best[i] + 1 && v <= minimum + MARGIN))
  return { best, ambiguous }
}

function update(id: number, time: number, body: Body, old?: Track): Track {
  const track: Track = { id, time, body, missed: false }
  if (old) {
    const dt = time - old.time
    const velocity = (k: 'x' | 'y') => {
      const measured = (body.center[k] - old.body.center[k]) / dt
      return old.velocity ? 0.65 * measured + 0.35 * old.velocity[k] : measured
    }
    track.velocity = { x: velocity('x'), y: velocity('y') }
  }
  return track
}

// If either observation is missing, even a predicted crossing between two
// samples is reason to stop both tracks. No coordinates are interpolated into output.
function pathsMeet(a: Track, b: Track, time: number) {
  const from = Math.max(a.time, b.time)
  const p = predict(a, from),
    q = predict(b, from)
  const u = predict(a, time),
    v = predict(b, time)
  const x = p.x - q.x,
    y = p.y - q.y
  const dx = u.x - v.x - x,
    dy = u.y - v.y - y
  const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(x + t * dx, y + t * dy) < 0.55 * Math.min(a.body.scale, b.body.scale)
}

/** IDs are local to this scan. Every uncertain detection gets a one-frame ID. */
export function linkPeople(frames: SceneFrame[], width: number, height: number): TrackedFrame[] {
  let nextId = 1
  let active: Track[] = []
  let previousTime = -1
  const validSize = [width, height].every((v) => Number.isFinite(v) && v > 0)
  return frames.map(({ time, people }) => {
    const validTime = Number.isFinite(time) && time >= 0 && time > previousTime
    previousTime = Number.isFinite(time) ? time : -1
    if (!validSize || !validTime || people.length > 4) {
      active = []
      return { time, people: people.map((landmarks) => ({ id: nextId++, landmarks, uncertain: true })) }
    }
    const tracks = active.filter((t) => time - t.time <= MAX_GAP + 1e-8)
    const bodies = people.map((person) => describe(person, width, height))
    const { best, ambiguous } = assign(
      bodies.map((body) => tracks.map((track) => (body?.trusted ? cost(track, body, time) : Infinity))),
      tracks.length,
    )
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i]
      if (!a?.trusted) ambiguous[i] = true
      if (!a) continue
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j]
        if (b && distance(a.center, b.center) < 0.45 * Math.min(a.scale, b.scale))
          ambiguous[i] = ambiguous[j] = true
      }
    }
    const blocked = new Set<number>()
    for (let i = 0; i < tracks.length; i++) {
      for (let j = i + 1; j < tracks.length; j++) {
        if (!tracks[i].missed && !tracks[j].missed && best.includes(i) && best.includes(j)) continue
        if (pathsMeet(tracks[i], tracks[j], time)) {
          blocked.add(i)
          blocked.add(j)
        }
      }
    }
    active = []
    const result = people.map((landmarks, i) => {
      const uncertain = ambiguous[i] || blocked.has(best[i])
      const old = tracks[best[i]]
      const id = !uncertain && old ? old.id : nextId++
      if (!uncertain) active.push(update(id, time, bodies[i]!, old))
      return { id, landmarks, uncertain }
    })
    // Only bridge completely missing detections. A competing new detection,
    // a failed identity check or an exit near the image boundary ends the gap.
    if (result.every((p, i) => !p.uncertain && best[i] >= 0)) {
      tracks.forEach((track, j) => {
        if (best.includes(j) || blocked.has(j)) return
        const { x, y } = predict(track, time)
        if (Math.min(x, width - x, y, height - y) > track.body.scale * 0.55)
          active.push({ ...track, missed: true })
      })
    }
    return { time, people: result }
  })
}
