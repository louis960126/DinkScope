import type { Landmark } from './motion'

export type PracticePoint = { x: number; y: number }
export type PracticePick = PracticePoint & { time: number }
export type TrackStatus = 'matched' | 'missing' | 'uncertain' | 'outside'
type Pose = readonly Landmark[]
type Color = readonly [number, number, number]
type Body = {
  index: number
  x: number
  y: number
  scale: number
  radius: number
  color?: Color
}
export type PracticeObservation = {
  time: number
  people: Landmark[][]
  colors?: (Color | undefined)[]
  excluded?: number
  target?: TrackStatus
}

// A corner head-and-shoulders panel can have high landmark confidence, even
// for the synthetic hips projected below the panel. The close-up drill needs
// the torso in the main picture. Reject all four corners symmetrically.
export function cornerPose(p: Pose) {
  if (!p[11] || !p[12]) return false
  const x = (p[11].x + p[12].x) / 2
  const y = (p[11].y + p[12].y) / 2
  const edgeX = Math.min(x, 1 - x)
  const edgeY = Math.min(y, 1 - y)
  return edgeX < 0.22 && edgeY < 0.32 && edgeX + edgeY < 0.45
}

// The preview uses object-fit: contain. Ignore taps in its letterbox bars.
export function practicePoint(
  box: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  width: number,
  height: number,
  clientX: number,
  clientY: number,
): PracticePoint | undefined {
  if (!(width > 0 && height > 0 && box.width > 0 && box.height > 0)) return
  const ratio = Math.min(box.width / width, box.height / height)
  const x = 0.5 + (clientX - box.left - box.width / 2) / (width * ratio)
  const y = 0.5 + (clientY - box.top - box.height / 2) / (height * ratio)
  if (x >= 0 && y >= 0 && x <= 1 && y <= 1) return { x, y }
}

function body(p: Pose, index: number, w: number, h: number): Body | undefined {
  if (
    cornerPose(p) ||
    ![11, 12, 23, 24].every((k) => p[k] && (p[k].visibility ?? 0) >= 0.45 && (p[k].presence ?? 1) >= 0.45)
  )
    return
  const sx = ((p[11].x + p[12].x) * w) / 2,
    sy = ((p[11].y + p[12].y) * h) / 2
  const hx = ((p[23].x + p[24].x) * w) / 2,
    hy = ((p[23].y + p[24].y) * h) / 2
  const scale = Math.hypot(sx - hx, sy - hy)
  if (!(scale >= Math.max(22, h * 0.1) && hy - sy >= 0.58 * scale)) return
  return {
    index,
    x: (sx + hx) / 2,
    y: (sy + hy) / 2,
    scale,
    radius: Math.max(0.45 * scale, 0.7 * Math.abs(p[11].x - p[12].x) * w),
  }
}

// A small median shirt patch is a veto against jumping to another player.
// Do not persist images or colours outside the running comparison.
export function practiceColors(people: readonly Pose[], ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas
  return people.map((p, i): Color | undefined => {
    const b = body(p, i, width, height)
    if (!b) return
    const r = Math.max(2, Math.round(0.09 * b.scale))
    const x = Math.round(b.x),
      y = Math.round(b.y - 0.12 * b.scale)
    if (x < r || y < r || x + r >= width || y + r >= height) return
    const { data } = ctx.getImageData(x - r, y - r, 2 * r, 2 * r)
    function median(offset: number) {
      const vals: number[] = []
      for (let j = offset; j < data.length; j += 4) vals.push(data[j])
      return vals.sort((a, b) => a - b)[vals.length >> 1]
    }
    return [median(0), median(1), median(2)]
  })
}

export function practiceTracker(point: PracticePoint, width: number, height: number) {
  let last: Body | undefined,
    first: Body | undefined,
    time = 0,
    vx = 0,
    vy = 0,
    failed: TrackStatus | undefined
  return (
    people: readonly Pose[],
    now: number,
    colors?: readonly (Color | undefined)[],
  ): { index?: number; status: TrackStatus } => {
    if (failed) return { status: failed }
    const prev = last
    const dt = Math.abs(now - time)
    if (prev && dt > 0.34) return { status: (failed = 'missing') }
    const candidates = people
      .flatMap((p, i) => {
        const b = body(p, i, width, height)
        if (!b) return []
        b.color = colors?.[i]
        if (!prev) {
          const score = Math.hypot(
            (b.x - point.x * width) / b.radius,
            (b.y - point.y * height) / (0.76 * b.scale),
          )
          return score <= 1 ? [{ b, score }] : []
        }
        const scale = b.scale / prev.scale
        const distance = Math.hypot(b.x - prev.x - vx * dt, b.y - prev.y - vy * dt) / prev.scale
        if (scale < 0.72 || scale > 1.38 || distance > Math.min(0.58, 0.26 + dt * 2.1)) return []
        const color = b.color,
          original = first?.color
        const shift =
          color && original
            ? Math.hypot(color[0] - original[0], color[1] - original[1], color[2] - original[2])
            : 0
        if (shift > 95) return []
        return [{ b, score: distance + Math.abs(Math.log(scale)) * 0.5 + shift / 240 }]
      })
      .sort((a, b) => a.score - b.score)
    if (!candidates.length) {
      if (!prev) failed = 'outside'
      return { status: failed ?? 'missing' }
    }
    if (candidates.length > 1 && candidates[1].score - candidates[0].score < 0.24)
      return { status: (failed = 'uncertain') }
    const chosen = candidates[0].b
    if (prev && dt > 0) {
      vx = 0.6 * vx + (0.4 * (chosen.x - prev.x)) / dt
      vy = 0.6 * vy + (0.4 * (chosen.y - prev.y)) / dt
    }
    first ??= chosen
    last = chosen
    time = now
    return { index: chosen.index, status: 'matched' }
  }
}

// Run both directions from the exact frame the player marked. Do not seek a
// replacement if the anchor missed or two people become indistinguishable.
export function practiceRows(rows: PracticeObservation[], w: number, h: number, pick?: PracticePick) {
  function apply(i: number, tracker?: ReturnType<typeof practiceTracker>) {
    const row = rows[i]
    const excluded = row.people.filter(cornerPose).length
    const match = tracker?.(row.people, row.time, row.colors)
    rows[i] = {
      time: row.time,
      people: match
        ? match.index === undefined
          ? []
          : [row.people[match.index]]
        : row.people.filter((p) => !cornerPose(p)),
      ...(excluded ? { excluded } : {}),
      ...(match ? { target: match.status } : {}),
    }
  }
  if (!pick) {
    rows.forEach((_, i) => apply(i))
    return rows
  }
  if (!rows.length) return rows
  const anchor = rows.reduce(
    (k, r, i) => (Math.abs(r.time - pick.time) < Math.abs(rows[k].time - pick.time) ? i : k),
    0,
  )
  const fwd = practiceTracker(pick, w, h),
    back = practiceTracker(pick, w, h)
  const seed = rows[anchor]
  back(seed.people, seed.time, seed.colors)
  for (let i = anchor; i < rows.length; i++) apply(i, fwd)
  for (let i = anchor - 1; i >= 0; i--) apply(i, back)
  return rows
}
