import type { CueId } from './coachCues'
import { readTorso, type Torso, type TurnReport } from './torsoTurn'
import type { Hand, Landmark } from './motion'
import type { Reading, Notice } from './liveCoach'
import { cornerPose } from './practiceTarget'

export const strokes = ['forehand', 'backhand', 'serve', 'dink', 'backDink'] as const
export type FormStroke = (typeof strokes)[number]
export const isDink = (stroke?: FormStroke) => stroke === 'dink' || stroke === 'backDink'
export type FormProfile = { stroke: FormStroke; hand: Hand; stance?: boolean }
export const formNames: Record<FormStroke, string> = {
  forehand: '正手抽球',
  backhand: '單手反手抽球',
  serve: '正手下手發球',
  dink: '正手丁克球',
  backDink: '單手反手丁克球',
}
export const formTips: Record<FormStroke, readonly [string, string, string, string]> = {
  forehand: [
    '面向球網，持拍手比圖中再抬高一點，放在腰和胸口之間。',
    '往正手邊拉拍，肩膀跟髖部一起轉，沒拿拍的肩膀朝向來球。',
    '膝蓋保持彈性，視線跟著球，在持拍側的身體前方擊球。',
    '往前上方送拍，身體順勢轉回，手回到身前。',
  ],
  backhand: [
    '雙肩朝向鏡頭，持拍手放在身前，比圖中再抬高一點。',
    '往反手邊拉拍，肩膀跟髖部一起轉，拿拍的肩膀朝向來球。',
    '持拍側的腳往前跨，在身前擊球，另一手往後伸，幫忙平衡。',
    '手臂朝持拍側展開，向前上方送出，再回位。',
  ],
  serve: [
    '正手下手發球，先在身前持拍，球不落地就打。',
    '持拍手從髖部附近開始，放鬆肩膀。',
    '放球後在腰部以下往上揮，拍頭低於手腕。',
    '由低往前上方揮。想加強力量，可讓髖部帶動身體轉向。',
  ],
  dink: [
    '屈膝準備，持拍手比圖中再抬高一點。先練正手直線丁克。',
    '穩住重心，手在身前放低，小幅拉拍，不必大幅轉身。',
    '腳步先到位，球在正手邊身前，穩住手腕輕碰球。',
    '輕輕往上推，手腕不要抬太高，再回到預備位置。',
  ],
  backDink: [
    '屈膝準備，單手持拍放在身前，比圖中再抬高一點，練反手直線丁克。',
    '手在身前放低，往反手邊小幅拉拍，身體可自然微轉。',
    '小步移向反手邊，留出空間，讓拍面在身前穩穩接球。',
    '由低往前上方輕推，收拍不過胸，再回位。',
  ],
}
export const beginCues: Record<FormStroke, CueId> = {
  forehand: 'foreStart',
  backhand: 'backStart',
  serve: 'serveStart',
  dink: 'dinkStart',
  backDink: 'backDinkStart',
}
export type FormIssue = Notice
export type FormPoint = { x: number; y: number }
export const stanceBand = { low: 0.9, high: 1.65 }
export type DinkStance = {
  ratio?: number
  fault?: 'feetFrame' | 'feetReady' | 'feetNarrow' | 'feetFront'
  legs?: [FormPoint, FormPoint, FormPoint][]
}
export type Arm = Extract<Reading, { value: number }> & {
  // Position of the playing wrist in torso lengths. Positive x always means
  // the player's paddle side; positive y means above the midpoint of the hips.
  x: number
  y: number
  origin: FormPoint
  sign: 1 | -1
  breadth: number
  stance?: DinkStance
  torso?: Torso
  axes?: { shoulders: [FormPoint, FormPoint]; hips: [FormPoint, FormPoint] }
}
export type FormReading = Arm | { issue: FormIssue }
export const readyBand = { low: 0.12, high: 0.96, side: 0.38 } as const
export const formRules = {
  drive: { side: 0.38, maxStart: 0.46, lift: 0.3 },
  serve: { maxStart: 0.15, lift: 0.48 },
  dink: { width: 0.89, lift: 0.1, finish: 0.91 },
} as const

// Pixel projection, subtracting the hip midpoint and dividing by torso
// length can put mirrored wrists on opposite sides of the same endpoint.
// Ignore only roundoff in the comparison, keeping the full measured path.
function compareSide(x: number, limit: number) {
  const difference = x - limit
  return Math.abs(difference) <= 64 * Number.EPSILON ? 0 : difference
}

// These are indicators for specific shadow drills. They are not official angles,
// skill grades, a paddle detector, a contact event or an officiating decision.
export function armPosition(
  hand: Hand,
  people: readonly (readonly Landmark[])[],
  width: number,
  height: number,
  withStance = false,
): FormReading {
  if (people.length > 1) return { issue: 'single' }
  if (!people.length || !(width > 0 && height > 0)) return { issue: 'lost' }
  if (cornerPose(people[0])) return { issue: 'front' }
  function get(i: number) {
    const p = people[0][i]
    if (
      !p ||
      !(
        p.x >= 0.008 &&
        p.x <= 0.992 &&
        p.y >= 0.008 &&
        p.y <= 0.992 &&
        (p.visibility ?? 0) >= 0.58 &&
        (p.presence ?? 1) >= 0.58
      )
    )
      return
    return { x: p.x * width, y: p.y * height }
  }
  const sl = get(11),
    sr = get(12),
    hl = get(23),
    hr = get(24)
  if (!sl || !sr || !hl || !hr) return { issue: 'bothHips' }
  const d = hand === 'right' ? 1 : 0
  const elbow = get(13 + d),
    wrist = get(15 + d)
  if (!elbow || !wrist) return { issue: 'upper' }
  const origin = { x: (hl.x + hr.x) / 2, y: (hl.y + hr.y) / 2 }
  const dy = origin.y - (sl.y + sr.y) / 2
  const dx = origin.x - (sl.x + sr.x) / 2
  const scale = Math.hypot(dx, dy)
  if (scale < height * 0.13 || scale < 36) return { issue: 'closer' }
  const breadth = (sl.x - sr.x) / scale
  if (
    dy < 0.67 * scale ||
    breadth < 0.12 ||
    breadth > 1.42 ||
    Math.abs(sl.y - sr.y) > 0.51 * scale ||
    hl.x - hr.x < -0.14 * scale
  )
    return { issue: 'front' }
  const shoulder = d ? sr : sl
  const distance = (a: FormPoint, b: FormPoint) => Math.hypot(a.x - b.x, a.y - b.y)
  if (
    distance(wrist, elbow) > 1.1 * scale ||
    distance(shoulder, elbow) > 1.15 * scale ||
    distance(shoulder, wrist) > 1.91 * scale
  )
    return { issue: 'upper' }
  const sign = d ? -1 : 1
  const x = (sign * (wrist.x - origin.x)) / scale,
    y = (origin.y - wrist.y) / scale
  const arm: Arm = {
    points: [d ? hr : hl, shoulder, elbow, wrist],
    value: 100 * y,
    x,
    y,
    sign,
    breadth,
    origin,
    scale,
  }
  arm.torso = readTorso(people[0], hand, width, scale)
  if (arm.torso) arm.axes = { shoulders: [sl, sr], hips: [hl, hr] }
  if (withStance) {
    // Opt in only for a stationary, front-on dink stance. Never infer
    // foot width from hip width or from an invisible/cropped ankle.
    const kl = get(25),
      kr = get(26),
      al = get(27),
      ar = get(28)
    if (
      !kl ||
      !kr ||
      !al ||
      !ar ||
      kl.y - hl.y < 0.12 * scale ||
      kr.y - hr.y < 0.12 * scale ||
      al.y - kl.y < 0.12 * scale ||
      ar.y - kr.y < 0.12 * scale ||
      [distance(hl, kl), distance(hr, kr), distance(kl, al), distance(kr, ar)].some((d) => d > 1.5 * scale)
    ) {
      arm.stance = { fault: 'feetFrame' }
    } else if (
      breadth < 0.48 ||
      breadth > 1.22 ||
      Math.abs(sl.y - sr.y) > 0.3 * scale ||
      Math.abs(hl.y - hr.y) > 0.25 * scale ||
      Math.abs(al.y - ar.y) > 0.32 * scale + 0.00001 ||
      al.x < ar.x
    ) {
      arm.stance = { fault: 'feetFront' }
    } else {
      const ratio = Math.round((100 * (al.x - ar.x)) / (sl.x - sr.x)) / 100
      arm.stance = {
        ratio,
        legs: [
          [hl, kl, al],
          [hr, kr, ar],
        ],
        fault: ratio < stanceBand.low ? 'feetReady' : ratio > stanceBand.high ? 'feetNarrow' : undefined,
      }
    }
  }
  return arm
}
export function readyFault(a: Arm): CueId | undefined {
  if (a.breadth < 0.39) return 'front'
  if (a.stance?.fault) return a.stance.fault
  if (a.y < readyBand.low) return 'readyLow'
  if (a.y > readyBand.high) return 'readyHigh'
  if (compareSide(Math.abs(a.x), readyBand.side) > 0) return 'centerHand'
}

export type Sample = { x: number; y: number; t: number; torso?: Torso }
export type FormCheck = { label: string; observed: string; target: string; fix?: CueId }
export type SwingReport = {
  praise?: 'recovered' | 'matchLow'
  stanceRatio?: number
  turn?: TurnReport
  at: number
  start: number
  checks: FormCheck[]
  fix?: CueId
  // Origin-normalized wrist positions. Held in memory for this review only.
  path: Sample[]
  split: number
}
export const pct = (v: number) => Math.round(100 * v) + '%'
// Two supporting observations suppress single-frame outliers. x is the signed
// excursion at load, not the side on which the player finishes.
function lowPair(rows: Sample[], key: 'x' | 'y', sign = 1) {
  return rows.map((r) => sign * r[key]).sort((a, b) => a - b)[Math.min(1, rows.length - 1)]
}
export function inspectSwing(stroke: FormStroke, rows: Sample[], split: number): SwingReport | undefined {
  const load = rows.slice(0, split + 1),
    send = rows.slice(split + 1)
  if (load.length < 2 || send.length < 2 || rows.at(-1)!.t - rows[0].t < 0.23) return
  // Require evidence for the takeback in at least two frames. A single
  // erroneous landmark followed by a still wrist is not a whole repetition.
  const draws = load.filter(
    (p) => Math.abs(p.x) > 0.27 || p.y < (isDink(stroke) ? 0.34 : stroke === 'serve' ? 0.22 : 0.13),
  )
  if (draws.length < 2) return
  const checks: FormCheck[] = []
  function check(label: string, observed: string, target: string, pass: boolean, fix: CueId) {
    checks.push({ label, observed, target, fix: pass ? undefined : fix })
  }
  const xMax = -lowPair(load, 'x', -1),
    xMin = lowPair(load, 'x')
  // Judge at the same precision as the on-screen measurements. Avoid
  // contradictory messages such as a 15% reading marked above a 15% cap.
  const shown = (n: number) => Math.round(100 * n) / 100
  const rawLow = lowPair(load, 'y'),
    rawPeak = -lowPair(send, 'y', -1)
  const low = shown(rawLow),
    peak = shown(rawPeak),
    lift = shown(rawPeak - rawLow)
  // Short drills can start in front. Only call the wrong side if there are
  // two neighboring frames on that side and it dominates the takeback.
  const backDink = stroke === 'backDink'
  const opposite = backDink ? 1 : -1
  if (
    (isDink(stroke) || stroke === 'serve') &&
    (backDink ? xMax > -xMin + 0.18 : -xMin > xMax + 0.18) &&
    load.some(
      (p, i) =>
        i > 0 &&
        compareSide(opposite * p.x, formRules.drive.side) > 0 &&
        compareSide(opposite * load[i - 1].x, formRules.drive.side) > 0,
    )
  ) {
    check(
      '拉拍方向',
      backDink ? '持拍側' : '另一側',
      backDink ? '身前或另一側' : '身前或持拍側',
      false,
      backDink ? 'backDinkSide' : stroke === 'dink' ? 'dinkSide' : 'foreSide',
    )
  }
  if (stroke === 'forehand' || stroke === 'backhand') {
    // A side raise above the shoulders followed by lowering the arm is not
    // evidence of a low ball drive.
    if (low > readyBand.high && peak < low) return
    const fore = stroke === 'forehand',
      r = formRules.drive
    const x = xMax >= -xMin ? xMax : xMin
    // A quick swing may already be on the other side by the second sample.
    // Abstain instead of diagnosing a wrong side from an uncertain sign.
    if (
      compareSide(Math.abs(x), r.side) < 0 ||
      !load.some(
        (p, i) =>
          i > 0 &&
          Math.sign(p.x) === Math.sign(x) &&
          Math.abs(p.x) > 0.27 &&
          load[i - 1].x * Math.sign(x) > 0.27,
      )
    )
      return
    check(
      '拉拍方向',
      x > 0 ? '持拍側' : '另一側',
      fore ? '持拍側' : '另一側',
      compareSide(fore ? x : -x, r.side) >= 0,
      fore ? 'foreSide' : 'backSide',
    )
    check('拉拍高度', pct(low), '≤ ' + pct(r.maxStart), low <= r.maxStart, fore ? 'foreLow' : 'backLow')
    check('向上送拍', pct(lift), '≥ ' + pct(r.lift), lift >= r.lift, fore ? 'foreLift' : 'backLift')
  } else if (stroke === 'serve') {
    const r = formRules.serve
    check('起手高度', pct(low), '≤ ' + pct(r.maxStart), low <= r.maxStart, 'serveLow')
    check('上揮幅度', pct(lift), '≥ ' + pct(r.lift), lift >= r.lift, 'serveLift')
  } else {
    const r = formRules.dink
    const extent = shown(Math.max(xMax, -xMin))
    check('側向拉拍', pct(extent), '≤ ' + pct(r.width), extent <= r.width, 'dinkSmall')
    check('收拍高度', pct(peak), '≤ ' + pct(r.finish), peak <= r.finish, 'dinkFinish')
    check('向上輕推', pct(lift), '≥ ' + pct(r.lift), lift >= r.lift, 'dinkLift')
  }
  return {
    at: rows.at(-1)!.t,
    start: rows[0].t,
    checks,
    fix: checks.find((c) => c.fix)?.fix,
    path: [...rows],
    split,
  }
}
