import type { Landmark, PoseFrame } from './motion'

export type Point = { x: number; y: number }
export type Corners = [Point, Point, Point, Point]
export const bounceResults = { success: '成功', error: '失誤', unknown: '未判定' } as const
export type Bounce = Point & { time: number; result: keyof typeof bounceResults; note?: string }
/** Only original normalized image coordinates are persisted. Reproject after any corner edit. */
export type CourtData = { corners: Corners; bounces: Bounce[] }
export const maxBounces = 500
export const cornerLabels = ['遠端左角', '遠端右角', '近端右角', '近端左角']
export const zoneLabels = { deep: '後場', middle: '過渡區', kitchen: '非截擊區', outside: '場外' }
export type Zone = keyof typeof zoneLabels
export type Station = Point & { time: number }
export const courtLines: [number, number, number, number][] = [
  [0, 0, 20, 0],
  [20, 0, 20, 44],
  [20, 44, 0, 44],
  [0, 44, 0, 0],
  [0, 15, 20, 15],
  [0, 29, 20, 29],
  [10, 0, 10, 15],
  [10, 29, 10, 44],
  [0, 22, 20, 22],
]
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const unit = (n: unknown) => finite(n) && n >= 0 && n <= 1
const inImage = (p?: Point): p is Point => !!p && unit(p.x) && unit(p.y)
const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y)
const mid = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })

/** Clockwise image corners starting at far left. Court units are feet with the far baseline at y=0. */
export function courtTransform(points: readonly Point[], extended = false) {
  const valid = (p: Point, i: number) =>
    !!(
      extended &&
      i >= 2 &&
      p &&
      finite(p.x) &&
      finite(p.y) &&
      p.x >= -1 &&
      p.x <= 2 &&
      p.y >= 0.45 &&
      p.y <= 2.6
    ) || inImage(p)
  if (points.length !== 4 || !Array.from(points).every(valid)) return
  let twiceArea = 0
  for (let i = 0; i < 4; i++) {
    const p = points[i],
      q = points[(i + 1) % 4],
      r = points[(i + 2) % 4]
    const cross = (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x)
    if (cross < 0.001 || distance(p, q) < 0.04 || cross < 0.08 * distance(p, q) * distance(q, r)) return
    twiceArea += p.x * q.y - p.y * q.x
  }
  if (twiceArea < 0.05) return
  const [a, b, c, d] = points
  // Solve the scale factors for (u,v) in the unit square -> image, then use
  // the same coefficients in reverse. Interpolating the four edges would
  // incorrectly place both kitchen lines in perspective views.
  const dx = b.x - c.x,
    ex = d.x - c.x,
    fx = a.x - b.x + c.x - d.x
  const dy = b.y - c.y,
    ey = d.y - c.y,
    fy = a.y - b.y + c.y - d.y
  const det = dx * ey - dy * ex
  const g = (fx * ey - fy * ex) / det,
    h = (dx * fy - dy * fx) / det
  const weights = [1, 1 + g, 1 + h, 1 + g + h]
  if (Math.min(...weights) <= 0 || Math.max(...weights) > 12 * Math.min(...weights)) return
  const m = b.x * (1 + g) - a.x,
    n = d.x * (1 + h) - a.x
  const s = b.y * (1 + g) - a.y,
    t = d.y * (1 + h) - a.y
  function image(x: number, y: number): Point {
    const u = x / 20,
      v = y / 44,
      z = 1 + g * u + h * v
    return { x: (m * u + n * v + a.x) / z, y: (s * u + t * v + a.y) / z }
  }
  function project(p: Point): Point | undefined {
    if (!inImage(p)) return
    const i = m - g * p.x,
      j = n - h * p.x,
      k = s - g * p.y,
      l = t - h * p.y
    const determinant = i * l - j * k
    if (Math.abs(determinant) < 1e-8) return
    const u = ((p.x - a.x) * l - (p.y - a.y) * j) / determinant
    const v = (i * (p.y - a.y) - k * (p.x - a.x)) / determinant
    const x = 20 * u,
      y = 44 * v
    // Reject points beyond the horizon or well outside the calibrated surface.
    if (1 + g * u + h * v <= 0 || x < -5 || x > 25 || y < -8 || y > 52) return
    return { x, y }
  }
  return { image, project }
}
export function croppedCourt(points: readonly Point[]) {
  return points.some((p) => !inImage(p))
}
export function matchTransform(points: readonly Point[]) {
  return courtTransform(points, true)
}
export type CourtTransform = NonNullable<ReturnType<typeof courtTransform>>

export function courtZone({ x, y }: Point): Zone {
  // Tiny tolerance only removes floating point noise on exact line coordinates.
  const e = 1e-7
  if (x < -e || x > 20 + e || y < -e || y > 44 + e) return 'outside'
  const depth = Math.min(y, 44 - y)
  return depth >= 15 - e ? 'kitchen' : depth >= 7.5 - e ? 'middle' : 'deep'
}

const farSide = (p: Point) => p.y < 22 - 1e-7
export function positionLabel(p: Point) {
  return (
    (farSide(p) ? '遠端' : '近端') +
    ' · ' +
    (p.x < 10 - 1e-7 ? '左' : '右') +
    ' · ' +
    zoneLabels[courtZone(p)]
  )
}

function visible(p?: Landmark): p is Landmark {
  return (
    inImage(p) &&
    finite(p.visibility) &&
    p.visibility >= 0.65 &&
    p.visibility <= 1 &&
    (p.presence === undefined || (unit(p.presence) && p.presence >= 0.65))
  )
}

function station(
  frame: PoseFrame,
  transform: CourtTransform,
  width: number,
  height: number,
): Station | undefined {
  const { landmarks: pts, time } = frame
  if (!pts || pts.length !== 33 || !finite(time) || time < 0) return
  function shoe(i: number) {
    const ankle = pts![i],
      heel = pts![i + 2],
      toe = pts![i + 4]
    if (!visible(ankle) || !visible(heel) || !visible(toe)) return
    if (
      Math.max(heel.y, toe.y) < ankle.y ||
      Math.hypot((heel.x - ankle.x) * width, (heel.y - ankle.y) * height) > 0.12 * Math.min(width, height) ||
      Math.hypot((heel.x - toe.x) * width, (heel.y - toe.y) * height) < 1.5
    )
      return
    // Project each point before averaging. A raised foot may still fool this 2D check.
    const a = transform.project(heel),
      b = transform.project(toe)
    if (!a || !b || distance(a, b) < 0.08 || distance(a, b) > 2.2) return
    return mid(a, b)
  }
  const left = shoe(27),
    right = shoe(28)
  if (!left || !right || distance(left, right) < 0.16 || distance(left, right) > 6) return
  return { ...mid(left, right), time }
}

export function courtTrack(data: CourtData, frames: readonly PoseFrame[], width: number, height: number) {
  const transform = courtTransform(data.corners)
  const paths: Station[][] = []
  let path: Station[] = []
  function finish() {
    if (path.length >= 3 && path[path.length - 1].time - path[0].time >= 0.15 - 1e-6) paths.push(path)
    path = []
  }
  let prevTime = -1
  for (const f of frames) {
    const p =
      transform && finite(width) && finite(height) && width > 0 && height > 0 && f.time > prevTime
        ? station(f, transform, width, height)
        : undefined
    if (finite(f.time)) prevTime = Math.max(prevTime, f.time)
    if (!p) {
      finish()
      continue
    }
    const prev = path.at(-1)
    if (prev) {
      const dt = p.time - prev.time
      const switched = farSide(prev) !== farSide(p)
      if (dt > 0.16 || distance(prev, p) > 0.65 + 24 * dt || switched) finish()
    }
    path.push(p)
  }
  finish()
  const points = paths.flat()
  const zones: Record<Zone, number> = { deep: 0, middle: 0, kitchen: 0, outside: 0 }
  for (const p of points) zones[courtZone(p)]++
  function span(key: 'x' | 'y', total: number) {
    const values = points.map((p) => p[key]).sort((a, b) => a - b)
    const trim = Math.round(0.1 * (values.length - 1))
    return Math.round((100 * (values[values.length - 1 - trim] - values[trim])) / total)
  }
  const bothSides = points.some(farSide) && points.some((p) => !farSide(p))
  const enough = !bothSides && points.length >= 6 && points.length >= frames.length / 2
  const range = enough ? { across: span('x', 20), along: span('y', 44) } : undefined
  return { paths, points, zones, range, total: frames.length, bothSides }
}

const invalid = () => {
  throw Error('球場定位或手動落點資料無效，請重新核對。')
}
function object(v: unknown) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return invalid()
  return v as Record<string, unknown>
}
function point(v: unknown): Point {
  const { x, y } = object(v)
  if (!finite(x) || !finite(y) || !unit(x) || !unit(y)) return invalid()
  return { x, y }
}
export function parseCourt(v: unknown, duration: number): CourtData {
  const raw = object(v)
  if (
    !finite(duration) ||
    duration <= 0 ||
    !Array.isArray(raw.corners) ||
    raw.corners.length !== 4 ||
    !Array.isArray(raw.bounces) ||
    raw.bounces.length > maxBounces
  )
    return invalid()
  const corners = Array.from(raw.corners, point) as Corners
  const transform = courtTransform(corners)
  if (!transform) return invalid()
  let previous = -1
  const bounces = Array.from(raw.bounces, (item): Bounce => {
    const p = point(item)
    const { time, result, note } = object(item)
    if (
      !transform.project(p) ||
      !finite(time) ||
      time < 0 ||
      time > duration ||
      time - previous < 0.001 - 1e-9 ||
      (result !== 'success' && result !== 'error' && result !== 'unknown')
    )
      return invalid()
    previous = time
    const bounce: Bounce = { ...p, time, result }
    if (note !== undefined) {
      if (typeof note !== 'string' || note.length > 64 || /[\u0000-\u001f\u007f]/.test(note)) return invalid()
      if (note.trim()) bounce.note = note.trim()
    }
    return bounce
  })
  return { corners, bounces }
}

export function courtText(data: CourtData, frames?: readonly PoseFrame[], width?: number, height?: number) {
  const transform = courtTransform(data.corners)
  if (!transform) return '球場定位無效'
  const lines = ['球場定位 · 手動校正，站位為雙腳中點估算，不能判線或判定踩線。']
  if (frames && width && height) {
    const { points, total, zones, range, bothSides } = courtTrack(data, frames, width, height)
    lines.push('可用站位 ' + points.length + '／' + total + ' 張')
    if (range) {
      lines.push(
        (Object.keys(zoneLabels) as Zone[])
          .map((z) => zoneLabels[z] + ' ' + Math.round((100 * zones[z]) / points.length) + '%')
          .join('、'),
      )
      lines.push('中間八成位置跨度約占場寬 ' + range.across + '%、場長 ' + range.along + '%。')
    } else
      lines.push(
        bothSides ? '站位分布在球網兩側，請核對球員與校正。' : '可用站位不足，略過區域比例及移動範圍。',
      )
  }
  lines.push('手動彈跳落點 ' + data.bounces.length + ' 筆')
  for (const b of data.bounces) {
    const p = transform.project(b)
    lines.push(
      [b.time.toFixed(3) + ' 秒', p ? positionLabel(p) : '無法投影', bounceResults[b.result], b.note]
        .filter(Boolean)
        .join(' · '),
    )
  }
  return lines.join('\n')
}
