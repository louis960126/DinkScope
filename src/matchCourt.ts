import { findWideCourt, wideCourtFit, fromKitchen } from './wideCourt'
import { findObliqueCourt, obliqueFit } from './obliqueCourt'
export { fromKitchen } from './wideCourt'
import { croppedCourt, matchTransform as courtTransform, type Point, type Corners } from './court'
import type { Pixels } from './matchTypes'

// Orientations are computed independently, so the near baseline may be wider
// than the far baseline. A line must be brighter than its surroundings on BOTH sides.
type Stripe = { m: number; b: number; votes: number }
function stripes(img: Pixels, horizontal: boolean) {
  const { width: w, height: h, data } = img
  const long = horizontal ? w : h,
    short = horizontal ? h : w
  const r = Math.max(2, Math.round(Math.max(w, h) / 170))
  const xs: number[] = [],
    ys: number[] = []
  const lum = (i: number) => (data[i] + data[i + 1] * 2 + data[i + 2]) * 0.25
  for (let a = 0; a < long; a += 2) {
    for (let b = r; b < short - r; b++) {
      const i = 4 * (horizontal ? b * w + a : a * w + b)
      const d = horizontal ? 4 * w : 4
      const v = lum(i)
      if (v < 104 || v < lum(i - d) || v <= lum(i + d) || v - Math.max(lum(i - r * d), lum(i + r * d)) < 21)
        continue
      if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 92)
        continue
      xs.push(a)
      ys.push(b)
    }
  }
  if (xs.length < 16 || xs.length > 12000) return []
  const top: Stripe[] = [],
    unit = 2
  const range = horizontal ? 0.27 : 1.45
  const n = Math.ceil(range * long * 0.44)
  const bins = new Int32Array(Math.ceil((short + long * range * 2) / unit) + 4)
  for (let s = -n; s <= n; s++) {
    const m = (s * range) / n
    bins.fill(0)
    for (let i = 0; i < xs.length; i++) bins[Math.floor((ys[i] - m * xs[i] + long * range) / unit)]++
    for (let i = 1; i < bins.length - 1; i++) {
      const votes = bins[i - 1] + bins[i] + bins[i + 1]
      if (votes < long * (horizontal ? 0.042 : 0.069) || bins[i] < bins[i - 1] || bins[i] <= bins[i + 1])
        continue
      const b = (i + 0.5) * unit - long * range
      const mid = b + (long * m) / 2
      if (mid < -0.1 * short || mid > 1.1 * short) continue
      top.push({ m, b, votes })
    }
  }
  top.sort((a, b) => b.votes - a.votes)
  const best: Stripe[] = []
  for (const s of top) {
    if (best.some((t) => Math.abs(s.b - t.b) + Math.abs(s.b - t.b + long * (s.m - t.m)) < short * 0.078))
      continue
    let { m, b } = s
    for (const limit of [3.8, 2.3, 1.7]) {
      let sx = 0,
        sy = 0,
        sxx = 0,
        sxy = 0,
        n = 0
      for (let i = 0; i < xs.length; i++) {
        const x = xs[i],
          y = ys[i]
        if (Math.abs(m * x + b - y) > limit) continue
        n++
        sx += x
        sy += y
        sxx += x * x
        sxy += x * y
      }
      const det = sxx * n - sx * sx
      if (det > 0) {
        m = (n * sxy - sx * sy) / det
        b = (sy - m * sx) / n
      }
    }
    best.push({ m, b, votes: s.votes })
    if (best.length === (horizontal ? 24 : 14)) break
  }
  return best
}

function support(image: Pixels, a: Point, b: Point, n: number, weak = false) {
  const { width: w, height: h, data } = image
  let hit = 0
  const dx = (b.x - a.x) * w,
    dy = (b.y - a.y) * h
  const step = Math.abs(dx) > Math.abs(dy) ? 4 * w : 4
  const span = Math.max(w, h)
  const r = Math.max(2, Math.round(span / 230))
  const stride = Math.max(1, Math.round(span / 650))
  const lum = (i: number) => (data[i] + data[i + 1] * 2 + data[i + 2]) * 0.25
  for (let i = 0; i < n; i++) {
    const x = Math.floor(a.x * w + (dx * (i + 0.5)) / n),
      y = Math.floor(a.y * h + (dy * (i + 0.5)) / n)
    if (x < 0 || y < 0 || x >= w || y >= h) continue
    const origin = (y * w + x) * 4
    let best = 0
    for (let d = -r; d <= r; d += stride) {
      const k = origin + d * step,
        v = lum(k)
      if (v < (weak ? 68 : 105)) continue
      const diff = v - Math.max(lum(k - (r + 1) * step), lum(k + (r + 1) * step))
      if (weak && diff > 8) best = Math.max(best, Math.min(1, (diff - 6) / 13))
      if (diff > 16) best = Math.max(best, Math.min(1, (diff - 10) / 49) * (1 - (0.22 * Math.abs(d)) / r))
    }
    hit += best
  }
  return hit / n
}

function standardFit(img: Pixels, c: Corners) {
  const tr = courtTransform(c)
  if (!tr) return 0
  const edges = c.map((a, i) => support(img, a, c[(i + 1) % 4], 42))
  const inside = [
    [0, 15, 20, 15],
    [0, 29, 20, 29],
    [10, 0, 10, 15],
    [10, 29, 10, 44],
  ].map(([x, y, u, v]) => support(img, tr.image(x, y), tr.image(u, v), 24))
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0)
  // One kitchen line can be hidden by the net. A service centre line must
  // be visible at both ends and should stop inside the non-volley zone.
  const kitchen = support(img, tr.image(10, 16.4), tr.image(10, 27.6), 18)
  if (croppedCourt(c)) {
    const nearEnd = tr.image(10, 29)
    const bottom = tr.image(10, 44)
    const seen = Math.min(1, Math.max(0, (1 - nearEnd.y) / (bottom.y - nearEnd.y)))
    const nearCentre = support(img, nearEnd, tr.image(10, 29 + 15 * seen * 0.95), 20)
    if (
      seen < 0.06 ||
      inside[0] < 0.35 ||
      inside[1] < 0.38 ||
      inside[2] < 0.3 ||
      nearCentre < 0.23 ||
      edges[0] < 0.26 ||
      kitchen > 0.46
    )
      return 0
    return (inside[0] + inside[1] + inside[2] + nearCentre + edges[0]) * 0.19 - 0.12 * kitchen
  }
  if (Math.max(inside[0], inside[1]) < 0.34 || Math.min(inside[2], inside[3]) < 0.22 || sum(inside) < 1.89)
    return 0
  return Math.max(0, sum(edges) * 0.12 + sum(inside) * 0.13 - 0.075 * kitchen)
}

function standardCourt(img: Pixels) {
  const { width: w, height: h } = img
  const hs = stripes(img, true),
    vs = stripes(img, false)
  function meet(a: Stripe, b: Stripe) {
    const x = (b.m * a.b + b.b) / (1 - b.m * a.m)
    return { x: x / w, y: (a.m * x + a.b) / h }
  }
  let score = 0,
    corners: Corners | undefined
  for (const l of vs)
    for (const r of vs) {
      if (l.m > 0.16 || r.m < -0.16 || r.m < l.m || r.b + r.m * h * 0.5 - l.b - l.m * h * 0.5 < w * 0.19)
        continue
      for (const near of hs) {
        const c = meet(near, r),
          d = meet(near, l)
        if (c.x > 1 || d.x < 0 || c.x - d.x < 0.35 || c.y < 0.47 || d.y < 0.47 || c.y > 1 || d.y > 1) continue
        if (support(img, d, c, 24) < 0.32) continue
        for (const far of hs) {
          const a = meet(far, l),
            b = meet(far, r)
          if (
            a.y < 0 ||
            b.y < 0 ||
            b.x - a.x < 0.11 ||
            d.y - a.y < 0.27 ||
            c.y - b.y < 0.27 ||
            (b.x - a.x) * 6 < c.x - d.x
          )
            continue
          if (support(img, a, b, 18) < 0.12) continue
          const cc: Corners = [a, b, c, d]
          const s = standardFit(img, cc)
          if (s > score) {
            score = s
            corners = cc
          }
        }
      }
    }
  if (corners && score > 0.53) return { corners, score }
  for (const l of vs)
    for (const r of vs) {
      if (l.m > 0.1 || r.m < -0.1 || r.m <= l.m || r.b + r.m * h * 0.6 - l.b - l.m * h * 0.6 < w * 0.23)
        continue
      for (const near of hs) {
        const c = meet(near, r),
          d = meet(near, l)
        if (
          c.x > 1.3 ||
          d.x < -0.3 ||
          c.x - d.x < 0.34 ||
          c.y < 0.48 ||
          d.y < 0.48 ||
          Math.max(c.y, d.y) > 0.96 ||
          support(img, d, c, 32) < 0.35
        )
          continue
        for (const far of hs) {
          const a = meet(far, l),
            b = meet(far, r)
          if (b.x - a.x < 0.13 || Math.min(c.y - b.y, d.y - a.y) < 0.19 || support(img, a, b, 20) < 0.32)
            continue
          const cc = fromKitchen([a, b, c, d])
          if (!cc) continue
          const fit = standardFit(img, cc)
          if (fit > 0.58 && fit > score) {
            score = fit
            corners = cc
          }
        }
      }
    }
  if (corners && score > 0.58) return { corners, score }
  // A low-contrast far baseline may disappear in rescaled video. Estimate
  // it from the 15 ft near service box and require faint line support there,
  // both service centre stripes and both sidelines. Require frame consensus.
  let inferred: Corners | undefined,
    quality = 0.53
  for (const l of vs)
    for (const r of vs) {
      if (l.m > 0.16 || r.m < -0.16 || r.m < l.m || r.b + r.m * h * 0.5 - l.b - l.m * h * 0.5 < w * 0.19)
        continue
      for (const base of hs) {
        const c = meet(base, r),
          d = meet(base, l)
        if (
          c.y < 0.52 ||
          d.y < 0.52 ||
          c.y > 1 ||
          d.y > 1 ||
          d.x < 0 ||
          c.x > 1 ||
          c.x - d.x < 0.35 ||
          support(img, d, c, 24) < 0.4
        )
          continue
        for (const kitchen of hs) {
          const p = meet(kitchen, l),
            q = meet(kitchen, r)
          if (q.x - p.x < 0.15 || Math.min(c.y - q.y, d.y - p.y) < 0.12 || support(img, p, q, 24) < 0.35)
            continue
          const local = courtTransform([p, q, c, d])
          if (!local) continue
          const y = 44 - (44 * 44) / 15,
            a = local.image(0, y),
            b = local.image(20, y)
          const cc: Corners = [a, b, c, d],
            tr = courtTransform(cc)
          if (!tr || b.x - a.x < 0.11 || b.y >= q.y || a.y >= p.y || croppedCourt(cc)) continue
          if (
            support(img, a, b, 32, true) < 0.12 ||
            support(img, a, d, 36) < 0.43 ||
            support(img, b, c, 36) < 0.43
          )
            continue
          if (
            support(img, tr.image(10, 0), tr.image(10, 15), 24) < 0.38 ||
            support(img, tr.image(10, 29), tr.image(10, 44), 24) < 0.38 ||
            support(img, tr.image(10, 16.4), tr.image(10, 27.6), 18) > 0.46
          )
            continue
          const fit = standardFit(img, cc)
          if (fit > quality) {
            quality = fit
            inferred = cc
          }
        }
      }
    }
  if (inferred) return { corners: inferred, score: Math.min(0.74, quality) }
}

export function courtFit(img: Pixels, c: Corners) {
  return standardFit(img, c) || wideCourtFit(img, c) || obliqueFit(img, c)
}

export function findCourt(img: Pixels) {
  return standardCourt(img) ?? findWideCourt(img) ?? findObliqueCourt(img)
}
