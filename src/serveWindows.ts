import type { ServeFrame } from './serveVision'
import type { MatchFormat } from './matchTypes'
import { continuousServes } from './serveContinuous'

export type CourtEnd = 'near' | 'far'
export type ServeWindow = {
  time: number
  start: number
  stop: number
  end: CourtEnd
  sideView: boolean
  uncertain: boolean
  repeat?: boolean
}

const mean = (a: ServeFrame[], k: keyof Omit<ServeFrame, 'signature'>) =>
  a.reduce((x, y) => x + y[k], 0) / Math.max(1, a.length)
const max = (a: ServeFrame[], k: keyof Omit<ServeFrame, 'signature'>) =>
  a.reduce((x, y) => Math.max(x, y[k]), 0)
const med = (a: ServeFrame[], k: keyof Omit<ServeFrame, 'signature'>) =>
  a.map((r) => r[k]).sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0
function endOf(stance: ServeFrame[], single: boolean): CourtEnd {
  return (single ? med(stance, 'center') > 800 : med(stance, 'front') < 145) ? 'near' : 'far'
}

function launches(rows: ServeFrame[], single: boolean) {
  const fires: { i: number; score: number }[] = []
  for (let i = 9; i < rows.length - 8; i++) {
    const last = rows[i].time
    const rest = rows.slice(i - 9, i)
    if (last - rest[0].time > 2) continue
    const next = rows.slice(i, i + 10)
    if (next.at(-1)!.time - last > 2.3) continue
    const end = endOf(rest, single)
    const b = mean(rest, 'baseMotion'),
      f = mean(rest, 'backMotion'),
      u = mean(rest, 'frontMotion')
    const center = med(rest, 'center')
    const stance = med(rest, 'front')
    const held = rest.filter((r) => r.ball > 85 && r.ballY > 550).length
    const comingUp = med(next.slice(0, 6), 'center') > 1200
    if (!single) {
      // A server may be dribbling or walking into position while the
      // other three players are already set. Look for the returner's launch.
      const nb = mean(next, 'baseMotion'),
        nf = mean(next, 'backMotion')
      if (
        end === 'near' &&
        center > 1850 &&
        u < 55 &&
        f < 220 &&
        b < 3600 &&
        nb > 2650 &&
        nf > 130 &&
        nf > f * 1.24 &&
        max(next, 'baseMotion') > 3850
      ) {
        fires.push({ i, score: nf / 220 + Math.min(1.5, nb / 3000) - f / 180 - b / 3000 + held * 0.12 })
      } else if (
        end === 'far' &&
        center < 720 &&
        stance < 960 &&
        f < 185 &&
        b < 1800 &&
        u < 600 &&
        nb > 1550 &&
        nf > 90 &&
        max(next, 'baseMotion') > 3150 &&
        nb > b * 1.6
      ) {
        fires.push({ i, score: Math.min(1.5, nf / 210) + nb / 2800 - b / 1550 - f / 190 })
      }
      continue
    }
    if (
      held >= 3 &&
      comingUp &&
      u < 100 &&
      f < 75 &&
      mean(next, 'baseMotion') > 2000 &&
      mean(next, 'backMotion') > 75
    ) {
      fires.push({ i, score: 2.8 + held / 15 - b / 1900 })
      continue
    }
    if (b > 1820 || f > 165 || u > 290) continue
    if (end === 'near' && (med(rest, 'center') < 760 || med(rest, 'front') > 175)) continue
    if (end === 'far' && single && med(rest, 'front') > 155) continue
    const nb = mean(next, 'baseMotion'),
      nf = mean(next, 'backMotion')
    if (nb < 1060 || nf < 75 || max(next, 'baseMotion') < 2150) continue
    const quiet = b / 1450 + f / 125 + u / 270
    const energy = Math.min(2, nb / 1800) + Math.min(1.8, nf / 142)
    if (quiet > 1.95 || energy - quiet < 0.97) continue
    fires.push({ i, score: energy - quiet })
  }
  // Non-maximum suppression within one service routine.
  const kept: number[] = []
  for (const { i } of fires.sort((a, b) => b.score - a.score)) {
    if (kept.every((j) => Math.abs(rows[j].time - rows[i].time) > 6.4)) kept.push(i)
  }
  return kept.sort((a, b) => a - b)
}

export function serveWindows(frames: ServeFrame[], format: MatchFormat) {
  const single = format === 'singles'
  const groups: ServeFrame[][] = []
  for (const row of frames) {
    const group = groups.at(-1)
    if (!group || row.time - group.at(-1)!.time > 1.5) groups.push([row])
    else group.push(row)
  }
  // A sustained main camera permits calibration from the motion distribution.
  // Keep the shot detector on broadcasts with just an occasional long rally.
  const longShots = groups.filter((g) => g.length > 300 && g.at(-1)!.time - g[0].time >= 60)
  if (!single && longShots.length && longShots.reduce((n, g) => n + g.length, 0) >= frames.length * 0.4)
    return continuousServes(frames, format)
  const out: ServeWindow[] = []
  for (const g of groups) {
    if (g.length < 8) continue
    const first = g[0].time,
      last = g.at(-1)!.time
    const initial = g.slice(0, 4)
    const fires = launches(g, single).filter(
      (i) =>
        last - g[i].time > 2 &&
        (!single ||
          i < 30 ||
          med(g.slice(i, i + 5), 'center') > 800 ||
          mean(g.slice(i - 9, i), 'baseMotion') < 500),
    )
    const firstBurst = fires.length ? g[fires[0]].time : Infinity
    const early = g.slice(0, 18)
    const played =
      mean(early, 'baseMotion') > 1600 && mean(early, 'backMotion') > 65 && max(early, 'baseMotion') > 3000
    const atNet = med(initial, 'front') > 1000
    const subdued = mean(g.slice(-12), 'baseMotion') < 150 && mean(g.slice(-12), 'frontMotion') < 100
    const onlyWalking = subdued && max(g, 'backMotion') < 300 && max(g, 'baseMotion') < 3650
    const prelude = !single && subdued && med(initial, 'center') > 700 && med(initial, 'front') > 140
    const weak =
      (!played && !fires.length && (max(g, 'baseMotion') < 2100 || mean(early, 'backMotion') < 25)) ||
      (mean(early, 'baseMotion') < 90 && !fires.length)
    const late = single && med(initial, 'front') > 160 && mean(early, 'frontMotion') > 250
    const prev = out.at(-1)
    const joined = prev && first - prev.stop < 3.5 && (atNet || mean(early, 'baseMotion') > 4500)
    if (joined) {
      prev.stop = last
      prev.uncertain = true
    }
    const open =
      !joined &&
      !atNet &&
      (!onlyWalking || late) &&
      !prelude &&
      !weak &&
      (firstBurst === Infinity ||
        (firstBurst - first > 6.4 && played && (single || mean(early, 'backMotion') > 255)))
    if (open) fires.unshift(0)
    for (let p = fires.length - 2; p >= 0; p--) {
      // Do not count two wind-ups as two serves without intervening play.
      const middle = g.slice(fires[p] + 4, fires[p + 1] - 5)
      if (!single && max(middle, 'frontMotion') < 650 && max(middle, 'backMotion') < 490) fires.splice(p, 1)
    }
    fires.forEach((i, k) => {
      const stance = i === 0 ? initial : g.slice(i - 5, i + 2)
      const end = endOf(single && i > 0 ? g.slice(i, i + 5) : stance, single)
      let t = i === 0 ? Math.min(first + 0.35, last) : g[i].time + (end === 'far' ? -0.25 : 0.23)
      if (!single && end === 'near') {
        const held = g.filter(
          (r) => r.time > t - 3 && r.time < t + (i ? 0 : 3.3) && r.ball > 90 && r.ballY > 515,
        )
        if (
          held.length >= 3 &&
          (i || held[0].time < first + 0.85) &&
          held.every((r, j) => !j || r.time - held[j - 1].time < 0.92)
        )
          t = held.at(-1)!.time + 0.23
        else if (i) t -= 0.37
      }
      const stop = k === fires.length - 1 ? last : g[fires[k + 1]].time - 1.5
      t = Math.max(first, Math.min(stop, Math.round(t * 1000) / 1000))
      if (out.length && t <= out.at(-1)!.time) return
      out.push({
        time: t,
        start: i === 0 ? first : Math.max(first, t - 1),
        stop,
        end,
        sideView: i === 0,
        uncertain: late || (!i && !played),
      })
    })
  }
  return out
}
