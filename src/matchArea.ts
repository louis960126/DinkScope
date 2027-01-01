import type { CourtTransform, Point } from './court'

// On an oblique court the baselines no longer run across the screen.
// The feet at one end of a baseline can be much closer than at the other.
export function obliqueCourt(tr: CourtTransform) {
  const a = tr.image(0, 44),
    b = tr.image(20, 44)
  return Math.abs(a.y - b.y) > 0.18 * Math.abs(a.x - b.x)
}

// Pixel scale of one foot at the observed ground point. Take the largest
// singular value of the two local projection derivatives. Using just the
// projected baseline underestimates a receiver near a sideline, where the
// longitudinal direction can have a much larger horizontal component.
export function localFoot(tr: CourtTransform, p: Point, w: number, h: number) {
  const a = tr.image(p.x - 0.5, p.y),
    b = tr.image(p.x + 0.5, p.y)
  const c = tr.image(p.x, p.y - 0.5),
    d = tr.image(p.x, p.y + 0.5)
  const u = (b.x - a.x) * w,
    v = (b.y - a.y) * h,
    s = (d.x - c.x) * w,
    t = (d.y - c.y) * h
  const i = u * u + v * v,
    j = s * s + t * t
  return Math.sqrt((i + j + Math.hypot(i - j, 2 * (u * s + v * t))) / 2)
}

export function inCorner(feet: Point) {
  return feet.y <= 0.33 && (feet.x <= 0.25 || feet.x >= 0.75)
}

// Reject corner insets and neighbouring courts before assigning a player ID.
// New tracks start on the chosen court or just beyond its boundary. Established
// athletes get more room to chase a wide shot. Allow serves behind either baseline.
export function inMatchArea(p: Point, feet: Point, initial = false, tr?: CourtTransform) {
  // A far baseline can itself lie in a corner. Only allow its playing lane,
  // and only when the calibration supports that side of the image.
  if (inCorner(feet)) {
    if (!tr || !obliqueCourt(tr) || p.y > 15) return false
    const a = tr.image(0, 0),
      b = tr.image(20, 0)
    if (feet.x < 0.5 ? a.x > 0.25 : b.x < 0.75) return false
  }
  const depth = Math.abs(p.y - 22)
  const margin = depth < 3 ? 0.5 : initial ? 1.25 : depth < 7 ? 1.75 : 3
  return depth <= 30 && p.x >= -margin && p.x <= 20 + margin
}
