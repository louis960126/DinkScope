import { createCameraRhythm, type CameraBeat } from './cameraRhythm'
import type { BeatKey, RhythmMode } from './swingRhythm'
import type { CueId } from './coachCues'
import type { Guidance } from './liveCoach'
import { countCue } from './guidedSet'
import { reviewTurn } from './torsoTurn'
import {
  beginCues,
  formRules,
  inspectSwing,
  isDink,
  readyFault,
  type Arm,
  type FormReading,
  type FormStroke,
  type Sample,
  type SwingReport,
} from './strokeReference'

type Stage = 'setup' | 'ready' | 'load' | 'send' | 'recover'
export const recentLimit = 30
export type FormStats = {
  stage: Stage
  started: boolean
  attempts: number
  clean: number
  missed: number
  relocated?: number
  errors: Partial<Record<CueId, number>>
  latest?: SwingReport
  recent: readonly SwingReport[]
  preparation?: { key: CueId; t: number; ratio?: number }
  trail: Sample[]
  feedback?: CueId
  count?: CueId
  waitingForCount?: boolean
  rhythm?: CameraBeat
}
export type StrokeGuidance = Guidance & { form: FormStats; beat?: BeatKey }
const separation = (a: Sample, b: Sample) => Math.hypot(a.x - b.x, a.y - b.y)
const isDrive = (s: FormStroke) => s === 'forehand' || s === 'backhand'

// Check a sliding window: starting one frame later should not throw away
// all supporting observations for a stationary wrist. Require small net
// motion as well as a compact group, so passing through the box won't do.
function stableWindow(points: Sample[]) {
  const first = points[0],
    last = points.at(-1)!
  if (separation(first, last) > 0.105) return false
  const avg = { x: 0, y: 0, t: 0 }
  for (const p of points) {
    avg.x += p.x / points.length
    avg.y += p.y / points.length
  }
  return points.every((p) => separation(p, avg) <= 0.105)
}

// A near-vertical drop can drift slightly sideways as the elbow relaxes.
// Suppress it only on return to the ready point. A short lateral push or
// extension above ready is still evidence of a separate forward motion.
function onlyReset(ready: Sample, path: Sample[], turn: number) {
  if (path.some((q) => q.y >= ready.y + 0.1)) return false
  const xs = path.map((q) => q.x)
  const width = Math.max(ready.x, ...xs) - Math.min(ready.x, ...xs)
  if (width < 0.11) return true
  const drop = ready.y - Math.min(...path.map((q) => q.y))
  return width < 0.22 && drop > 3 * width && path.some((q, i) => i > turn && separation(q, ready) < 0.07)
}

// A sudden jump followed by an immediate return to the same neighborhood
// is weak evidence for a turn. Drop just the unsupported observation. Keep
// actual frame times for all surviving points and never synthesize a pose.
function appendObservation(arc: Sample[], p: Sample) {
  const a = arc.at(-2),
    b = arc.at(-1)
  if (a && b && p.t - a.t <= 0.32) {
    const excursion = Math.min(separation(a, b), separation(b, p))
    if (excursion > 0.19 && separation(a, p) < 0.68 * excursion) arc.pop()
  }
  const last = arc.at(-1)
  const prev = arc.at(-2)
  const jump = last && prev && separation(last, p) > Math.max(0.24, 2.5 * separation(prev, last))
  arc.push(p)
  return !jump
}

// A low, nearly horizontal push can end with a brief pause below ready.
// In that case lifting the wrist vertically to reset is a separate motion.
// Return the last usable point before that lift. A continuous sweep through
// the center (including a slow backhand) must not be truncated here.
function lowFinish(after: Sample[], ready: Sample, far: number, low: number, gentle: boolean) {
  const p = after.at(-1)!
  if (Math.abs(p.x - ready.x) > 0.11 || Math.abs(far - p.x) < (gentle ? 0.32 : 0.44)) return
  const cap = low + (gentle ? 0.085 : 0.12)
  let i = after.length - 1
  while (i > 0 && Math.abs(after[i - 1].x - p.x) < 0.065 && Math.abs(after[i - 1].x - ready.x) < 0.12) i--
  const first = after[i]
  if (p.t - first.t < 0.114 || ready.y - first.y < 0.13 || first.y > cap || first.y < low - 0.11) return
  if (after.slice(0, i).some((q) => q.y > cap + 0.025)) return
  // Wait for a horizontal stop, or a subsequent vertical motion with no
  // side travel. Stop early only when several points support the change.
  const point = after.findLastIndex((q) => q.y <= Math.min(first.y + 0.048, cap))
  if (point < 1 || (point < i + 1 && p.t - first.t < 0.19)) return
  return point
}

// A repetition must leave a verified ready position, load on one side or low,
// reverse, then follow through. A fresh ready position is required to re-arm.
// Local origin/scale remove translation and distance. The first pose supplies
// neither a reference value nor an example to grade future strokes against.
export function createStrokeCoach(
  stroke: FormStroke,
  interval: number,
  source: 'live' | 'clip' = 'live',
  guided = false,
  rhythmMode?: RhythmMode,
) {
  const paced = source === 'live' && guided
  const rhythm = paced && rhythmMode !== undefined ? createCameraRhythm(stroke, rhythmMode) : undefined
  let pending: SwingReport | undefined
  let busy = false
  let stage: Stage = 'setup'
  let previous: { time: number; arm: Arm } | undefined
  let opened: number | undefined,
    started = false
  let hold: Sample[] = []
  let neutral: Sample[] = []
  let start: Sample | undefined
  let stanceRatio: number | undefined
  let anchor: Arm | undefined
  let sideSteps = 0
  let relocated = 0
  // In the optional stationary drill a shuffle can look like a short push
  // relative to the torso. Suppress it only when both hips and the midpoint
  // of the two visible ankles have shifted together for two observations.
  function movedAcrossCourt(now: Arm) {
    const first = anchor?.stance?.legs
    const legs = now.stance?.legs
    if (!anchor || !first || !legs) return false
    const hips = now.origin.x - anchor.origin.x
    const ankles = (legs[0][2].x + legs[1][2].x - first[0][2].x - first[1][2].x) / 2
    const threshold = 0.55 * Math.max(now.scale, anchor.scale)
    return Math.abs(hips) > threshold && ankles * Math.sign(hips) > threshold
  }
  let arc: Sample[] = []
  let turn = -1,
    stageAt = 0
  let pendingTurn: Sample | undefined
  let attempts = 0,
    clean = 0,
    missed = 0
  let latest: SwingReport | undefined
  let history: SwingReport[] = []
  let preparation: FormStats['preparation']
  const errors: Partial<Record<CueId, number>> = {}
  let currentIssue: CueId | undefined,
    issueAt = 0
  let spokenAt = -Infinity,
    correctedAt = -Infinity,
    lastPraise = -Infinity
  let advice: { key: CueId; at: number } | undefined
  let blockedAt: number | undefined
  let slowFrames: boolean[] = []
  let unstable = 0
  let consecutiveMisses = 0
  const careful = isDink(stroke)
  function record(report: SwingReport) {
    attempts++
    if (!report.fix && latest?.fix) {
      // A wrist-specific improvement is observable even when the torso
      // disappears. Generic praise must account for secondary turn faults.
      if (latest.fix === 'foreLow' || latest.fix === 'backLow') report.praise = 'matchLow'
      else if (!latest.turn?.fix || (report.turn && report.turn.kind !== 'unknown'))
        report.praise = 'recovered'
    }
    latest = report
    history = [...history.slice(1 - recentLimit), report]
    if (report.fix) errors[report.fix] = (errors[report.fix] ?? 0) + 1
    else clean++
  }
  function reset(t: number, fail: boolean) {
    if (fail && (stage === 'load' || stage === 'send')) missed++
    stage = started ? 'recover' : 'setup'
    stageAt = t
    hold = []
    start = undefined
    neutral = []
    stanceRatio = undefined
    anchor = undefined
    sideSteps = 0
    arc = []
    turn = -1
    pendingTurn = undefined
  }
  function send(cue: CueId, t: number) {
    spokenAt = t
    return cue
  }
  function fault(key: CueId, now: number, after: number) {
    if (currentIssue !== key) {
      currentIssue = key
      issueAt = now
    }
    if (
      !started &&
      !preparation &&
      now - issueAt >= (source === 'clip' ? 0.32 : after) &&
      (key === 'readyHigh' ||
        key === 'readyLow' ||
        key === 'centerHand' ||
        key === 'feetNarrow' ||
        key === 'feetReady' ||
        key === 'feetFrame' ||
        key === 'feetFront')
    ) {
      preparation = { key, t: now }
      if (key === 'feetReady' || key === 'feetNarrow') preparation.ratio = previous?.arm.stance?.ratio
    }
    if (source === 'clip' || busy || rhythm?.guiding) return
    if (!started && opened !== undefined && now - opened < 2.65) return
    if (now - issueAt < after || now - spokenAt < Math.max(2.7, interval * (started ? 1 : 0.65))) return
    return send(key, now)
  }
  function feedback(now: number) {
    if (!advice || now - advice.at > (paced ? 4 : 1.8) || now - spokenAt < 2.7 || busy) return
    const { key } = advice
    if (key === 'niceSwing' || key === 'matchLow' || key === 'recovered') {
      if (now - lastPraise < Math.max(12, interval * 2)) return
      lastPraise = now
    } else {
      if (!paced && now - correctedAt < interval) return
      correctedAt = now
    }
    advice = undefined
    return send(key, now)
  }
  return function step(reading: FormReading, now: number, playing = false): StrokeGuidance {
    busy = paced && playing
    let beat: BeatKey | undefined
    if (opened === undefined) opened = now
    function result(status: Guidance['status'], action?: CueId, cue?: CueId, progress = 0): StrokeGuidance {
      return {
        status,
        action,
        cue: source === 'live' ? cue : undefined,
        ...(beat ? { beat } : {}),
        progress,
        value: 'value' in reading ? reading.value : undefined,
        form: {
          stage,
          started,
          attempts,
          clean,
          missed,
          ...(relocated ? { relocated } : {}),
          ...(rhythm?.current ? { rhythm: rhythm.current } : {}),
          ...(paced && stage === 'ready' && (!rhythm || rhythm.current?.phase === 'count')
            ? { count: countCue(stroke, attempts) }
            : {}),
          ...(paced && stage === 'recover' && attempts < 5 ? { waitingForCount: true } : {}),
          errors: { ...errors },
          latest,
          recent: history,
          preparation,
          trail: arc.slice(-30),
          feedback: rhythm
            ? rhythm.current?.phase === 'feedback'
              ? rhythm.current.message
              : undefined
            : latest && now - latest.at < 2.3
              ? (latest.fix ?? latest.praise ?? 'niceSwing')
              : undefined,
        },
      }
    }
    if ('issue' in reading) {
      slowFrames = []
      unstable = 0
      blockedAt ??= now
      hold = []
      if (reading.issue === 'single' || now - blockedAt > 0.23) {
        if (pending && reading.issue === 'single') {
          pending = undefined
          missed++
        }
        if (!pending) rhythm?.interrupt()
        reset(now, true)
        previous = undefined
        advice = undefined
      }
      const cue = fault(reading.issue, now, 1.1)
      return result('position', reading.issue, cue)
    }
    blockedAt = undefined
    const a = reading
    const p: Sample = { x: a.x, y: a.y, t: now, ...(a.torso ? { torso: a.torso } : {}) }
    const dt = previous ? now - previous.time : 0
    // A single slow interval still breaks the arc. Repeated alternating
    // long/short frames should also explain why a ready hold never completes.
    slowFrames = dt <= 0 || dt > 1.5 ? [] : [...slowFrames.slice(-5), dt > 0.29]
    const displacement = previous
      ? Math.hypot(a.origin.x - previous.arm.origin.x, a.origin.y - previous.arm.origin.y) / a.scale
      : 0
    const zoom = previous ? a.scale / previous.arm.scale : 1
    const gap = !!previous && (dt <= 0 || dt > 0.29 || displacement > 0.65 + dt || zoom < 0.7 || zoom > 1.43)
    if (gap) {
      if (!pending) rhythm?.interrupt()
      reset(now, true)
      previous = undefined
      advice = undefined
    }
    previous = { time: now, arm: a }
    if (slowFrames.filter(Boolean).length >= 3) {
      hold = []
      return result('position', 'slowCamera', fault('slowCamera', now, 0.8))
    }
    beat = rhythm?.tick(now, busy)
    if (beat) spokenAt = now
    if (stage === 'ready' && rhythm?.current?.phase === 'count')
      return result('aligned', undefined, undefined, 1)
    // Beat four can finish an observed swing, but it cannot start a new one.
    if (stage === 'ready' && rhythm?.current?.step === 4) return result('moving')
    if (stage === 'ready' && rhythm?.current?.phase === 'return') {
      // The count alone never creates an attempt.
      missed++
      reset(now, false)
    }
    const problem = readyFault(a)
    if (stage === 'setup' || stage === 'recover') {
      if (rhythm?.guiding) return result('moving')
      if (problem) {
        unstable = 0
        hold = []
        const key = started && problem === 'centerHand' ? (paced ? 'remindPace' : 'resetHand') : problem
        const cue = feedback(now) ?? fault(key, now, started ? 1.35 : 1.05)
        if (started && now - stageAt < 1.1) return result('moving', undefined, cue)
        return result('correct', key, cue)
      }
      currentIssue = undefined
      const recorded = !started && source === 'clip'
      const checkWindow = recorded || paced
      if (!checkWindow && hold.length && separation(hold[0], p) > (started ? 0.28 : 0.18)) {
        hold = []
        unstable++
      }
      hold.push(p)
      const delay = started ? (paced ? 0.5 : 0.14) : recorded ? 0.26 : 0.85
      const minimum = started ? 2 : 5
      // Keep checking recent motion while the previous cue plays. Returning
      // to the same point repeatedly is not a steady hold between counts.
      if (checkWindow) {
        while (hold.length > minimum && now - hold[1].t >= delay) hold.shift()
        if (hold.length >= minimum && now - hold[0].t >= delay && !stableWindow(hold)) {
          hold.shift()
          if (recorded) return result('hold')
          unstable++
        }
      }
      const span = now - hold[0].t
      const progress = Math.min(1, span / delay)
      // Give the previous stroke its own turn on the audio channel. Keep
      // assessing the ready position until both the voice and the body settle.
      if (rhythm?.current?.phase === 'return') {
        if (busy || hold.length < minimum || span < delay)
          return result('hold', undefined, undefined, progress)
        const report = pending
        pending = undefined
        if (report) record(report)
        const message = report ? (report.fix ?? report.praise ?? 'niceSwing') : 'againPace'
        rhythm.respond(message)
        return result(report?.fix ? 'correct' : report ? 'aligned' : 'hold', message, send(message, now), 1)
      }
      if (paced) {
        const cue = feedback(now)
        if (cue || busy || now - spokenAt < 2.7 || (started && (now - stageAt < 1.25 || attempts >= 5))) {
          return result('hold', cue === 'againPace' ? cue : undefined, cue, progress)
        }
      }
      if (
        hold.length < minimum ||
        span < delay ||
        (!started && source === 'live' && (now - opened < 2.45 || now - spokenAt < 2.6))
      ) {
        if (!started && source === 'live' && unstable >= 3 && now - opened >= 3.5 && span < delay) {
          return result('hold', 'holdStill', fault('holdStill', now, 0), progress)
        }
        return result('hold', undefined, feedback(now), progress)
      }
      stage = 'ready'
      stageAt = now
      start = p
      neutral = hold.slice(-24)
      stanceRatio = a.stance?.ratio
      hold = []
      if (!started) {
        started = true
        const opening = paced ? countCue(stroke, 0)! : beginCues[stroke]
        rhythm?.begin(now, opening)
        return result('ready', undefined, send(opening, now), 1)
      }
      if (paced) {
        advice = undefined
        const cue = countCue(stroke, attempts)
        if (cue) rhythm?.begin(now, cue)
        return result('aligned', undefined, cue && send(cue, now), 1)
      }
      return result('aligned', undefined, feedback(now), 1)
    }
    if (stage === 'ready') {
      const origin = start!
      const away = Math.abs(p.x - origin.x)
      const down = origin.y - p.y
      const lateral = away > (careful ? 0.22 : 0.27) && Math.abs(p.x) > (careful ? 0.29 : 0.34)
      const lowered = down > (careful ? 0.19 : 0.3) && p.y < (careful ? 0.34 : 0.22)
      if (lateral || lowered) {
        stage = 'load'
        if (careful && a.stance?.legs) anchor = a
        stageAt = now
        arc = [p]
        turn = -1
        currentIssue = undefined
        return result('moving')
      }
      if (!problem && separation(p, origin) < 0.2) {
        // Some players turn their torso before moving the wrist. Keep
        // enough pre-swing history to recover the initial front-facing pose.
        if (separation(p, origin) < 0.115) neutral = [...neutral.slice(-23), p]
        // Refresh a neutral motion anchor slowly; it never changes any limit.
        start = { x: 0.94 * origin.x + 0.06 * p.x, y: 0.94 * origin.y + 0.06 * p.y, t: now }
      }
      if (problem) {
        const cue = feedback(now) ?? fault(problem, now, 1.1)
        if ((a.stance?.fault || paced) && now - issueAt > 0.4) {
          reset(now, false)
          return result('moving', undefined, cue)
        }
        if (now - issueAt >= 1.1) return result('correct', problem, cue)
      } else currentIssue = undefined
      return result('aligned', undefined, feedback(now), 1)
    }
    sideSteps = movedAcrossCourt(a) ? sideSteps + 1 : 0
    if (sideSteps >= 2) {
      relocated++
      reset(now, true)
      return result('moving')
    }
    const reliable = appendObservation(arc, p)
    if (arc.length > 96 || now - arc[0].t > 5.4) {
      reset(now, true)
      return result('moving', 'slowSwing', fault('slowSwing', now, 0))
    }
    if (!reliable && stage !== 'load') return result('moving')
    if (stage === 'load') {
      const prev = arc.slice(0, -1)
      if (prev.length < 2) return result('moving')
      let extreme = 0
      for (let i = 1; i < prev.length; i++) {
        // A forehand and a backhand are both tracked, even when the opposite
        // drill is selected. Direction is assessed after the movement.
        if (Math.abs(prev[i].x) > Math.abs(prev[extreme].x)) extreme = i
      }
      const far = prev[extreme]
      const low = Math.min(...prev.map((q) => q.y))
      const inward = (far.x - p.x) * Math.sign(far.x)
      const up = p.y - low
      const reverse = inward > (careful ? 0.18 : 0.26) && Math.abs(far.x) > (careful ? 0.39 : 0.51)
      const stillOpening = careful && Math.abs(p.x) > formRules.dink.width && inward < 0.06
      const rising = !stillOpening && up > (careful ? 0.13 : 0.26) && Math.abs(p.x) <= Math.abs(far.x) + 0.08
      // An outward arc during the takeback often contains a small upward loop.
      // Do not mistake it for the upward swing of a serve.
      const departing =
        reverse || (rising && (careful || inward > 0.08 || Math.abs(far.x) < 0.54 || up > 0.54))
      if (departing && now - stageAt >= 0.12) {
        if (!reliable) {
          pendingTurn = p
          return result('moving')
        }
        // Confirmation may come one frame after a strong but valid turn.
        // Keep its original timestamp if the observation survived filtering.
        const confirmed = pendingTurn && arc.at(-2) === pendingTurn
        stage = 'send'
        stageAt = confirmed ? pendingTurn!.t : now
        turn = arc.length - (confirmed ? 3 : 2)
        pendingTurn = undefined
      } else if (now - stageAt > 2.7) {
        reset(now, true)
        return result('moving', 'resetHand', fault('resetHand', now, 0))
      }
      return result('moving')
    }
    const before = arc.slice(0, turn + 1)
    const after = arc.slice(turn + 1)
    const time = now - stageAt
    const direction = before.reduce((a, b) => (Math.abs(a.x) > Math.abs(b.x) ? a : b)).x
    const span = Math.max(...after.map((q) => (direction - q.x) * Math.sign(direction)))
    const rise = Math.max(...after.map((q) => q.y)) - Math.min(...before.map((q) => q.y))
    const peak = Math.max(...after.map((q) => q.y))
    // Resolve the swing at a turn or brief hold, not a fixed interval from
    // onset. The player may be intentionally rehearsing the release slowly.
    const recent = after.filter((q) => p.t - q.t <= 0.38)
    const still =
      recent.length >= 3 &&
      p.t - recent[0].t >= 0.19 &&
      (!rhythm || !isDrive(stroke) || separation(recent[0], p) < 0.065) &&
      recent.every((q) => separation(q, p) < (careful ? 0.09 : 0.13))
    const finish =
      start && time >= 0.21
        ? lowFinish(after, start, direction, Math.min(...before.map((q) => q.y)), careful)
        : undefined
    const returning = peak - p.y > (careful ? 0.09 : 0.17) && rise > (careful ? 0.14 : 0.26)
    if (
      after.length < 3 ||
      time < 0.15 ||
      (!returning && finish === undefined && (!still || time < (careful ? 0.34 : 0.44)) && time < 2.3)
    )
      return result('moving')
    // No score for a fidget, a single spike or a wrist that simply vanished.
    const enough = isDrive(stroke)
      ? span >= 0.44 || rise >= 0.46
      : careful
        ? span >= 0.23 || rise >= 0.15
        : span >= 0.45 || rise >= 0.32
    const observed = finish === undefined ? arc : arc.slice(0, turn + 2 + finish)
    // A drive rehearsed to the count can consist of a backswing followed
    // only by a return to ready. Require visible travel beyond that point
    // or a distinct follow-through endpoint for this camera drill.
    const origin = start
    const resetOnly =
      origin &&
      (isDrive(stroke)
        ? rhythm &&
          separation(observed.at(-1)!, origin) < 0.12 &&
          !observed
            .slice(turn + 1)
            .some((q) => q.y > origin.y + 0.09 || (origin.x - q.x) * Math.sign(direction) > 0.12)
        : onlyReset(origin, observed, turn))
    const report = enough && !resetOnly ? inspectSwing(stroke, observed, turn) : undefined
    if (!report) {
      reset(now, true)
      if (rhythm) return result('moving')
      if (++consecutiveMisses >= 2 && source === 'live') {
        if (paced) {
          // A quick retry often ends while the count is still playing.
          // Use the same pending feedback slot as a completed stroke.
          advice = { key: 'againPace', at: now }
          return result('moving', 'againPace', feedback(now))
        }
        return result('moving', 'lostSwing', fault('lostSwing', now, 0))
      }
      return result('moving')
    }
    consecutiveMisses = 0
    report.turn = reviewTurn(stroke, neutral, observed, turn)
    report.fix ??= report.turn.fix
    if (stanceRatio !== undefined) report.stanceRatio = stanceRatio
    if (rhythm) {
      // The follow-through may finish well before beat four. Hold the
      // report privately until a new, stable ready position is observed.
      pending = report
      reset(now, false)
      return result('moving')
    }
    record(report)
    advice = { key: report.fix ?? report.praise ?? 'niceSwing', at: now }
    reset(now, false)
    return result(report.fix ? 'correct' : 'aligned', report.fix, feedback(now), 1)
  }
}
