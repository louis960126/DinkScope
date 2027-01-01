import { matchTransform, croppedCourt, type Corners, type Point } from './court'
import type { Pixels } from './matchTypes'
// If the near baseline is missing the visible far baseline and near
// kitchen boundary subtend 29 feet. Extrapolate only after checking the
// projective denominator, ordering and bounds on the missing corners.
export function fromKitchen(marked: readonly Point[]): Corners | undefined {
  const partial = matchTransform(marked)
  if (!partial) return
  const corners: Corners = [
    marked[0],
    marked[1],
    partial.image(20, (44 * 44) / 29),
    partial.image(0, (44 * 44) / 29),
  ]
  if (
    !croppedCourt(corners) ||
    !matchTransform(corners) ||
    Math.min(corners[2].y - marked[2].y, corners[3].y - marked[3].y) < 0.07
  )
    return
  return corners
}

// Low camera angles make the projected sidelines almost horizontal. Vote
// in y(x) space so their slopes stay bounded even with a wide-angle lens.
type Stripe = { m: number; b: number; weight: number; start: number; end: number }
type Vote = { x: number; y: number; v: number }
const at = (s: Stripe, x: number) => s.m * x + s.b
const clamp = (n: number) => Math.max(0, Math.min(1, n))

// A painted stripe is a thin ridge in the weakest channel. No particular
// floor colour is required. Outside the court the floor can also be bright.
function edges({ data, width: w, height: h }: Pixels) {
  const pts: Vote[] = []
  const d = w * 4 * Math.max(2, Math.round(w / 220))
  for (let x = 1; x < w - 1; x++) {
    for (let y = Math.floor(h * 0.26); y < h - 1 - d / (4 * w); y++) {
      const i = 4 * (x + y * w)
      const v = Math.min(data[i], data[i + 1], data[i + 2])
      if (v < 82) continue
      const prev = Math.min(data[i - 4 * w], data[i - 4 * w + 1], data[i - 4 * w + 2])
      const next = Math.min(data[i + 4 * w], data[i + 4 * w + 1], data[i + 4 * w + 2])
      if (v < prev || v <= next) continue
      const lo = Math.min(data[i - d], data[i - d + 1], data[i - d + 2])
      const hi = Math.min(data[i + d], data[i + d + 1], data[i + d + 2])
      if (v - hi < 16 || v - lo < 4) continue
      const strength = clamp((v - hi) / 42) * clamp((v - lo) / 22)
      pts.push({ x, y, v: strength })
    }
  }
  return pts
}

function hough(pts: Vote[], sign: number, w: number, h: number) {
  const peaks: Stripe[] = []
  const bins = new Float32Array(Math.ceil(4 * h + 2 * w))
  const pool = pts.filter((p) => (sign < 0 ? p.x < w * 0.61 : p.x > w * 0.39))
  for (let i = 1; i <= 100; i++) {
    const slope = sign * (0.23 + i * 0.006)
    bins.fill(0)
    for (const p of pool) bins[Math.round(p.y - slope * p.x + w)] += p.v
    for (let j = 2; j < bins.length - 2; j++) {
      if (bins[j] < bins[j - 1] || bins[j] <= bins[j + 1]) continue
      const weight = bins[j] + bins[j - 1] + bins[j + 1]
      if (weight > w * 0.045) peaks.push({ m: slope, b: j - w, weight, start: w, end: 0 })
    }
  }
  const picked: Stripe[] = []
  for (const p of peaks.sort((a, b) => b.weight - a.weight)) {
    const mid = sign < 0 ? w * 0.25 : w * 0.75
    if (picked.some((a) => Math.abs(at(a, mid) - at(p, mid)) + Math.abs(a.m - p.m) * w * 0.1 < 9)) continue
    for (const d of [3, 1.9]) {
      let n = 0,
        x = 0,
        y = 0,
        xx = 0,
        xy = 0
      const hits = []
      for (const q of pool) {
        if (Math.abs(q.y - at(p, q.x)) > d) continue
        x += q.x * q.v
        y += q.y * q.v
        xx += q.x * q.x * q.v
        xy += q.x * q.y * q.v
        n += q.v
        hits.push(q.x)
      }
      if (n * xx > x * x) {
        p.m = (n * xy - x * y) / (n * xx - x * x)
        p.b = (y - p.m * x) / n
        // Find the extent of a continuous marking. Ignore isolated bright
        // points from subtitles, rackets and adjacent courts.
        const density = new Set(hits)
        const span = Math.max(5, Math.round(w * 0.037))
        const dense = [...density].filter((k) => {
          let n = 0
          for (let i = 0; i < span; i++) if (density.has(k + i)) n++
          return n >= span * 0.63
        })
        if (dense.length) {
          p.start = dense[0]
          p.end = Math.max(...hits.filter((x) => x <= dense[dense.length - 1] + span))
        }
      }
    }
    picked.push(p)
    if (picked.length >= 3) break
  }
  return picked
}

const point = (x: number, y: number) => ({ x, y })
// Support both white-on-grey paint and colour changes where a thin line
// vanishes during downsampling. Measure changes across, not along, the line.
function line(src: Pixels, x: number, y: number, kind: 'base' | 'side' | 'kitchen' | 'far' | 'centre') {
  const { data, width: w, height: h } = src
  const px = Math.round(x),
    py = Math.round(y)
  const vertical = kind === 'centre'
  const step = vertical ? 4 : 4 * w
  const r = Math.max(2, Math.round(w / (vertical ? 140 : 250)))
  if (px <= r || px >= w - r || py <= r || py >= h - r) return 0
  const k = (px + w * py) * 4
  const a = k - r * step,
    b = k + r * step
  const above = Math.min(data[a], data[a + 1], data[a + 2]),
    below = Math.min(data[b], data[b + 1], data[b + 2])
  const satA = Math.max(data[a], data[a + 1], data[a + 2]) - above
  const satB = Math.max(data[b], data[b + 1], data[b + 2]) - below
  const v = Math.min(data[k], data[k + 1], data[k + 2])
  const white = clamp((v - Math.max(above, below) - 4) / 28) * clamp((v - 70) / 50)
  if (vertical) return white
  if (kind === 'kitchen') {
    const r = data[a] - data[b],
      g = data[a + 1] - data[b + 1],
      b0 = data[a + 2] - data[b + 2]
    return Math.max(white * 0.75, clamp((Math.max(r, g, b0) - Math.min(r, g, b0) - 13) / 34))
  }
  const diff = kind === 'base' ? satA - satB : satB - satA
  return Math.max(white * 0.76, clamp((diff - 9) / 28) * clamp((v - 54) / 48))
}

function scan(
  img: Pixels,
  a: Point,
  b: Point,
  kind: Parameters<typeof line>[3],
  curve = 0,
  margin = 0.04,
  tolerance = 1,
) {
  let sum = 0,
    n = 0
  for (let i = 0; i < 32; i++) {
    const u = margin + ((1 - 2 * margin) * (i + 0.5)) / 32
    const x = a.x + (b.x - a.x) * u,
      y = a.y + (b.y - a.y) * u + 4 * curve * u * (1 - u)
    if (x < 2 || x >= img.width - 2 || y < 2 || y >= img.height - 2) continue
    let peak = 0
    for (let j = -tolerance; j <= tolerance; j++) {
      peak = Math.max(peak, kind === 'centre' ? line(img, x + j, y, kind) : line(img, x, y + j, kind))
    }
    sum += peak
    n++
  }
  return n >= 7 ? sum / n : 0
}

function cross(img: Pixels, l: Stripe, r: Stripe, from: number, to: number, kind: 'far' | 'kitchen') {
  const { width: w } = img
  let best = 0,
    ends: Point[] = []
  const mid = (l.b - r.b) / (r.m - l.m)
  for (let y = Math.floor(from); y < to; y += 0.5) {
    for (let s = -4; s <= 4; s++) {
      const m = s * 0.014
      const a = (y - mid * m - l.b) / (l.m - m),
        b = (y - mid * m - r.b) / (r.m - m)
      if (b - a < w * 0.093 || a < 0 || b > w) continue
      const p = point(a, at(l, a)),
        q = point(b, at(r, b))
      const v = scan(img, p, q, kind, 0, 0.035, 0) - Math.abs(s) * 0.009
      if (v > best) {
        best = v
        ends = [p, q]
      }
    }
  }
  return { v: best, ends }
}

// Intersect the two dominant oblique stripes with cross-court lines. The
// width of each service box grows in proportion to distance from the
// convergence point. Look for a narrow far baseline and a wider kitchen.
function geom(img: Pixels, l: Stripe, r: Stripe) {
  const { width: w, height: h } = img
  const apex = (l.b - r.b) / (r.m - l.m),
    y = at(l, apex)
  const top = y + (0.11 * w) / (1 / r.m - 1 / l.m)
  const bottom = Math.min(at(l, l.start), at(r, r.end))
  if (apex < w * 0.2 || apex > w * 0.8 || bottom - top < h * 0.095 || !isFinite(bottom) || bottom < h * 0.48)
    return
  const far = cross(img, l, r, Math.max(h * 0.25, top), y + (bottom - y) * 0.36, 'far')
  if (far.v < 0.28) return
  const [a, b] = far.ends
  const inset = Math.max(1, w / 310)
  const baseline = [
    point(r.end - inset, at(r, r.end - inset)),
    point(l.start + inset, at(l, l.start + inset)),
  ]
  const factor = (b.x - a.x) / (1 / r.m - 1 / l.m)
  const near = cross(img, l, r, y + factor * 1.48, Math.min(h * 0.97, y + factor * 2.57), 'kitchen')
  if (near.v < 0.24) return
  const [d, c] = near.ends
  const normalize = (p: Point) => point((p.x + 0.5) / w, (p.y + 0.5) / h)
  const full = [a, b, ...baseline].map(normalize) as Corners
  const cropped =
    baseline[1].x < w * 0.014 || baseline[0].x > w * 0.986 || baseline.some((p) => p.y > h * 0.98)
  const support = baselineScore(img, baseline[1], baseline[0])
  if (!cropped && support < 0.69) {
    let best = support
    for (let i = 1; i <= 3; i++) {
      const dx = i * w * 0.006
      const x0 = baseline[1].x - dx,
        x1 = baseline[0].x + dx
      if (x0 < 0 || x1 >= w) break
      const p = point(x0, at(l, x0)),
        q = point(x1, at(r, x1))
      const score = baselineScore(img, p, q)
      if (score > best) {
        best = score
        full[2] = normalize(q)
        full[3] = normalize(p)
      }
    }
  }
  if (cropped && support < 0.42) {
    const partial = [a, b, c, d].map(normalize)
    const cut = fromKitchen(partial)
    if (!cut) return
    full[2] = cut[2]
    full[3] = cut[3]
  }
  const tr = matchTransform(full)
  if (!tr) return
  return { corners: full, sides: l.weight + r.weight }
}

// The projected corners are retained. A quadratic sag is used only to
// score the curved paint between them, not to alter the court transform.
function baselineScore(img: Pixels, p: Point, q: Point) {
  const r = Math.max(1, Math.round(img.width / 350))
  let base = 0
  for (let i = -1; i <= 8; i++)
    base = Math.max(base, scan(img, p, q, 'base', i * img.height * 0.007, 0.025, r))
  return base
}

function wideScore(img: Pixels, c: Corners) {
  const { width: w, height: h } = img
  const tr = matchTransform(c)
  if (!tr) return 0
  const [a, b, q, p] = c.map(({ x, y }) => point(x * w, y * h))
  const [d, e] = [0, 20].map((x) => tr.image(x, 29)).map(({ x, y }) => point(x * w, y * h))
  if (
    a.x - p.x < (p.y - a.y) * 0.85 ||
    q.x - b.x < (q.y - b.y) * 0.85 ||
    q.x - p.x < (b.x - a.x) * 1.7 ||
    Math.abs(p.y - q.y) > (q.x - p.x) * 0.115 ||
    Math.abs(a.y - b.y) > (b.x - a.x) * 0.1
  )
    return 0
  const r = Math.max(1, Math.round(w / 350))
  const left = scan(img, a, p, 'side', 0, 0.025, r),
    right = scan(img, b, q, 'side', 0, 0.025, r)
  if (Math.min(left, right) < 0.24 || left + right < 1.02) return 0
  const far = scan(img, a, b, 'far', 0, 0.06, r)
  if (far < 0.27) return 0
  const cut = croppedCourt(c)
  const base = cut ? 0 : baselineScore(img, p, q)
  if (!cut && base < 0.42) return 0
  let zone = 0,
    offset = 0
  for (let i = -4; i <= 4; i++) {
    const dy = h * 0.006 * i
    const v =
      scan(img, point(d.x, d.y + dy), point(e.x, e.y + dy), 'kitchen', 0, 0.06, r) - Math.abs(i) * 0.04
    if (v > zone) {
      zone = v
      offset = dy
    }
  }
  if (zone < 0.3) return 0
  const [f, g] = [0, 20].map((x) => tr.image(x, 15)).map(({ x, y }) => point(x * w, y * h))
  const farZone = scan(img, f, g, 'kitchen', 0, 0.06, r * 2)
  if (farZone < 0.23) return 0
  const z = tr.image(10, 29),
    j = tr.image(10, 44)
  let center = 0
  const half = point(z.x * w, z.y * h + offset)
  const end = point(j.x * w, j.y * h)
  const width = (e.x - d.x) * 0.08
  for (let x = -width; x <= width; x += r * 1.8) {
    const start = point(half.x + x, half.y)
    for (let m = -1; m <= 1; m++) {
      const finish = point(end.x + x + m * 0.065 * (end.y - half.y), end.y)
      const fit = scan(img, start, finish, 'centre', 0, 0.05, r * 2)
      center = Math.max(center, fit)
    }
  }
  if (center < 0.31) return 0
  return (left + right + far + zone + center + (cut ? 0 : base)) / (cut ? 5 : 6)
}

// Compensate for small, coherent changes in framing when testing a
// previously accepted court. Each candidate must still pass all checks.
export function wideCourtFit(img: Pixels, c: Corners) {
  const normal = wideScore(img, c)
  if (normal || c[2].x - c[1].x < (((c[2].y - c[1].y) * img.height) / img.width) * 0.85) return normal
  for (const z of [0.974, 1.026, 0.949, 1.051]) {
    const adjusted = c.map((p) => point((p.x - 0.5) * z + 0.5, (p.y - 0.5) * z + 0.5)) as Corners
    if (croppedCourt(c) && !croppedCourt(adjusted)) continue
    const score = wideScore(img, adjusted)
    if (score > 0.56) return score * 0.78
  }
  return 0
}

export function findWideCourt(img: Pixels) {
  const { width: w, height: h } = img
  const pts = edges(img)
  if (pts.length < w * 0.14 || pts.length > w * h * 0.055) return
  const left = hough(pts, -1, w, h),
    right = hough(pts, 1, w, h)
  let best: { corners: Corners; score: number } | undefined
  for (const l of left)
    for (const r of right) {
      if (l.weight < left[0].weight * 0.56 || r.weight < right[0].weight * 0.56) continue
      const m = geom(img, l, r)
      if (!m) continue
      const fit = wideScore(img, m.corners)
      if (fit < 0.56) continue
      const score = fit * 0.87 + Math.min(1, (m.sides / w) * 1.8) * 0.13
      if (!best || score > best.score) best = { corners: m.corners, score }
    }
  // The wide-lens solution needs agreement from another frame.
  return best && { corners: best.corners, score: Math.min(0.75, best.score * 0.8) }
}
