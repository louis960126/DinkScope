import { croppedCourt, type Corners } from './court'
import { createServeVision, type ServeFrame } from './serveVision'
import { identityFrame, compareServers, type IdentityFrame } from './serveIdentity'
import { serveWindows, type ServeWindow } from './serveWindows'
import type { MatchFormat, Pixels } from './matchTypes'

// Compare only time-varying foreground statistics. Require motion, agreement
// across several seconds and a unique earlier occurrence before flagging replay.
export function looksRepeated(a: ServeFrame[], b: ServeFrame[]) {
  if (a.length < 12 || b.length < 12) return false
  const bright = (r: ServeFrame) => r.baseMotion + r.frontMotion + r.backMotion > 750
  const n = Math.min(32, b.length)
  if (!b.slice(1, n).some((v) => v.signature.some((x, j) => Math.abs(x - b[0].signature[j]) > 35)))
    return false
  if (b.slice(0, n).filter(bright).length < n * 0.55) return false
  for (const rate of [1, 0.5, 0.25]) {
    if ((n - 1) * rate < 7) continue
    for (let i = 0; i < a.length - Math.round((n - 1) * rate); i++) {
      let fit = 0,
        active = 0
      for (let j = 0; j < n; j++) {
        const u = a[i + Math.round(j * rate)],
          v = b[j]
        if (bright(u)) active++
        let residual = 0,
          total = 0
        for (let k = 0; k < u.signature.length; k++) {
          residual += Math.abs(u.signature[k] - v.signature[k])
          total += u.signature[k] + v.signature[k]
        }
        const motion =
          Math.abs(u.baseMotion - v.baseMotion) +
          Math.abs(u.backMotion - v.backMotion) * 4 +
          Math.abs(u.frontMotion - v.frontMotion) * 2
        const norm =
          u.baseMotion +
          v.baseMotion +
          4 * (u.backMotion + v.backMotion) +
          2 * (u.frontMotion + v.frontMotion)
        if (total > 500 && residual < total * 0.055 && motion < Math.max(120, norm * 0.14)) fit++
        if (j + 1 - fit > n * 0.17) break
      }
      if (fit >= 0.83 * n && active > n * 0.45) return true
    }
  }
  return false
}

export type ServeObservation = ServeWindow & { relation: number }
export function createServeCapture(corners: Corners, format: MatchFormat) {
  if (croppedCourt(corners))
    throw Error('發球掃描需要兩條底線入鏡。請選擇全場定鏡，或改用整場分析後手動計分。')
  const observe = createServeVision(corners)
  const frames: ServeFrame[] = [],
    ids: IdentityFrame[] = []
  let count = 0
  function sample(time: number, pixels: Pixels) {
    count++
    const f = observe(time, pixels)
    if (f) {
      frames.push(f)
      if (format === 'doubles') ids.push(identityFrame(pixels, corners))
    }
  }
  function finish() {
    const found = serveWindows(frames, format)
    const observations: ServeObservation[] = []
    let prior: IdentityFrame[] = [],
      end = ''
    const past: { stop: number; frames: ServeFrame[] }[] = []
    let pos = 0
    for (const item of found) {
      while (pos < frames.length && frames[pos].time < item.time - 0.5) pos++
      let until = pos
      while (until < frames.length && frames[until].time <= item.time + 0.7) until++
      const current = ids.slice(pos, until)
      // Exclude later preparations in a long uncut shot.
      let tail = until
      while (tail < frames.length && frames[tail].time < Math.min(item.stop, item.time + 15)) tail++
      const part = frames.slice(pos, tail)
      while (past.length && (past.length > 5 || item.time - past[0].stop > 120)) past.shift()
      const repeat = past.some((p) => looksRepeated(p.frames, part))
      const relation = end === item.end && format === 'doubles' ? compareServers(prior, current, item.end) : 0
      observations.push({
        ...item,
        relation: Number.isFinite(relation) ? Math.round(relation * 1000) / 1000 : 0,
        ...(repeat ? { repeat: true } : {}),
      })
      if (!repeat) {
        past.push({ stop: item.stop, frames: part })
        prior = current
        end = item.end
      }
    }
    return { frames: count, visible: frames.length, observations }
  }
  return {
    sample,
    finish,
    get visible() {
      return frames.length
    },
  }
}
