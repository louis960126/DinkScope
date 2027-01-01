import type { Area } from './data'
import { seekFrame } from './inference'
import { withFrameReader } from './reader'

/** Times refer to the source video. Strength measures visual change, never player skill. */
export type ActivitySegment = { start: number; end: number; peak: number; strength: number }
export type ActivityScan = { segments: ActivitySegment[]; samples: number; cuts: number }

const W = 96
const H = 64
const pixels = W * H
const tiles = pixels / 64
type Change = { from: number; to: number; score: number }

// Check a sparse grid for a common translation of the background. Cap each
// contribution so a player moving across the image cannot dominate the fit.
function cameraShift(a: Uint8Array, b: Uint8Array) {
  const error = (offset: number) => {
    let total = 0
    for (let y = 4; y < H - 4; y += 3)
      for (let x = 4; x < W - 4; x += 3) {
        const i = y * W + x
        total += Math.min(40, Math.abs(a[i + offset] - b[i]))
      }
    return total
  }
  const baseline = error(0)
  if (!baseline) return false
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -4; dx <= 4; dx++) if ((dx || dy) && error(dy * W + dx) < baseline * 0.52) return true
  return false
}

/** Streaming luminance detector. Input is one 96 × 64 thumbnail at a time. */
export class ActivityDetector {
  private readonly previous = new Uint8Array(pixels)
  private readonly blocks = new Uint8Array(tiles)
  private readonly local = new Uint8Array(tiles)
  private readonly segments: ActivitySegment[] = []
  private readonly changes: Change[] = []
  private readonly area: { x0: number; y0: number; x1: number; y1: number }
  private readonly end: number
  private readonly minimum: number
  private floor: number
  private last: number
  private samples = 0
  private cuts = 0

  constructor(start: number, end: number, area?: Area) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start)
      throw Error('影片掃描區間無效。')
    this.floor = this.last = start
    this.minimum = Math.min(2, end - start)
    this.end = end
    const { x, y, w, h } = area ?? { x: 0, y: 0, w: 1, h: 1 }
    if (
      ![x, y, w, h].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      x >= 1 ||
      y >= 1 ||
      w <= 0 ||
      h <= 0 ||
      x + w > 1.000001 ||
      y + h > 1.000001
    )
      throw Error('影片框選範圍無效。')
    this.area = {
      x0: Math.floor(x * W),
      y0: Math.floor(y * H),
      x1: Math.min(W, Math.ceil((x + w) * W)),
      y1: Math.min(H, Math.ceil((y + h) * H)),
    }
  }

  private compare(frame: Uint8Array): number | 'cut' | 'shake' {
    const { x0, x1, y0, y1 } = this.area
    this.blocks.fill(0)
    this.local.fill(0)
    let difference = 0,
      strong = 0,
      weight = 0,
      peak = 0,
      count = 0
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        const d = Math.abs(this.previous[i] - frame[i])
        difference += d
        if (d <= 16) continue
        if (d > 42) strong++
        const block = (y >> 3) * (W / 8) + (x >> 3)
        this.blocks[block]++
        if (x < x0 || x >= x1 || y < y0 || y >= y1) continue
        peak = Math.max(peak, ++this.local[block])
        weight += Math.min(64, d - 16)
        count++
      }
    }
    // Camera motion is judged on the full image even when the user picks a small box.
    let active = 0,
      border = 0
    for (let i = 0; i < tiles; i++) {
      if (this.blocks[i] < 8) continue
      active++
      if (i < 12 || i >= tiles - 12 || i % 12 === 0 || i % 12 === 11) border++
    }
    if (active >= 12 && border >= 3 && cameraShift(this.previous, frame)) return 'shake'
    if (active >= 64 && difference > pixels * 25 && strong > pixels * 0.2) return 'cut'
    if (active >= 60 || (active >= 35 && border >= 18)) return 'shake'
    const area = (x1 - x0) * (y1 - y0)
    if (count < Math.min(18, Math.max(5, area * 0.015)) || peak < 5 || weight < count * 7) return 0
    return Math.min(1, 0.75 * Math.sqrt(weight / (area * 12)) + 0.25 * Math.sqrt(peak / 64))
  }

  private emit(start: number, end: number, n: number) {
    // One abrupt change or a single-frame flash (two differences) is not a run.
    if (n < 3 || end - start + 1e-8 < this.minimum || end - start < 1) return
    let peak = start,
      strength = 0
    for (let i = 0; i < n; i++) {
      const v = this.changes[i]
      const left = this.changes[i - 1]?.score ?? 0
      const right = i + 1 < n ? this.changes[i + 1].score : 0
      const score = (left + 2 * v.score + right) / 4
      if (score > strength) {
        peak = (v.from + v.to) / 2
        strength = score
      }
    }
    this.segments.push({ start, end, peak, strength })
    this.floor = end
  }

  private flush(limit: number) {
    const a = this.changes
    if (!a.length) return
    const start = Math.max(this.floor, a[0].from - 0.6)
    const end = Math.min(limit, Math.max(start + this.minimum, a[a.length - 1].to + 0.6))
    this.emit(Math.max(this.floor, Math.min(start, end - this.minimum)), end, a.length)
    a.length = 0
  }

  push(time: number, frame: Uint8Array) {
    if (
      frame.length !== pixels ||
      !Number.isFinite(time) ||
      time > this.end ||
      time < this.last ||
      (this.samples && time === this.last)
    )
      throw Error('影片取樣無效。')
    if (this.samples) {
      // Do not treat a discontinuity in the timeline as one continuous movement.
      const value = time - this.last > 1.5 ? 'gap' : this.compare(frame)
      const a = this.changes
      if (typeof value === 'string') {
        this.flush(this.last)
        this.floor = time
        if (value === 'cut') this.cuts++
      } else if (value > 0) {
        const last = a[a.length - 1]
        if (last && this.last - last.to > 0.85) this.flush((this.last + last.to) / 2)
        a.push({ from: this.last, to: time, score: value })
        // Split continuous motion at a quieter point, retaining headroom for
        // the next segment. Only a few seconds of scalar samples stay queued.
        const start = Math.max(this.floor, a[0].from - 0.6)
        if (time - start > 11) {
          let split = 0,
            best = Infinity
          for (let i = 3; i < a.length; i++) {
            const offset = a[i].from - start
            const cost = a[i - 1].score + a[i].score + 0.04 * Math.abs(offset - 8)
            if (offset >= 6 && offset <= 9 && cost < best) {
              best = cost
              split = i
            }
          }
          if (split) {
            this.emit(start, a[split].from, split)
            a.splice(0, split)
          }
        }
      }
    }
    this.previous.set(frame)
    this.last = time
    this.samples++
  }

  finish(): ActivityScan {
    this.flush(this.end)
    return { segments: this.segments, samples: this.samples, cuts: this.cuts }
  }
}

export async function scanActivity(
  video: HTMLVideoElement,
  start: number,
  end: number,
  area: Area | undefined,
  signal: AbortSignal,
  progress: (fraction: number) => void,
): Promise<ActivityScan> {
  return withFrameReader(video, signal, (reader) => scan(reader, start, end, area, signal, progress))
}

async function scan(
  video: HTMLVideoElement,
  start: number,
  end: number,
  area: Area | undefined,
  signal: AbortSignal,
  progress: (fraction: number) => void,
): Promise<ActivityScan> {
  signal.throwIfAborted()
  if (
    !video.videoWidth ||
    !video.videoHeight ||
    !Number.isFinite(video.duration) ||
    end > video.duration + 0.001
  )
    throw Error('影片尚未就緒或掃描區間超過片長。')
  end = Math.min(end, video.duration)
  const detector = new ActivityDetector(start, end, area)
  const span = end - start
  const hz = span <= 300 ? 3 : span <= 1800 ? 2 : 1
  const steps = Math.ceil(span * hz)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!context) throw Error('影片取樣無法啟動。')
  const luma = new Uint8Array(pixels)
  video.pause()
  try {
    progress(0)
    for (let i = 0; i <= steps; i++) {
      // Avoid seeking past the last decodable frame on the final sample.
      const t = start + (span - Math.min(0.034, span / 10)) * (i / steps)
      await seekFrame(video, t, signal)
      signal.throwIfAborted()
      context.drawImage(video, 0, 0, W, H)
      const rgba = context.getImageData(0, 0, W, H).data
      for (let j = 0; j < pixels; j++) {
        const k = j * 4
        luma[j] = (77 * rgba[k] + 150 * rgba[k + 1] + 29 * rgba[k + 2]) >> 8
      }
      detector.push(t, luma)
      progress((i + 1) / (steps + 1))
      signal.throwIfAborted()
      if (i % 8 === 7) await new Promise((resolve) => setTimeout(resolve, 0))
    }
    signal.throwIfAborted()
    return detector.finish()
  } finally {
    canvas.width = canvas.height = 0
  }
}
