import type { MatchFormat } from './matchTypes'
import type { ServeFrame } from './serveVision'
import type { ServeWindow } from './serveWindows'

type Motion = 'backMotion' | 'baseMotion' | 'centerMotion' | 'frontMotion'
function quantile(list: ServeFrame[], key: Motion, p: number) {
  const data = list.map((f) => f[key]).sort((a, b) => a - b)
  return data[Math.floor((data.length - 1) * p)] ?? 0
}
function mean(list: ServeFrame[], key: Motion) {
  return list.reduce((n, f) => n + f[key], 0) / Math.max(list.length, 1)
}

// Long fixed-camera footage and edited highlights share one useful signal:
// a baseline exchange followed by play moving up to the kitchen. Avoid raw
// darkness totals, which can be dominated by net tape and painted logos.
export function continuousServes(frames: ServeFrame[], format: MatchFormat): ServeWindow[] {
  // createServeVision samples at 6 Hz. All short windows below count only
  // observations in the same shot, never samples across an absent court.
  if (frames.length < 15) return []
  if (
    frames.some(
      (f, i) =>
        ![f.time, f.backMotion, f.baseMotion, f.centerMotion, f.frontMotion].every(Number.isFinite) ||
        f.time < 0 ||
        (i > 0 && f.time <= frames[i - 1].time),
    )
  )
    return []
  const back = Math.max(48, quantile(frames, 'backMotion', 0.6))
  const front = Math.max(60, quantile(frames, 'frontMotion', 0.6))
  const base = Math.max(180, quantile(frames, 'baseMotion', 0.85))
  const groups: ServeFrame[][] = []
  for (const [i, f] of frames.entries()) {
    const prev = frames[i - 1]
    // In a jump cut both ends of the court can change abruptly at once.
    const jump =
      prev &&
      f.backMotion > back * 1.8 &&
      f.backMotion > 1.55 * prev.backMotion &&
      ((f.baseMotion > base * 0.8 && f.frontMotion > front * 0.65) ||
        (f.frontMotion > front * 1.8 && f.baseMotion > base * 0.22))
    if (!prev || f.time - prev.time > 0.39 || jump) groups.push([])
    groups.at(-1)!.push(f)
  }
  const out: ServeWindow[] = []
  const single = format === 'singles'
  for (const g of groups) {
    const first = g[0].time,
      last = g.at(-1)!.time
    if (last - first < 2) continue
    const fires: { i: number; score: number; cut: boolean }[] = []
    for (let i = 0; i < g.length - 10; i++) {
      const cut = i === 0
      // The first sample may straddle an edit. Exclude that comparison.
      const history = g.slice(Math.max(1, i - 8), i)
      const future = g.slice(Math.max(1, i), i + 10)
      const stroke = future.slice(0, 4)
      const returnPlay = g.slice(i + 5, i + 14)
      if (!cut && (history.length < 5 || g[i].time - history[0].time > 1.9)) continue
      const preB = mean(history, 'backMotion') / back
      const preF = mean(history, 'frontMotion') / front
      const response = mean(returnPlay, 'backMotion') / back
      const moving = mean(future, 'baseMotion') / base
      if (moving < 0.29 || response < 0.47) continue
      if (cut) {
        if (mean(stroke, 'baseMotion') < 0.18 * base || mean(stroke, 'frontMotion') > 0.88 * front) continue
        if (mean(stroke, 'backMotion') < back * 0.22) continue
      } else {
        if (preB > 0.49 || preF > 0.58 || response < preB * 1.7) continue
        if (mean(stroke, 'backMotion') < back * Math.max(0.36, 1.3 * preB)) continue
        if (mean(history, 'baseMotion') > base * 1.4) continue
      }
      const later = g.slice(i + 7, i + 32)
      if (!single && (later.length < 6 || mean(later, 'frontMotion') < 0.48 * front)) continue
      const score =
        Math.min(2, response) - 0.8 * preB - 0.35 * preF + Math.min(1, moving) * 0.32 + (cut ? 0.35 : 0)
      fires.push({ i, cut, score })
    }
    // Prefer one onset per service motion, including the receiver's response.
    const selected: typeof fires = []
    const valid = new Set(fires.map((f) => f.i))
    const blocked = new Uint8Array(g.length)
    for (const f of fires.sort((a, b) => b.score - a.score)) {
      if (blocked[f.i]) continue
      selected.push(f)
      for (let j = f.i; j >= 0 && g[f.i].time - g[j].time <= 5; j--) blocked[j] = 1
      for (let j = f.i + 1; j < g.length && g[j].time - g[f.i].time <= 5; j++) blocked[j] = 1
    }
    selected.sort((a, b) => a.i - b.i)
    selected.forEach(({ i, cut }, k) => {
      let time = g[i].time
      const stance = g.slice(Math.max(1, i - 3), i + 4)
      // The receiver at the near baseline often waits away from the centre.
      // A server and partner tend to move through the middle of this strip.
      const centerShare = mean(stance, 'centerMotion') / Math.max(1, mean(stance, 'baseMotion'))
      const divide = single ? 0.52 : 0.36
      const end = centerShare > divide ? 'near' : 'far'
      if (!cut) {
        let start = i
        for (let j = i - 1; j >= i - 5; j--) if (valid.has(j)) start = j
        time = Math.max(first, (g[start].time + time) / 2 - (end === 'near' ? 0.35 : 0))
      }
      let stop = k + 1 < selected.length ? g[selected[k + 1].i].time - 1.5 : last
      // After players have reached the kitchen, a sustained retreat with
      // declining front activity usually marks a reset. Avoid using this on singles.
      if (!single)
        for (let j = i + 18; j + 4 < g.length && g[j].time < stop; j++) {
          const before = g.slice(j - 9, j),
            after = g.slice(j, j + 13)
          const movingBack =
            mean(after, 'baseMotion') > base * 0.48 &&
            mean(after, 'baseMotion') > 1.7 * mean(before, 'baseMotion')
          const slowing = mean(after, 'frontMotion') < front * 0.75 || mean(after, 'backMotion') < back * 0.65
          if (movingBack && slowing && mean(before, 'frontMotion') > front * 0.68) {
            stop = g[j].time
            break
          }
        }

      const start = Math.max(first, time - 1)
      const prior = out.at(-1)
      if (prior && prior.stop > start) prior.stop = start
      out.push({
        time,
        start,
        stop,
        end,
        sideView: cut,
        uncertain: cut || Math.abs(centerShare - divide) < 0.1,
      })
    })
  }
  return out
}
