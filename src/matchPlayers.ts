import { matchTransform as courtTransform, type CourtTransform, type Point } from './court'
import type { Landmark } from './motion'
import { inMatchArea, inCorner, localFoot, obliqueCourt } from './matchArea'
import type { MatchConfig, Pixels, Lineup, Athlete } from './matchTypes'

// Pixel coordinates for the local search. Only normalized image coordinates
// and, where calibrated, the projected feet leave this module.
type Colour = [number, number, number]
type Kit = { shirt: Colour; shorts: Colour }
type Body = {
  center: Point
  scale: number
  feet: Point
  court?: Point
  box: Athlete['box']
  quality: number
  kit: Kit
  joints: (Point | undefined)[]
  near: boolean
}
type Track = {
  id: number
  at: number
  seen: number
  last: Body
  kit: Kit
  alternates?: Kit[]
  velocity: Point
  face?: Face
  faceAt: number
  faceSide: number
  votes: number
}
type Face = Point & Template & { score: number; hand: number; color: Colour }
// Explicit whitelist for a local pause. Pixel data, joints, and all paddle
// search history stay in the live tracker. No general-purpose Track clone.
type PlayerMemory = Pick<Track, 'id' | 'at' | 'seen' | 'velocity' | 'kit' | 'alternates'> & {
  last: Pick<Body, 'center' | 'feet' | 'box' | 'near' | 'scale' | 'kit' | 'quality'>
}
export type PlayerState = {
  version: 1
  format: MatchConfig['format']
  width: number
  height: number
  time: number
  flipped: boolean
  horizon: number
  tracks: PlayerMemory[]
}
function copyMemory(t: PlayerMemory): PlayerMemory {
  const color = ([r, g, b]: Colour): Colour => [r, g, b]
  const kit = (k: Kit): Kit => ({ shirt: color(k.shirt), shorts: color(k.shorts) })
  const point = ({ x, y }: Point) => ({ x, y })
  const { center, feet, box, near, scale, quality } = t.last
  return {
    id: t.id,
    at: t.at,
    seen: Math.min(t.seen, 3),
    velocity: point(t.velocity),
    kit: kit(t.kit),
    ...(t.alternates?.length ? { alternates: t.alternates.slice(0, 4).map(kit) } : {}),
    last: {
      center: point(center),
      feet: point(feet),
      box: { x: box.x, y: box.y, w: box.w, h: box.h },
      near,
      scale,
      quality,
      kit: kit(t.last.kit),
    },
  }
}
const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(x, hi))
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const mix = (a: number, b: number, t = 0.5) => a + t * (b - a)
const lerp = (a: Point, b: Point, t = 0.5) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) })
const norm = (p: Point, w: number, h: number) => ({ x: p.x / w, y: p.y / h })
function rgb({ data, width, height }: Pixels, x: number, y: number): Colour {
  const i = 4 * (clamp(Math.floor(y), 0, height - 1) * width + clamp(Math.floor(x), 0, width - 1))
  return [data[i], data[i + 1], data[i + 2]]
}
function colorDist(a: Colour, b: Colour) {
  const r = a[0] - b[0],
    g = a[1] - b[1],
    z = a[2] - b[2]
  return (Math.abs(r) + Math.abs(g) + Math.abs(z)) * 0.0028 + (Math.abs(r - g) + Math.abs(z - g)) * 0.0044
}
const kitDist = (a: Kit, b: Kit) => 0.67 * colorDist(a.shirt, b.shirt) + 0.33 * colorDist(a.shorts, b.shorts)
const blend = (a: Colour, b: Colour, t = 0.1): Colour => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
]
function median(samples: Colour[]): Colour {
  const k = samples.length >> 1
  const mid = (i: number) => samples.map((c) => c[i]).sort((a, b) => a - b)[k]
  return [mid(0), mid(1), mid(2)]
}
// Sample clothing below the shoulders only. No face, biometrics or patch is stored.
function jersey(image: Pixels, center: Point, scale: number, axis: Point): Kit {
  function patch(offset: number, halfWidth: number) {
    const c = { x: center.x + offset * axis.x, y: center.y + offset * axis.y }
    const samples: Colour[] = []
    for (let i = -1; i <= 1; i++)
      for (let j = -2; j <= 2; j++)
        samples.push(rgb(image, c.x + (halfWidth * scale * j) / 2, c.y + scale * i * 0.11))
    return median(samples)
  }
  return { shirt: patch(-0.09, 0.16), shorts: patch(0.59, 0.17) }
}
function outsideCourt(p: Point) {
  const margin = Math.abs(p.y - 22) < 7 ? 1.75 : 4.8
  return p.x < -margin || p.x > 20 + margin
}
function upperBody(image: Pixels, landmarks: Landmark[]) {
  const { width: w, height: h } = image
  if (landmarks.length !== 33) return
  const joints = Array.from(landmarks, (p, i) => {
    if (!p || i < 11 || !(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) return
    const score = Math.min(p.visibility ?? 0, p.presence ?? 1)
    if (!(score >= (i < 13 || i === 23 || i === 24 ? 0.43 : i >= 27 ? 0.38 : 0.31) && score <= 1)) return
    return { x: p.x * w, y: p.y * h }
  })
  const [ls, rs] = [joints[11], joints[12]],
    [lh, rh] = [joints[23], joints[24]]
  if (!ls || !rs || !lh || !rh) return
  const shoulder = lerp(ls, rs),
    hip = lerp(lh, rh)
  const axis = { x: hip.x - shoulder.x, y: hip.y - shoulder.y }
  const scale = distance(shoulder, hip)
  if (
    scale < Math.max(6, 0.009 * Math.min(w, h)) ||
    axis.y < 0.17 * scale ||
    distance(ls, rs) > 1.85 * scale ||
    distance(lh, rh) > 1.45 * scale
  )
    return
  const center = lerp(shoulder, hip)
  return { center, scale, shoulder, hip, axis, joints, landmarks }
}
type Torso = NonNullable<ReturnType<typeof upperBody>>
function describe(
  image: Pixels,
  torso: Torso,
  transform: CourtTransform | undefined,
  horizon: number,
): Body | undefined {
  const { width: w, height: h } = image
  const { center, scale, shoulder, hip, axis, joints, landmarks } = torso
  const shoes: Point[] = []
  for (const k of [27, 28]) {
    const ankle = joints[k]
    if (!ankle || ankle.y < hip.y + 0.27 * scale || distance(ankle, hip) > 3.35 * scale) continue
    const heel = joints[k + 2],
      toe = joints[k + 4]
    const bottom = [heel, toe].filter(
      (p): p is Point => !!p && p.y >= ankle.y - 0.13 * scale && distance(p, ankle) < 0.85 * scale,
    )
    if (bottom.length === 2) shoes.push(lerp(bottom[0], bottom[1]))
    else shoes.push(bottom[0] ?? ankle)
  }
  if (!shoes.length || (shoes.length === 2 && distance(shoes[0], shoes[1]) > 3.4 * scale)) return
  const feet = shoes.length === 2 ? lerp(shoes[0], shoes[1]) : shoes[0]
  const court = transform?.project(norm(feet, w, h))
  if (transform) {
    if (!court || outsideCourt(court)) return
    const a = transform.image(9, court.y),
      b = transform.image(11, court.y)
    const foot = obliqueCourt(transform)
      ? localFoot(transform, court, w, h)
      : Math.hypot((a.x - b.x) * w, (a.y - b.y) * h) / 2
    const stature = (feet.y - shoulder.y + 0.6 * scale) / foot
    // Screen out spectators standing behind the end lines or on adjacent courts.
    if (stature < 1.85 || stature > 9.25 || scale / foot > 3.55 || scale / foot < 0.55) return
  }
  const valid = joints.filter((p): p is Point => !!p && distance(center, p) < 3.55 * scale)
  const x = clamp((Math.min(...valid.map((p) => p.x), center.x - 0.36 * scale) - 0.16 * scale) / w)
  const y = clamp((shoulder.y - 0.77 * scale) / h)
  const x2 = clamp((Math.max(...valid.map((p) => p.x), center.x + 0.36 * scale) + 0.16 * scale) / w)
  const y2 = clamp((Math.max(...valid.map((p) => p.y)) + 0.16 * scale) / h)
  const box = { x, y, w: x2 - x, h: y2 - y }
  const confidence =
    [11, 12, 23, 24, 27, 28].reduce((sum, k) => sum + (joints[k] ? (landmarks[k].visibility ?? 0) : 0), 0) / 6
  const quality = clamp(
    0.48 +
      0.5 * confidence -
      (shoes.length < 2 ? 0.1 : 0) -
      (scale < 13 ? 0.05 : 0) -
      (court && (court.x < 0 || court.x > 20) ? 0.06 : 0),
    0.48,
    0.98,
  )
  return {
    center,
    scale,
    feet,
    court,
    box,
    quality,
    kit: jersey(image, center, scale, axis),
    joints,
    near: court ? court.y >= 22 : feet.y >= h * horizon,
  }
}
function prediction(track: Track, time: number) {
  const dt = clamp(time - track.at, 0, 0.32)
  return { x: track.last.center.x + track.velocity.x * dt, y: track.last.center.y + track.velocity.y * dt }
}
function appearance(track: Track, body: Body) {
  const anchor = kitDist(track.kit, body.kit)
  const recent = kitDist(track.last.kit, body.kit)
  let nearest = anchor
  for (const kit of track.alternates ?? []) nearest = Math.min(nearest, kitDist(kit, body.kit))
  return 0.16 * anchor + 0.21 * recent + 0.63 * nearest
}
type FootScale = (p: Point) => number
function association(track: Track, body: Body, time: number, footScale?: FootScale) {
  const dt = time - track.at,
    last = track.last
  const color = appearance(track, body)
  const scale = (body.scale + last.scale) * 0.5
  let growth = Math.abs(Math.log(body.scale / last.scale))
  if (footScale && body.court && last.court && body.near && last.near && dt <= 1.15) {
    // A large change in pixel height can be explained by movement toward
    // the lens. Keep the motion, court-distance and clothing checks below.
    const expected = footScale(body.court) / footScale(last.court)
    growth = Math.min(growth, Math.abs(Math.log(body.scale / last.scale / expected)) + 0.08)
  }
  const gap = distance(last.center, body.center) / scale
  const error = distance(prediction(track, time), body.center) / scale
  if (dt <= 1.15 && body.near === last.near) {
    // A weak first frame can sample court instead of clothing. Allow a
    // better overlapping detection to establish the initial appearance.
    if (
      track.seen === 1 &&
      dt <= 0.36 &&
      gap < 0.92 &&
      growth < 0.47 &&
      last.quality < 0.73 &&
      body.quality > last.quality
    )
      return 0.24 * gap + 0.14 * growth + Math.min(0.49, color * 0.55)
    const gate = 0.52 + 9.95 * dt
    const expected = Math.min(0.69 * error + 0.31 * gap, gap + 0.53)
    const residual = expected / gate
    const ground = body.court && last.court ? distance(last.court, body.court) / (3.5 + 26 * dt) : residual
    if (Math.min(gap, error) > gate || ground > 1.35 || growth > 0.65 + 0.45 * dt || color > 0.99)
      return Infinity
    const colourPenalty = Math.min(0.59 * color, 0.34) + Math.max(0, color - 0.5) * 0.9
    return 0.5 * residual + 0.2 * ground + 0.2 * growth + colourPenalty + Math.max(0, dt - 0.36) * 0.2
  }
  if (color > 0.465 || (body.near !== last.near && dt < 0.8)) return Infinity
  return 0.15 + 1.25 * color + 0.11 * Math.min(1, gap / 3) + 0.08 * Math.min(1, growth)
}
function orderTrack(track: Track, body: Body, time: number) {
  const dt = time - track.at
  if (dt > 0 && dt < 0.65 && track.last.near === body.near) {
    const measured = {
      x: (body.center.x - track.last.center.x) / dt,
      y: (body.center.y - track.last.center.y) / dt,
    }
    track.velocity = lerp(track.velocity, measured, 0.68)
  } else {
    track.velocity = { x: 0, y: 0 }
  }
  if (
    track.seen < 3 &&
    body.quality > track.last.quality + (track.seen === 1 && track.last.quality < 0.73 ? 0 : 0.05)
  ) {
    track.kit = body.kit
  } else if (kitDist(track.kit, body.kit) < 0.28 && body.quality > 0.69) {
    track.kit = {
      shirt: blend(track.kit.shirt, body.kit.shirt),
      shorts: blend(track.kit.shorts, body.kit.shorts),
    }
  }
  // The back of a jersey can look quite different from the front.
  // Retain a small set of other colours only after consecutive, well
  // localized observations agree on both the shirt and shorts.
  if (
    dt < 0.36 &&
    track.seen >= 3 &&
    body.scale >= 23 &&
    track.last.scale >= 23 &&
    body.quality >= 0.66 &&
    track.last.quality >= 0.66 &&
    kitDist(body.kit, track.last.kit) < 0.21 &&
    distance(body.center, track.last.center) < 1.2 * body.scale &&
    kitDist(track.kit, body.kit) > 0.18
  ) {
    const views = (track.alternates ??= [])
    const current = views.find((v) => kitDist(v, body.kit) < 0.24)
    if (current) {
      current.shirt = blend(current.shirt, body.kit.shirt)
      current.shorts = blend(current.shorts, body.kit.shorts)
    } else if (views.length < 4) {
      views.push({
        shirt: blend(track.last.kit.shirt, body.kit.shirt, 0.5),
        shorts: blend(track.last.kit.shorts, body.kit.shorts, 0.5),
      })
    }
  }
  track.last = body
  track.at = time
  track.seen++
}

type PersonBox = Athlete['box'] & { score: number }
function boxed(
  image: Pixels,
  b: PersonBox,
  transform: CourtTransform | undefined,
  horizon: number,
): Body | undefined {
  if (
    ![b.x, b.y, b.w, b.h, b.score].every(Number.isFinite) ||
    b.score < 0.24 ||
    b.score > 1 ||
    b.x < 0 ||
    b.y < 0 ||
    b.x + b.w > 1.001 ||
    b.y + b.h > 1.001
  )
    return
  const { width: w, height: h } = image
  if (b.h * h < 20 || b.w * w < 4 || b.w * w > b.h * h * 1.45 || b.w * w < b.h * h * 0.11) return
  // Without visible feet a detection may still be useful for cropping, but
  // it cannot be used to position a player on the court.
  if (b.y + b.h > 0.995) return
  const feet = { x: (b.x + b.w * 0.5) * w, y: (b.y + b.h * 0.992) * h }
  const court = transform?.project(norm(feet, w, h))
  if (transform) {
    if (!court || outsideCourt(court)) return
    if (court.y >= 22 && court.y < 29 && b.score < 0.45 && b.w * w > 0.95 * b.h * h) return
    const a = transform.image(9, court.y),
      c = transform.image(11, court.y)
    const oblique = obliqueCourt(transform)
    const foot = oblique
      ? localFoot(transform, court, w, h)
      : Math.hypot((a.x - c.x) * w, (a.y - c.y) * h) / 2
    if ((b.h * h) / foot < (b.y + b.h > 0.97 ? 3.42 : oblique ? 2.45 : 2.1) || (b.h * h) / foot > 8.75) return
  }
  const center = { x: feet.x, y: h * (b.y + b.h * 0.326) }
  const scale = b.h * h * 0.298
  return {
    feet,
    court,
    center,
    scale,
    box: { x: b.x, y: b.y, w: Math.min(b.w, 1 - b.x), h: Math.min(b.h, 1 - b.y) },
    quality: 0.512 + 0.35 * b.score,
    kit: jersey(image, center, scale, { x: 0, y: scale }),
    joints: [],
    near: court ? court.y >= 22 : feet.y >= h * horizon,
  }
}
function sameBody(a: Body, b: Body) {
  const size = Math.max(a.scale, b.scale)
  return (
    distance(a.center, b.center) < 0.68 * size ||
    (distance(a.center, b.center) < 1.06 * size && distance(a.feet, b.feet) < 0.61 * size)
  )
}
function candidates(
  image: Pixels,
  people: Landmark[][],
  boxes: PersonBox[],
  transform: CourtTransform | undefined,
  horizon: number,
) {
  const objects = boxes
    .map((b) => boxed(image, b, transform, horizon))
    .filter((b): b is Body => !!b)
    .sort((a, b) => b.quality - a.quality)
  const poses = people.map((p) => upperBody(image, p)).filter((p): p is Torso => !!p)
  const bodies = poses
    .map((p) => describe(image, p, transform, horizon))
    .filter((b): b is Body => !!b)
    .sort((a, b) => b.quality - a.quality)
  const chosen: Body[] = []
  const oblique = transform && obliqueCourt(transform)
  const nearPost = (b: Body) =>
    oblique && b.court && Math.abs(b.court.y - 22) < 5 && Math.abs(b.court.x - 10) > 8
  for (const body of bodies) {
    const match = objects.find(
      (b) => sameBody(b, body) && !(nearPost(b) && distance(b.feet, body.feet) > 0.83 * b.scale),
    )
    if (match) {
      if (distance(match.feet, body.feet) > 0.83 * match.scale || match.near !== body.near) continue
      body.quality = Math.min(0.99, body.quality + 0.04)
      if (oblique && body.near) {
        // At a side boundary only one leg and the extended arm may fit.
        // A foreshortened torso can fold the shoulder estimate onto the
        // forearm. Sample just inside the detected clothing at the clipped
        // edge, without moving any measured joint or extrapolating a foot.
        const { width: w } = image
        const left = match.box.x * w,
          right = (match.box.x + match.box.w) * w
        const side = left < 0.2 * match.scale ? -1 : right > w - 0.2 * match.scale ? 1 : 0
        const shoulder = lerp(body.joints[11]!, body.joints[12]!)
        if (
          side &&
          (side < 0 ? shoulder.x > right - 0.15 * match.scale : shoulder.x < left + 0.15 * match.scale) &&
          body.joints.slice(15, 17).some(Boolean) &&
          match.quality >= 0.64
        ) {
          const x = (side < 0 ? left : right) - side * 0.17 * match.scale
          const y = match.center.y
          body.kit = jersey(image, { x, y }, match.scale, { x: 0, y: match.scale })
          body.quality = Math.min(0.75, body.quality)
          body.box = match.box
        }
      }
    } else if (objects.length && body.quality < 0.66) continue
    if (!chosen.some((b) => sameBody(b, body))) chosen.push(body)
  }
  for (const b of objects) {
    if (chosen.some((o) => sameBody(o, b))) continue
    // A net can hide both ankles while leaving the arms visible. Keep the
    // box-based feet and use a measured wrist only for a unique torso match.
    const fits = (p: Torso, o: Body) =>
      distance(p.center, o.center) < (oblique && !o.near ? 0.95 : 0.55) * Math.min(p.scale, o.scale) &&
      p.scale > 0.64 * o.scale &&
      p.scale < 1.48 * o.scale
    const matches = poses.filter((p) => fits(p, b))
    // Behind the net a detector may merge the far player and the near
    // post. Neither the pole's base nor an inset gives a valid location.
    if (
      oblique &&
      b.court &&
      !matches.length &&
      (inCorner(norm(b.feet, image.width, image.height)) || nearPost(b))
    )
      continue
    if (matches.length === 1 && !objects.some((o) => o !== b && fits(matches[0], o))) {
      const p = matches[0]
      if ([15, 16].some((k) => p.joints[k] && (p.landmarks[k].visibility ?? 0) >= 0.5)) b.joints = p.joints
      if (oblique && !b.near) b.kit = jersey(image, p.center, p.scale, p.axis)
    }
    chosen.push(b)
  }
  return chosen.sort((a, b) => b.quality - a.quality).slice(0, 8)
}

function matchTeam(roster: Track[], bodies: Body[], time: number, footScale?: FootScale) {
  // Two slots at most. Score assignments globally with a missing option.
  const scores = roster.map((t) => bodies.map((b) => association(t, b, time, footScale)))
  const options: { cost: number; ids: number[] }[] = []
  function assign(i: number, ids: number[], cost: number) {
    if (i === scores.length) {
      options.push({ cost, ids })
      return
    }
    assign(i + 1, [...ids, -1], cost + 1)
    for (let j = 0; j < bodies.length; j++) {
      if (!ids.includes(j) && Number.isFinite(scores[i][j])) assign(i + 1, [...ids, j], cost + scores[i][j])
    }
  }
  assign(0, [], 0)
  options.sort((a, b) => a.cost - b.cost)
  const best = options[0]
  const pairs = best.ids.map((choice, i) => {
    if (choice < 0) return
    const alternative = options.find((o) => o.ids[i] !== choice)!
    const margin = alternative.cost - best.cost
    const track = roster[i]
    const body = bodies[choice]
    const gap = time - track.at
    if (margin < (gap > 0.62 ? 0.13 : 0.087)) return
    // Even when no second assignment is feasible, a look-alike after
    // a long interruption does not resolve player identity.
    if (
      gap > 1.15 &&
      roster.some(
        (t) =>
          t !== track &&
          appearance(t, body) < appearance(track, body) + 0.085 &&
          !best.ids.some((j, k) => roster[k] === t && j >= 0 && scores[k][j] < 0.5 && time - t.at < 0.4),
      )
    )
      return
    if (
      roster.some(
        (t) =>
          t !== track &&
          time - t.at < 0.45 &&
          distance(prediction(t, time), body.center) < 0.52 * body.scale &&
          appearance(t, body) < appearance(track, body) + 0.12,
      )
    )
      return
    const penalty =
      (gap > 0.62 ? 0.105 : 0) +
      Math.max(0, 0.25 - margin) * 0.78 +
      Math.max(0, scores[i][choice] - 0.41) * 0.3
    const supported = track.seen >= 2 && gap <= 0.26 && margin > 0.41 && !body.joints.length ? 0.055 : 0
    return { track, body, score: clamp(body.quality - penalty + supported, 0.45, 0.99) }
  })
  return { cost: best.cost, pairs }
}
// Only fill a brief missing detection if both clothing patches are actually
// visible in this image and stand out from the surrounding background.
function recover(
  track: Track,
  time: number,
  image: Pixels,
  transform: CourtTransform | undefined,
  others: Body[],
) {
  const dt = time - track.at
  if (dt > 0.6 || track.seen < 2) return
  const { scale, center, kit } = track.last
  const target = prediction(track, time)
  const radius = dt > 0.35 ? 1.25 : 0.87
  const step = Math.max(1, 0.19 * scale)
  let best = 0.27
  let winner: Point | undefined
  const { width: w, height: h } = image
  const limit = Math.floor((radius * scale) / step)
  for (let j = -limit; j <= limit; j++)
    for (let i = -limit; i <= limit; i++) {
      const p = { x: target.x + i * step, y: target.y + j * step }
      if (p.x < 0.32 * scale || p.x > w - 0.32 * scale || p.y < 0.5 * scale || p.y > h - scale) continue
      const shirt = rgb(image, p.x, p.y - 0.09 * scale),
        shorts = rgb(image, p.x, p.y + 0.59 * scale)
      const shift = distance(p, target) / scale
      const cost = 0.58 * colorDist(shirt, kit.shirt) + 0.42 * colorDist(shorts, kit.shorts) + 0.073 * shift
      if (cost > best + 0.06) continue
      let contour = 0,
        inside = 0
      for (const sign of [-1, 1]) {
        const x = p.x + sign * 0.61 * scale
        contour += colorDist(shirt, rgb(image, x, p.y)) + colorDist(shorts, rgb(image, x, p.y + 0.6 * scale))
        inside +=
          colorDist(shirt, rgb(image, p.x + sign * 0.115 * scale, p.y - 0.09 * scale)) +
          colorDist(shorts, rgb(image, p.x + sign * 0.115 * scale, p.y + 0.59 * scale))
      }
      if (contour < 0.66 || inside > 0.65 || contour < 2 * inside) continue
      const score = cost + inside * 0.14
      if (score < best) {
        best = score
        winner = p
      }
    }
  if (!winner || best > 0.215) return
  const x = winner.x - center.x,
    y = winner.y - center.y
  const feet = { x: track.last.feet.x + x, y: track.last.feet.y + y }
  const box = { ...track.last.box, x: track.last.box.x + x / w, y: track.last.box.y + y / h }
  const court = transform?.project(norm(feet, w, h))
  if (transform && (!court || outsideCourt(court) || court.y >= 22 !== track.last.near)) return
  if (box.x < 0 || box.y < 0 || box.x + box.w > 1 || box.y + box.h > 1) return
  const result = {
    ...track.last,
    center: winner,
    feet,
    court,
    box,
    joints: [],
    quality: clamp(0.66 - best * 0.72 - dt * 0.1, 0.45, 0.655),
  }
  if (others.some((o) => distance(o.center, winner!) < 1.08 * Math.max(o.scale, scale))) return
  return result
}

const spokes = Array.from({ length: 16 }, (_, i) => {
  const a = ((i + 0.5) * Math.PI) / 8
  const shape = (q: number) => Math.sign(q) * Math.pow(Math.abs(q), 0.8)
  return { x: shape(Math.cos(a)), y: shape(Math.sin(a)) }
})
const angles = Array.from({ length: 36 }, (_, i) => ({
  x: Math.cos((i * Math.PI) / 18),
  y: Math.sin((i * Math.PI) / 18),
}))
function segmentDist(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const u = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))
  return Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy)
}
function overlapsBody(face: Point, body: Body) {
  const joints = body.joints
  const shoulder = lerp(joints[11]!, joints[12]!)
  const hip = lerp(joints[23]!, joints[24]!)
  const s = body.scale
  if (segmentDist(face, lerp(shoulder, hip, -0.58), hip) < 0.32 * s) return true
  for (const k of [11, 12, 13, 14, 23, 24, 25, 26]) {
    const a = joints[k],
      b = joints[k + 2]
    if (a && b && segmentDist(face, a, b) < (k < 20 ? 0.14 : 0.22) * s) return true
  }
  return false
}
// Score a solid rounded paddle head. A visible perimeter must surround the
// interior on opposite sides. A uniform court, a lone wrist or a line fails.
function ellipse(image: Pixels, p: Point, d: Point, r: number, width: number, color: Colour) {
  const { data, width: w } = image
  let interior = 0,
    edges = 0,
    opposite = 0,
    covered = 0,
    contrast = 0,
    outside = 0
  const threshold = clamp(Math.max(...color) * 0.54, 19, 38)
  function delta(x: number, y: number) {
    const k = (Math.floor(y) * w + Math.floor(x)) * 4
    return Math.max(
      Math.abs(data[k] - color[0]),
      Math.abs(data[k + 1] - color[1]),
      Math.abs(data[k + 2] - color[2]),
    )
  }
  for (let i = 0; i < spokes.length; i++) {
    const a = spokes[i]
    const x = r * (d.x * a.x - d.y * width * a.y)
    const y = r * (d.y * a.x + d.x * width * a.y)
    const inner = delta(p.x + 0.64 * x, p.y + 0.64 * y)
    if (inner > threshold + 8) {
      if (i - interior >= 5) return 0
      continue
    }
    interior++
    const rim = delta(p.x + 1.02 * x, p.y + 1.02 * y)
    const outer = delta(p.x + 1.28 * x, p.y + 1.28 * y)
    const strength = Math.max(rim, outer) - 0.75 * inner
    if (strength < threshold) continue
    if (delta(p.x + 1.59 * x, p.y + 1.59 * y) > threshold * 0.82) outside++
    contrast += Math.min(1, strength / (threshold * 1.83))
    edges++
    if (i >= 8 && covered & (1 << (i - 8))) opposite++
    covered |= 1 << i
  }
  if (opposite < 4 || edges < 11 || interior < 12 || outside < 8) return 0
  return (0.24 * interior + 0.27 * edges + 0.19 * contrast + 0.32 * opposite + 0.14 * outside) / 16
}
function snapshot(image: Pixels, last?: Pixels): Pixels {
  const width = Math.ceil(image.width / 3),
    height = Math.ceil(image.height / 3)
  const out = last ?? { width, height, data: new Uint8ClampedArray(width * height * 4) }
  let j = 0
  for (let y = 0; y < image.height; y += 3)
    for (let x = 0; x < image.width; x += 3) {
      const k = 4 * (x + y * image.width)
      out.data[j++] = image.data[k]
      out.data[j++] = image.data[k + 1]
      out.data[j++] = image.data[k + 2]
      j++
    }
  return out
}
function surface(image: Pixels, p: Point, scale: number, color: Colour, previous?: Pixels) {
  // A court logo, a gap between limbs, or an arm crossing the back wall
  // can form a closed contour too. Require a coherent patch in its center.
  let inner = 0,
    surround = 0,
    still = 0
  for (let j = -2; j <= 2; j++)
    for (let i = -2; i <= 2; i++) {
      const x = p.x + scale * i * 0.052,
        y = p.y + scale * j * 0.052,
        c = rgb(image, x, y)
      if (colorDist(c, color) < 0.245) inner++
      if (previous && colorDist(c, rgb(previous, Math.round(x / 3), Math.round(y / 3))) < 0.167) still++
    }
  if (inner < 14) return 0
  for (const d of angles)
    if (colorDist(rgb(image, p.x + scale * d.x * 0.66, p.y + scale * d.y * 0.66), color) < 0.205) surround++
  return clamp(0.4 + inner / 25 - surround * 0.033) - Math.max(0, still - 16) * 0.046
}
type Template = { center: Point; scale: number; axis: Point; radius: number; ratio: number }
// Reject holes bounded by court lines or moving people. A large fraction
// of the distant surroundings sharing this exact colour suggests background.
function largeBackground(image: Pixels, p: Point, scale: number) {
  const color = rgb(image, p.x, p.y)
  let count = 0,
    valid = 0
  for (const r of [1.4, 2, 2.5])
    for (const d of angles) {
      const x = p.x + scale * d.x * r,
        y = p.y + scale * d.y * r
      if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue
      valid++
      if (colorDist(color, rgb(image, x, y)) < 0.19) count++
    }
  return count > 0.32 * valid
}
// Recover adjacent observations from a confirmed paddle's appearance. Never
// propagate a recovery or a wrist prediction into the next search.
function reacquire(image: Pixels, body: Body, track: Track, time: number) {
  const prev = track.face
  if (
    !prev ||
    time - track.faceAt > 0.51 ||
    prev.score < 0.865 ||
    body.scale < 12 ||
    body.near !== track.last.near
  )
    return
  const s = body.scale
  const ratio = s / prev.scale
  if (ratio < 0.66 || ratio > 1.48 || distance(body.center, prev.center) > 1.48 * s) return
  const wrist = body.joints[prev.hand]
  const origin = {
    x: body.center.x + (prev.x - prev.center.x) * ratio,
    y: body.center.y + (prev.y - prev.center.y) * ratio,
  }
  const area = wrist ? 1 : 0.78
  const step = Math.max(1, s * 0.058)
  const n = Math.floor((area * s) / step)
  const axes = [0, 2, -2, 4, -4, 6, -6, 8, -8]
    .map((i) => angles[(36 + i) % 36])
    .map((k) => ({ x: prev.axis.x * k.x - prev.axis.y * k.y, y: prev.axis.y * k.x + prev.axis.x * k.y }))
  const peaks: (Point & { support: number })[] = []
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const p = { x: origin.x + step * i, y: origin.y + step * j }
      const error = distance(origin, p) / s
      const travel = distance(p, prev) / s
      if (track.votes < 2 && travel < Math.max(0.1, 3 / s)) continue
      if (
        error > area ||
        travel > 1.3 ||
        distance(p, body.center) < 0.43 * s ||
        distance(p, body.center) > 2.2 * s
      )
        continue
      if (wrist && (distance(p, wrist) < 0.28 * s || distance(p, wrist) > 0.93 * s)) continue
      if (body.joints.length && overlapsBody(p, body)) continue
      const color = rgb(image, p.x, p.y)
      const diff = colorDist(color, prev.color)
      if (diff > 0.24) continue
      const available = Math.min(p.x, p.y, image.width - p.x, image.height - p.y)
      let best = 0
      for (const axis of axes)
        for (const r of [1, 0.81, 1.21]) {
          const radius = prev.radius * ratio * r
          if (available < 1.81 * radius) continue
          for (const f of [1, 0.77, 1.26]) {
            const width = prev.ratio * f
            if (width > 0.9 || radius * width < 1.95) continue
            best = Math.max(
              best,
              ellipse(image, p, axis, radius, width, color) - 0.09 * Math.abs(1 - f) - 0.11 * Math.abs(1 - r),
            )
          }
        }
      if (best < 0.69) continue
      const fill = surface(image, p, s, color)
      if (fill < 0.78) continue
      const support = best - 0.34 * diff - 0.066 * error - 0.055 * travel - 0.27 * (1 - fill)
      if (support > 0.63) peaks.push({ ...p, support })
    }
  peaks.sort((a, b) => b.support - a.support)
  const best = peaks[0]
  if (!best || best.support < (wrist ? 0.705 : 0.765) || largeBackground(image, best, s)) return
  if (peaks.some((p) => distance(p, best) > 0.3 * s && best.support - p.support < 0.072)) return
  return { ...norm(best, image.width, image.height), score: clamp(best.support - 0.16, 0.54, 0.83) }
}

// A turning paddle can be foreshortened and misaligned with the forearm.
// Require a fresh wrist and an independent contour. Never renew track.face here.
function nearby(image: Pixels, body: Body, track: Track, time: number, previousImage?: Pixels) {
  if (!body.near || !previousImage || !body.joints.length || body.scale < 23) return
  const s = body.scale
  const peaks: (Point & { score: number })[] = []
  const prev = track.face
  if (!prev || time - track.faceAt > 5) return
  for (const hand of [15, 16]) {
    const wrist = body.joints[hand],
      elbow = body.joints[hand - 2]
    if (!wrist) continue
    const known = hand === prev.hand
    if (!known && track.votes >= 3) continue
    const n = 10,
      step = s * 0.07
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++) {
        const p = { x: wrist.x + step * i, y: wrist.y + step * j }
        const radius = distance(p, wrist) / s
        if (
          radius < 0.28 ||
          radius > 0.72 ||
          distance(p, body.center) < 0.4 * s ||
          distance(p, body.center) > 2 * s ||
          overlapsBody(p, body)
        )
          continue
        if (elbow && distance(elbow, p) < distance(elbow, wrist) - 0.15 * s) continue
        const color = rgb(image, p.x, p.y)
        const delta = colorDist(color, prev.color)
        if (delta > 0.35) continue
        const diff = known ? delta : 0.3

        let agreement = 0,
          contrast = 0,
          motion = 0
        for (let k = 0; k < 36; k += 4) {
          const d = angles[k]
          const inner = rgb(image, p.x + d.x * s * 0.094, p.y + d.y * s * 0.094)
          if (colorDist(color, inner) < 0.23) agreement++
          if (colorDist(color, rgb(image, p.x + d.x * s * 0.34, p.y + d.y * s * 0.34)) > 0.29) contrast++
          if (
            colorDist(
              inner,
              rgb(
                previousImage,
                Math.round((p.x + d.x * s * 0.094) / 3),
                Math.round((p.y + d.y * s * 0.094) / 3),
              ),
            ) > 0.15
          )
            motion++
        }
        if (agreement < 6 || contrast < 6 || motion < (known && diff < 0.22 ? 0 : 3)) continue
        if (colorDist(color, body.kit.shirt) < 0.27) continue
        // A net tape or court line can cross the gap between an arm and the torso.
        let distant = 0
        for (const side of [-1, 1])
          for (let l = 12; l <= 20; l++) {
            const x = p.x + side * l * 0.1 * s
            if (colorDist(rgb(image, x, p.y), color) < 0.35) distant++
          }
        if (distant >= 7) continue
        let line = 0
        for (const side of [-1, 1])
          for (let l = 4; l <= 9; l++) {
            const x = p.x + side * l * 0.1 * s
            if (colorDist(rgb(image, x, p.y), color) < 0.22) line++
          }
        if (line >= 5) continue
        const available = Math.min(p.x, p.y, image.width - p.x, image.height - p.y)
        let shape = 0
        for (const a of [0, 3, 6, 9, 12, 15])
          for (const r of [0.18, 0.23, 0.28, 0.33]) {
            if (r > radius * 0.75 || available < 1.81 * s * r) continue
            for (const width of [0.4, 0.61, 0.8]) {
              if (r * s * width < 1.95) continue
              shape = Math.max(shape, ellipse(image, p, angles[a], r * s, width, color))
            }
          }
        if (shape < 0.74) continue
        const fill = surface(image, p, s, color)
        const score = shape - 0.28 * diff - 0.085 * Math.abs(radius - 0.53) - 0.3 * (1 - fill)
        if (score > 0.64) peaks.push({ ...p, score })
      }
  }
  peaks.sort((a, b) => b.score - a.score)
  const best = peaks[0]
  if (!best || best.score < 0.79 || largeBackground(image, best, s)) return
  if (peaks.some((p) => distance(p, best) > 0.3 * s && best.score - p.score < 0.067)) return
  return { ...norm(best, image.width, image.height), score: clamp(best.score - 0.18, 0.54, 0.82) }
}

function paddle(image: Pixels, body: Body, track: Track, time: number, previousImage?: Pixels) {
  const { width: w, height: h } = image
  const joints = body.joints
  const scale = body.scale
  const previous = track.face && time - track.faceAt <= 0.35 ? track.face : undefined
  if (scale < 12 || !joints.length) return
  const peaks: Face[] = []
  for (const hand of [15, 16]) {
    const wrist = joints[hand]
    if (!wrist) continue
    const elbow = joints[hand - 2]
    const finger = joints[hand + 4] ?? joints[hand + 2]
    if (elbow && distance(elbow, wrist) > 1.27 * scale) continue
    for (const dir of angles) {
      const alignment = (other: Point) =>
        ((other.x - wrist.x) * dir.x + (other.y - wrist.y) * dir.y) / (distance(other, wrist) || 1)
      const extended = finger && distance(finger, wrist) > 0.05 * scale ? alignment(finger) : 0
      if (extended < -0.48 || (elbow && alignment(elbow) > 0.57)) continue
      for (const reach of [0.34, 0.44, 0.54, 0.64, 0.74, 0.84]) {
        const p = { x: wrist.x + dir.x * reach * scale, y: wrist.y + dir.y * reach * scale }
        const available = Math.min(p.x, p.y, w - p.x, h - p.y)
        if (available < 0.23 * scale || overlapsBody(p, body)) continue
        const color = rgb(image, p.x, p.y)
        const moving = !previousImage || colorDist(color, rgb(previousImage, p.x / 3, p.y / 3)) > 0.139
        let shape = 0,
          major = 0,
          minor = 0
        for (const size of [0.16, 0.205, 0.255, 0.31, 0.36]) {
          const radius = size * scale
          if (available < radius * 1.81 || size > reach * 0.67) continue
          for (const width of [0.25, 0.34, 0.53, 0.73]) {
            if (radius * width < 1.95) continue
            const value = ellipse(image, p, dir, radius, width, color)
            if (value > shape) {
              shape = value
              major = radius
              minor = width
            }
          }
        }
        if (!shape) continue
        const temporal =
          previous && previous.hand === hand
            ? clamp(1 - distance(previous, p) / scale) * 0.036 +
              clamp(1 - 3 * colorDist(color, previous.color)) * 0.035
            : 0
        const known = track.votes >= 3 ? (hand === track.faceSide ? 0.023 : -0.089) : 0
        const confidence = surface(image, p, scale, color, temporal > 0.038 ? undefined : previousImage)
        if (confidence <= 0) continue
        const mismatch =
          track.face && track.votes >= 3
            ? clamp(colorDist(track.face.color, color) - 0.37, 0, 0.42) * 0.29
            : 0
        const staticPenalty = moving ? 0 : temporal < 0.038 ? 0.16 : extended < 0.55 ? 0.095 : 0.009
        const repeat =
          temporal > 0.035 &&
          extended > 0.6 &&
          previous &&
          colorDist(color, previous.color) < 0.22 &&
          (moving || distance(previous, p) < 0.23 * scale)
            ? 0.046
            : 0
        const score =
          shape +
          0.074 * extended +
          temporal +
          repeat +
          known -
          0.135 * Math.abs(reach - 0.54) -
          staticPenalty -
          mismatch -
          Math.max(0, 0.97 - confidence) * 0.34
        if (score > 0.725)
          peaks.push({
            ...p,
            score,
            hand,
            color,
            axis: dir,
            scale,
            center: body.center,
            radius: major,
            ratio: minor,
          })
      }
    }
  }
  peaks.sort((a, b) => b.score - a.score)
  const best = peaks[0]
  if (!best || best.score < (!previousImage && scale < 26 ? 0.92 : 0.855)) return
  const other = peaks.find((c) => distance(c, best) > scale * 0.32)
  if (other && best.score - other.score < 0.039) return
  if (largeBackground(image, best, scale)) return
  if (track.faceSide !== best.hand) {
    track.votes--
    if (track.votes <= 0) {
      track.faceSide = best.hand
      track.votes = 1
    }
  } else track.votes = Math.min(9, track.votes + 1)
  track.face = best
  track.faceAt = time
  return { ...norm(best, w, h), score: clamp((best.score - 0.54) * 1.94, 0.45, 0.98) }
}

/** Per-video tracker. Each call consumes a fresh frame in timestamp order.
 * Team A starts near the camera. Members keep their IDs after a side switch
 * only if both full teams are better explained by the reversed assignment.
 */
export function createPlayerTracker(config: MatchConfig, state?: PlayerState) {
  const transform = config.corners ? courtTransform(config.corners) : undefined
  const size = config.format === 'doubles' ? 2 : 1
  const tracks: Track[] = []
  let snapshotImage: Pixels | undefined
  let flipped = false,
    lastTime = -Infinity,
    w = 0,
    h = 0,
    horizon = 0.48

  if (state) {
    const invalid = () => {
      throw Error('球員追蹤暫存與本次影片不符，請重新分析。')
    }
    if (
      state.version !== 1 ||
      state.format !== config.format ||
      !Array.isArray(state.tracks) ||
      state.tracks.length > size * 2 ||
      !Number.isFinite(state.time) ||
      state.time < -1 ||
      !Number.isInteger(state.width) ||
      !Number.isInteger(state.height) ||
      (state.time < 0
        ? state.tracks.length > 0 || state.width !== 0 || state.height !== 0
        : state.width < 8 || state.height < 8) ||
      !(state.horizon >= 0 && state.horizon <= 1) ||
      typeof state.flipped !== 'boolean'
    )
      invalid()
    w = state.width
    h = state.height
    lastTime = state.time < 0 ? -Infinity : state.time
    horizon = state.horizon
    flipped = state.flipped
    for (const raw of state.tracks) {
      const t = copyMemory(raw)
      const b = t.last
      if (
        !(size === 1 ? [1, 3] : [1, 2, 3, 4]).includes(t.id) ||
        tracks.some((v) => v.id === t.id) ||
        !(t.at >= 0 && t.at <= lastTime) ||
        !(b.scale > 0 && b.scale <= Math.max(w, h) * 1.5) ||
        !(b.feet.x >= 0 && b.feet.x <= w && b.feet.y >= 0 && b.feet.y <= h) ||
        ![
          t.velocity.x,
          t.velocity.y,
          b.center.x,
          b.center.y,
          b.quality,
          b.box.x,
          b.box.y,
          b.box.w,
          b.box.h,
        ].every(Number.isFinite)
      )
        invalid()
      const court = transform?.project(norm(b.feet, w, h))
      if (transform && !court) invalid()
      tracks.push({ ...t, last: { ...b, court, joints: [] }, votes: 0, faceSide: 0, faceAt: -1 })
    }
  }
  function checkpoint(): PlayerState {
    return {
      version: 1,
      format: config.format,
      width: w,
      height: h,
      time: lastTime < 0 ? -1 : lastTime,
      flipped,
      horizon,
      tracks: tracks.map(copyMemory),
    }
  }

  function regions(time: number) {
    if (!Number.isFinite(time) || time < lastTime || !w || !h) return []
    return tracks
      .filter((t) => time - t.at <= 0.65)
      .map((t) => {
        const p = prediction(t, time),
          s = t.last.scale
        const x = clamp((p.x - 2.24 * s) / w),
          y = clamp((p.y - 2 * s) / h)
        return { id: t.id, x, y, w: clamp((p.x + 2.24 * s) / w) - x, h: clamp((p.y + 3.02 * s) / h) - y }
      })
      .filter((b) => b.w > 0 && b.h > 0)
  }
  function push(
    time: number,
    image: Pixels,
    people: Landmark[][],
    personBoxes: PersonBox[] = [],
    current = config.corners,
  ): Lineup {
    const transform = current ? courtTransform(current) : undefined
    const players: Athlete[] = []
    const out = { time, players }
    if (
      !Number.isFinite(time) ||
      time < 0 ||
      time <= lastTime ||
      !Number.isInteger(image.width) ||
      !Number.isInteger(image.height) ||
      image.width < 8 ||
      image.height < 8 ||
      image.data.length !== 4 * image.width * image.height ||
      (config.corners && !transform)
    )
      return out
    if (w && (w !== image.width || h !== image.height)) return out
    w = image.width
    h = image.height
    if (time - lastTime > 0.6) snapshotImage = undefined
    lastTime = time
    const bodies = candidates(image, people, personBoxes, transform, horizon).filter(
      (b) => !b.court || inMatchArea(b.court, norm(b.feet, w, h), false, transform),
    )
    if (!transform && bodies.length === size * 2) {
      const ys = bodies.map((b) => b.feet.y / h).sort((a, b) => a - b)
      if (ys[size] - ys[size - 1] > 0.086) {
        horizon = mix(ys[size], ys[size - 1])
        bodies.forEach((b) => {
          b.near = b.feet.y / h >= horizon
        })
      }
    }
    const footScale =
      transform && obliqueCourt(transform) ? (p: Point) => localFoot(transform, p, w, h) : undefined
    function pair(reverse: boolean) {
      return [true, false].map((isA) => {
        const near = reverse !== isA
        const roster = tracks.filter((t) => isA === t.id <= 2)
        const group = bodies.filter((b) => b.near === near)
        return { isA, group, roster, ...matchTeam(roster, group, time, footScale) }
      })
    }
    let matching = pair(flipped)
    if (tracks.length === size * 2 && bodies.length === size * 2) {
      const other = pair(!flipped)
      const diff = matching[0].cost + matching[1].cost - other[0].cost - other[1].cost
      const complete = other.every((m) => m.pairs.length === size && m.pairs.every(Boolean))
      // A jump cut can make motions on both halves impossible. Swapping
      // teams also needs support from the jerseys, not just a shorter jump.
      const swapEvidence =
        !footScale ||
        other
          .flatMap((m) => m.pairs)
          .every((item) => {
            if (!item) return false
            const { track, body } = item
            return tracks
              .filter((t) => t.last.near === body.near)
              .every((t) => appearance(t, body) > appearance(track, body) + 0.08)
          })
      if (diff > 0.45 * size && complete && swapEvidence) {
        flipped = !flipped
        matching = other
      } else if (complete && tracks.every((t) => time - t.at > 1.15) && diff > -0.28 * size) {
        // After an edit, court halves alone cannot distinguish look-alike teams.
        snapshotImage = snapshot(image, snapshotImage)
        return out
      }
    }
    function add(track: Track, body: Body, score: number) {
      const result: Athlete = { id: track.id, score, feet: norm(body.feet, w, h), box: body.box }
      if (body.court) result.court = body.court
      const wrists = body.joints.slice(15, 17).filter((p): p is Point => !!p)
      if (wrists.length) result.wrists = wrists.map((p) => norm(p, w, h))
      const face =
        paddle(image, body, track, time, snapshotImage) ??
        reacquire(image, body, track, time) ??
        nearby(image, body, track, time, snapshotImage)
      if (face) result.paddle = face
      players.push(result)
    }
    for (const { isA, group, roster, pairs } of matching) {
      const used = new Set<Body>()
      for (const item of pairs) {
        if (!item) continue
        const { body, score, track } = item
        add(track, body, score)
        orderTrack(track, body, time)
        used.add(body)
      }
      // New slots need simultaneous evidence, lest one missing athlete become
      // a second player. Do not overwrite an established slot with a spectator.
      if (roster.length >= size || used.size !== roster.length) continue
      const fresh = group
        .filter(
          (b) =>
            !used.has(b) &&
            (!b.court || inMatchArea(b.court, norm(b.feet, w, h), true, transform)) &&
            b.quality >= (size === 2 && group.length === 1 ? 0.63 : 0.58) &&
            !roster.some((t) => sameBody(t.last, b)),
        )
        .slice(0, size - roster.length)
        .sort((a, b) => a.center.x - b.center.x)
      for (const body of fresh) {
        const id = (isA ? 1 : 3) + roster.length
        const track: Track = {
          id,
          at: time,
          seen: 1,
          last: body,
          kit: body.kit,
          velocity: { x: 0, y: 0 },
          votes: 0,
          faceSide: 0,
          faceAt: -1,
        }
        tracks.push(track)
        roster.push(track)
        add(track, body, Math.max(0.46, body.quality - 0.055))
      }
    }
    for (const t of tracks) {
      if (t.at === time) continue
      const recovery = recover(t, time, image, transform, bodies)
      if (recovery) {
        bodies.push(recovery)
        add(t, recovery, recovery.quality)
      }
    }
    snapshotImage = snapshot(image, snapshotImage)
    players.sort((a, b) => a.id - b.id)
    return out
  }
  return { push, regions, checkpoint }
}
