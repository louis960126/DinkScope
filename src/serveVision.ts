import { matchTransform, type Corners } from './court'
import { courtFit } from './matchCourt'
import type { Pixels } from './matchTypes'

// All areas scale with the two calibrated baselines. Measurements are taken in
// image space (a player's head is not on the ground plane). No audio or OCR.
export type ServeFrame = {
  time: number
  center: number
  base: number
  front: number
  backMotion: number
  baseMotion: number
  centerMotion: number
  frontMotion: number
  ball: number
  ballX: number
  ballY: number
  signature: number[]
}

export function createServeVision(corners: Corners) {
  const court = matchTransform(corners)
  if (!court) throw Error('請先校正場地四角。')
  const far = court.image(10, 0),
    near = court.image(10, 44),
    net = court.image(10, 22),
    nvz = court.image(10, 29)
  const fw = corners[1].x - corners[0].x,
    nw = corners[2].x - corners[3].x
  const kw = court.image(20, 29).x - court.image(0, 29).x
  let last: Uint8ClampedArray | undefined,
    prev = -Infinity
  return function observe(time: number, img: Pixels): ServeFrame | undefined {
    const { width: w, height: h, data } = img
    if (courtFit(img, corners) < 0.28) return
    const scale = 640 / w
    const step = Math.max(1, Math.round(w / 320))
    const threshold = 50
    const before = time - prev < 0.34 ? last : undefined
    const signature = Array<number>(12).fill(0)
    let ball = 0,
      ballX = 0,
      ballY = 0
    // Use a percentile of the court's brightness so a dim recording does not
    // become one giant foreground object.
    const floor: number[] = []
    for (let y = 31; y <= 41; y += 2)
      for (let x = 3; x <= 17; x += 2) {
        const p = court.image(x, y)
        const j = 4 * (Math.floor(p.y * h) * w + Math.floor(p.x * w))
        if (j >= 0 && j < data.length) floor.push(Math.max(data[j], data[j + 1], data[j + 2]))
      }
    floor.sort((a, b) => a - b)
    const cut = Math.min(158, Math.max(62, (floor[Math.floor(floor.length * 0.6)] ?? 170) * 0.64))
    function area(left: number, right: number, top: number, bottom: number, ref: number, key: number) {
      const lo = Math.max(1, Math.floor(left * w)),
        hi = Math.min(w - 1, Math.ceil(right * w))
      const y0 = Math.max(1, Math.round(top * h)),
        y1 = Math.min(h - 1, Math.round(bottom * h))
      let mass = 0,
        change = 0,
        mid = 0,
        midChange = 0
      for (let y = y0; y < y1; y += step) {
        for (let x = lo; x < hi; x += step) {
          const i = 4 * (y * w + x)
          const r = data[i],
            g = data[i + 1],
            b = data[i + 2]
          const centered = Math.abs(x - w * near.x) < 0.287 * w * nw
          const diff = before
            ? Math.max(Math.abs(r - before[i]), Math.abs(g - before[i + 1]), Math.abs(b - before[i + 2]))
            : 0
          if (diff > threshold) {
            change++
            if (centered) midChange++
            if (g > 95 && g - b > 21 && g - r > -16 && r > g * 0.42) {
              const energy = Math.min(180, g - b) + Math.min(150, diff) * 0.45
              if (energy > ball) {
                ball = energy
                ballX = x / w
                ballY = y / h
              }
            }
          }
          if (Math.max(r, g, b) < cut && r + g + b > 8) {
            mass++
            if (centered) mid++
            signature[key * 4 + Math.min(3, Math.floor((4 * (x - lo)) / (hi - lo)))]++
          }
        }
      }
      const norm = (n: number) =>
        Math.round(n * Math.pow((step * ref) / (w * (key === 0 ? fw : key === 1 ? kw : nw)), 2))
      return [norm(mass), norm(change), norm(mid), norm(midChange)]
    }
    const aspect = w / h
    const [, backMotion] = area(
      far.x - fw * 0.74,
      far.x + fw * 0.74,
      far.y - fw * 0.31 * aspect,
      far.y + fw * 0.08 * aspect,
      135,
      0,
    )
    const [front, frontMotion] = area(
      nvz.x - kw * 0.59,
      nvz.x + kw * 0.59,
      net.y - 0.015,
      nvz.y + kw * 0.075 * aspect,
      236,
      1,
    )
    const [base, baseMotion, center, centerMotion] = area(
      near.x - 0.68 * nw,
      near.x + 0.68 * nw,
      nvz.y + kw * 0.09 * aspect,
      near.y + nw * 0.21 * aspect,
      390,
      2,
    )
    if (!last || last.length !== data.length) last = new Uint8ClampedArray(data.length)
    last.set(data)
    prev = time
    return {
      time,
      base,
      center,
      front,
      backMotion,
      baseMotion,
      centerMotion,
      frontMotion,
      ball: Math.round(ball),
      ballX: Math.round(ballX * 1000),
      ballY: Math.round(ballY * 1000),
      signature: signature.map((n) => Math.round(n * step * step * scale * scale)),
    }
  }
}
