import parameters from './ballWeights.json'
import { patchCandidates, PATCH_SIZE } from './ballPatch'
import type { Pixels } from './matchTypes'
import { lowerTime } from './matchReview'

export function displayedBall<T extends { time: number }>(points: T[], time: number) {
  const index = lowerTime(points, time + 0.028) - 1
  return index >= 0 && time - points[index].time < 0.095 ? points[index] : undefined
}

// Ignore stationary paint, signs and equipment that also appear in the initial frame.
// A held ball can also be suppressed. Never require a second decoder on a phone.
function changed(image: Pixels, reference: Pixels, x: number, y: number) {
  const { width: w, height: h, data } = image
  if (w !== reference.width || h !== reference.height) return false
  const u = Math.floor(x * w),
    v = Math.floor(y * h)
  if (u < 2 || v < 2 || u >= w - 2 || v >= h - 2) return false
  let delta = 0
  for (let j = v - 1; j <= v + 1; j++)
    for (let i = u - 1; i <= u + 1; i++) {
      const k = 4 * (j * w + i)
      for (let c = k; c < k + 3; c++) delta += Math.abs(data[c] - reference.data[c])
    }
  return delta >= 27 * 22
}

export function findBall(image: Pixels, reference?: Pixels) {
  let high = parameters.threshold,
    point: { x: number; y: number } | undefined
  for (const { x, y, f } of patchCandidates(image)) {
    if (reference && !changed(image, reference, x, y)) continue
    let score = parameters.intercept
    for (const tree of parameters.trees) {
      let node = tree[0]
      while (node.length > 1) node = tree[Math.fround(f[node[0]]) <= node[1] ? node[2] : node[3]]
      score += node[0]
    }
    if (score >= high) {
      point = { x, y }
      high = score
    }
  }
  return point
}

export function stillPixels(video: HTMLVideoElement) {
  if (video.seeking || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return
  const canvas = document.createElement('canvas')
  const scale = PATCH_SIZE / Math.max(video.videoWidth, video.videoHeight)
  const w = (canvas.width = Math.max(1, Math.round(video.videoWidth * scale)))
  const h = (canvas.height = Math.max(1, Math.round(video.videoHeight * scale)))
  try {
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    if (!ctx) throw new Error('Canvas unavailable')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(video, 0, 0, w, h)
    return ctx.getImageData(0, 0, w, h)
  } finally {
    canvas.width = canvas.height = 0
  }
}
