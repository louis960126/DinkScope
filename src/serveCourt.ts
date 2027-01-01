import { croppedCourt, type Corners } from './court'
import { courtFit, findCourt } from './matchCourt'
import type { Pixels } from './matchTypes'

// White paint lifts every colour channel. A bright saturated court can have
// almost the same luminance as its markings, but a much lower minimum channel.
export function serveCourtCandidate(image: Pixels) {
  const raw = findCourt(image)
  if (raw && raw.score >= 0.68 && !croppedCourt(raw.corners)) return raw
  const data = new Uint8ClampedArray(image.data.length)
  const src = image.data
  let lit = 0
  for (let k = 0; k < src.length; k += 4) {
    const low = Math.min(src[k], src[k + 1], src[k + 2])
    data[k] = data[k + 1] = data[k + 2] = (low - 50) * 2
    data[k + 3] = 255
    if (low > 120) lit++
  }
  if (lit < image.width * image.height * 0.002) return
  const bright = findCourt({ width: image.width, height: image.height, data })
  if (!bright || bright.score < 0.68 || croppedCourt(bright.corners)) return
  // Reject apparent boundaries introduced by contrast stretching. The service
  // lines and centre stripes must also fit on the untouched video frame.
  const score = courtFit(image, bright.corners)
  if (score >= 0.58) return { corners: bright.corners, score }
}

export function agreeServeCourt(candidates: Corners[], next: Corners) {
  return candidates.some((c) => c.every((p, i) => Math.hypot(p.x - next[i].x, p.y - next[i].y) < 0.02))
}
