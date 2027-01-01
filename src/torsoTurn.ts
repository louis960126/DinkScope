import type { Hand, Landmark } from './motion'
import type { FormStroke } from './strokeReference'
import type { CueId } from './coachCues'

// Positive depth difference means the free shoulder / hip is closer to
// the camera. These unitless estimates are not calibrated joint angles.
export type Torso = { shoulder: number; hip: number; shoulders: number; hips: number }
type Observation = { t: number; torso?: Torso }
type TurnKind =
  'together' | 'opposite' | 'quiet' | 'hipStill' | 'compact' | 'large' | 'through' | 'serveQuiet' | 'unknown'
export type TurnView = Pick<Torso, 'shoulder' | 'hip'> & { t: number; phase: '預備' | '拉拍' | '送拍' }
export type TurnReport = {
  kind: TurnKind
  title: string
  detail: string
  fix?: CueId
  listen?: CueId
  // Times of actual observations. Never interpolate over an occlusion.
  loadAt?: number
  sendAt?: number
  views?: readonly [TurnView, TurnView]
}
export const turnLessons: Record<FormStroke, string> = {
  forehand: '正手拉拍時，肩膀和髖部一起轉，讓沒拿拍的肩膀朝向來球。送拍時身體順勢轉回來。',
  backhand: '單手反手拉拍時，肩膀和髖部一起轉，拿拍的肩膀朝向來球。送拍後回到預備姿勢。',
  serve:
    '先練穩定的下手發球。想加強力量時，可由髖部帶動身體轉向，手臂順勢往前上方揮。不同站姿的轉身幅度會不同。',
  dink: '練正手直線丁克時，重心穩住，在身前用肩膀帶動手臂輕推。可以自然微轉，不必像抽球一樣大幅轉身。',
  backDink: '練單手反手直線丁克時，手在身前往反手邊帶一點，從肩膀輕推。身體可微轉，保持平衡。',
}

export function readTorso(
  points: readonly Landmark[],
  hand: Hand,
  width: number,
  scale: number,
): Torso | undefined {
  const good = [11, 12, 23, 24].every((k) => {
    const p = points[k]
    return (
      p &&
      (p.visibility ?? 0) >= 0.75 &&
      (p.presence ?? 1) >= 0.75 &&
      Number.isFinite(p.z) &&
      Math.abs(p.z!) < 2 &&
      p.x > 0.025 &&
      p.x < 0.975 &&
      p.y > 0.025 &&
      p.y < 0.975
    )
  })
  if (!good || !(scale > 0 && width > 0)) return
  const side = hand === 'right' ? 1 : -1
  function segment(i: number) {
    const left = points[i],
      right = points[i + 1]
    const dx = left.x - right.x
    const dz = (right.z! - left.z!) * side
    const depth = dz / Math.hypot(dx, dz)
    return { depth, span: (dx * width) / scale }
  }
  const s = segment(11),
    h = segment(23)
  if (!(s.span > 0.18 && s.span < 1.28 && h.span > 0.1 && h.span < 0.94)) return
  if ([11, 12, 23, 24].every((i) => points[i].z === 0)) return
  return { shoulder: s.depth, hip: h.depth, shoulders: s.span, hips: h.span }
}

type Window = Torso & { t: number }
// Always use the same two supported three-frame windows as the diagnosis.
function snapshots(a: Window, b: Window, serve = false) {
  const view = ({ t, shoulder, hip }: Window, phase: TurnView['phase']): TurnView => ({
    t,
    shoulder,
    hip,
    phase,
  })
  return {
    views: [view(a, serve ? '拉拍' : '預備'), view(b, serve ? '送拍' : '拉拍')] as const,
    loadAt: serve ? a.t : b.t,
    ...(serve ? { sendAt: b.t } : {}),
  }
}
function median(arr: number[]) {
  const v = arr.slice().sort((a, b) => a - b)
  return (v[Math.floor(v.length / 2)] + v[Math.floor((v.length - 1) / 2)]) / 2
}
function windows(rows: readonly Observation[], ready = false): Window[] {
  const sets: Window[] = []
  for (let j = 2; j < rows.length; j++) {
    const a = rows[j - 2],
      b = rows[j - 1],
      c = rows[j]
    const dt = c.t - a.t
    if (dt < 0.065 || dt > 0.43 || b.t <= a.t || c.t <= b.t || Math.max(b.t - a.t, c.t - b.t) > 0.22) continue
    if (!a.torso || !b.torso || !c.torso) continue
    const tri = [a.torso, b.torso, c.torso]
    const stable = (k: keyof Torso, tolerance: number) => {
      const vs = tri.map((p) => p[k])
      return Math.max(...vs) - Math.min(...vs) <= tolerance
    }
    if (
      !stable('shoulder', ready ? 0.2 : 0.39) ||
      !stable('hip', ready ? 0.22 : 0.4) ||
      !stable('shoulders', ready ? 0.1 : 0.22) ||
      !stable('hips', ready ? 0.08 : 0.18)
    )
      continue
    const mid = (k: keyof Torso) => median(tri.map((p) => p[k]))
    sets.push({
      shoulder: mid('shoulder'),
      hip: mid('hip'),
      shoulders: mid('shoulders'),
      hips: mid('hips'),
      t: b.t,
    })
  }
  return sets
}

const unknown = (): TurnReport => ({
  kind: 'unknown',
  title: '轉身未判讀',
  detail: '肩髖方向不夠清楚。正面固定手機，讓雙肩和兩側髖部全程入鏡。這項未列入修正。',
})
// The reference only locates a front-on start. A persistently turned or
// unstable start cannot become a model stroke. Require depth AND projected
// narrowing to agree before calling a large turn or giving directional advice.
export function reviewTurn(
  stroke: FormStroke,
  ready: readonly Observation[],
  swing: readonly Observation[],
  split: number,
): TurnReport {
  if (!Number.isInteger(split) || split < 2 || split > swing.length - 4) return unknown()
  const gap = swing[split + 1].t - swing[split].t
  if (!(gap > 0 && gap <= 0.22)) return unknown()
  const load = swing.slice(0, split + 1)
  const send = swing.slice(split + 1)
  const loaded = windows(load)
  const finish = windows(send)
  const covered = (part: readonly Observation[]) =>
    part.length >= 3 &&
    part.filter((p) => p.torso).length >= part.length * 0.8 &&
    part.every((p, i) => !i || (p.t > part[i - 1].t && p.t - part[i - 1].t <= 0.22))
  if (!loaded.length || !finish.length || !covered(load) || !covered(send)) return unknown()
  const l = loaded.at(-1)!,
    f = finish.at(-1)!
  if (l.t < load.at(-1)!.t - 0.32 || f.t < send.at(-1)!.t - 0.32) return unknown()
  // A jump out and straight back across a few samples can look like a
  // coherent turn to the median filter. Exclude unsupported short bursts.
  const jumps = swing.flatMap((item, i) => {
    const prev = swing[i - 1]?.torso,
      curr = item.torso
    if (!prev || !curr || item.t - swing[i - 1].t > 0.14) return []
    const ds = curr.shoulder - prev.shoulder,
      dh = curr.hip - prev.hip
    return Math.abs(ds) > 0.44 && Math.abs(dh) > 0.3 && ds * dh > 0 ? [{ t: item.t, index: i, ds, dh }] : []
  })
  if (
    jumps.some(
      (j, i) =>
        i > 0 &&
        // With a variable camera cadence, the first good observation may
        // arrive late. Also bound the observed span of the outliers alone.
        (j.t - jumps[i - 1].t <= 0.3 + 1e-6 ||
          (j.index - jumps[i - 1].index <= 3 && swing[j.index - 1].t - jumps[i - 1].t <= 0.25 + 1e-6)) &&
        j.ds * jumps[i - 1].ds < 0 &&
        j.dh * jumps[i - 1].dh < 0,
    )
  )
    return unknown()
  if (stroke === 'serve') {
    // Compare changes across the forward swing. Open and closed stances
    // differ, so this drill makes no negative judgement on service rotation.
    const turning = finish.find(
      (q) =>
        l.shoulder - q.shoulder > 0.32 &&
        l.hip - q.hip > 0.22 &&
        (Math.abs(q.shoulders - l.shoulders) > 0.06 || Math.abs(q.hips - l.hips) > 0.04),
    )
    if (turning)
      return {
        kind: 'through',
        title: '送拍時肩髖都有轉動',
        detail: '從拉拍到送拍，肩線和髖線的方向都變了。單鏡頭無法確定哪裡先發力。',
        listen: 'turnServe',
        ...snapshots(l, turning, true),
      }
    if (
      Math.abs(l.shoulder) < 0.7 &&
      Math.abs(l.hip) < 0.7 &&
      swing.every(
        ({ torso: q }) =>
          q &&
          Math.abs(q.shoulder - l.shoulder) < 0.23 &&
          Math.abs(q.hip - l.hip) < 0.23 &&
          Math.abs(q.shoulders - l.shoulders) < 0.1 &&
          Math.abs(q.hips - l.hips) < 0.07,
      )
    )
      return {
        kind: 'serveQuiet',
        title: '送拍時轉動較小',
        detail: '這組先練穩定發球。有餘力再練髖部帶動。轉身幅度不影響發球比對。',
        listen: 'turnServe',
        ...snapshots(l, f, true),
      }
    return unknown()
  }
  // The wrist can be still for a moment after the shoulders begin to
  // turn. Preserve the most frontal stable window from that same setup.
  const recency = (q: Window) => load[0].t - q.t
  const score = (q: Window) => Math.max(Math.abs(q.shoulder), Math.abs(q.hip))
  const setup = windows(ready, true).filter((q) => recency(q) > 0 && recency(q) <= 1.5)
  const neutral = setup.slice().sort((a, b) => score(a) - score(b) || b.t - a.t)[0]
  if (
    !neutral ||
    Math.abs(neutral.shoulder) > 0.48 ||
    Math.abs(neutral.hip) > 0.5 ||
    neutral.shoulders < 0.46 ||
    neutral.hips < 0.23 ||
    !ready.length ||
    load[0].t - ready.at(-1)!.t > 0.65 ||
    ready.at(-1)!.t >= load[0].t
  )
    return unknown()
  const dink = stroke === 'dink' || stroke === 'backDink'
  const sign = stroke === 'backhand' || stroke === 'backDink' ? -1 : 1
  const lines = loaded.map((q) => ({
    q,
    ds: sign * (q.shoulder - neutral.shoulder),
    dh: sign * (q.hip - neutral.hip),
    sw: q.shoulders / neutral.shoulders,
    hw: q.hips / neutral.hips,
  }))
  const extreme = lines.find(
    ({ q, ds, dh, sw, hw }) =>
      Math.abs(ds) > 0.59 &&
      Math.abs(dh) > 0.45 &&
      ds * dh > 0 &&
      sw < 0.84 &&
      hw < 0.9 &&
      Math.abs(q.shoulder) > 0.58 &&
      Math.abs(q.hip) > 0.43,
  )
  // A quick change may be absent from every stable median. Near the
  // reversal, veto stillness claims that contradict raw observations.
  const atTurn = load.at(-1)!.t
  const tail = [...load, ...send.filter((p) => p.t - atTurn <= 0.16)]
  const steady = (k: 'shoulder' | 'hip', limit: number) =>
    tail.every((p) => p.torso && Math.abs(p.torso[k] - neutral[k]) < limit)
  if (dink) {
    if (extreme)
      return {
        kind: 'large',
        title: '拉拍時轉身幅度較大',
        detail: '這組練身前直線短推。肩膀輕帶手臂，縮小轉身，穩住重心。',
        fix: 'turnDink',
        ...snapshots(neutral, extreme.q),
      }
    if (
      steady('hip', 0.5) &&
      steady('shoulder', 0.6) &&
      lines.every(
        ({ ds, dh, sw, hw }) => Math.abs(ds) < 0.32 && Math.abs(dh) < 0.32 && sw > 0.85 && hw > 0.82,
      )
    )
      return {
        kind: 'compact',
        title: '拉拍時身體穩定',
        detail: '沒有明顯大幅轉身。保持動作小，在身前輕輕推。',
        listen: 'quietDink',
        ...snapshots(neutral, l),
      }
    return unknown()
  }
  const relevant = lines.filter(({ q }) => q.t >= load[0].t + (load.at(-1)!.t - load[0].t) * 0.3)
  const desired = (dir: number) =>
    relevant.find(
      ({ q, ds, dh, sw, hw }) =>
        dir * ds > 0.28 &&
        dir * dh > 0.18 &&
        dir * sign * q.shoulder > 0.29 &&
        dir * sign * q.hip > 0.17 &&
        sw < 0.95 &&
        hw < 0.98,
    )
  const forward = desired(1),
    opposite = desired(-1)
  // A camera off the centre line can see the most frontal instant
  // halfway through a real takeback. Returning to the starting pose can
  // then look like a turn the other way. A prior sustained, similar pose
  // makes that direction ambiguous for either hand.
  const candidate = (forward ?? opposite)?.q
  if (candidate) {
    const before = setup.filter(
      (p) =>
        p.t < neutral.t - 0.12 &&
        Math.abs(candidate.shoulder - p.shoulder) < 0.18 &&
        Math.abs(candidate.hip - p.hip) < 0.16 &&
        Math.abs(p.shoulder - neutral.shoulder) > 0.22 &&
        Math.abs(p.hip - neutral.hip) > 0.13,
    )
    if (before.length && before.at(-1)!.t - before[0].t >= 0.1) return unknown()
  }
  const lead = sign === 1 ? '沒拿拍的肩膀' : '拿拍的肩膀'
  if (forward && !opposite)
    return {
      kind: 'together',
      title: '肩髖都有朝拉拍方向轉',
      detail: lead + '靠前。送拍後自然回到預備姿勢。',
      listen: 'turnThrough',
      ...snapshots(neutral, forward.q),
    }
  if (opposite && !forward)
    return {
      kind: 'opposite',
      title: '轉身方向和本組相反',
      detail: '先確認持拍手和影片鏡像設定。拉拍時讓' + lead + '朝向來球。',
      fix: sign === 1 ? 'turnFore' : 'turnBack',
      ...snapshots(neutral, opposite.q),
    }
  // Abstain on ambiguous, very short or partially obscured takebacks.
  if (
    !forward &&
    !opposite &&
    loaded.length >= 2 &&
    score(neutral) < 0.24 &&
    load.at(-1)!.t - load[0].t >= 0.22 &&
    steady('hip', 0.23) &&
    lines.every(({ dh, hw }) => Math.abs(dh) < 0.15 && Math.abs(hw - 1) < 0.09)
  ) {
    const shoulder = relevant.find(({ ds, q, sw }) => ds > 0.4 && sign * q.shoulder > 0.38 && sw < 0.91)
    if (shoulder)
      return {
        kind: 'hipStill',
        title: '看見轉肩，髖部變化小',
        detail: '試著讓髖部配合肩膀一起轉，保持平衡。',
        fix: 'turnHip',
        ...snapshots(neutral, shoulder.q),
      }
    if (
      steady('shoulder', 0.26) &&
      lines.every(({ ds, sw }) => Math.abs(ds) < 0.15 && Math.abs(sw - 1) < 0.08)
    )
      return {
        kind: 'quiet',
        title: '拉拍時肩髖轉動不明顯',
        detail: '先站穩，拉拍時肩膀和髖部一起轉，讓' + lead + '朝向來球。',
        fix: 'turnTogether',
        ...snapshots(neutral, l),
      }
  }
  return unknown()
}
