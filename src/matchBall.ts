import { matchTransform as courtTransform, type Point, type CourtTransform } from './court'
import type { MatchConfig, BallEvent, BallData, BallPoint, BallSpeed, Lineup, Pixels } from './matchTypes'
import { localImpact, coherentLeg, directedFlight, leavesHand, type HitPeak } from './matchContact'
import { spike } from './matchReturns'
import { confirmedRun, maxGap as MAX_GAP, recoveryBuffer, supportedRun, type Spot } from './matchRecovery'

export type { HitPeak } from './matchContact'

type Chain = { tail: Spot[]; quality: number; last: Spot }
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(v, b))
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const round = (n: number, d = 1000) => Math.round(n * d) / d
const foot = 0.3048
const radius = 0.037

// Candidate formation is sparse: only changed, suitably coloured pixels enter
// the 8-connected flood fill. The tested frame buffer may be reused by the caller.
type Prediction = Point & { tol: number; last: Spot; min: number }
function detector(w: number, h: number, court?: CourtTransform) {
  const n = w * h,
    previous = new Uint8ClampedArray(n * 4)
  const mask = new Uint8Array(n)
  const active = new Uint32Array(n),
    queue = new Uint32Array(n)
  let first = true
  const field = Array.from({ length: h }, (_, y) => {
    if (!court) return
    const p = court.project({ x: 0.5, y: (y + 0.5) / h })
    if (!p) return
    const a = court.image(0, p.y).x * w,
      b = court.image(20, p.y).x * w
    if (b <= a) return
    return { lo: a - (b - a) * 0.42, hi: b + (b - a) * 0.42, size: ((b - a) * radius * 2) / (foot * 20) }
  })
  const farY = court ? Math.min(court.image(0, 0).y, court.image(20, 0).y) * h : 0
  const far = court
    ? {
        lo: court.image(0, 0).x * w - 0.18 * w,
        hi: court.image(20, 0).x * w + 0.18 * w,
        size: (court.image(20, 0).x - court.image(0, 0).x) * w * 0.012,
      }
    : undefined
  const steps = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]
  return (time: number, data: Uint8ClampedArray, predicted?: Prediction, next?: Uint8ClampedArray) => {
    let count = 0,
      changed = 0
    for (let i = w + 1; i < n - w - 1; i++) {
      const j = 4 * i,
        r = data[j],
        g = data[j + 1],
        b = data[j + 2]
      const dr = r - previous[j],
        dg = g - previous[j + 1],
        db = b - previous[j + 2]
      const delta = dr * dr + dg * dg + db * db
      if (delta < 880) continue
      if (delta > 10800) changed++
      let hue = 0
      if (g > 87 && g - b > 22 && g - r > -12 && r > g * 0.35 && (dg > 12 || dg - db > 23 || dg - dr > 23))
        hue = 1
      else if (r > 125 && r - g > 32 && g > 52 && g - b > 15 && (dr > 20 || dr - db > 38)) hue = 2
      else if (
        r > 135 &&
        g > 135 &&
        b > 128 &&
        Math.max(r, g, b) - Math.min(r, g, b) < 64 &&
        dr + dg + db > 78
      )
        hue = 3
      if (hue && i % w !== 0 && i % w !== w - 1) {
        mask[i] = hue
        active[count++] = i
      }
    }
    const cut = !first && (changed > 0.185 * n || count > 0.093 * n)
    const spots: Spot[] = []
    if (cut) mask.fill(0)
    const maxSize = Math.max(11, w * (court ? 0.035 : 0.065))
    for (let k = 0; k < count && !cut; k++) {
      const idx = active[k],
        hue = mask[idx]
      if (!hue) continue
      let lo = w,
        hi = 0,
        top = h,
        bottom = 0,
        area = 1,
        total = 0,
        mx = 0,
        my = 0,
        power = 0,
        maxPixel = idx
      mask[idx] = 0
      queue[0] = idx
      for (let j = 0; j < area; j++) {
        const i = queue[j],
          y = (i / w) | 0,
          x = i - y * w
        lo = Math.min(lo, x)
        hi = Math.max(hi, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
        const r = data[4 * i],
          g = data[4 * i + 1],
          b = data[4 * i + 2]
        const energy = hue === 1 ? g - b : hue === 2 ? r - b : Math.min(r, g, b) - 80
        mx += x * energy
        my += y * energy
        total += energy
        if (energy > power) {
          power = energy
          maxPixel = i
        }
        for (let m = 0; m < 8; m++) {
          const next = i + steps[m]
          if (mask[next] === hue) {
            mask[next] = 0
            queue[area++] = next
          }
        }
      }
      const bw = hi - lo + 1,
        bh = bottom - top + 1,
        long = Math.max(bw, bh),
        short = Math.min(bw, bh)
      if (
        area < 2 ||
        area < Math.max(0.29 * bw * bh, 2) ||
        long > maxSize ||
        long > 4 * short ||
        (short < 2 && (area === 2 || hue !== 1)) ||
        power < (hue === 1 ? 28 : hue === 2 ? 61 : 88)
      )
        continue
      const x = mx / total + 0.5,
        y = my / total + 0.5
      const line = field[Math.floor(y)] ?? (y < farY ? far : undefined)
      const fringe = !!line && (x < line.lo || x > line.hi)
      const diameter = Math.sqrt((4 * area) / Math.PI)
      const expected = line?.size ?? Math.max(2, w * 0.0075)
      const oversized = !!line && short > expected * 2.85 + 3
      if (line && diameter < expected * 0.25) continue
      // A moving white stripe or the lit edge of a shirt is usually part
      // of a much larger similarly coloured object, unlike a detached ball.
      let same = 0,
        inside = 0,
        moving = 0,
        bright = 0,
        disturbed = 0
      const rad = Math.max(2.5, long * 0.78)
      const cx = data[4 * maxPixel],
        cy = data[4 * maxPixel + 1],
        cb = data[4 * maxPixel + 2]
      const center = 4 * (Math.floor(y) * w + Math.floor(x))
      const cr = data[center],
        cg = data[center + 1],
        bb = data[center + 2]
      if (
        (hue === 2 && (cr < 204 || cr - bb < 133 || cg > cr - 31 || bb > 0.47 * cg + 1)) ||
        (hue === 1 && ((cg < 130 && cy < 150) || (power < 32 && cg < 226))) ||
        (hue === 3 && cg < cr - 14 && bb < cr - 23)
      )
        continue
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8
        const px = Math.floor(x + Math.cos(a) * rad),
          py = Math.floor(y + Math.sin(a) * rad)
        if (px < 0 || py < 0 || px >= w || py >= h) continue
        const ox = Math.floor(x + Math.cos(a) * Math.max(6, rad * 2.3)),
          oy = Math.floor(y + Math.sin(a) * Math.max(6, rad * 2.3))
        if (ox >= 0 && ox < w && oy >= 0 && oy < h) {
          const b = 4 * (ox + oy * w)
          if (
            Math.abs(data[b] - previous[b]) +
              Math.abs(data[b + 1] - previous[b + 1]) +
              Math.abs(data[b + 2] - previous[b + 2]) >
            66
          )
            disturbed++
        }
        const j = (py * w + px) * 4
        inside++
        const r = data[j],
          g = data[j + 1],
          b = data[j + 2]
        if (Math.abs(r - previous[j]) + Math.abs(g - previous[j + 1]) + Math.abs(b - previous[j + 2]) > 87)
          moving++
        if (
          hue === 1
            ? cg > g + 30 || cg - bb > g - b + 39
            : hue === 2
              ? cr > r + 52 || cr - bb > r - b + 77
              : cg > g + 50
        )
          bright++
        if (
          (hue === 1 && g - b > 30 && g - r > -35 && g > 80 && r > g * 0.32) ||
          (hue === 2 && r - b > 65 && r - g > 29 && g > b + 10) ||
          (hue === 3 && r > 133 && g > 133 && b > 126) ||
          Math.abs(r - cx) + Math.abs(g - cy) + Math.abs(b - cb) < 44
        )
          same++
      }
      if (
        hue === 1 &&
        bb > 133 &&
        power < 65 &&
        cg - cr > 14 &&
        cg - bb < 1.7 * (cg - cr) &&
        (same > 1 || disturbed > 1)
      )
        continue
      // At oblique angles the floor mask underestimates a ball's position
      // and apparent diameter while airborne. Reserve these observations for
      // confirmed runs, requiring strong colour and contrast near a player.
      const vivid =
        hue === 1 &&
        power >= 70 &&
        total / area >= 49 &&
        cg >= 166 &&
        cg - bb >= 60 &&
        cr > cg * 0.5 &&
        diameter >= Math.max(3.5, w * 0.0035) &&
        short >= 3 &&
        bright >= 0.72 * inside &&
        same <= inside * 0.45
      const guarded = fringe || oversized || (!first && (moving > inside * 0.45 || disturbed > 5))
      if (guarded && (!vivid || moving > inside * 0.58 || disturbed > 10)) continue
      if (
        !inside ||
        same / inside > (hue === 1 ? 0.6 : 0.41) ||
        bright < inside * (hue === 1 ? 0.42 : 0.68) ||
        (!first && hue !== 1 && (moving / inside > 0.25 || disturbed > 3))
      )
        continue
      const score = clamp(
        (hue === 1 ? 0.49 : hue === 2 ? 0.32 : 0.23) +
          0.16 * clamp((power - 35) / 110) +
          0.13 * clamp(area / (0.55 * bw * bh)) +
          0.14 * clamp(1 - Math.abs(Math.log(diameter / expected)) * 0.72) +
          (0.1 * short) / long -
          (0.34 * same) / inside -
          (first ? 0 : (0.35 * moving) / inside + 0.017 * disturbed) -
          (hue === 1 ? 0.11 * clamp((189 - cg) / 54) : 0),
        0.05,
        1,
      )
      spots.push({ x, y, diameter, time, score, hue, vivid, guarded })
    }
    // Tiny far-end balls often compress to a few near-white pixels. Look for
    // a new bright local peak along an established flight. This recovery path
    // requires both visible contrast and motion. It cannot start a trace.
    if (predicted && !cut && !spots.some((s) => distance(s, predicted) < predicted.tol * 0.65)) {
      const { x, y, last, tol } = predicted
      const r = Math.max(3, Math.min(10, Math.round(last.diameter * 0.93)))
      const x1 = Math.max(r, Math.floor(x - tol)),
        x2 = Math.min(w - r - 1, Math.ceil(x + tol))
      const y1 = Math.max(r, Math.floor(y - tol)),
        y2 = Math.min(h - r - 1, Math.ceil(y + tol))
      let fit = 0,
        weak: Spot | undefined
      const offsets = [-r, r, -r * w, r * w, -r * w - r, -r * w + r, r * w + r, r * w - r]
      for (let py = y1; py <= y2; py++)
        for (let px = x1; px <= x2; px++) {
          const i = py * w + px,
            j = i * 4,
            g = data[j + 1],
            red = data[j],
            b = data[j + 2]
          if (g < 142 || red < 96 || g < red - 22 || b > g + 38 || g < previous[j + 1] + 50) continue
          // Small, compressed balls can lose chroma for a frame. Reject
          // white glare only while a bright ball is large enough to resolve.
          if (last.vivid && last.diameter >= w * 0.006 && g - b < 30) continue
          const d = Math.hypot(px + 0.5 - x, py + 0.5 - y) / tol
          if (d > 1 || Math.hypot(px + 0.5 - last.x, py + 0.5 - last.y) < predicted.min) continue
          let contrast = 0,
            motion = 0,
            strong = 0
          for (const k of offsets) {
            const idx = j + 4 * k
            if (data[idx + 1] < g - 48 || data[idx + 2] - data[idx + 1] > b - g + 65) contrast++
            if (Math.abs(data[idx + 1] - previous[idx + 1]) > 39) motion++
          }
          if (contrast < 7 || motion > 3) continue
          for (let a = -1; a < 2; a++)
            for (let b = -1; b < 2; b++) {
              const idx = j + 4 * (a * w + b)
              if (data[idx + 1] >= g - 55 && data[idx + 1] - previous[idx + 1] > 32) strong++
            }
          if (strong < 2) continue
          const quality = 0.34 + (0.18 * g) / 255 + (0.1 * strong) / 9 - 0.17 * d - 0.035 * motion
          if (quality > fit) {
            fit = quality
            weak = {
              time,
              x: px + 0.5,
              y: py + 0.5,
              score: quality,
              diameter: Math.max(2, last.diameter * 0.91),
              hue: last.hue,
            }
          }
        }
      if (weak && fit > 0.36) spots.unshift(weak)
    }
    // A ball usually uncovers the same surface it briefly occluded. Moving
    // shirt/leg edges often leave a different colour behind them. Score this
    // after waiting for one more frame, ignoring duplicated exposures.
    if (!first && next && !cut)
      for (const s of spots) {
        const j = 4 * (Math.floor(s.y) * w + Math.floor(s.x))
        const prior =
          Math.abs(data[j] - previous[j]) +
          Math.abs(data[j + 1] - previous[j + 1]) +
          Math.abs(data[j + 2] - previous[j + 2])
        const following =
          Math.abs(data[j] - next[j]) +
          Math.abs(data[j + 1] - next[j + 1]) +
          Math.abs(data[j + 2] - next[j + 2])
        const residual =
          Math.abs(next[j] - previous[j]) +
          Math.abs(next[j + 1] - previous[j + 1]) +
          Math.abs(next[j + 2] - previous[j + 2])
        if (prior > 95 && following > 80) {
          const ratio = residual / Math.max(prior, following)
          s.score = clamp(s.score + (ratio < 0.3 ? 0.042 : ratio > 0.7 ? -0.065 : 0), 0.05, 0.99)
        }
      }
    previous.set(data)
    first = false
    spots.sort((a, b) => b.score - a.score)
    return { spots: spots.slice(0, 14), cut }
  }
}

function chainScore(path: Chain, p: Spot, size: number) {
  const a = path.last,
    gap = p.time - a.time
  if (gap <= 0 || gap > MAX_GAP || (p.hue !== a.hue && p.hue !== 3 && a.hue !== 3)) return -1
  if (a.vivid && p.hue === 3 && (p.score < 0.6 || gap > 0.06)) return -1
  const d = distance(a, p),
    speed = d / gap
  if (speed > size * (a.vivid && p.vivid ? 2.55 : 2.4) || d > size * 0.25 || speed < size * 0.022 || d < 0.8)
    return -1
  const meanD = (a.diameter + p.diameter) / 2
  const ratio = Math.abs(Math.log(p.diameter / a.diameter))
  if (ratio > 1.4) return -1
  let penalty = (p.hue === a.hue ? 0 : 0.2) + 0.19 * ratio + Math.max(0, gap - 0.055) * 1.8
  const b = path.tail.at(-2)
  if (b) {
    const k = gap / (a.time - b.time)
    const vx = (a.x - b.x) * k,
      vy = (a.y - b.y) * k
    const change = Math.hypot(p.x - a.x - vx, p.y - a.y - vy)
    const tol = Math.max(meanD * 0.53, 1.85) + Math.hypot(vx, vy) * 0.53 + size * gap * gap * 0.88
    if (
      change > (p.score < 0.63 ? 1.98 : 2.2) * tol ||
      (d < Math.hypot(vx, vy) * 0.19 && change > meanD) ||
      (d > Math.hypot(vx, vy) * 3.8 && change > meanD) ||
      (vx * (p.x - a.x) + vy * (p.y - a.y) < -0.35 * d * Math.hypot(vx, vy) && change > meanD * 1.2)
    )
      return -1
    penalty += (0.31 * change) / tol
  } else penalty += (0.13 * speed) / size
  const pace = speed / meanD
  penalty += clamp((28 - pace) / 24) * 0.4
  return path.quality * 0.82 - penalty
}

// Fixed-lag best paths. A new candidate needs multiple observations; one bright
// pixel, a stationary spare ball, and a prediction alone cannot create a trace.
function linker(w: number, h: number, points: BallPoint[]) {
  const size = Math.max(w, h)
  const buffer = recoveryBuffer(size)
  let anchor = -Infinity
  let live: Chain[] = []
  let last: Spot | undefined
  // Resume only the numbering. Empty live hypotheses and no last spot force
  // a new segment even when the clip resumes just one frame later.
  let segment = points.at(-1)?.segment ?? 0
  function extend(s: Spot, split: boolean) {
    if (!last || split || s.time - last.time > MAX_GAP) segment++
    if (last && s.time <= last.time) return
    points.push({ segment, x: s.x / w, y: s.y / h, time: s.time, score: round(s.score) })
    if (!s.guarded && s.vivid) anchor = s.time
    last = s
  }
  function add(time: number, spots: Spot[], cut: boolean) {
    if (cut) {
      live = []
      last = undefined
      anchor = -Infinity
    }
    buffer.observe(time, spots, cut)
    const next: Chain[] = []
    for (const s of spots) {
      let best = 0,
        parent: Chain | undefined
      for (const path of live) {
        let quality = chainScore(path, s, size)
        if (last && path.last === last && quality > 0) quality += 0.09
        if (quality > best) {
          best = quality
          parent = path
        }
      }
      next.push({ last: s, tail: parent ? [...parent.tail.slice(-10), s] : [s], quality: s.score + best })
    }
    live = [...next, ...live.filter((p) => time - p.last.time < MAX_GAP)].slice(0, 72)
    let best = 0,
      selected: Chain | undefined
    for (const path of next) {
      const p = path.last,
        len = path.tail.length
      if (len < 3 || path.quality < 1.14) continue
      const start = path.tail[Math.max(0, len - 6)]
      const chord = distance(start, p)
      const extending = last && path.tail.includes(last)
      const fresh = last ? path.tail.filter((s) => s.time > last!.time) : path.tail
      const first = fresh[0]
      if (!first) continue
      const confirmed = confirmedRun(fresh)
      if (!supportedRun(path.tail, fresh, last, anchor, size, confirmed)) continue
      // A path can branch before the last selected sample. Keep it if its
      // first new observation agrees with the measured incoming velocity.
      const before = points.at(-2)
      let aligned = false
      if (
        last &&
        before?.segment === segment &&
        first.hue === 1 &&
        last.hue === first.hue &&
        first.score > 0.64 &&
        first.time - last.time < 0.11 &&
        path.quality > 1.6 &&
        (last.vivid || first.vivid || Math.min(first.score, last.score) > 0.76)
      ) {
        const dt = (first.time - last.time) / (last.time - before.time)
        const dx = last.x - before.x * w,
          dy = last.y - before.y * h
        const step = distance(first, last)
        aligned =
          step > 1.5 &&
          Math.hypot(first.x - last.x - dx * dt, first.y - last.y - dy * dt) < Math.max(2, step * 0.53)
      }
      if (last && !extending && p.time - last.time <= MAX_GAP && p.score < 0.63) {
        const firstFresh = path.tail.findIndex((s) => s.time > last!.time)
        if (firstFresh >= len - 2 && distance(last, p) > Math.max(p.diameter, last.diameter) * 1.9) {
          const before = points.at(-2)
          if (before && before.segment === segment) {
            const dt = (p.time - last.time) / (last.time - before.time)
            const residual = Math.hypot(
              p.x - last.x - (last.x - before.x * w) * dt,
              p.y - last.y - (last.y - before.y * h) * dt,
            )
            if (residual > distance(last, p) * 0.6 + 2) continue
          }
        }
      }
      const joined =
        last &&
        p.hue === 1 &&
        start.score > 0.61 &&
        start.time > last.time &&
        start.time - last.time <= MAX_GAP &&
        distance(start, last) < size * (start.time - last.time) * 1.18
      if (!extending && !joined && !aligned) {
        const window = path.tail.slice(-6),
          dt = p.time - start.time
        const traveled = window.slice(1).reduce((sum, s, i) => sum + distance(s, window[i]), 0)
        const meanD = window.reduce((sum, s) => sum + s.diameter, 0) / window.length
        const chroma = window.filter((s) => s.hue === 1).length / window.length
        if (
          chord <
            Math.max(
              meanD * (chroma > 0.5 ? 2.2 : 3.5),
              dt * meanD * 22,
              dt * size * (chroma > 0.5 ? 0.16 : 0.22),
            ) ||
          chord < traveled * 0.94
        )
          continue
        const avg = window.reduce((sum, s) => sum + s.score, 0) / window.length
        if (
          (chroma < 0.5 && len < 5) ||
          (avg < 0.605 && len < 5) ||
          (len < 4 && (avg < 0.73 || chord < size * 0.03))
        )
          continue
        if (path.quality < (chroma > 0.5 ? 1.18 : 1.56)) continue
      }
      if (
        joined &&
        (len < 3 ||
          path.quality < 1.65 ||
          chord < Math.max((p.time - start.time) * size * 0.09, p.diameter * 1.7))
      )
        continue
      if (extending && !p.vivid && chord < (p.time - start.time) * p.diameter * 6) continue
      let quality = path.quality + (p.vivid ? 0.12 : 0)
      if (extending || aligned) quality += 1.45
      else if (
        last &&
        p.time - last.time < MAX_GAP &&
        distance(last, p) > size * (confirmed ? 2.4 : 1.9) * (p.time - last.time)
      )
        continue
      if (quality > best) {
        selected = path
        best = quality
      }
    }
    if (!selected) return
    const incoming = selected.tail.filter((p) => !last || p.time > last.time)
    if (!incoming.length) return
    if (last) buffer.recover(last, incoming)
    const split =
      !!last &&
      !selected.tail.includes(last) &&
      distance(last, incoming[0]) >
        size *
          Math.min(
            0.16,
            (last.vivid && incoming[0].vivid ? 2.4 : 1.9) * (incoming[0].time - last.time) + 0.012,
          )
    for (const p of incoming) extend(p, p === incoming[0] && split)
  }
  function predict(time: number): Prediction | undefined {
    if (!last || time - last.time > 0.125 || last.diameter > size * 0.0095 || last.hue === 2) return
    const a = points.at(-1),
      b = points.at(-2)
    if (!a || !b || a.segment !== b.segment) return
    const dt = time - last.time
    const vx = ((a.x - b.x) * w) / (a.time - b.time),
      vy = ((a.y - b.y) * h) / (a.time - b.time)
    const speed = Math.hypot(vx, vy)
    const tol = Math.min(size * 0.026, Math.max(4, size * 0.005, last.diameter) + speed * dt * 0.95)
    return { x: last.x + dt * vx, y: last.y + dt * vy, last, tol, min: Math.max(1, speed * dt * 0.21) }
  }
  return { add, predict }
}

// Recover the pinhole camera from a rectangular court with known aspect.
// Assume square pixels, no skew and the optical centre at the uncropped image centre.
// h1, h2 must be orthogonal and equally long after multiplying by inverse intrinsics.
type World = Point & { z: number }
function optics(config: MatchConfig) {
  if (!config.corners || config.corners.some((p) => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) return
  const { width: w, height: h } = config
  const [a, b, c, d] = config.corners.map((p) => ({ x: (p.x - 0.5) * w, y: (p.y - 0.5) * h }))
  const dx = b.x - c.x,
    ex = d.x - c.x,
    fx = a.x - b.x + c.x - d.x
  const dy = b.y - c.y,
    ey = d.y - c.y,
    fy = a.y - b.y + c.y - d.y
  const det = dx * ey - dy * ex
  const u = (fx * ey - fy * ex) / det,
    v = (dx * fy - dy * fx) / det
  const m = (b.x * (1 + u) - a.x) / (20 * foot),
    n = (b.y * (1 + u) - a.y) / (20 * foot),
    o = u / (20 * foot)
  const p = (d.x * (1 + v) - a.x) / (44 * foot),
    q = (d.y * (1 + v) - a.y) / (44 * foot),
    r = v / (44 * foot)
  const k1 = o * r,
    k2 = o * o - r * r
  if (Math.hypot(o, r) < 0.006) return
  const f2 = -((m * p + n * q) * k1 + (m * m + n * n - p * p - q * q) * k2) / (k1 * k1 + k2 * k2)
  if (!Number.isFinite(f2) || f2 < 0.2 * Math.max(w, h) ** 2 || f2 > 16 * Math.max(w, h) ** 2) return
  const f = Math.sqrt(f2)
  const xScale = Math.hypot(m / f, n / f, o),
    yScale = Math.hypot(p / f, q / f, r)
  if (
    Math.abs((m * p + n * q) / f2 + o * r) > 0.055 * xScale * yScale ||
    Math.abs(xScale / yScale - 1) > 0.055
  )
    return
  const scale = (xScale + yScale) / 2
  const upX = (o * q - n * r) / scale
  const upY = (m * r - o * p) / scale
  const upZ = (n * p - m * q) / scale / f2
  const altitude = -((a.x * upX + a.y * upY) / f2 + upZ) / scale ** 2
  if (altitude < 0.7 || altitude > 24) return
  const at = (s: Point, z: number): World | undefined => {
    const sx = (s.x - 0.5) * w,
      sy = (s.y - 0.5) * h
    const A = m - sx * o,
      B = p - sx * r,
      C = n - sy * o,
      D = q - sy * r
    const E = sx * (1 + z * upZ) - a.x - z * upX,
      F = sy * (1 + z * upZ) - a.y - z * upY
    const t = A * D - B * C
    if (Math.abs(t) < 1e-7) return
    const x = (E * D - F * B) / t,
      y = (A * F - C * E) / t
    if (1 + o * x + r * y + upZ * z <= 0 || x < -3 || x > 9.1 || y < -4 || y > 17.4) return
    return { x, y, z }
  }
  const image = ({ x, y, z }: World): Point => {
    const den = 1 + o * x + r * y + upZ * z
    return {
      x: 0.5 + (a.x + m * x + p * y + upX * z) / den / w,
      y: 0.5 + (a.y + n * x + q * y + upY * z) / den / h,
    }
  }
  return { at, image }
}
type Camera = NonNullable<ReturnType<typeof optics>>

type Knot = Point & { time: number; score: number; kind?: 'bounce' | 'hit'; feet?: Point; id?: number }
const asGround = (w: World) => ({ x: w.x / foot, y: w.y / foot })
const asMetric = (p: Point) => ({ x: p.x * foot, y: p.y * foot })
const norm = (a: Point, b: Point, w: number, h: number) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h)
function atHeight(camera: Camera, e: Knot) {
  const positions: World[] = []
  if (e.kind === 'bounce') {
    const p = camera.at(e, radius)
    if (p) positions.push(p)
    return positions
  }
  const max = e.kind === 'hit' ? 2.85 : 4.2
  for (let z = 0.05; z <= max; z += 0.05) {
    const p = camera.at(e, z)
    if (!p || (e.feet && distance(p, e.feet) > 1.65)) continue
    positions.push(p)
  }
  return positions
}

// Constant effective linear damping chosen from the chord length. Here the
// horizontal progress is a fraction of the chord, z includes gravity. Model
// fitting uses intermediate images rather than applying a floor homography to
// an airborne ball. Only finite, stable solutions survive the perturbation test.
function metricSpeed(arc: BallPoint[], a: Knot, b: Knot, cam: Camera, w: number, h: number) {
  const duration = b.time - a.time
  const bounce = a.kind === 'bounce' || b.kind === 'bounce'
  if (duration < 0.22 || duration > 1.8 || arc.length < 5 || (!bounce && !(a.feet && b.feet))) return
  if (a.id && b.id && a.id <= 2 === b.id <= 2) return
  if (Math.min(a.score, b.score) < 0.55) return
  if (
    duration < 0.31 &&
    (arc.length < 7 || arc[0].score < 0.58 || arc.at(-1)!.score < 0.58 || Math.min(a.score, b.score) < 0.59)
  )
    return
  const uncertain = (!a.feet && a.kind !== 'bounce') || (!b.feet && b.kind !== 'bounce')
  if (uncertain && (duration < 0.34 || arc.length < 7 || Math.min(a.score, b.score) < 0.54)) return
  if (arc.reduce((t, p) => t + p.score, 0) / arc.length < 0.58) return
  const mid = arc.filter((s) => s.time > a.time + 0.01 && s.time < b.time - 0.01)
  if (mid.length < 3 || !mid.some((s) => Math.abs((s.time - a.time) / duration - 0.5) < 0.24)) return
  const pixels = Math.max(w, h)
  const left = atHeight(cam, a),
    right = atHeight(cam, b)
  if (!left.length || !right.length) return
  const fit = (drag: number, g: number) => {
    let min = Infinity,
      best = 0,
      span = 0
    const plausible: { loss: number; speed: number }[] = []
    for (const x of left)
      for (const y of right) {
        const length = Math.hypot(x.x - y.x, x.y - y.y, x.z - y.z)
        if (length < 0.7 || length > 40 * duration) continue
        const R = drag * length,
          den = -Math.expm1(-R)
        const point = (u: number) => {
          const s = -Math.expm1(-R * u) / den
          return {
            x: x.x + (y.x - x.x) * s,
            y: x.y + (y.y - x.y) * s,
            z: x.z + (y.z - x.z) * s + (g * duration ** 2 * (s - u)) / R,
          }
        }
        // A ball that crosses the court inside the posts cannot travel
        // substantially below the net and carry on in a clean flight.
        const net = 22 * foot
        if ((x.y - net) * (y.y - net) < 0) {
          const u = -Math.log1p((-den * (net - x.y)) / (y.y - x.y)) / R
          const crossing = point(u)
          if (crossing.x > -0.3 && crossing.x < 20 * foot + 0.3 && crossing.z < 0.73) continue
        }
        const pa = a.feet ? distance(x, a.feet) : 0,
          pb = b.feet ? distance(y, b.feet) : 0
        let error = 0,
          peak = 0
        for (const mark of mid) {
          const p = point((mark.time - a.time) / duration)
          const e = norm(cam.image(p), mark, w, h) / pixels
          error += e * Math.min(e, 0.013)
          peak = Math.max(peak, e)
        }
        if (peak > 0.025) continue
        const rms = Math.sqrt(error / mid.length)
        const loss = rms + 0.003 * (pa * pa + pb * pb)
        if (uncertain) plausible.push({ loss, speed: (length * 3.6) / duration })
        if (loss >= min) continue
        min = loss
        best = rms
        span = 0
        let prev = x
        for (let k = 1; k <= 12; k++) {
          const p = point(k / 12)
          span += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z)
          prev = p
        }
      }
    if (min > 0.014 || best > 0.011 || span < 1.1) return
    const kmh = (3.6 * span) / duration
    if (uncertain && plausible.some((p) => p.loss <= min + 0.0013 && Math.abs(p.speed - kmh) > kmh * 0.27))
      return
    return kmh
  }
  const speed = fit(0.033, 9.81)
  const low = fit(0.019, 8.4),
    high = fit(0.051, 11.2)
  if (!speed || !low || !high || speed < 5 || speed > 145) return
  if (Math.max(Math.abs(speed - low), Math.abs(speed - high)) > 0.2 * speed) return
  return Math.round(speed)
}

type Reach = {
  id: number
  feet?: Point
  near: boolean
  hand: number
  far: boolean
  level: number
  cost: number
  confidence: number
  stable: boolean
  pose: Lineup['players'][number]
}
function closestActors(config: MatchConfig, lineups: Lineup[], p: BallPoint, court?: CourtTransform) {
  let left = 0,
    right = lineups.length
  while (left < right) {
    const m = (left + right) >>> 1
    if (lineups[m].time < p.time - 0.2) left = m + 1
    else right = m
  }
  const { width: w, height: h } = config
  const possible = new Map<number, Reach>()
  const observations = new Map<number, { time: number; feet: Point }>()
  for (let k = left; k < lineups.length && lineups[k].time <= p.time + 0.2; k++) {
    const { players, time } = lineups[k]
    for (const a of players) {
      if (
        a.score < 0.4 ||
        a.id < 1 ||
        a.id > 4 ||
        (config.format === 'singles' && a.id !== 1 && a.id !== 3) ||
        players.some((q) => q !== a && q.id === a.id) ||
        a.box.h * h < 12
      )
        continue
      const height = a.box.h * h
      const level = (a.feet.y - p.y) / a.box.h
      const horizontal = (Math.abs(a.feet.x - p.x) * w) / height
      if (level < -0.07 || level > 1.55 || horizontal > 1.15) continue
      const near = horizontal < 0.81 && level > 0.13 && level < 1.43
      const paddle =
        a.paddle && a.paddle.score >= 0.44 ? norm(a.paddle, p, w, h) / (height * 0.23 + 1) : Infinity
      const wrist = Math.min(...(a.wrists || []).map((s) => norm(s, p, w, h) / (height * 0.34 + 1) + 0.1))
      const hand = Math.min(paddle, wrist)
      if (!near && hand > 1) continue
      // A confident paddle that is also next to this player's hand is a
      // better discriminator than an overlapping, possibly non-playing wrist.
      const supported = paddle < 0.6 && wrist < 1.1 && a.paddle!.score >= 0.7
      // A near player filling the frame can appear to reach a much
      // smaller player at the far baseline without a wrist anywhere near
      // the ball. Downweight only unsupported, long lateral reaches.
      const stretched =
        config.format === 'singles' &&
        hand > 2 &&
        horizontal > 0.65 &&
        (p.x < a.box.x || p.x > a.box.x + a.box.w) &&
        Math.abs(a.feet.x - p.x) > 0.25
      const cost =
        (stretched ? 0.1 : 0) +
        Math.min(hand * 0.72, 0.69 + 0.51 * horizontal + 0.23 * Math.abs(level - 0.58)) +
        0.66 * Math.abs(time - p.time) +
        0.16 * (1 - a.score) -
        (supported ? 0.12 * (1 - paddle) : 0)
      const prior = possible.get(a.id)
      const first = observations.get(a.id)
      if (!first && a.score >= 0.65) observations.set(a.id, { time, feet: a.feet })
      const stable =
        !!prior?.stable ||
        (!!first &&
          a.score >= 0.65 &&
          time - first.time >= 0.055 &&
          norm(first.feet, a.feet, w, h) < height * 0.42)
      if (prior && stable) prior.stable = true
      // The wider window is used for stability only, never to borrow a
      // stale wrist from a later or earlier pose.
      if (Math.abs(time - p.time) > 0.16) continue
      if (prior && prior.cost <= cost) continue
      const ground = a.court ?? court?.project(a.feet)
      const far = ground ? ground.y < 22 : a.feet.y < 0.45
      possible.set(a.id, {
        id: a.id,
        feet: ground && asMetric(ground),
        near,
        hand,
        far,
        level,
        cost,
        confidence: a.score,
        stable,
        pose: a,
      })
    }
  }
  const ordered = Array.from(possible.values()).sort((a, b) => a.cost - b.cost)
  const closest = ordered[0] as Reach | undefined
  const clear = closest && (!ordered[1] || ordered[1].cost > closest.cost + 0.16) ? closest : undefined
  return { closest, clear }
}

// The camera rarely captures the exact instant of ground contact. Intersect
// the descending and rising local image tangents only inside a sampled time
// interval. Reject extrapolations that imply a lateral discontinuity.
function refineBounce(path: BallPoint[], i: number, config: MatchConfig) {
  const { width: w, height: h } = config
  let best: BallPoint | undefined,
    strength = 0
  for (const j of [i - 1, i]) {
    if (j < 1 || j + 2 >= path.length) continue
    const left = path[j],
      right = path[j + 1]
    const a = path[j - 1],
      b = path[j + 2]
    const dt = right.time - left.time,
      before = left.time - a.time,
      after = b.time - right.time
    if (dt > 0.103 || before > 0.11 || after > 0.11) continue
    const vy1 = (left.y - a.y) / before,
      vy2 = (b.y - right.y) / after
    if ((vy1 - vy2) * h < Math.max(w, h) * 0.095) continue
    const offset = (right.y - left.y - vy2 * dt) / (vy1 - vy2)
    if (offset < 0 || offset > dt) continue
    const x1 = left.x + ((left.x - a.x) * offset) / before
    const x2 = right.x - ((b.x - right.x) * (dt - offset)) / after
    if (Math.abs(x1 - x2) > 0.008) continue
    const x = (x1 + x2) / 2,
      y = left.y + offset * vy1
    if (x < 0 || x > 1 || y < 0 || y > 1) continue
    if (vy1 - vy2 > strength) {
      strength = vy1 - vy2
      best = { ...path[i], x, y, time: left.time + offset }
    }
  }
  return best
}

function derive(
  config: MatchConfig,
  lineups: Lineup[],
  raw: BallPoint[],
  court?: CourtTransform,
  replay = false,
  edited?: BallEvent[],
  peaks?: readonly HitPeak[],
): BallData {
  const { width: w, height: h } = config
  const camera = court && optics(config)
  const size = Math.max(w, h)
  const impact = localImpact(peaks)
  const dist = (a: Point, b: Point) => norm(a, b, w, h) / size
  const events: BallEvent[] = edited ? [...edited].sort((a, b) => a.time - b.time) : [],
    speeds: BallSpeed[] = [],
    points: BallPoint[] = replay ? [...raw] : []
  let eventIndex = 0
  let segment = 0
  function analyze(input: BallPoint[]) {
    if (input.length < 3) return
    const path = replay
      ? input
      : input.filter((p, i) => {
          if (!i || i === input.length - 1) return true
          // A lone long detour with neighbouring, nearly coincident samples
          // usually indicates a ball-coloured distractor.
          const before = input[i - 1],
            after = input[i + 1]
          const jump = Math.min(dist(p, before), dist(p, after))
          return jump < 0.055 || dist(before, after) > 0.28 * jump
        })
    if (path.length < 3) return
    const start = path[0],
      end = path[path.length - 1]
    const span = end.time - start.time
    const reach = path.reduce((m, p) => Math.max(m, dist(start, p)), 0)
    if (!replay) {
      if (span < 0.055 || reach < 0.024 || reach < Math.min(span, 0.9) * 0.085) return
      let length = 0
      for (let i = 1; i < path.length; i++) length += dist(path[i - 1], path[i])
      if (span < 0.35 && length > reach * 2.35) return
      if (reach < 0.18 && lineups.length) {
        let onBody = 0
        for (const p of path) {
          const { closest } = closestActors(config, lineups, p, court)
          if (closest && closest.level > 0.08 && closest.level < 1.05) onBody++
        }
        if (onBody >= 0.83 * path.length) return
      }
      segment++
      for (const p of path) points.push({ ...p, segment })
    }
    type Contact = { index: number; event: BallEvent; knot: Knot; strength: number }
    const candidates: Contact[] = []
    function propose(i: number, kind: 'hit' | 'bounce', confidence: number, strength: number, actor?: Reach) {
      const refined = kind === 'bounce' ? refineBounce(path, i, config) : undefined
      const s = refined ?? path[i]
      let { x, y } = s
      let ground: Point | undefined
      if (kind === 'bounce' && court) {
        const world = camera?.at(s, radius)
        if (world) {
          ground = asGround(world)
          const base = court.image(ground.x, ground.y)
          x = base.x
          y = base.y
        } else ground = court.project(s)
        if (
          !ground ||
          x < 0 ||
          x > 1 ||
          y < 0 ||
          y > 1 ||
          ground.x < -5 ||
          ground.x > 25 ||
          ground.y < -8 ||
          ground.y > 52
        )
          return
      }
      const score = round(clamp(confidence + (refined ? 0.053 : 0), 0.22, 0.96))
      const event: BallEvent = { kind, x, y, score, time: s.time }
      if (actor) event.id = actor.id
      if (ground) event.court = { x: round(ground.x), y: round(ground.y) }
      candidates.push({
        index: i,
        event,
        knot: { ...s, score, kind, feet: actor?.feet, id: actor?.id },
        strength,
      })
    }

    function flank(i: number, dir: number) {
      let j = i
      for (let k = i + dir; k >= 0 && k < path.length; k += dir) {
        if (Math.abs(path[k].time - path[i].time) > 0.195) break
        j = k
        if (Math.abs(path[j].time - path[i].time) >= 0.105) break
      }
      return j
    }

    if (!edited)
      for (let i = 0; i < path.length; i++) {
        const s = path[i]
        const lo = flank(i, -1),
          hi = flank(i, 1)
        if (i === 0 || i === path.length - 1) {
          if (hi - lo < 1 || span < 0.16 || reach < 0.065 || path.length < 4) continue
          const { clear } = closestActors(config, lineups, s, court)
          if (!clear || clear.confidence < 0.5) continue
          const neighbor = i === 0 ? path[hi] : path[lo]
          if (dist(s, neighbor) < 0.011) continue
          const edge = path[i === 0 ? 1 : i - 1]
          if (
            dist(s, edge) > 0.004 &&
            (edge.x - s.x) * (neighbor.x - s.x) * w * w + (edge.y - s.y) * (neighbor.y - s.y) * h * h < 0
          )
            continue
          // A ball released vertically from the off hand can be tracked
          // long before it is struck. A rise, fall and subsequent launch
          // close to the release column identify the preparation.
          if (
            !i &&
            hi >= 2 &&
            Math.abs(neighbor.x - s.x) * w < 0.021 * size &&
            (s.y - neighbor.y) * h > 0.02 * size
          ) {
            let peak = s.y,
              toss = false
            for (let j = 1; j < path.length && path[j].time - s.time <= 0.86; j++) {
              const q = path[j]
              if (Math.abs(q.x - s.x) * w > 0.036 * size) break
              peak = Math.min(q.y, peak)
              if (
                (s.y - peak) * h > 0.035 * size &&
                (q.y - peak) * h > 0.02 * size &&
                path[j + 2] &&
                Math.abs(path[j + 2].x - q.x) * w > 0.048 * size &&
                path[j + 2].time - q.time < 0.16
              ) {
                toss = true
                break
              }
            }
            if (toss) continue
          }
          const excludes = (neighbor.y - s.y) * (clear.far ? 1 : -1) < -0.018
          // The start of a lob rises in the image from either baseline.
          // Verify the observed outbound arc before overriding the local tangent.
          // The first visible sample can be well past the wrist when a
          // player occludes the incoming ball. Confirm a measured hand on
          // the launch ray and the ball arriving at the other end.
          let release = false
          if (
            !i &&
            clear.stable &&
            clear.feet &&
            clear.confidence >= 0.65 &&
            s.score >= 0.65 &&
            hi >= 3 &&
            coherentLeg(config, path, 0, hi) &&
            leavesHand(config, s, neighbor, clear.pose)
          ) {
            for (let j = hi + 1; j < path.length && path[j].time - s.time <= 1.2; j++) {
              if (!coherentLeg(config, path, j - 1, j)) break
              if (path[j].time - s.time < 0.35 || dist(path[j], s) < 0.14 || path[j].score < 0.64) continue
              const other = closestActors(config, lineups, path[j], court).clear
              if (
                other?.feet &&
                other.near &&
                other.confidence >= 0.65 &&
                other.far !== clear.far &&
                other.id <= 2 !== clear.id <= 2
              ) {
                release = true
                break
              }
            }
          }
          const arc =
            release || (!i && clear.stable && clear.feet && directedFlight(config, path, i, clear.far))
          const exitsCourt = excludes && !arc
          if (clear.hand <= 1.05 && !exitsCourt && (i === 0 || clear.hand <= 0.64)) {
            const launch = arc && clear.near && clear.confidence >= 0.65 && s.score >= 0.65
            const evidence = launch ? 0.05 * clear.confidence + 0.05 * impact(s.time) : 0
            propose(i, 'hit', 0.36 + 0.22 * s.score + 0.2 * (1 - clamp(clear.hand)) + evidence, 0.45, clear)
            continue
          }
          // At the far baseline the racket often covers just a few pixels.
          // A detached outbound flight starting within reach and crossing
          // towards the opponent is weaker evidence than a visible reversal.
          if (
            !i &&
            !exitsCourt &&
            clear.near &&
            clear.cost < 1.12 &&
            clear.level > 0.21 &&
            clear.level < 1.08 &&
            reach > 0.105 &&
            span > 0.35 &&
            s.score > 0.54
          ) {
            const dest = path.find((p) => p.time > s.time + 0.55) ?? end
            if (arc || ((dest.y - s.y) * (clear.far ? 1 : -1) > 0.018 && dist(dest, s) > 0.052)) {
              propose(
                i,
                'hit',
                0.47 + 0.11 * s.score + 0.026 * clear.confidence + 0.055 * impact(s.time),
                0.37,
                clear,
              )
            }
          }
          continue
        }
        if (lo === i || hi === i || hi - lo < 3) continue
        // An isolated patch on a player's clothing at a cut can pass the hand
        // test. Require a real flight leaving or reaching the contact.
        if (span < 0.16 && reach < 0.065) continue
        const before = path[lo],
          after = path[hi]
        const dt1 = s.time - before.time,
          dt2 = after.time - s.time
        const vx1 = ((s.x - before.x) * w) / (size * dt1),
          vy1 = ((s.y - before.y) * h) / (size * dt1)
        const vx2 = ((after.x - s.x) * w) / (size * dt2),
          vy2 = ((after.y - s.y) * h) / (size * dt2)
        const speed1 = Math.hypot(vx1, vy1),
          speed2 = Math.hypot(vx2, vy2)
        if (Math.min(speed1, speed2) < 0.047 || Math.max(speed1, speed2) < 0.097) continue
        const cos = clamp((vx1 * vx2 + vy1 * vy2) / (speed1 * speed2), -1, 1)
        const kink = vy1 - vy2
        if (cos > 0.62 && kink < 0.095) continue
        const { closest, clear } = closestActors(config, lineups, s, court)
        const reversed = cos < -0.44 || vx1 * vx2 < -0.012
        const strong = cos < -0.78 || (cos < 0.1 && Math.abs(vx1 - vx2) > 0.29)
        const up = vy1 > 0.041 && vy2 < -0.024
        // A vertical toss can reverse next to the tossing hand before the
        // paddle accelerates the ball. Prefer the later launch, not the apex.
        if (
          vy1 < -0.034 &&
          vy2 > 0.034 &&
          Math.max(Math.abs(vx1), Math.abs(vx2)) < 0.065 &&
          hi - i >= 2 &&
          i - lo >= 2
        ) {
          let launch = false
          for (let j = hi; j + 2 < path.length && path[j].time - s.time <= 0.5; j++) {
            const a = path[j],
              b = path[j + 2]
            if (Math.abs(a.x - s.x) * w > 0.04 * size) break
            if (
              dist(a, b) > Math.max(0.036, (b.time - a.time) * 0.48) &&
              b.y < a.y &&
              Math.abs(b.x - a.x) * w > 0.03 * size &&
              Math.min(a.score, b.score) > 0.56
            ) {
              launch = true
              break
            }
          }
          if (launch) continue
        }
        const confidence = (s.score + before.score + after.score) / 3
        const typicalHeight = closest && closest.level > 0.18 && closest.level < 1.44
        const lateralContinuity =
          up &&
          vx1 * vx2 > 0.008 &&
          Math.abs(vx1 - vx2) < 0.12 * kink &&
          speed1 > 1.18 * speed2 &&
          confidence > 0.68 &&
          s.score > 0.69
        // In oblique singles the near player's silhouette can overlap a
        // far-side bounce. Check the calibrated depth and retained lateral
        // velocity before interpreting the upward rebound as a hit.
        const floor =
          up && court && config.format === 'singles' && closest?.near && closest.hand > 1 && vx1 * vx2 > 0
            ? court.project(s)
            : undefined
        const groundExit =
          !!floor &&
          floor.y < 15 &&
          !closest!.far &&
          floor.x >= 0 &&
          floor.x <= 20 &&
          Math.abs(vx1 - vx2) < 0.18 * kink &&
          Math.abs(vx2) > 0.3 * Math.abs(vx1) &&
          Math.abs(vx2) < 1.3 * Math.abs(vx1) &&
          speed1 > speed2 &&
          confidence > 0.7
        const sidePreserved =
          groundExit ||
          lateralContinuity ||
          (up &&
            vx1 * vx2 > 0.003 &&
            cos > -0.62 &&
            Math.abs(vx1 - vx2) < 0.47 * kink &&
            (!closest || closest.hand > 0.72) &&
            Math.abs(vx2) > 0.25 * Math.abs(vx1) &&
            Math.abs(vx2) < 1.32 * Math.abs(vx1))
        // A slow apex after the first bounce can pass a projected wrist
        // well before the racket actually accelerates the ball away.
        if (s.y > 0.62 && vy1 < 0 && vy2 > 0 && Math.max(speed1, speed2) < 0.21 && Math.abs(vx1 - vx2) < 0.11)
          continue
        const heavyLoss =
          up && s.y > 0.65 && vy1 > 0.45 && speed1 > 3.4 * speed2 && Math.abs(vx1 - vx2) < 0.18
        const fastExit = vy1 > -0.23 && s.y > 0.68 && vy2 < -0.42 && speed2 > 1.45 * speed1
        const nearHand =
          closest && !heavyLoss && closest.hand <= (lateralContinuity ? 0.52 : sidePreserved ? 0.74 : 1.12)
        const behind = closest && ((closest.far && vy2 < -0.13) || (!closest.far && vy2 > 0.14))
        // A false lock on a shoe or a shirt often produces a larger apparent
        // turn than the stroke. Require coherent legs, even with a loud impact.
        const inFlight = coherentLeg(config, path, lo, i)
        const outFlight = coherentLeg(config, path, i, hi)
        const returnArc =
          behind &&
          reversed &&
          clear?.feet &&
          clear.stable &&
          clear.confidence >= 0.65 &&
          clear.cost < 1.08 &&
          clear.level < 1.08 &&
          inFlight &&
          outFlight &&
          directedFlight(config, path, i, clear.far)
        const contact =
          (nearHand && cos < 0.59) ||
          (typicalHeight &&
            (!behind || returnArc) &&
            !sidePreserved &&
            !heavyLoss &&
            (reversed || cos < 0.15 || fastExit))
        if (sidePreserved && hi - i < 2 && dt2 < 0.075) continue
        if (contact || (strong && !heavyLoss && (vx1 * vx2 < -0.012 || !up))) {
          if (s.score < 0.43 || (!closest && (s.y < 0.045 || s.y > 0.97))) continue
          // Even a nearby wrist cannot explain a one-frame jump to another
          // object. Avoid reporting a hit just before a continuous bounce.
          if (
            nearHand &&
            (!inFlight || !outFlight) &&
            (dist(path[i - 1], s) > 0.045 || dist(s, path[i + 1]) > 0.045)
          )
            continue
          if (spike(path, lo, i, w, h) || spike(path, i, hi, w, h)) continue
          if (!nearHand) {
            if (!inFlight || !outFlight) continue
            // Guard against a single displaced point at the very edge of
            // the tangent window. A weak turn needs independent support
            // on both sides, not just the first segment of a jump.
            if (s.score < 0.6 && (!clear || !returnArc)) {
              if (
                i - lo < 2 ||
                hi - i < 2 ||
                !coherentLeg(config, path, Math.max(0, lo - 1), i) ||
                !coherentLeg(config, path, i, Math.min(path.length - 1, hi + 1))
              )
                continue
            }
          }
          const actor =
            clear && (nearHand || ((reversed || fastExit) && typicalHeight && (!behind || returnArc)))
              ? clear
              : undefined
          const quality = 0.4 + 0.26 * confidence + 0.09 * -cos
          const backed =
            actor &&
            actor.level < 1.08 &&
            actor.cost < 1.07 &&
            actor.confidence > 0.64 &&
            cos < -0.55 &&
            hi - i >= 2 &&
            i - lo >= 2 &&
            confidence > 0.63 &&
            Math.min(speed1, speed2) > 0.14
          const confidenceScore = actor
            ? nearHand
              ? quality + 0.12
              : backed
                ? quality + 0.095
                : Math.min(0.69, quality)
            : 0.51
          const peak = 0.14 * clamp(speed1 + speed2) + (nearHand ? 0.25 - 0.085 * closest.hand : 0)
          const sound = actor && inFlight && outFlight ? impact(s.time) : 0
          propose(i, 'hit', confidenceScore, 1 - cos + peak + (fastExit ? 0.2 : 0) + 0.28 * sound, actor)
          continue
        }
        // A bounce can still travel down the screen when the ball approaches
        // a high camera. Require a marked vertical velocity loss while lateral
        // momentum remains, and verify that the kink is local, not a smooth apex.
        if (vx1 * vx2 < -0.006 || nearHand || Math.abs(vx2 - vx1) > 0.73 * Math.abs(kink) + 0.065) continue
        const slowed = vy1 > 0.23 && vy2 >= 0 && vy2 < vy1 * 0.45 && kink > 0.22 && vx1 * vx2 > 0.003
        const deep = vy1 < 0 && vy2 < -0.2 && -vy1 < -vy2 * 0.48 && kink > 0.16 && vx1 * vx2 > 0.004
        if (!up && !slowed && !deep) continue
        // A near-end approach which reverses and gains considerable speed
        // needs an applied force. Do not infer a second bounce at a racket.
        if (fastExit) continue
        if (s.score < 0.44) continue
        // One weak outlier between two almost level tangents is often an
        // occlusion along a court marking rather than vertical movement.
        if (
          s.score < 0.57 &&
          up &&
          i - lo >= 2 &&
          hi - i >= 2 &&
          Math.max(Math.abs(path[i - 1].y - before.y), Math.abs(path[i + 1].y - after.y)) * h <
            Math.max(1.5, size * 0.003)
        )
          continue
        if (hi - lo < 3 || kink < 0.094 || (typicalHeight && reversed && !heavyLoss && !sidePreserved))
          continue
        if ((deep || slowed) && Math.min(i - lo, hi - i) < 2) continue
        const slopeBefore = ((s.y - path[i - 1].y) * h) / (size * (s.time - path[i - 1].time))
        const slopeAfter = ((path[i + 1].y - s.y) * h) / (size * (path[i + 1].time - s.time))
        if (
          (deep && slopeAfter > vy2 * 0.28) ||
          (slowed && slopeAfter > vy1 * 0.86) ||
          (up && (slopeAfter > 0.09 || slopeBefore < -0.06))
        )
          continue
        // Nearby balls occupy several pixels. A low-contrast chain on that
        // side is prone to follow a moving shoe or shorts into a false bounce.
        if (s.y > 0.5 && s.score < 0.53 && path[i - 1].score + path[i + 1].score < 1.38) continue
        if (slowed && path[i + 1].time - s.time > 0.08 && path[i + 1].score < 0.61) continue
        if (
          s.y > 0.5 &&
          s.score < 0.66 &&
          Math.max(path[i + 1].time - s.time, s.time - path[i - 1].time) > 0.085
        )
          continue
        if ((i - lo < 2 || hi - i < 2) && (dt1 < 0.085 || dt2 < 0.085 || confidence < 0.56)) continue
        const dx = Math.abs(vx2 - vx1)
        const strength = kink / (speed1 + speed2) + 0.24 * clamp(kink) - 0.22 * dx
        propose(
          i,
          'bounce',
          0.31 + 0.25 * confidence + 0.25 * clamp(strength) + (up ? 0.04 : 0),
          strength + (heavyLoss || lateralContinuity ? 1.4 : sidePreserved ? 0.84 : 0),
        )
      }
    const chosen: Contact[] = []
    for (const c of candidates) {
      const prev = chosen.at(-1)
      const prior = events.at(-1)
      if (
        prior &&
        prior.kind === c.event.kind &&
        c.event.time - prior.time < 0.3 &&
        (!c.event.id || prior.id === c.event.id)
      )
        continue
      const repeat =
        prev?.event.kind === 'hit' && c.event.kind === 'hit' && prev.event.id && c.event.id === prev.event.id
      if (
        prev &&
        c.event.time - prev.event.time < (repeat ? 0.43 : prev.event.kind === c.event.kind ? 0.21 : 0.135)
      ) {
        if (c.strength > prev.strength) chosen[chosen.length - 1] = c
      } else chosen.push(c)
    }
    // On-axis returns can have little or no lateral sign reversal in 2D.
    // Check for a change in depth between two measured contacts, using a
    // uniquely reachable point on the other side and corroborating motion.
    // A natural apex by itself is never enough to add a contact.
    if (camera && court && !edited && lineups.length) {
      const additions: Contact[] = []
      const side = (c: Contact) =>
        c.event.kind === 'bounce' && c.event.court
          ? c.event.court.y < 22
          : c.knot.feet
            ? c.knot.feet.y < 22 * foot
            : undefined
      for (let k = 0; k < chosen.length; k++) {
        const prev = chosen[k],
          next = chosen[k + 1]
        const origin = side(prev),
          target = next && side(next)
        if (origin === undefined) continue
        const far = prev.event.kind === 'bounce' ? origin : !origin
        if (next && (target === undefined || target === far)) continue
        const gap = (next?.event.time ?? end.time) - prev.event.time
        if (gap < 0.48 || gap > 2.05) continue
        const dir = far ? 1 : -1
        const incoming = prev.knot
        const outgoing = next?.knot ?? end
        const afterBounce = incoming.kind === 'bounce'
        let best: Contact | undefined
        for (let i = prev.index + 2; i <= (next?.index ?? path.length - 1) - 2; i++) {
          const p = path[i]
          const dt1 = p.time - incoming.time,
            dt2 = outgoing.time - p.time
          if (
            dt1 < (afterBounce ? 0.13 : 0.28) ||
            dt1 > (afterBounce ? 0.61 : 1.15) ||
            dt2 < 0.23 ||
            dt2 > 1.14
          )
            continue
          if (
            p.score < 0.54 ||
            (outgoing.y - p.y) * dir < 0.061 ||
            (!afterBounce && (incoming.y - p.y) * dir < 0.058)
          )
            continue
          if (!next && ((outgoing.y - p.y) * dir < 0.096 || dt2 < 0.37)) continue
          const actor = closestActors(config, lineups, p, court).clear
          if (
            !actor?.feet ||
            actor.far !== far ||
            actor.cost > 1.16 ||
            actor.level < 0.12 ||
            actor.level > 1.18 ||
            actor.confidence < 0.52
          )
            continue
          const u = path[flank(i, -1)],
            v = path[flank(i, 1)]
          const pre = dist(p, u) / (p.time - u.time),
            post = dist(p, v) / (v.time - p.time)
          if (Math.min(pre, post) < 0.026 || Math.max(pre, post) < 0.07) continue
          const ux = ((p.x - u.x) * w) / size,
            uy = ((p.y - u.y) * h) / size
          const vx = ((v.x - p.x) * w) / size,
            vy = ((v.y - p.y) * h) / size
          const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy))
          const ratio = Math.max(pre, post) / Math.min(pre, post)
          if (!afterBounce && actor.hand > 1.12 && ratio < 1.5 && cos > 0.78) continue
          if (!next && actor.hand > 1.25 && (ratio < 1.86 || cos > 0.91)) continue
          let reach = Infinity
          for (let z = 0.15; z < 2.45; z += 0.1) {
            const pos = camera.at(p, z)
            if (!pos) continue
            reach = Math.min(reach, distance(pos, actor.feet))
          }
          if (reach > 1.4) continue
          const strength =
            0.12 * clamp((ratio - 1) / 2.5) +
            0.18 * clamp(1 - cos) +
            0.19 * p.score +
            0.12 * clamp(1 - actor.hand) -
            0.16 * actor.cost -
            0.045 * reach -
            0.08 * Math.abs(actor.level - 0.48)
          if (best && strength <= best.strength) continue
          const score = round(
            clamp(
              0.5 + 0.11 * p.score + 0.05 * clamp(1 - actor.hand) + 0.055 * clamp(strength * 4),
              0.55,
              0.68,
            ),
          )
          const event: BallEvent = { kind: 'hit', x: p.x, y: p.y, time: p.time, id: actor.id, score }
          best = { event, index: i, strength, knot: { ...event, feet: actor.feet } }
        }
        if (best) additions.push(best)
      }
      for (const c of additions) chosen.push(c)
      chosen.sort((a, b) => a.index - b.index)
    }
    let prior = events.at(-1)
    for (const c of chosen) {
      const e = c.event
      // A short exit from a clear bounce well inside one half cannot be
      // assigned to a visually overlapping opponent in the other half.
      if (
        prior?.kind === 'bounce' &&
        prior.court &&
        Math.abs(prior.court.y - 22) > 3 &&
        e.kind === 'hit' &&
        c.knot.feet &&
        e.time - prior.time < 0.47 &&
        c.knot.feet.y < 22 * foot !== prior.court.y < 22
      ) {
        delete e.id
        delete c.knot.id
        delete c.knot.feet
        c.knot.score = e.score = 0.51
      }
      events.push(e)
      prior = e
    }
    const cuts: { index: number; knot: Knot }[] = [...chosen]
    if (edited) {
      // Edited contacts are authoritative. Never infer a flight across a break.
      let index = 0
      while (eventIndex < events.length && events[eventIndex].time <= end.time) {
        const e = events[eventIndex++]
        if (e.time < start.time) continue
        while (
          index + 1 < path.length &&
          Math.abs(path[index + 1].time - e.time) < Math.abs(path[index].time - e.time)
        )
          index++
        let center: Point = e
        let feet: Point | undefined
        if (e.kind === 'bounce' && camera && court) {
          const ground = e.court ?? court.project(e)
          if (ground) center = camera.image({ ...asMetric(ground), z: radius })
        } else if (e.kind === 'hit' && e.id) {
          const { closest } = closestActors(config, lineups, { ...e, segment }, court)
          if (closest?.id === e.id) feet = closest.feet
        }
        cuts.push({
          index,
          knot: { x: center.x, y: center.y, time: e.time, score: e.score, kind: e.kind, id: e.id, feet },
        })
      }
    }
    if (!cuts.length || cuts[0].index > 0) cuts.unshift({ index: 0, knot: start })
    if (cuts.at(-1)?.index !== path.length - 1) cuts.push({ index: path.length - 1, knot: end })
    for (let i = 1; i < cuts.length; i++) {
      const a = cuts[i - 1],
        b = cuts[i],
        duration = b.knot.time - a.knot.time
      if (duration < 0.095 || b.index - a.index < 2) continue
      const slice = path.slice(a.index, b.index + 1)
      let px = 0,
        score = 0
      let last: Point = a.knot
      for (const sample of slice) {
        score += sample.score
        if (sample.time <= a.knot.time || sample.time >= b.knot.time) continue
        px += norm(last, sample, w, h)
        last = sample
      }
      px += norm(last, b.knot, w, h)
      if (px / size < 0.025 || px / size / duration > 2.4) continue
      const speed: BallSpeed = {
        start: a.knot.time,
        end: b.knot.time,
        pixelsPerSecond: round(px / duration, 10),
        score: round(score / slice.length),
      }
      const kmh = camera && metricSpeed(slice, a.knot, b.knot, camera, w, h)
      if (kmh) {
        speed.kmh = kmh
        speed.method = '球場校正與飛行模型估計段均速'
        speed.score = Math.min(0.76, speed.score, a.knot.score, b.knot.score)
      }
      speeds.push(speed)
    }
  }
  let start = 0
  for (let i = 1; i <= raw.length; i++) {
    if (i === raw.length || raw[i].segment !== raw[start].segment) {
      analyze(raw.slice(start, i))
      start = i
    }
  }
  return { points, events, speeds }
}

/** Reuse recorded detections after correcting identities, corners or contacts.
 * Points and lineups must be in chronological order. Supplying even an empty
 * events array replaces automatic contacts and only recomputes speeds. */
export function analyzeBallPath(
  config: MatchConfig,
  points: BallPoint[],
  lineups: Lineup[],
  events?: BallEvent[],
  peaks?: readonly HitPeak[],
): BallData {
  return derive(
    config,
    lineups,
    points,
    config.corners ? courtTransform(config.corners) : undefined,
    true,
    events,
    peaks,
  )
}

// The checkpoint boundary deliberately excludes all image-dependent state.
// Whitelist fields in both directions, including when given a structural subtype.
function copyBallPoint({ x, y, time, score, segment }: BallPoint): BallPoint {
  return { x, y, time, score, segment }
}

/** Supply the previous checkpoint only for the same source and calibration.
 * Resume from a later source time and pass all lineups to finish(). */
export function createBallTracker(config: MatchConfig, prefix: BallPoint[] = []) {
  const court = config.corners ? courtTransform(config.corners) : undefined
  const points: BallPoint[] = []
  if (!Array.isArray(prefix)) throw Error('球路進度格式無效。')
  for (const p of prefix) {
    const prev = points.at(-1)
    if (
      !p ||
      !Number.isFinite(p.time) ||
      p.time < 0 ||
      (prev && p.time <= prev.time) ||
      !Number.isSafeInteger(p.segment) ||
      p.segment < (prev?.segment ?? 0) ||
      p.segment > 0xffffffff ||
      ![p.x, p.y, p.score].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
    )
      throw Error('球路進度格式無效。')
    points.push(copyBallPoint(p))
  }
  let w = 0,
    h = 0,
    time = points.at(-1)?.time ?? -1,
    pending = false
  let frame: Uint8ClampedArray
  let detect: ReturnType<typeof detector> | undefined
  let link: ReturnType<typeof linker> | undefined
  const push = (t: number, image: Pixels) => {
    if (!Number.isFinite(t) || t < 0 || t <= time) throw Error('球路取樣時間必須嚴格遞增。')
    if (!detect || !link) {
      w = image.width
      h = image.height
      if (
        !Number.isSafeInteger(w) ||
        !Number.isSafeInteger(h) ||
        w < 4 ||
        h < 4 ||
        w * h > 4096 * 4096 ||
        image.data.length !== 4 * w * h
      )
        throw Error('分析影像尺寸無效。')
      detect = detector(w, h, court)
      link = linker(w, h, points)
      frame = new Uint8ClampedArray(4 * w * h)
    }
    if (w !== image.width || h !== image.height || image.data.length !== 4 * w * h)
      throw Error('分析影像尺寸不一致。')
    if (pending) {
      const { spots, cut } = detect(time, frame, link.predict(time), image.data)
      link.add(time, spots, cut)
    }
    frame.set(image.data)
    pending = true
    time = t
  }
  // Do not flush the pending frame: it still needs the next exposure. Saving
  // mid-flight must leave the running tracker's eventual output unchanged.
  const checkpoint = (): BallPoint[] => points.map(copyBallPoint)
  const finish = (lineups: Lineup[], peaks?: readonly HitPeak[]): BallData => {
    if (pending && detect && link) {
      const { spots, cut } = detect(time, frame, link.predict(time))
      link.add(time, spots, cut)
      pending = false
    }
    return derive(config, lineups, points, court, false, undefined, peaks)
  }
  return { push, checkpoint, finish }
}
