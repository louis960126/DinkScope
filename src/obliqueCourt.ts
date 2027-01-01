import { courtTransform, type Corners, type Point } from './court'
import type { Pixels } from './matchTypes'

type Mark = { x: number; y: number; weight: number }
type Edge = { slope: number; offset: number; weight: number }
const yAt = (e: Edge, x: number) => e.slope * x + e.offset

// Oblique baselines and sidelines have opposite signs. Vote in y(x), with
// the same convention for left- and right-handed camera placements.
function markings(img: Pixels) {
  const { data, width: w, height: h } = img
  const level = (k: number) => Math.min(data[k], data[k + 1], data[k + 2])
  const marks: Mark[] = []
  const depth = Math.max(4, Math.round(w * 0.013))
  const dy = 4 * w
  for (let y = Math.max(depth, Math.floor(h * 0.21)); y < h - depth; y++) {
    for (let x = 1; x < w - 1; x++) {
      const k = (y * w + x) * 4
      const v = level(k)
      if (v < 100 || v < level(k - dy) || v <= level(k + dy)) continue
      const strength = v - Math.max(level(k - depth * dy), level(k + depth * dy))
      if (strength < 14) continue
      let lo = 0,
        hi = 0
      while (lo < depth && v - level(k - (lo + 1) * dy) < strength * 0.4) lo++
      while (hi < depth && v - level(k + (hi + 1) * dy) < strength * 0.4) hi++
      marks.push({ x, y: y + (hi - lo) / 2, weight: Math.min(1, strength / 58) })
    }
  }
  return marks
}

function lines(points: Mark[], w: number, h: number) {
  const peaks: Edge[] = []
  const bins = new Float32Array(2 * w + h + 10)
  for (let i = -200; i <= 200; i++) {
    const slope = i * 0.009
    if (Math.abs(slope) < 0.035) continue
    bins.fill(0)
    for (const p of points) bins[Math.round(p.y - slope * (p.x - w / 2) + w)] += p.weight
    for (let j = 1; j < bins.length - 1; j++) {
      if (bins[j] < bins[j - 1] || bins[j] <= bins[j + 1]) continue
      const weight = bins[j - 1] + bins[j] + bins[j + 1]
      if (weight > w * 0.07) peaks.push({ slope, offset: j - w - (slope * w) / 2, weight })
    }
  }
  const out: Edge[] = []
  for (const line of peaks.sort((a, b) => b.weight - a.weight)) {
    const similar = (e: Edge) =>
      Math.abs(yAt(e, w * 0.5) - yAt(line, w * 0.5)) + Math.abs(e.slope - line.slope) * w * 0.3 < 6
    if (out.some(similar)) continue
    // Narrow the inlier band after each weighted linear fit. This keeps
    // the final intersections stable even on a shallow, one-pixel stripe.
    for (const tol of [3, 1.65, 1.15]) {
      let n = 0,
        sx = 0,
        sy = 0,
        sxx = 0,
        sxy = 0
      for (const p of points) {
        if (Math.abs(yAt(line, p.x) - p.y) > tol) continue
        n += p.weight
        sx += p.x * p.weight
        sy += p.y * p.weight
        sxx += p.x * p.x * p.weight
        sxy += p.x * p.y * p.weight
      }
      if (sxx * n > sx * sx) {
        line.slope = (sxy * n - sx * sy) / (sxx * n - sx * sx)
        line.offset = (sy - line.slope * sx) / n
        line.weight = n
      }
    }
    if (line.weight > w * 0.061 && !out.some(similar)) out.push(line)
    if (out.length >= 22) break
  }
  return out.sort((a, b) => b.weight - a.weight)
}

function intersection(a: Edge, b: Edge, w: number, h: number): Point {
  const x = (a.offset - b.offset) / (b.slope - a.slope)
  return { x: (x + 0.5) / w, y: (yAt(a, x) + 0.5) / h }
}

// Check ridges perpendicular to the predicted paint. The far markings can
// be behind mesh and only a fraction of a pixel wide after resizing.
function support(img: Pixels, a: Point, b: Point, weak = false) {
  const { width: w, height: h, data } = img
  const dx = (b.x - a.x) * w,
    dy = (b.y - a.y) * h
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 0
  const step = Math.abs(dx) > Math.abs(dy) ? 4 * w : 4
  const stride = Math.max(1, Math.round(w / 720))
  const range = Math.max(2, Math.ceil(w * (weak ? 0.005 : 0.004)))
  const half = Math.max(3, Math.round(w * (weak ? 0.004 : 0.008)))
  const lum = (i: number) => Math.min(data[i], data[i + 1], data[i + 2])
  let total = 0
  for (let t = 0; t < 28; t++) {
    const u = (t + 1) / 29
    const x = Math.floor(a.x * w + dx * u),
      y = Math.floor(a.y * h + dy * u)
    const k = (x + y * w) * 4
    if (x < half + range || x >= w - half - range || y < half + range || y >= h - half - range) continue
    let best = 0
    for (let j = -range; j <= range; j += stride) {
      const origin = k + j * step,
        v = lum(origin)
      const diff = v - Math.max(lum(origin + half * step), lum(origin - half * step))
      if (v < (weak ? 65 : 95) || diff < (weak ? 6 : 12)) continue
      const strength = Math.min(1, diff / (weak ? 25 : 45)) * (1 - (0.35 * Math.abs(j)) / range)
      if (strength > best) best = strength
    }
    total += best
  }
  return total / 28
}

export function obliqueFit(img: Pixels, c: Corners) {
  const tr = courtTransform(c)
  if (!tr) return 0
  const [a, b, q, p] = c
  if (
    (p.x - a.x) * (q.x - b.x) <= 0 ||
    Math.abs(p.y - q.y) < 0.075 ||
    Math.abs(p.y - q.y) < Math.abs(a.y - b.y) * 1.25
  )
    return 0
  const l = tr.image(0, 29),
    r = tr.image(20, 29)
  const base = support(img, p, q)
  if (base < 0.37) return 0
  const kitchen = support(img, l, r)
  if (kitchen < 0.33) return 0
  const left = support(img, p, l),
    right = support(img, q, r)
  if (Math.min(left, right) < 0.2 || left + right < 0.88) return 0
  const centre = support(img, tr.image(10, 29), tr.image(10, 44))
  if (centre < 0.3) return 0
  // Sidelines stop at a true baseline. If both clearly continue, the
  // apparent baseline may instead be one of the non-volley zone lines.
  const beyondLeft = support(img, tr.image(0, 45), tr.image(0, 49))
  const beyondRight = support(img, tr.image(20, 45), tr.image(20, 49))
  if (Math.min(beyondLeft, beyondRight) > 0.42) return 0
  const far = support(img, a, b, true)
  const farMid = support(img, tr.image(10, 0), tr.image(10, 15), true)
  const farZone = support(img, tr.image(0, 15), tr.image(20, 15), true)
  // A net tape edge can align with a predicted far baseline. Require
  // support inside that service area as well, even through the mesh.
  if (farMid + farZone < 0.45 || far + farMid + farZone < 0.77 || Math.max(far, farMid) < 0.32) return 0
  return (base + kitchen + left + right + centre * 1.4 + (far + farMid + farZone) * 0.6) / 7.2
}

export function findObliqueCourt(img: Pixels) {
  const { width: w, height: h } = img
  const pts = markings(img)
  if (pts.length < w * 0.24 || pts.length > w * h * 0.048) return
  const edges = lines(pts, w, h)
  let best: { corners: Corners; score: number } | undefined
  for (const sign of [1, -1]) {
    const base = edges.filter(
      (e) =>
        e.slope * sign < -0.105 && e.slope * sign > -0.86 && e.weight > w * 0.14 && yAt(e, w / 2) > h * 0.4,
    )
    const cross = edges.filter((e) => e.slope * sign < -0.022 && e.slope * sign > -0.42 && e.weight > w * 0.1)
    const steep = edges.filter((e) => e.slope * sign > 0.42 && e.weight > w * 0.077)
    const shallow = edges.filter(
      (e) => e.slope * sign > 0.045 && e.slope * sign < 0.45 && e.weight > w * 0.08,
    )
    for (const front of base)
      for (const back of cross) {
        if (back.slope * sign < front.slope * sign * 0.76) continue
        for (const s of steep)
          for (const t of shallow) {
            if (sign * (s.slope - t.slope) < 0.29) continue
            const [l, r] = sign === 1 ? [s, t] : [t, s]
            const p = intersection(l, front, w, h),
              q = intersection(r, front, w, h)
            if (q.x - p.x < 0.29 || p.x < 0 || q.x > 1 || Math.max(p.y, q.y) > 1 || Math.min(p.y, q.y) < 0.24)
              continue
            const d = intersection(l, back, w, h),
              e = intersection(r, back, w, h)
            if (e.x - d.x < 0.2 || e.x - d.x > q.x - p.x || Math.min(p.y - d.y, q.y - e.y) < 0.033) continue
            // Map the visible 20 × 15 ft service area onto the temporary
            // transform's 20 × 44 rectangle. The real far baseline lies
            // 29 ft beyond its top edge, often partly obscured by the net.
            const local = courtTransform([d, e, q, p])
            if (!local) continue
            const far = (-29 * 44) / 15
            const a = local.image(0, far),
              b = local.image(20, far)
            if (b.x - a.x < 0.105 || Math.min(p.y - a.y, q.y - b.y) < 0.067) continue
            const corners: Corners = [a, b, q, p]
            const score = obliqueFit(img, corners)
            if (score > 0.49 && (!best || score > best.score)) best = { corners, score }
          }
      }
  }
  // The far baseline was extrapolated. Keep the score below the
  // single-frame acceptance threshold so autoCorners requires consensus.
  return best && { corners: best.corners, score: Math.min(0.75, best.score) }
}
