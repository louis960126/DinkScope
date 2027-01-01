import type { Hand, Landmark } from './motion'
import type { CueId } from './coachCues'

export const drills = {
  wrist: {
    name: '持拍手回位',
    view: '正面近拍',
    guide: '面向鏡頭，拍到雙肩、腰部和持拍手腕。',
    focus: '手腕相對腰部的高度',
    unit: '%',
  },
  knee: {
    name: '側身屈膝',
    view: '側面拍攝',
    guide: '將選定的一側朝向鏡頭，讓肩、髖、膝和腳踝都入鏡。',
    focus: '靠近鏡頭一側的屈膝角度',
    unit: '°',
  },
  stance: {
    name: '雙腳站距',
    view: '正面全身',
    guide: '面向鏡頭，拍到雙肩和雙腳，左右留出移動空間。',
    focus: '雙腳踝的水平距離相對肩寬',
    unit: '×',
  },
}
export type Drill = keyof typeof drills
export type Setup = { drill: Drill; hand: Hand }
export type Notice = 'lost' | 'single' | 'upper' | 'leg' | 'feet' | 'closer' | 'front' | 'side' | 'bothHips'
type Point = { x: number; y: number }
export type Reading = { value: number; points: Point[]; scale: number } | { issue: Notice }
export type Guidance = {
  status: 'position' | 'hold' | 'ready' | 'moving' | 'correct' | 'aligned'
  cue?: CueId
  action?: CueId
  value?: number
  target?: number
  progress: number
}
export function display(drill: Drill, n?: number) {
  if (n === undefined) return '—'
  return (drill === 'stance' ? n.toFixed(2) : Math.round(n)) + drills[drill].unit
}
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
function point(p: Landmark | undefined, w: number, h: number) {
  if (
    !p ||
    !(p.x >= 0.008 && p.x <= 0.992 && p.y >= 0.008 && p.y <= 0.992) ||
    !((p.visibility ?? 0) >= 0.6 && (p.presence ?? 1) >= 0.6)
  )
    return
  return { x: p.x * w, y: p.y * h }
}

// Use unmirrored source pixels. Mirroring is only a presentation transform.
export function observe(
  setup: Setup,
  people: readonly (readonly Landmark[])[],
  w: number,
  h: number,
): Reading {
  if (!people.length || !(w > 0 && h > 0)) return { issue: 'lost' }
  if (people.length !== 1) return { issue: 'single' }
  const get = (i: number) => point(people[0][i], w, h)
  const left = get(11),
    right = get(12),
    d = setup.hand === 'right' ? 1 : 0
  const a = get(11 + d),
    b = get(23 + d)
  if (setup.drill === 'knee') {
    const k = get(25 + d),
      foot = get(27 + d)
    if (!a || !b || !k || !foot || b.y <= a.y || k.y < b.y || foot.y <= k.y) return { issue: 'leg' }
    const scale = dist(a, b)
    if (scale < 0.105 * h) return { issue: 'closer' }
    if (left && right && Math.abs(right.x - left.x) > 0.56 * scale) return { issue: 'side' }
    const u = dist(b, k),
      v = dist(k, foot)
    if (Math.min(u, v) < 0.32 * scale || Math.max(u, v) > 1.6 * scale) return { issue: 'leg' }
    const angle =
      (Math.acos(
        Math.max(-1, Math.min(1, ((k.x - b.x) * (foot.x - k.x) + (k.y - b.y) * (foot.y - k.y)) / (u * v))),
      ) *
        180) /
      Math.PI
    if (angle > 115) return { issue: 'leg' }
    return { value: angle, points: [a, b, k, foot], scale }
  }
  const issue = setup.drill === 'wrist' ? 'upper' : 'feet'
  if (!left || !right || !a || !b || b.y <= a.y) return { issue }
  const scale = dist(a, b),
    breadth = Math.abs(left.x - right.x)
  if (scale < (setup.drill === 'wrist' ? 0.15 : 0.1) * h) return { issue: 'closer' }
  if (breadth < 0.43 * scale || breadth > 1.45 * scale || Math.abs(left.y - right.y) > 0.39 * scale)
    return { issue: 'front' }
  if (setup.drill === 'wrist') {
    const wrist = get(15 + d),
      elbow = get(13 + d)
    if (!wrist || !elbow || dist(wrist, elbow) > 1.15 * scale || dist(a, elbow) > 1.12 * scale)
      return { issue: 'upper' }
    return { value: (100 * (b.y - wrist.y)) / scale, points: [b, a, elbow, wrist], scale }
  }
  const l = get(27),
    r = get(28)
  if (!l || !r || Math.min(l.y, r.y) < b.y + 0.42 * scale || Math.abs(l.y - r.y) > 0.55 * scale)
    return { issue: 'feet' }
  return { value: Math.abs(l.x - r.x) / breadth, points: [l, r], scale }
}

const median = (list: number[]) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)]
const limits: { [key in Drill]: { delta: number; low: CueId; high: CueId } } = {
  wrist: { delta: 18, low: 'raise', high: 'lower' },
  knee: { delta: 11, low: 'bend', high: 'rise' },
  stance: { delta: 0.27, low: 'wider', high: 'narrow' },
}
// Compare with the player's own ready position. Thresholds ignore small
// measurement fluctuations and are not normative coaching targets.
export function createCoach(drill: Drill, interval: number) {
  const { delta, low, high } = limits[drill]
  let target: number | undefined
  let lastAt = -Infinity,
    lastCue = -Infinity,
    lastCorrection = -Infinity,
    lastFault = -Infinity
  let previous: Extract<Reading, { value: number }> | undefined
  let history: { t: number; v: number }[] = []
  let issue: Notice | undefined,
    issueSince = 0
  let pending: CueId | undefined,
    pendingAt = 0,
    ticks = 0,
    corrected = false
  function clear() {
    previous = undefined
    history = []
    pending = undefined
    ticks = 0
  }
  return function step(r: Reading, now: number): Guidance {
    const gap = now - lastAt
    lastAt = now
    if (gap > 0.55 || gap <= 0) {
      clear()
      issue = undefined
    }
    if ('issue' in r) {
      clear()
      if (issue !== r.issue) {
        issue = r.issue
        issueSince = now
      }
      let cue: CueId | undefined
      if (now - issueSince >= 2.5 && now - lastFault >= Math.max(7, interval) && now - lastCue >= 3) {
        cue = issue
        lastFault = lastCue = now
      }
      return { status: 'position', action: issue, cue, target, progress: 0 }
    }
    issue = undefined
    // Discard transients during a swing, a step, or rapid camera motion.
    const moving =
      previous &&
      (Math.abs(r.value - previous.value) > delta * (0.72 + 1.9 * gap) ||
        r.points.some((p, i) => dist(p, previous!.points[i]) / r.scale > 0.18 + 0.9 * gap))
    previous = r
    if (moving) {
      clear()
      return { status: 'moving', target, value: r.value, progress: 0 }
    }
    history.push({ t: now, v: r.value })
    if (target === undefined) {
      const mid = median(history.map((p) => p.v))
      if (history.some((p) => Math.abs(p.v - mid) > delta * 0.63)) history = [{ t: now, v: r.value }]
      const elapsed = now - history[0].t
      if (elapsed < 2 || history.length < 6)
        return { status: 'hold', value: r.value, progress: Math.min(0.99, elapsed / 2) }
      target = mid
      lastCue = now
      history = []
      return { status: 'ready', value: r.value, target, cue: 'go', progress: 1 }
    }
    history = history.filter((p) => now - p.t <= 0.48)
    const mid = median(history.map((p) => p.v))
    const spread = Math.max(...history.map((p) => Math.abs(p.v - mid)))
    const frame = { target, value: mid, progress: 1 }
    if (spread > delta * 0.63) {
      ticks = 0
      pending = undefined
      return { ...frame, status: 'moving' }
    }
    const diff = mid - target
    // Deadband prevents alternating instructions at the tolerance boundary.
    const action =
      diff > delta ? high : diff < -delta ? low : Math.abs(diff) < delta * 0.68 ? 'good' : undefined
    if (!action || pending !== action) {
      pending = action
      pendingAt = now
      ticks = 0
    }
    ticks++
    if (!action || now - pendingAt < 0.82 || ticks < 4) return { ...frame, status: 'moving' }
    let cue: CueId | undefined
    if (action === 'good') {
      if (corrected && now - lastCue >= 2.8) {
        cue = 'good'
        corrected = false
        lastCue = now
      }
      return { ...frame, status: 'aligned', cue }
    }
    if (now - lastCue >= 2.8 && now - lastCorrection >= interval) {
      cue = action
      lastCorrection = lastCue = now
      corrected = true
    }
    return { ...frame, status: 'correct', action, cue }
  }
}
