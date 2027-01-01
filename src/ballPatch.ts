// Candidate coordinates refer to pixel centres. Use the identical feature extractor
// for offline fitting and the mobile WebView, including the same 640 px long edge.
import type { Pixels } from './matchTypes'

export type Candidate = { x: number; y: number; f: number[] }
export const PATCH_SIZE = 640
const directions = Array.from({ length: 16 }, (_, i) => [
  Math.cos((i * Math.PI) / 8),
  Math.sin((i * Math.PI) / 8),
])

export function patchCandidates({ width: w, height: h, data: d }: Pixels): Candidate[] {
  const n = w * h,
    queue = new Int32Array(n),
    mask = new Uint8Array(n)
  const offsets = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]
  const candidates: Candidate[] = []
  for (let y = 1; y < h - 1; y++)
    for (let p = y * w + 1; p < (y + 1) * w - 1; p++) {
      const j = 4 * p,
        r = d[j],
        g = d[j + 1],
        b = d[j + 2]
      // A small ball on blue paint can lose much of its chroma after JPEG subsampling.
      if (
        (g >= 89 && g - b >= 20 && r * 3 > g && r - g <= 34 && r - b >= -32) ||
        (g >= 168 && g - r >= 6 && b - g <= 23 && r >= 110)
      )
        mask[p] = 1
    }
  for (let i = w + 1; i < n - w - 1; i++) {
    if (!mask[i]) continue
    mask[i] = 0
    queue[0] = i
    let left = w,
      right = 0,
      top = h,
      bot = 0,
      area = 1,
      X = 0,
      Y = 0,
      R = 0,
      G = 0,
      B = 0,
      maxG = 0,
      power = 0,
      minB = 255,
      weight = 0
    for (let k = 0; k < area; k++) {
      const p = queue[k],
        x = p % w,
        y = (p - x) / w
      const r = d[p * 4],
        g = d[p * 4 + 1],
        b = d[p * 4 + 2],
        s = Math.max(14, g - b)
      weight += s
      X += x * s
      Y += y * s
      R += r
      G += g
      B += b
      maxG = Math.max(maxG, g)
      power = Math.max(power, s)
      minB = Math.min(minB, b)
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bot = Math.max(bot, y)
      for (const off of offsets)
        if (mask[p + off]) {
          mask[p + off] = 0
          queue[area++] = p + off
        }
    }
    const a = right - left + 1,
      b = bot - top + 1,
      len = Math.max(a, b),
      small = Math.min(a, b)
    if (area < 2 || len > 23 || len > 5 * small || maxG < 118 || area < 0.18 * a * b) continue
    X = X / weight + 0.5
    Y = Y / weight + 0.5
    R /= area
    G /= area
    B /= area
    const m = 4 * (Math.floor(Y) * w + Math.floor(X))
    const f = [
      area,
      a,
      b,
      small / len,
      area / (a * b),
      R,
      G,
      B,
      G - R,
      G - B,
      R - B,
      maxG,
      power,
      minB,
      maxG - G,
      d[m],
      d[m + 1],
      d[m + 2],
      d[m + 1] - d[m],
      d[m + 1] - d[m + 2],
      Math.hypot(X - (left + right + 1) / 2, Y - (top + bot + 1) / 2) / len,
    ]
    for (const radius of [Math.max(2.5, len * 0.88), Math.max(6, len * 1.9)]) {
      let r = 0,
        g = 0,
        blue = 0,
        bright = 0,
        same = 0,
        peak = -255,
        hi = 0,
        lo = 255,
        count = 0
      for (const [dx, dy] of directions) {
        const x = Math.floor(X + dx * radius),
          y = Math.floor(Y + dy * radius)
        if (x < 0 || x >= w || y < 0 || y >= h) continue
        const j = 4 * (y * w + x),
          u = d[j],
          v = d[j + 1],
          z = d[j + 2]
        count++
        r += u
        g += v
        blue += z
        hi = Math.max(hi, v)
        lo = Math.min(lo, v)
        peak = Math.max(peak, v - z)
        if (G > v + 32 || G - B > v - z + 35) bright++
        if (v > 90 && v - z > 23 && v - u >= -30 && u * 3 > v) same++
      }
      if (!count) count = 1
      r /= count
      g /= count
      blue /= count
      f.push(
        R - r,
        G - g,
        B - blue,
        G - B - g + blue,
        hi - lo,
        bright / count,
        same / count,
        power - peak,
        maxG - hi,
      )
    }
    candidates.push({ x: X / w, y: Y / h, f })
  }
  return candidates
}
