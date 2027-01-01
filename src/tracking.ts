import type { Landmark, PoseFrame } from './motion'

// Quality gates for a single fixed camera. Never invent or interpolate missing joints.
export function stableTracks(frames: PoseFrame[], width: number, height: number): PoseFrame[] {
  const px = (a: Landmark, b: Landmark) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height)
  const seen = (p?: Landmark) => !!p && (p.visibility ?? 0) >= 0.6
  const center = (points: readonly Landmark[], i: number) => {
    const a = points[i],
      b = points[i + 1]
    return seen(a) && seen(b) ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : undefined
  }
  const result = frames.map((f) => ({ ...f, landmarks: f.landmarks?.map((p) => ({ ...p })) ?? null }))
  // In a one-frame swap, the trunk teleports and immediately returns. Preserve turns and gradual motion.
  const trunks = frames.map((f) => {
    if (!f.landmarks) return
    const top = center(f.landmarks, 11),
      hip = center(f.landmarks, 23)
    if (top && hip) return { top, hip, scale: px(top, hip) }
  })
  for (let i = 1; i + 1 < frames.length; i++) {
    const a = trunks[i - 1],
      b = trunks[i],
      c = trunks[i + 1]
    if (!a || !b || !c || frames[i + 1].time - frames[i - 1].time > 0.26) continue
    const ref = (a.scale + c.scale) / 2
    if (ref < 24) continue
    if (
      (['top', 'hip'] as const).some(
        (k) => px(a[k], c[k]) < ref * 0.32 && Math.min(px(a[k], b[k]), px(b[k], c[k])) > ref * 0.6,
      )
    )
      result[i].landmarks = null
  }
  // A hand locked only briefly to a background player can have high per-frame confidence.
  // Keep continuous shoulder / elbow / wrist runs and suppress the rest on the overlay too.
  for (const arm of [11, 12]) {
    let begin = -1
    const finish = (end: number) => {
      if (begin !== -1 && result[end - 1].time - result[begin].time < 0.32 - 1e-6) {
        for (let i = begin; i < end; i++) {
          const pts = result[i].landmarks!
          pts[arm + 2].visibility = 0
          pts[arm + 4].visibility = 0
        }
      }
      begin = -1
    }
    for (let i = 0; i < result.length; i++) {
      const points = result[i].landmarks
      if (begin !== -1 && result[i].time - result[i - 1].time > 0.16) finish(i)
      if (!points || ![arm, arm + 2, arm + 4].every((j) => seen(points[j]))) {
        finish(i)
        if (points) points[arm + 4].visibility = 0
      } else if (begin === -1) begin = i
    }
    finish(result.length)
  }
  return result
}
export const armCoverage = (frames: PoseFrame[], hand: 'left' | 'right') =>
  frames.filter((f) => (f.landmarks?.[hand === 'left' ? 15 : 16]?.visibility ?? 0) >= 0.6).length
