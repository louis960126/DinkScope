import { matchTransform, type Corners, type CourtTransform } from './court'
import type { Pixels } from './matchTypes'

// Ephemeral statistics for the two baselines. No tracking IDs, names or score information.
export type IdentityFrame = Uint8Array
type End = 'near' | 'far'
const cols = 64,
  rows = 7,
  cells = cols * rows,
  stride = cells + cols / 2 + 1
const clamp = (v: number) => Math.max(-1, Math.min(1, v))
function median(values: number[]) {
  values.sort((a, b) => a - b)
  return values[values.length >> 1] ?? 0
}

// In a receiving formation the player at the kitchen is usually on the
// server's side of the picture. It is a hint only, since teams may stack.
function frontSide(img: Pixels, court: CourtTransform, near: boolean) {
  const y = near ? 15 : 29
  const a = court.image(0, y),
    b = court.image(20, y)
  const { width: w, height: h, data } = img,
    size = (b.x - a.x) * w
  const votes = new Float32Array(40)
  for (let row = 0; row < 9; row++) {
    const scan: number[] = []
    for (let i = 0; i < 40; i++) {
      const x = 0.09 + (0.82 * (i + 0.5)) / 40
      const u = Math.round((a.x + (b.x - a.x) * x) * w)
      const v = Math.round((a.y + (b.y - a.y) * x) * h + (0.024 * row - (near ? 0.21 : 0.12)) * size)
      const k = (v * w + u) * 4
      scan.push(
        u >= 0 && u < w && v >= 0 && v < h ? data[k] * 0.4 + data[k + 1] * 0.45 + data[k + 2] * 0.15 : 0,
      )
    }
    const base = median(scan.slice())
    for (let i = 0; i < 40; i++)
      if (scan[i] > 1) votes[i] += Math.max(0, Math.min(1, (Math.abs(scan[i] - base) - 18) / 35))
  }
  let l = 0,
    r = 0
  for (let i = 1; i < 39; i++) {
    if (Math.abs(i - 19.5) < 2) continue
    const score = votes[i] + (votes[i - 1] + votes[i + 1]) * 0.7
    if (i < 20) l = Math.max(l, score)
    else r = Math.max(r, score)
  }
  return clamp((r - l) / 7)
}
export function identityFrame(img: Pixels, corners: Corners): IdentityFrame {
  const { width: w, height: h, data } = img
  const court = matchTransform(corners)
  if (!court || w < 32 || h < 16 || w * h * 4 !== data.length) return new Uint8Array()
  const out = new Uint8Array(2 * stride)
  for (const near of [false, true]) {
    const l = corners[near ? 3 : 0],
      r = corners[near ? 2 : 1]
    const size = (r.x - l.x) * w,
      offset = near ? stride : 0
    if (size < 64) continue
    out[offset + stride - 1] = Math.round(128 + 127 * frontSide(img, court, near))
    // Sample the strip around each calibrated baseline. Keep luminance per
    // cell and a coarser pair of colour differences at approximate shirt height.
    const chroma = new Float32Array(cols)
    for (let i = 0; i < cols; i++) {
      const x = ((i + 0.5) * 1.5) / cols - 0.25,
        left = Math.round(l.x * w + x * size),
        top = h * (l.y + (r.y - l.y) * x)
      if (left < 0.008 * size || left >= w - 0.008 * size - 1) continue
      for (let j = 0; j < rows; j++) {
        const y = top + (j * 0.05 + (near ? -0.21 : -0.355)) * size
        if (y < 0.015 * size || y >= h - 0.015 * size - 1) continue
        let score = 0
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++) {
            const pos = 4 * (Math.round(y + dy * size * 0.014) * w + Math.round(left + dx * size * 0.0075))
            score += data[pos] * 0.4 + data[pos + 1] * 0.45 + data[pos + 2] * 0.15
            if (j >= (near ? 1 : 2) && j <= (near ? 3 : 4)) {
              chroma[i & ~1] += data[pos] - data[pos + 1]
              chroma[i | 1] += data[pos + 2] - data[pos + 1]
            }
          }
        out[offset + i * rows + j] = Math.round(score / 9)
      }
    }
    for (let i = 0; i < cols; i += 2) {
      const quant = (v: number) => Math.round(7 * clamp(v / (54 * 164))) + 8
      out[offset + cells + i / 2] = quant(chroma[i]) * 16 + quant(chroma[i + 1])
    }
  }
  return out
}
function server(frames: IdentityFrame[], end: End) {
  const offset = end === 'near' ? stride : 0
  const list = frames.filter(
    (f) =>
      f.length === 2 * stride &&
      f[offset + stride - 1] &&
      f.subarray(offset, offset + cells).some((x) => x > 0),
  )
  if (list.length < 3) return
  const side = median(list.map((f) => (f[offset + stride - 1] - 128) / 127))
  const energy = new Float32Array(cols)
  const temporal: Float32Array[] = []
  for (let t = 1; t < list.length; t++) {
    const values = new Float32Array(cols * rows)
    for (let i = 0; i < cells; i++) {
      const d = Math.max(0, Math.abs(list[t][offset + i] - list[t - 1][offset + i]) - 5)
      values[i] = d
      energy[Math.floor(i / rows)] += d
    }
    temporal.push(values)
  }
  const colScore = new Float32Array(cols)
  for (let i = 4; i < cols - 4; i++)
    for (let j = -3; j <= 3; j++) colScore[i] += energy[i + j] * (Math.abs(j) <= 1 ? 1.3 : 0.8)
  let left = 0,
    right = 0,
    best = 0,
    overlap = 0
  for (let i = 6; i < 44; i++)
    for (let j = i + 10; j < 60 && j - i < 32; j++) {
      // Prefer two distinct moving regions separated by a quieter interval.
      // One arm and the torso of the same moving player can produce two peaks.
      let low = Infinity
      for (let k = i + 2; k <= j - 2; k++) low = Math.min(low, energy[k - 1] + energy[k] + energy[k + 1])
      const valley = Math.min(1, (low * 2) / Math.max(1, Math.min(colScore[i], colScore[j])))
      const score = colScore[i] * colScore[j] * (1 - 0.95 * valley) ** 2
      if (score > best) {
        best = score
        left = i
        right = j
        overlap = valley
      }
    }
  if (
    !best ||
    overlap > 0.65 ||
    Math.max(colScore[left], colScore[right]) < 80 * temporal.length ||
    Math.min(colScore[left], colScore[right]) < 9 * temporal.length ||
    colScore[left] + colScore[right] < 0.5 * energy.reduce((a, b) => a + b, 0)
  )
    return
  // A serving motion tends to start earlier and involve more upper-body
  // movement. Outside the sideline a moving partner is more likely.
  function force(x: number) {
    let peak = 0,
      early = 0,
      all = 0,
      top = 0
    const before = Math.ceil(temporal.length * 0.57)
    for (let t = 0; t < temporal.length; t++) {
      let value = 0
      for (let i = x - 4; i <= x + 4; i++)
        for (let j = 0; j < rows; j++) {
          const d = temporal[t][i * rows + j]
          value += Math.min(90, d) * (j >= 4 ? 0.6 : 1)
          if (j < 4) top += d
        }
      if (t < before) early += value
      peak = Math.max(peak, value)
      all += value
    }
    const center = Math.abs(x - 31.5)
    const weight = Math.exp(-0.21 * Math.max(0, center - 16) - 0.006 * center)
    return (
      weight *
      ((0.3 * early) / before + (0.2 * all) / temporal.length + 0.15 * peak + (0.35 * top) / temporal.length)
    )
  }
  const l = force(left),
    r = force(right)
  const motion = (r - l) / (l + r)
  // If the players are bunched into one service box (stacking), the inner
  // player is often serving. Otherwise favour the expected service box.
  const inside = side > 0 ? left : right
  const cluster = Math.max(0, clamp((16 - (right - left)) / 4))
  const geometry = clamp((31.5 - inside) / 4) - Math.sign(side) * cluster * 0.95
  const vote = clamp(motion + geometry * 0.75 * Math.min(1, Math.abs(side) * 1.8))
  if (Math.abs(vote) < 0.15) return
  function shirt(x: number) {
    const rg: number[] = [],
      bg: number[] = []
    for (const f of list) {
      for (let i = -1; i <= 1; i++) {
        const color = f[offset + cells + Math.floor(x / 2) + i]
        rg.push(color >> 4)
        bg.push(color & 15)
      }
    }
    return { rg: median(rg), bg: median(bg) }
  }
  return { vote, left: shirt(left), right: shirt(right) }
}
type Shirt = { rg: number; bg: number }
function difference(a: Shirt, b: Shirt) {
  return Math.hypot(a.rg - b.rg, a.bg - b.bg)
}
// Compare two serves at the same end only. Positive favours the same
// player, negative a change, zero abstains. Magnitude is not a probability.
export function compareServers(first: IdentityFrame[], second: IdentityFrame[], end: End): number {
  const a = server(first, end),
    b = server(second, end)
  if (!a || !b) return 0
  // A team can swap court halves rather than stack. When the shirts are
  // clearly different, use the pairing with the better colour agreement.
  const direct = difference(a.left, b.left) + difference(a.right, b.right)
  const swapped = difference(a.left, b.right) + difference(a.right, b.left)
  const distinct = Math.min(difference(a.left, a.right), difference(b.left, b.right))
  let order = 1
  if (distinct >= 3) {
    if (Math.abs(direct - swapped) < 2 || Math.min(direct, swapped) > distinct) return 0
    if (swapped < direct) order = -1
  }
  return order * Math.sign(a.vote * b.vote) * Math.min(Math.abs(a.vote), Math.abs(b.vote))
}
