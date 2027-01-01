import { matchTransform as courtTransform, type CourtTransform, type Point } from './court'
import { reviewReturns, type Response } from './matchReturns'
import type { Athlete, BallEvent, BallPoint, Lineup, MatchData, MatchFormat } from './matchTypes'

// This is a performance rubric, not a trained or official rating. The data-quality
// gates limit what can be reported. They never count as made or missed shots.
type Team = 'A' | 'B'
export type MatchMetric = { label: string; value: string; detail: string; time?: number }
export type MatchEvidence = { time: number; label: string; detail: string }
export type MatchPlayer = {
  id: number
  hits: number
  rallies: number
  level: number | null
  range: [number, number] | null
  confidence: '不足' | '初步' | '中等' | '較充分'
  metrics: MatchMetric[]
  reasons: string[]
  advice: string
  evidence: MatchEvidence[]
}
export type MatchTeam = {
  team: Team
  wins: number
  metrics: MatchMetric[]
  advice: string
  evidence: MatchEvidence[]
  transitions: MatchTransition[]
}
export type MatchTransition = {
  start: number
  end: number
  rally: number
  direction: 'advance' | 'retreat'
  label: string
  detail: string
}
export type MatchRally = {
  start: number
  end: number
  hits: number
  winner: Team | null
  reason: string
  label: string
}
export type MatchShot = {
  time: number
  id: number | null
  kind: string
  result: string
  rally: number
  bounce?: number
  inferred: boolean
  hidden?: boolean
  recovered?: boolean
  receive?: { serve: number; landing: number }
  stroke?: { label: '截擊候選' | '丁克候選' | '落地回擊候選'; detail: string; start: number }
}
export type MatchReport = {
  format: MatchFormat
  players: MatchPlayer[]
  teams: MatchTeam[]
  rallies: MatchRally[]
  shots: MatchShot[]
  warnings: string[]
  summary: string
  unknownHits: number
}

type Sample = { time: number }
type Actor = { player: Athlete; time: number }
type Hit = Response & { ambiguous?: boolean }
type Landing = BallEvent & { position?: Point }
type Outcome = 'exchange' | 'out' | 'double' | 'inside' | 'unknown'
type Play = {
  shot: MatchShot
  actor?: Actor
  hit: Hit
  position?: Point
  bounces: Landing[]
  outcome: Outcome
  linked: boolean
  strong: boolean
}
type Series = Play[]
type Match = {
  data: MatchData
  ids: number[]
  lineups: Lineup[]
  points: BallPoint[]
  rawBounces: BallEvent[]
  breaks: Sample[]
  court?: CourtTransform
}
const teamOf = (id: number): Team => (id <= 2 ? 'A' : 'B')
const other = (team: Team): Team => (team === 'A' ? 'B' : 'A')
const unit = (x: number) => Number.isFinite(x) && x >= 0 && x <= 1
const imagePoint = (p?: Point): p is Point => !!p && unit(p.x) && unit(p.y)
const inRange = (d: MatchData, t: number) => Number.isFinite(t) && d.start <= t && t <= d.end
const validScore = (n: number, threshold: number) => unit(n) && n >= threshold
const byTime = (a: Sample, b: Sample) => a.time - b.time
const depth = (p: Point) => Math.min(p.y, 44 - p.y) // feet from baseline toward net
const far = (p: Point) => p.y < 22
const front = (p: Point) => depth(p) >= 11.5
const inside = (p: Point) => Math.min(p.x, 20 - p.x, depth(p)) >= 0.5
const outside = (p: Point) => Math.min(p.x, 20 - p.x, depth(p)) <= -0.5
const ground = (p?: Point) =>
  p && p.x >= -5 && p.x <= 25 && p.y >= -8 && p.y <= 52 && Math.abs(p.y - 22) > 0.5 ? p : undefined
const position = (m: Match, player: Athlete) => ground(player.court ?? m.court?.project(player.feet))
const timeAfter = (items: readonly Sample[], t: number) => {
  let lo = 0,
    hi = items.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (items[mid].time < t) lo = mid + 1
    else hi = mid
  }
  return lo
}
const distance = (m: Match, a: Point, b: Point) =>
  Math.hypot((a.x - b.x) * m.data.width, (a.y - b.y) * m.data.height)
// A checkpoint includes its final frame. A sample strictly after it belongs to
// the next tracker instance, even if adjacent frames look continuous.
function crossesBreak(m: Match, a: number, b: number) {
  if (!m.breaks.length) return false
  const stop = m.breaks[timeAfter(m.breaks, Math.min(a, b))]
  return !!stop && stop.time < Math.max(a, b)
}
const clamp = (x: number) => Math.min(1, Math.max(0, x))
const pct = (n: number, d: number) => (d ? Math.round((n * 100) / d) + '%（' + n + '／' + d + '）' : '缺測')
const ratio = (n: number, d: number) => (d ? n / d : 0)
const label = (id: number) => teamOf(id) + (id % 2 ? '1' : '2')

// Take the nearest trustworthy observation of each player. Never bridge a long
// absence, combine two observations of the same id, or label an unidentified box.
function nearby(m: Match, t: number) {
  const found = new Map<number, Actor>()
  for (let i = timeAfter(m.lineups, t - 0.18); i < m.lineups.length && m.lineups[i].time <= t + 0.18; i++) {
    const { time, players } = m.lineups[i]
    if (crossesBreak(m, time, t)) continue
    for (const p of players) {
      if (!m.ids.includes(p.id) || !validScore(p.score, 0.45) || !imagePoint(p.feet)) continue
      if (players.some((q) => q !== p && q.id === p.id)) continue
      const prev = found.get(p.id)
      if (!prev || Math.abs(time - t) < Math.abs(prev.time - t)) found.set(p.id, { time, player: p })
    }
  }
  return found
}

function contact(m: Match, hit: Hit): Actor | undefined {
  if (hit.ambiguous) return
  const players = nearby(m, hit.time)
  if (hit.id !== undefined) {
    // The tracker has calibrated proximity tests. Check for stale IDs when
    // replaying edited lineups, without requiring the same wrist twice.
    const actor = players.get(hit.id)
    if (!actor) return
    const b = actor.player.box
    const nearest = {
      x: Math.min(Math.max(b.x, hit.x), b.x + b.w),
      y: Math.min(Math.max(b.y, hit.y), b.y + b.h),
    }
    return distance(m, hit, nearest) <= 0.46 * b.h * m.data.height ? actor : undefined
  }
  const ranked: { actor: Actor; cost: number }[] = []
  for (const actor of players.values()) {
    const p = actor.player
    const h = p.box.h * m.data.height
    if (h < 12 || p.score < 0.6 || Math.abs(actor.time - hit.time) > 0.14) continue
    const cost = Math.min(
      p.paddle && imagePoint(p.paddle) && validScore(p.paddle.score, 0.52)
        ? distance(m, p.paddle, hit) / (0.17 * h + 2)
        : Infinity,
      ...(p.wrists ?? []).filter(imagePoint).map((w) => distance(m, w, hit) / (0.25 * h + 2) + 0.15),
    )
    if (cost <= 1.25) ranked.push({ actor, cost })
  }
  ranked.sort((a, b) => a.cost - b.cost)
  if (!ranked.length || ranked[0].cost > 1 || (ranked[1] && ranked[1].cost - ranked[0].cost < 0.32)) return
  return ranked[0].actor
}

// Two short, straight approaches on opposite bearings can flank an occluded
// contact. Require a real hand/paddle there, a new track, and no nearby event.
function bridge(m: Match, events: BallEvent[]) {
  const found: Hit[] = []
  const removed = (m.data.suppressedHits ?? [])
    .filter((t) => inRange(m.data, t))
    .map((time) => ({ time }))
    .sort(byTime)
  const pts = m.points
  const W = m.data.width,
    H = m.data.height
  const pointAt = (a: BallPoint, b: BallPoint, t: number) => ({
    x: a.x + ((b.x - a.x) * (t - a.time)) / (b.time - a.time),
    y: a.y + ((b.y - a.y) * (t - a.time)) / (b.time - a.time),
  })
  for (let i = 3; i + 2 < pts.length; i++) {
    const a = pts[i - 3],
      b = pts[i - 1],
      c = pts[i],
      d = pts[i + 2]
    const gap = c.time - b.time
    if (
      gap <= 0.15 ||
      gap > 0.3 ||
      crossesBreak(m, a.time, d.time) ||
      c.segment === b.segment ||
      a.segment !== b.segment ||
      c.segment !== d.segment
    )
      continue
    const t = (b.time + c.time) / 2
    const suppressed = removed[timeAfter(removed, t - 0.15)]
    if (suppressed && suppressed.time <= t + 0.15) continue
    const next = events[timeAfter(events, b.time - 0.12)]
    if ((next && next.time <= c.time + 0.12) || (found.length && t - found[found.length - 1].time < 0.32))
      continue
    if (b.time - a.time > 0.14 || d.time - c.time > 0.14 || b.time - a.time < 0.04 || d.time - c.time < 0.04)
      continue
    if (pts.slice(i - 3, i + 3).some((p) => p.score < 0.6)) continue
    const leg = distance(m, a, b),
      second = distance(m, c, d)
    if (Math.min(leg, second) < Math.max(4, H * 0.012) || Math.max(leg, second) > Math.min(leg, second) * 3.2)
      continue
    const dot = ((b.x - a.x) * (d.x - c.x) * W * W + (b.y - a.y) * (d.y - c.y) * H * H) / (leg * second)
    if (dot > -0.25) continue
    if (
      distance(m, pts[i - 2], pointAt(a, b, pts[i - 2].time)) > leg * 0.22 ||
      distance(m, pts[i + 1], pointAt(c, d, pts[i + 1].time)) > second * 0.22
    )
      continue
    const first = pointAt(a, b, t),
      last = pointAt(c, d, t)
    if (distance(m, first, last) > Math.max(4, H * 0.03)) continue
    const candidate: Hit = {
      kind: 'hit',
      time: t,
      x: (first.x + last.x) / 2,
      y: (first.y + last.y) / 2,
      score: 0.56,
      bridged: true,
    }
    if (!imagePoint(candidate)) continue
    const owner = contact(m, candidate)
    const pos = owner && position(m, owner.player)
    // A downward-to-upward reversal at shoe height is usually a bounce.
    if (!owner || candidate.y >= owner.player.feet.y - owner.player.box.h * 0.12) continue
    if (pos && ((d.y - c.y) * (far(pos) ? 1 : -1) < 0.002 || (a.y - b.y) * (far(pos) ? 1 : -1) < 0.002))
      continue
    found.push(candidate)
  }
  return found
}

// Require actual trajectory samples, not just a plausible gap between two
// events. A single segment id alone is insufficient around cuts and occlusion.
function path(m: Match, a: BallEvent, b: BallEvent) {
  const start = a.time,
    end = b.time
  if (end - start < 0.09 || end - start > 2.6 || crossesBreak(m, start, end)) return false
  let first: BallPoint | undefined,
    last: BallPoint | undefined,
    span = 0,
    n = 0
  const H = m.data.height
  // When the event itself is visible, do not include the first frame of
  // the outgoing leg in a fast incoming shot (or vice versa).
  const exact = (t: number) => Math.abs(m.points[timeAfter(m.points, t - 0.001)]?.time - t) < 0.001
  const left = start - (exact(start) ? 0.001 : 0.035)
  const right = end + (exact(end) ? 0.001 : 0.035)
  for (let i = timeAfter(m.points, left); i < m.points.length && m.points[i].time <= right; i++) {
    const p = m.points[i]
    if ((p.time < start || p.time > end) && crossesBreak(m, start, p.time)) continue
    if (last) {
      const dt = p.time - last.time
      if (dt > 0.3 || dt <= 0) return false
      // A segment boundary may reflect a genuine occlusion, but a teleport
      // in the middle of a shot is not a reliable continuation.
      if (p.segment !== last.segment && distance(m, last, p) > H * Math.min(0.34, 0.025 + 2.5 * dt))
        return false
    }
    first ??= p
    span = Math.max(span, distance(m, first, p))
    last = p
    n++
  }
  if (!first || !last || n < 3 || span < Math.max(2, 0.008 * H)) return false
  const ok = (point: BallPoint, event: BallEvent) => {
    const dt = Math.abs(point.time - event.time)
    return dt <= 0.18 && distance(m, point, event) <= H * (0.05 + 2.5 * dt)
  }
  return ok(first, a) && ok(last, b) && last.time - first.time >= (end - start) * 0.48
}

function collect(m: Match) {
  const events = m.data.events
    .filter(
      (e) =>
        inRange(m.data, e.time) &&
        imagePoint(e) &&
        validScore(e.score, e.kind === 'hit' && e.id === undefined ? 0.5 : 0.55) &&
        (e.kind === 'hit' || e.kind === 'bounce'),
    )
    .sort(byTime)
  const all = reviewReturns(m, [...events, ...bridge(m, events)].sort(byTime))
  const hits: Hit[] = []
  const bounces: Landing[] = []
  for (const e of all) {
    if (e.kind === 'bounce') {
      const p = bounces.at(-1)
      if (p && e.time - p.time < 0.12 && !crossesBreak(m, p.time, e.time)) {
        if (p.score >= e.score) continue
        bounces.pop()
      }
      bounces.push({ ...e, position: ground(e.court ?? m.court?.project(e)) })
    } else {
      const p = hits.at(-1)
      if (p && e.time - p.time < 0.12 && !crossesBreak(m, p.time, e.time)) {
        const conflict = p.id !== undefined && e.id !== undefined && p.id !== e.id
        if (!!p.manual !== !!e.manual) hits[hits.length - 1] = p.manual ? p : e
        else hits[hits.length - 1] = { ...(p.score >= e.score ? p : e), ambiguous: p.ambiguous || conflict }
      } else hits.push(e)
    }
  }
  const plays: Play[] = hits.map((hit, i) => {
    const actor = contact(m, hit)
    const manual = hit.manual && !hit.ambiguous && hit.id !== undefined && m.ids.includes(hit.id)
    const shot: MatchShot = {
      time: hit.time,
      id: actor?.player.id ?? (manual ? hit.id! : null),
      kind: actor ? '擊球' : manual ? '人工指定，位置待查' : '歸屬待查',
      result: '未判定',
      rally: 0,
      inferred: !!(hit.bridged || hit.assigned || (actor && hit.id === undefined)),
      ...(hit.bridged ? { hidden: true } : {}),
      ...(hit.bridged || hit.added ? { recovered: true } : {}),
    }
    const next = hits[i + 1]?.time ?? Infinity
    const post: Landing[] = []
    for (
      let k = timeAfter(bounces, hit.time + 0.1);
      k < bounces.length && bounces[k].time < next - 0.065 && bounces[k].time - hit.time < 2.6;
      k++
    ) {
      const b = bounces[k]
      if (!path(m, post.at(-1) ?? hit, b)) break
      post.push(b)
      if (post.length === 2) break
    }
    if (post.length) shot.bounce = post[0].time
    return {
      shot,
      hit,
      actor,
      position: actor && actor.player.score >= 0.6 ? position(m, actor.player) : undefined,
      bounces: post,
      outcome: 'unknown',
      linked: false,
      strong: !!actor && actor.player.score >= 0.6 && hit.score >= 0.7 && !hit.bridged,
    }
  })
  return plays
}

// A missed bounce must not turn a sparse track into a volley. Look for a
// continuous flight and reject even an unlabelled downward/upward reversal.
function cleanFlight(m: Match, a: BallEvent, b: BallEvent) {
  let first: BallPoint | undefined, last: BallPoint | undefined
  let low = Infinity,
    possibleBounce = -Infinity,
    n = 0
  const margin = Math.max(2 / m.data.height, 0.005)
  for (let i = timeAfter(m.points, a.time); i < m.points.length && m.points[i].time <= b.time; i++) {
    const p = m.points[i]
    if (p.score < 0.55 || (last && (p.time - last.time > 0.075 || last.segment !== p.segment))) return false
    if (possibleBounce - p.y > margin) return false
    low = Math.min(low, p.y)
    if (p.y - low > margin) possibleBounce = Math.max(possibleBounce, p.y)
    first ??= p
    last = p
    n++
  }
  return n >= 5 && first && last && first.time - a.time <= 0.045 && b.time - last.time <= 0.045
}

// When the hand disappears behind a player, require a visible change of
// direction on their body, a connected return, and a measured bounce beyond
// the net. Mere absence of a bounce or proximity to a box is insufficient.
function visibleTurn(m: Match, p: Play, height: number) {
  const first = p.bounces[0]
  const pos = p.position
  if (
    !pos ||
    !p.actor ||
    !p.linked ||
    !first?.position ||
    first.score < 0.65 ||
    far(pos) === far(first.position) ||
    !inside(first.position) ||
    height < 0.4 ||
    p.actor.player.score < 0.75 ||
    p.hit.score < 0.65
  )
    return false
  const { box, id } = p.actor.player,
    t = p.hit.time
  if (p.hit.x < box.x || p.hit.x > box.x + box.w || p.hit.y < box.y) return false
  for (const sign of [-1, 1]) {
    const actor = nearby(m, t + sign * 0.19).get(id)
    if (
      !actor ||
      actor.player.score < 0.75 ||
      crossesBreak(m, t, actor.time) ||
      sign * (actor.time - p.actor.time) < 0.08 ||
      Math.abs(actor.time - t) > 0.32
    )
      return false
    const q = position(m, actor.player)
    if (!q || far(q) !== far(pos) || Math.hypot(q.x - pos.x, q.y - pos.y) > 4) return false
  }
  const i = timeAfter(m.points, t - 0.017)
  const touch = m.points[i]
  if (!touch || Math.abs(touch.time - t) > 0.017 || distance(m, touch, p.hit) > box.h * m.data.height * 0.06)
    return false
  for (const sign of [-1, 1]) {
    let last = touch
    for (let j = 1; j <= 2; j++) {
      const q = m.points[i + j * sign]
      if (
        !q ||
        q.segment !== touch.segment ||
        q.score < 0.6 ||
        Math.abs(q.time - last.time) > 0.075 ||
        (q.y - last.y) * (far(pos) ? 1 : -1) <= 0
      )
        return false
      last = q
    }
    if (Math.abs(last.y - touch.y) < box.h * 0.1) return false
  }
  return true
}

// Phase (serve, third shot, etc.) and stroke are independent descriptions.
// Neither these candidates nor their absence enter any grading calculation.
function classifyStroke(m: Match, prev: Play, p: Play, opening: boolean): MatchShot['stroke'] {
  if (
    m.data.retimed ||
    !m.court ||
    !prev.position ||
    !p.position ||
    prev.hit.score < 0.6 ||
    !p.actor ||
    !prev.linked ||
    p.shot.inferred ||
    prev.shot.inferred ||
    Math.abs(p.actor.time - p.hit.time) > 0.12
  )
    return
  const start = prev.hit.time,
    end = p.hit.time
  const player = p.actor.player
  const height = (player.feet.y - p.hit.y) / player.box.h
  const raw = timeAfter(m.rawBounces, end) - timeAfter(m.rawBounces, start)
  const incoming = prev.bounces[0]
  if (!incoming) {
    if (
      opening ||
      raw ||
      !front(p.position) ||
      end - start > 0.7 ||
      !(height >= 0.28 && height <= 1.35) ||
      !cleanFlight(m, prev.hit, p.hit)
    )
      return
    const h = player.box.h * m.data.height
    const paddle = player.paddle
    const atPaddle =
      paddle && imagePoint(paddle) && validScore(paddle.score, 0.6) && distance(m, paddle, p.hit) <= 0.18 * h
    const atWrist = player.wrists?.some((w) => imagePoint(w) && distance(m, w, p.hit) <= 0.22 * h)
    const contact = p.strong && prev.strong && (atPaddle || atWrist)
    if (h < 16 || (!contact && !visibleTurn(m, p, height))) return
    return {
      label: '截擊候選',
      start,
      detail: contact
        ? '來球連續可見，未見彈跳，在前場接近' + (atPaddle ? '球拍' : '手腕') + '處回擊。請核對是否漏判彈跳。'
        : '來球連續可見，未見彈跳，在前場球員身前折返後落在對場。請核對觸拍和彈跳。',
    }
  }
  const landed = incoming.position
  if (
    !prev.strong ||
    !p.strong ||
    raw !== 1 ||
    !landed ||
    !inside(landed) ||
    incoming.score < 0.72 ||
    far(landed) !== far(p.position) ||
    Math.hypot(landed.x - p.position.x, landed.y - p.position.y) > 10 ||
    end - incoming.time < 0.1 ||
    end - incoming.time > 1 ||
    !path(m, incoming, p.hit)
  )
    return
  const outgoing = p.bounces[0]
  const reply = outgoing?.position
  if (
    !opening &&
    front(prev.position) &&
    front(p.position) &&
    depth(landed) >= 15.5 &&
    reply &&
    inside(reply) &&
    depth(reply) >= 15.5 &&
    far(reply) !== far(p.position) &&
    outgoing.score >= 0.72 &&
    p.outcome !== 'unknown' &&
    height >= 0.08 &&
    height <= 0.58 &&
    incoming.time - start >= 0.32 &&
    outgoing.time - end >= 0.32
  )
    return {
      label: '丁克候選',
      start,
      detail: '雙方都在前場。來球與低位回擊後的首次落點都在對側非截擊區。請核對過網高度和力道。',
    }
  return {
    label: '落地回擊候選',
    start,
    detail: '來球在本方場內彈跳一次，' + (end - incoming.time).toFixed(2) + ' 秒後回擊。請核對落點與拍面。',
  }
}

// A series is a visible fragment of an exchange. Do not assume that the
// camera saw a serve, or that an abrupt ending identifies a winning team.
function interpret(m: Match, plays: Play[]) {
  const series: Series[] = []
  const rallies: MatchRally[] = []
  let current: Series = []
  for (const [i, p] of plays.entries()) {
    const q = plays[i + 1],
      dt = q ? q.hit.time - p.hit.time : Infinity
    const first = p.bounces[0],
      landing = first?.position
    const second = p.bounces[1],
      after = second?.position
    const opposite = landing && p.position && far(landing) !== far(p.position)
    const close = q && !p.hit.bridged && !q.hit.bridged && dt <= 2.5 && dt >= 0.14 && path(m, p.hit, q.hit)
    const exchanged =
      close &&
      p.actor &&
      q.actor &&
      teamOf(p.actor.player.id) !== teamOf(q.actor.player.id) &&
      (!p.position || !q.position || far(p.position) !== far(q.position))
    const validBounce = opposite && first.score >= 0.65
    if (exchanged && !second && (!landing || ((!p.position || opposite) && !outside(landing)))) {
      p.linked = true
      p.outcome = 'exchange'
      p.shot.result = '對手回擊'
    } else if (p.actor && validBounce && landing && dt > 2.5) {
      if (outside(landing) && first.score >= 0.72 && p.strong) {
        p.outcome = 'out'
        p.shot.result = '疑似出界'
      } else if (inside(landing)) {
        if (
          after &&
          far(landing) === far(after) &&
          first.score >= 0.72 &&
          second.score >= 0.72 &&
          p.strong &&
          second.time - first.time >= 0.2 &&
          second.time - first.time <= 1.25
        ) {
          p.outcome = 'double'
          p.shot.result = '對側兩次彈跳'
        } else {
          p.outcome = 'inside'
          p.shot.result = '對場落地'
        }
      }
    }
    if (
      p.bounces.length &&
      p.shot.result === '未判定' &&
      landing &&
      (!p.position || !opposite || (!inside(landing) && !outside(landing)))
    )
      p.shot.result = '落點待查'
    current.push(p)
    if (p.linked) continue
    const seq = current
    current = []
    if (seq.length < 2) continue
    series.push(seq)
    const initial = seq[0],
      from = initial.position,
      start = initial.hit.time,
      to = initial.bounces[0]?.position
    const serves =
      from &&
      to &&
      (i + 1 === seq.length || start - plays[i - seq.length].hit.time >= 2.5) &&
      depth(from) <= 1 &&
      Math.abs(from.x - 10) >= 0.5 &&
      far(from) !== far(to) &&
      inside(to) &&
      depth(to) < 14.5 &&
      (from.x - 10) * (to.x - 10) < 0
    const quick =
      !m.data.retimed && seq.some((item, k) => k >= 2 && item.hit.time - seq[k - 2].hit.time < 1.05)
    for (const [k, item] of seq.entries()) {
      item.shot.rally = series.length
      const bounce = item.bounces[0]?.position
      const afterBounce = k > 0 && !!seq[k - 1].bounces.length
      const fast = !m.data.retimed && k > 0 && item.hit.time - seq[k - 1].hit.time < 0.55
      if (k > 0) {
        const stroke = classifyStroke(m, seq[k - 1], item, !!serves && k <= 2)
        if (stroke) item.shot.stroke = stroke
      }
      if (serves && k === 0) item.shot.kind = '發球候選'
      else if (serves && k === 1) item.shot.kind = '接發候選'
      else if (serves && k === 2 && afterBounce)
        item.shot.kind = bounce && inside(bounce) && depth(bounce) > 15 ? '第三拍放短候選' : '第三拍候選'
      else if (item.position && front(item.position)) {
        if (bounce && inside(bounce) && depth(bounce) > 15 && far(bounce) !== far(item.position))
          item.shot.kind = '網前短落點'
        else item.shot.kind = afterBounce ? '前場落地回擊' : fast ? '前場快接' : '前場擊球'
      } else if (k > 0) item.shot.kind = afterBounce ? '落地回擊' : fast ? '快速回擊' : '回擊'
    }
    const lastTeam = teamOf(p.actor!.player.id)
    const winner = p.outcome === 'out' ? other(lastTeam) : p.outcome === 'double' ? lastTeam : null
    const reason = winner ? p.shot.result + '，請核對原片' : '未見明確終結，勝負待查'
    rallies.push({
      start,
      end: p.bounces.at(-1)?.time ?? p.hit.time,
      hits: seq.length,
      winner,
      reason,
      label:
        (serves ? '發球起始候選 · ' : '') +
        (quick ? '快速對抽' : seq.length >= 9 ? '長回合' : seq.length >= 5 ? '多拍交換' : '短交換'),
    })
  }
  return { series, rallies }
}

// A return can be reviewable even if occlusion prevents the two hits from
// forming a scored rally. Never infer the serving team from alternating IDs.
function markReceives(m: Match, plays: Play[]) {
  for (let i = 1; i < plays.length; i++) {
    const a = plays[i - 1],
      b = plays[i],
      land = a.bounces[0]
    if (!land || a.bounces.length !== 1) continue
    if (b.shot.kind === '接發候選') {
      b.shot.receive = { serve: a.hit.time, landing: land.time }
      continue
    }
    if (
      !m.court ||
      m.data.format !== 'singles' ||
      a.hit.bridged ||
      (a.shot.rally && a.shot.rally === plays[i - 2]?.shot.rally) ||
      b.shot.kind === '發球候選'
    )
      continue
    if (i >= 2 && a.hit.time - plays[i - 2].hit.time < 2.5) continue
    const from = a.position ?? (a.actor && position(m, a.actor.player))
    const to = land.position
    if (
      !a.actor ||
      !from ||
      !to ||
      depth(from) > 1 ||
      depth(to) >= 14.5 ||
      !inside(to) ||
      far(from) === far(to)
    )
      continue
    if (
      land.score < 0.64 ||
      a.hit.score < 0.55 ||
      land.time - a.hit.time < 0.26 ||
      land.time - a.hit.time > 1.65 ||
      b.hit.time - land.time < 0.12 ||
      b.hit.time - land.time > 0.74 ||
      crossesBreak(m, a.hit.time, b.hit.time)
    )
      continue
    if (
      b.actor &&
      (teamOf(b.actor.player.id) === teamOf(a.actor.player.id) || (b.position && far(b.position) !== far(to)))
    )
      continue
    if (!b.actor && !b.hit.bridged) {
      // At an edge the receiving player may be cropped out completely.
      // Only label the phase if the observed return travels back to a
      // second supported landing across the net. Never invent a player.
      const flight = b.bounces[0]
      if (
        !flight?.position ||
        !inside(flight.position) ||
        flight.score < 0.65 ||
        far(flight.position) === far(to) ||
        flight.time - b.hit.time < 0.25 ||
        flight.time - b.hit.time > 1.6 ||
        !path(m, b.hit, flight)
      )
        continue
    }
    if (Math.abs(from.x - 10) < 0.5) {
      // The projected centre of a small, distant player can straddle
      // the centre line. Require a deep serve followed by a second
      // observed, diagonal landing before suggesting a review.
      const reply = b.bounces[0]
      if (
        depth(from) > -1 ||
        !b.actor ||
        b.hit.bridged ||
        b.hit.score < 0.7 ||
        depth(to) > 8 ||
        Math.abs(to.x - 10) < 3 ||
        !reply?.position ||
        !inside(reply.position) ||
        reply.score < 0.7 ||
        far(reply.position) === far(to) ||
        (reply.position.x - 10) * (to.x - 10) >= 0 ||
        depth(reply.position) > 14.5
      )
        continue
    } else if ((from.x - 10) * (to.x - 10) >= 0) continue
    if (!b.hit.bridged && !path(m, land, b.hit)) continue
    a.shot.kind = '發球候選'
    b.shot.kind = '接發候選'
    b.shot.receive = { serve: a.hit.time, landing: land.time }
  }
}

type OutcomeCount = { yes: number; n: number; time?: number }
const count = (): OutcomeCount => ({ yes: 0, n: 0 })
function observe(c: OutcomeCount, yes: boolean, t: number) {
  if (!c.n || (!c.yes && yes)) c.time = t
  if (yes) c.yes++
  c.n++
}
const metric = (label: string, c: OutcomeCount, detail: string): MatchMetric => ({
  label,
  value: pct(c.yes, c.n),
  detail,
  time: c.time,
})
const proof = (examples: MatchEvidence[], time: number, label: string, detail: string) => {
  if (examples.length < 6 && !examples.some((e) => e.label === label)) examples.push({ time, label, detail })
}
const together = (p: Point, q: Point) =>
  Math.abs(depth(p) - depth(q)) <= 5 && Math.abs(p.x - q.x) >= 4 && Math.abs(p.x - q.x) <= 14
const central = (p: Point) => Math.abs(p.x - 10) <= 4

function locations(m: Match, ids: number[], players: Athlete[]) {
  const spots: Point[] = []
  for (const id of ids) {
    const p = players.find((q) => q.id === id)
    if (!p || !validScore(p.score, 0.6) || !imagePoint(p.feet) || players.some((q) => q !== p && q.id === id))
      return
    const s = position(m, p)
    if (!s || (spots.length && far(spots[0]) !== far(s))) return
    spots.push(s)
  }
  return spots
}

type Positions = { time: number; spots: Point[] }
function continuous(last: Positions, now: Positions) {
  const dt = now.time - last.time
  return (
    dt > 0 &&
    dt <= 0.25 &&
    now.spots.every((s, i) => {
      const p = last.spots[i]
      return far(p) === far(s) && Math.hypot(p.x - s.x, p.y - s.y) <= 1.5 + 22 * dt
    })
  )
}

// This separate time-weighted view still describes positioning when the ball is
// lost. It includes idle periods, so it never enters a rating or point outcome.
function visiblePositions(m: Match, ids: number[], evidence: MatchEvidence[]): MatchMetric[] {
  const pair = ids.length === 2
  const metrics: MatchMetric[] = []
  let seconds = 0,
    net = 0,
    back = 0,
    split = 0,
    centre = 0,
    pushes = 0
  let first: number | undefined,
    atNet: number | undefined,
    atBack: number | undefined,
    atSplit: number | undefined,
    atCentre: number | undefined,
    push: number | undefined
  let previous: Positions | undefined
  let rearTime = 0,
    frontTime = 0,
    departed: number | undefined
  for (const { time, players } of m.lineups) {
    const spots = locations(m, ids, players)
    const last = previous
    previous = spots ? { time, spots } : undefined
    if (!spots || !previous || !last || crossesBreak(m, last.time, time) || !continuous(last, previous)) {
      rearTime = frontTime = 0
      departed = undefined
      continue
    }
    const dt = time - last.time
    const [a, b] = spots.map((s, i) => ({ x: (s.x + last.spots[i].x) / 2, y: (s.y + last.spots[i].y) / 2 }))
    const t = last.time
    first ??= t
    seconds += dt
    const rear = depth(a) < 8 && (!pair || depth(b) < 8)
    const up = front(a) && (!pair || front(b))
    if (up) {
      net += dt
      atNet ??= t
    }
    if (rear) {
      back += dt
      atBack ??= t
    }
    if (pair && Math.abs(a.y - b.y) > 7) {
      split += dt
      atSplit ??= t
    }
    if (pair ? together(a, b) : central(a)) {
      centre += dt
      atCentre ??= t
    }
    if (m.data.retimed) continue
    rearTime = rear ? rearTime + dt : 0
    frontTime = up ? frontTime + dt : 0
    if (rearTime >= 0.25) departed = t
    if (departed !== undefined && time - departed > 4) departed = undefined
    if (departed !== undefined && frontTime >= 0.25) {
      push ??= departed
      pushes++
      departed = undefined
    }
  }
  if (seconds < 1) return metrics
  const duration = (label: string, value: number, time: number | undefined, detail: string) => {
    metrics.push({
      label,
      value:
        Math.round((value * 100) / seconds) + '%（' + value.toFixed(1) + '／' + seconds.toFixed(1) + ' 秒）',
      detail:
        detail + (m.data.retimed ? '按影片播放時間計，含等待與重播。' : '按連續可定位時間計，含場上等待。'),
      time: time ?? first,
    })
  }
  duration(pair ? '兩人同在前場時間' : '前場時間', net, atNet, '距網約 3.2 m 內。')
  duration(pair ? '兩人同在後場時間' : '後場時間', back, atBack, '底線往前不足 2.44 m，含底線後方。')
  if (pair) {
    duration('隊形平行時間', centre, atCentre, '前後差距約 1.52 m 內，橫向間距約 1.22 至 4.27 m。')
    duration('前後分離時間', split, atSplit, '兩人深度差逾 2.13 m。')
  } else if (m.data.format === 'singles') duration('中路時間', centre, atCentre, '橫向離中路約 1.22 m 內。')
  if (!m.data.retimed)
    metrics.push({
      label: pair ? '共同從後場到前場' : '從後場到前場',
      value: pushes + ' 次',
      time: push,
      detail: '可定位期間在前後場各停留至少 0.25 秒，4 秒內由後往前。含等待與走位，未推定原因。',
    })
  if (push !== undefined)
    proof(
      evidence,
      push,
      pair ? '兩人共同上前' : '從後場上前',
      '觀察由後場到前場的腳步。請核對是否在回合中。',
    )
  if (pair && atSplit !== undefined && split >= 0.5)
    proof(evidence, atSplit, '前後位置不同', '兩人前後距離較大。回看是否正準備接發、移動或等待。')
  if (!evidence.length && first !== undefined)
    proof(evidence, first, '站位取樣', '腳部連續可辨。請核對場地校正和球員編號。')
  return metrics
}

function station(m: Match, id: number, time: number) {
  const player = nearby(m, time).get(id)?.player
  return player && player.score >= 0.6 ? position(m, player) : undefined
}
function formation(m: Match, team: Team, t: number) {
  const spots = m.ids.filter((id) => teamOf(id) === team).map((id) => station(m, id, t))
  const a = spots[0],
    b = spots[1]
  if (!a || (m.data.format === 'doubles' && (!b || far(a) !== far(b)))) return
  return { a, b, nearNet: front(a) && (!b || front(b)), back: depth(a) < 8 && (!b || depth(b) < 8) }
}

// Three alternating contacts give two connected flights. Keep every stance
// observation in between, so a tracking dropout or side swap cannot supply the
// missing movement. Check each team independently, including both partners.
function teamMotion(m: Match, ids: number[], start: number, end: number, side: boolean) {
  let first: Positions | undefined,
    last: Positions | undefined,
    n = 0
  for (let i = timeAfter(m.lineups, start); i < m.lineups.length && m.lineups[i].time <= end; i++) {
    const { time, players } = m.lineups[i]
    const spots = locations(m, ids, players)
    if (!spots || side !== far(spots[0]) || (last && !continuous(last, { time, spots }))) return
    if (spots.length === 2 && Math.hypot(spots[0].x - spots[1].x, spots[0].y - spots[1].y) < 1) return
    last = { time, spots }
    first ??= last
    n++
  }
  if (!first || !last || n < 3 || first.time - start > 0.18 || end - last.time > 0.18) return
  const from = first.spots.map(depth),
    to = last.spots.map(depth)
  const direction = from.every((d, i) => d < 8 && to[i] >= 11.5 && to[i] - d >= 4)
    ? ('advance' as const)
    : from.every((d, i) => d >= 11.5 && to[i] < 8 && d - to[i] >= 4)
      ? ('retreat' as const)
      : undefined
  const shifts = from.map((d, i) => label(ids[i]) + ' ' + (Math.abs(to[i] - d) * 0.3048).toFixed(1) + ' m')
  return { direction, shifts }
}
type MotionLog = { count: number; first?: number; transitions: MatchTransition[] }
function changes(m: Match, series: Series[]) {
  const logs: Record<Team, MotionLog> = { A: { count: 0, transitions: [] }, B: { count: 0, transitions: [] } }
  if (!m.court) return logs
  const a = m.ids.filter((id) => teamOf(id) === 'A'),
    b = m.ids.filter((id) => teamOf(id) === 'B')
  for (const seq of series) {
    for (let i = 2; i < seq.length; i++) {
      const trio = seq.slice(i - 2, i + 1)
      const [p, q, r] = trio
      if (
        !p.position ||
        !q.position ||
        !r.position ||
        far(p.position) !== far(r.position) ||
        trio.some((s) => s.hit.bridged || s.shot.inferred || s.hit.score < 0.6) ||
        trio.filter((s) => s.strong).length < 2
      )
        continue
      const start = p.hit.time,
        end = r.hit.time
      const sideA = teamOf(p.shot.id!) === 'A' ? far(p.position) : far(q.position)
      const motions = {
        A: teamMotion(m, a, start, end, sideA),
        B: teamMotion(m, b, start, end, !sideA),
      }
      for (const team of ['A', 'B'] as const) {
        const motion = motions[team],
          log = logs[team]
        if (!motion) continue
        log.count++
        log.first ??= start
        const { direction, shifts } = motion
        if (!direction) continue
        const prior = log.transitions.at(-1)
        if (prior && prior.end > start && prior.direction === direction) continue
        const forward = direction === 'advance'
        const opposition = motions[other(team)]?.direction
        const swap = opposition && opposition !== direction
        const title =
          (m.data.format === 'doubles' ? '兩人' : '') + (forward ? '後場推進至前場' : '前場退至後場')
        const contacts = trio.map((s) => label(s.shot.id!)).join(' → ')
        log.transitions.push({
          start,
          end,
          rally: p.shot.rally,
          direction,
          label: title + (swap ? ' · 雙方前後場互換' : ''),
          detail:
            contacts +
            '。' +
            (forward ? '向網前移' : '向底線後移') +
            '的淨距離約為 ' +
            shifts.join('、') +
            '。',
        })
      }
    }
  }
  return logs
}

function teamReport(
  m: Match,
  team: Team,
  series: Series[],
  rallies: MatchRally[],
  motion: MotionLog,
): MatchTeam {
  const doubles = m.data.format === 'doubles'
  const wins = rallies.filter((r) => r.winner === team).length
  const finished = rallies.filter((r) => r.winner !== null).length
  const shape = count(),
    net = count(),
    back = count(),
    split = count(),
    gap = count(),
    moveUp = count(),
    reset = count()
  const evidence: MatchEvidence[] = []
  let comparisons = 0,
    breaches = 0,
    defences = 0
  for (const seq of series) {
    let previous: ReturnType<typeof formation>
    let ahead = false
    for (const p of seq) {
      if (teamOf(p.actor!.player.id) === team) continue
      const t = p.hit.time
      const formationNow = formation(m, team, t)
      if (!formationNow || (p.position && far(p.position) === far(formationNow.a))) {
        previous = undefined
        ahead = false
        continue
      }
      const { a, b, nearNet } = formationNow
      observe(net, nearNet, t)
      observe(back, formationNow.back, t)
      observe(shape, b ? together(a, b) : central(a), t)
      if (b) {
        const staggered = Math.abs(a.y - b.y) > 7
        const hole = Math.abs(a.x - b.x) > 14
        observe(split, staggered, t)
        observe(gap, hole, t)
        if (staggered)
          proof(
            evidence,
            t,
            '前後分離',
            '對手擊球時，兩人深度相差 ' +
              (Math.abs(a.y - b.y) * 0.3048).toFixed(1) +
              ' m。回看是否正接發或正在補位。',
          )
        if (hole) proof(evidence, t, '中路空間', '兩人橫向間距超過 4.27 m。回看下一拍能否兼顧中路。')
      } else if (!central(a)) {
        proof(evidence, t, '邊路防守', '對手觸球時站位偏邊。回看斜線與直線各需要幾步。')
      }
      if (nearNet)
        proof(
          evidence,
          t,
          doubles ? '兩人同到前場' : '前場守位',
          '對手觸球時已靠近非截擊區線，請核對下一拍如何處理。',
        )
      const opposing = formation(m, other(team), t)
      if (opposing && far(a) !== far(opposing.a)) {
        comparisons++
        const defending = opposing.nearNet && formationNow.back
        const attacking = nearNet && opposing.back
        if (defending) defences++
        if (attacking) breaches++
        if (ahead && nearNet) {
          observe(reset, true, t)
          proof(evidence, t, '由後場推進', '同段較早時對手在前、我方在後，現在我方已到前場。回看中間的銜接。')
        }
        if (ahead && !nearNet) observe(reset, false, t)
        ahead = defending
      } else ahead = false
      if (previous && far(a) === far(previous.a) && !previous.nearNet) {
        observe(moveUp, nearNet, t)
        if (nearNet)
          proof(evidence, t, '推進到前場', '比較對手前後兩次擊球。回看是放短、深球或截擊爭取到時間。')
      }
      previous = formationNow
    }
  }
  const metrics: MatchMetric[] = [
    {
      label: '可判勝負片段',
      value: pct(wins, finished),
      detail: '本方疑似勝出／可判片段。未列入 ' + (rallies.length - finished) + ' 段，不能換算比分。',
    },
    metric(
      doubles ? '兩人同在前場' : '前場站位',
      net,
      '對手擊球時距球網約 3.2 m 以內。只計能核對站位的時刻。',
    ),
    metric(doubles ? '兩人同在後場' : '後場站位', back, '距離底線往前不足 2.44 m，含底線後方。'),
    metric(
      doubles ? '平行且間距適中' : '中路守位',
      shape,
      doubles
        ? '前後差距約 1.52 m 內，橫向間距約 1.22 至 4.27 m。'
        : '對手觸球時，橫向距中心約 1.22 m 以內。',
    ),
    metric('推進到前場', moveUp, '對手前次擊球尚未到前場，本次已到。只取同一段內相鄰兩次。'),
    {
      label: '前後場對峙',
      value: comparisons ? breaches + ' 次在前 · ' + defences + ' 次在後' : '缺測',
      detail: '對手擊球時，兩隊分處前、後場。共可比較 ' + comparisons + ' 拍，未判定主動權。',
    },
    metric('從後場化解', reset, '對手在前、本方在後，至對手下次觸球時本方到前場。'),
  ]
  if (doubles)
    metrics.push(
      metric('前後分離', split, '前後深度相差逾 2.13 m，可能是接發時的分工。'),
      metric('中路空間較大', gap, '雙方擊球交換中，對手擊球時本方橫向間距逾 4.27 m。'),
    )
  const transitions = motion.transitions
  const advances = transitions.filter((x) => x.direction === 'advance').length
  metrics.push({
    label: '交換中的攻防走位',
    value: motion.count
      ? '推進 ' + advances + ' 次 · 後退 ' + (transitions.length - advances) + ' 次'
      : '缺測',
    detail:
      '可連續核對 ' +
      motion.count +
      ' 組三拍。只計全隊跨越前後場、每人淨移至少 1.22 m 的變化，同向重疊只計一次。無法判定主動權或受迫原因。',
    time: transitions[0]?.start ?? motion.first,
  })
  const visible = doubles
    ? visiblePositions(
        m,
        m.ids.filter((id) => teamOf(id) === team),
        evidence,
      )
    : []
  if (!shape.n) metrics.unshift(...visible)
  else metrics.push(...visible)
  const advice =
    shape.n < 3
      ? visible.length
        ? '對手觸球時的證據有限。先回看兩人的前後站位及中路距離，排除接發和等待時段。'
        : '前後場證據有限。請固定鏡頭、拍到四角，讓場上所有球員雙腳都入鏡。'
      : doubles
        ? gap.yes > split.yes
          ? '回看兩人被拉開的幾拍，討論中路球由誰處理，再比較下一拍的補位。'
          : '先排除接發時的前後分工，再看對手觸球前兩人是否一起停穩。視來球選擇推進或守住位置。'
        : '對手觸球時暫停，分別畫出直線與斜線。比較回深和放短後的位置是否方便下一次啟動。'
  return { team, wins, metrics, advice, evidence, transitions }
}

const half = (x: number) => Math.min(5, Math.max(2, Math.round(x * 2) / 2))
const rate = (c: OutcomeCount) => ratio(c.yes, c.n)

// A short leg around a contact can show the direction of travel even if we
// cannot track all the way to the opponent. It never implies an in-bounds shot.
function directedLeg(m: Match, p: Play, dir: -1 | 1, limit: number) {
  if (!p.position) return false
  const start = p.hit.time
  let i = timeAfter(m.points, start)
  if (dir === -1) i--
  let last: BallPoint | undefined
  let n = 0
  const toward = far(p.position) ? 1 : -1
  for (; i >= 0 && i < m.points.length; i += dir) {
    const q = m.points[i]
    const dt = Math.abs(q.time - start)
    if (crossesBreak(m, start, q.time)) break
    if (dt > 0.34 || dt >= limit - 0.025 || (last && last.segment !== q.segment)) break
    if (
      Math.abs(q.time - (last?.time ?? start)) > 0.11 ||
      distance(m, last ?? p.hit, q) > 0.25 * m.data.height
    )
      break
    last = q
    if (q.score >= 0.5) n++
    if (n >= 3 && dt >= 0.09 && (q.y - p.hit.y) * toward >= 0.02) return true
  }
  return false
}

// Separate evidence for partial sequences. This route can only yield a broad
// band. It neither imputes unseen outcomes nor enters the complete rubric.
function partialPlay(m: Match, id: number, plays: Play[], metrics: MatchMetric[], evidence: MatchEvidence[]) {
  const near = count(),
    arrival = count(),
    shape = count(),
    moving = count(),
    retained = count()
  const speeds: { time: number; kmh: number }[] = []
  const byStart = new Map(m.data.speeds.map((s) => [s.start, s]))
  let strong = 0,
    twoWay = 0,
    windows = 0,
    last = -Infinity,
    named = 0,
    positions = 0
  for (const [i, p] of plays.entries()) {
    if (p.shot.id !== id || !p.position || p.hit.bridged || p.hit.score < 0.55) continue
    const time = p.hit.time
    const prev = plays[i - 1],
      next = plays[i + 1]
    const dtBefore = time - (prev?.hit.time ?? -Infinity),
      dtAfter = (next?.hit.time ?? Infinity) - time
    const speed = byStart.get(time)
    if (
      m.court &&
      speed?.kmh &&
      speed.kmh >= 5 &&
      speed.kmh <= 145 &&
      speed.method &&
      !crossesBreak(m, time, speed.end) &&
      validScore(speed.score, 0.55) &&
      speed.end > time &&
      speed.end <= Math.min(next?.hit.time ?? Infinity, p.bounces[0]?.time ?? Infinity, m.data.end) + 0.001
    ) {
      speeds.push({ time, kmh: speed.kmh })
    }
    const incoming = prev?.linked || directedLeg(m, p, -1, dtBefore)
    const out = p.linked || directedLeg(m, p, 1, dtAfter)
    if (!incoming && !out) continue
    if (time - last >= 3) {
      last = time
      windows++
    }
    if (p.strong) strong++
    if (p.hit.id === id) named++
    observe(arrival, !!incoming && out, time)
    if (incoming && out) twoWay++
    if (!out) continue
    observe(near, front(p.position), time)
    if (p.linked) observe(retained, !!next.linked, time)
    const before = !crossesBreak(m, time, time - 0.5) && station(m, id, time - 0.5)
    const moved = before && far(before) === far(p.position) && Math.abs(before.x - p.position.x) >= 4
    if (incoming) observe(moving, !!moved || !!(prev?.linked && dtBefore <= 0.55), time)
    const at = time + Math.min(0.5, dtAfter)
    if (crossesBreak(m, time, at)) continue
    const there = station(m, id, at)
    if (
      !there ||
      far(there) !== far(p.position) ||
      dtAfter < 0.14 ||
      Math.hypot(there.x - p.position.x, there.y - p.position.y) > 15
    )
      continue
    positions++
    if (m.data.format === 'doubles') {
      const partner = station(m, id % 2 ? id + 1 : id - 1, at)
      if (partner && far(partner) === far(there)) observe(shape, together(there, partner), at)
    } else observe(shape, central(there) || Math.abs(there.x - 10) <= Math.abs(p.position.x - 10) - 2, at)
  }
  if (speeds.length) {
    speeds.sort((a, b) => a.kmh - b.kmh)
    const mid = Math.floor(speeds.length / 2)
    const v = (speeds[mid].kmh + speeds[Math.floor((speeds.length - 1) / 2)].kmh) / 2
    metrics.push({
      label: '離拍後段均速',
      value: v.toFixed(1) + ' km/h',
      detail: '採 ' + speeds.length + ' 段場地校正估速的中位數，未計畫面像素速度。回看其中一段。',
      time: speeds[mid].time,
    })
  }
  if (arrival.n) {
    metrics.push(
      metric(
        '來球及離拍方向皆可辨',
        arrival,
        '擊球前後可見球路朝向對場，或與另一人相互回擊。只描述軌跡可見度。',
      ),
    )
    metrics.push(
      metric(
        '離拍後位置',
        shape,
        m.data.format === 'doubles'
          ? '可見離拍方向後，半秒內兩人平行且間距適中。'
          : '可見離拍方向後，半秒內位居中間或向中路收回至少 0.61 m。',
      ),
    )
    if (moving.n)
      metrics.push(
        metric('快速或橫移擊球', moving, '雙向球路可辨，且來回不超過 0.55 秒，或擊球前半秒橫移至少 1.22 m。'),
      )
    if (arrival.time !== undefined && twoWay)
      proof(evidence, arrival.time, '來球與離拍方向', '核對觸球前後的球路折返。這段軌跡無法單獨判定落點。')
  }
  const behaviors = [
    { name: '前場及中後場各有至少兩次離拍', ok: near.yes >= 2 && near.n - near.yes >= 2 },
    { name: '兩次以上快接或橫移擊球', ok: moving.yes >= 2 },
    { name: '離拍後回位或隊形達六成', ok: shape.n >= 4 && rate(shape) >= 0.6 },
    { name: '至少兩次接續三拍交換', ok: retained.yes >= 2 },
  ]
    .filter((x) => x.ok)
    .map((x) => x.name)
  return { strong, windows, named, twoWay, exits: near.n, positions, shapeKnown: shape.n >= 4, behaviors }
}

function playerReport(m: Match, id: number, plays: Play[], series: Series[]): MatchPlayer {
  const own = plays.filter((p) => p.shot.id === id)
  const seen = own.filter((p) => p.shot.rally)
  const rallies = new Set(seen.map((p) => p.shot.rally)).size
  const isolated = own.length - seen.length
  const doubles = m.data.format === 'doubles'
  const made = count(),
    aim = count(),
    recovery = count(),
    challenge = count()
  const near = count(),
    deep = count(),
    short = count(),
    diagonal = count(),
    third = count(),
    fast = count()
  const evidence: MatchEvidence[] = []
  let pressureUnknown = 0,
    returned = 0,
    repeated = 0
  for (const seq of series) {
    let retained = 0
    for (const [i, p] of seq.entries()) {
      if (p.shot.id !== id) continue
      const t = p.hit.time,
        here = p.position,
        landing = p.bounces[0]?.position
      const valid = p.outcome !== 'unknown'
      const ok = valid && p.outcome !== 'out'
      if (valid) observe(made, ok, t)
      if (p.linked) retained++
      if (p.outcome === 'out') proof(evidence, t, '疑似出界', '先回看觸拍，再核對第一個彈跳點、底線與邊線。')
      if (p.outcome === 'double')
        proof(evidence, t, '對場兩次彈跳', '請檢查第一次是否在場內，兩次彈跳間是否漏掉擊球。')
      if (here) observe(near, front(here), t)
      if (
        landing &&
        here &&
        far(here) !== far(landing) &&
        p.bounces[0].score >= 0.65 &&
        (inside(landing) || outside(landing)) &&
        valid
      ) {
        const inBounds = inside(landing)
        const isDeep = depth(landing) <= 7.5,
          isShort = depth(landing) > 15
        const wide = Math.abs(landing.x - 10) >= 7
        observe(aim, inBounds && (isDeep || isShort || wide), t)
        if (inBounds) {
          observe(deep, isDeep, t)
          observe(short, isShort, t)
          if (Math.abs(here.x - 10) > 1 && Math.abs(landing.x - 10) > 1)
            observe(diagonal, (here.x - 10) * (landing.x - 10) < 0, t)
          if (p.shot.kind.startsWith('第三拍')) observe(third, isShort, t)
          if (isDeep) proof(evidence, t, '深區落點', '球落在對手底線前約 2.29 m 內。回看對手能否站穩回球。')
          if (isShort)
            proof(evidence, t, '網前短落點', '第一個彈跳在對側非截擊區。回看球的高度和對手下一拍。')
        }
      }
      if (i > 0) returned++
      if (i > 0 && !m.data.retimed) {
        const prev = seq[i - 1],
          b = prev.bounces[0]?.position
        const quick = t - prev.hit.time <= 0.55
        observe(fast, quick, t)
        const before = station(m, id, prev.hit.time)
        const wide = !!(b && here && inside(b) && far(b) === far(here) && Math.abs(b.x - 10) >= 6)
        const moved = !!(before && here && far(before) === far(here) && Math.abs(before.x - here.x) >= 4)
        if (quick || wide || moved) {
          if (valid) observe(challenge, ok, t)
          else pressureUnknown++
          proof(
            evidence,
            t,
            quick ? '快速來回' : wide ? '邊路來球' : '移動中接球',
            quick
              ? '前一拍至本拍 ' + (t - prev.hit.time).toFixed(2) + ' 秒。回看拉拍與回位。'
              : '核對前一拍的方向，再看接球後是否來得及恢復站位。',
          )
        }
      }
      if (here && p.linked && p.shot.kind !== '發球候選') {
        const next = seq[i + 1]
        const there = station(m, id, next.hit.time)
        if (!there || far(there) !== far(here) || (next.position && far(there) === far(next.position)))
          continue
        if (doubles) {
          const partner = station(m, id % 2 ? id + 1 : id - 1, next.hit.time)
          if (!partner || far(there) !== far(partner)) continue
          observe(recovery, together(there, partner), next.hit.time)
        } else
          observe(
            recovery,
            central(there) || Math.abs(there.x - 10) <= Math.abs(here.x - 10) - 2,
            next.hit.time,
          )
        if (!front(here) && front(there))
          proof(evidence, t, '擊球後推進', '對手觸球時已到前場。請核對跨步時機與落地平衡。')
      }
    }
    if (retained >= 2) repeated++
  }
  const metrics: MatchMetric[] = [
    metric('可判回球', made, '對手觸球或對場內明確落地／結果可判擊球。含對場兩次彈跳。'),
    metric('深、短或邊路落點', aim, '第一落點在對側場內深區、非截擊區或邊路，每拍至多一次。分母含可判出界。'),
    metric(
      doubles ? '回擊後隊形' : '回擊後回位',
      recovery,
      doubles
        ? '對手下次擊球時兩人平行且間距適中。接發分工可能影響數值。'
        : '對手下次擊球時已在中路，或向中央收回至少 0.61 m。',
    ),
    ...(m.data.retimed
      ? []
      : [
          metric(
            '快球或移位後回球',
            challenge,
            '來回不超過 0.55 秒、來球偏邊或自己橫移逾 1.22 m 的可判回球。',
          ),
        ]),
    metric('前場擊球', near, '擊球時距球網約 3.20 m 以內，含非截擊區。不能據此判犯規。'),
    metric('深區比例', deep, '對側場內首次落點中，距離底線 2.29 m 內。'),
    metric('短球比例', short, '對側場內首次落點中，進入非截擊區的比例。'),
    metric('斜向比例', diagonal, '本人站位和對側落點分居中線左右，排除中線旁約 0.30 m。'),
    metric('第三拍短落點', third, '只計可辨發球、前兩拍落地及第三拍對側場內落點的片段。'),
    ...(m.data.retimed ? [] : [metric('快速接球', fast, '前一拍至本拍不超過 0.55 秒。只描述接球間隔。')]),
    {
      label: '重複延續',
      value: pct(repeated, rallies),
      detail: '同段內本人至少兩拍讓對方回擊／本人參與的片段。',
    },
  ]
  const unknown = seen.length - made.n
  if (!m.data.retimed && returned) {
    const strokes = seen.flatMap((p) => p.shot.stroke ?? [])
    const volleys = strokes.filter((s) => s.label === '截擊候選').length
    const dinks = strokes.filter((s) => s.label === '丁克候選').length
    metrics.push({
      label: '回擊球種候選',
      value: strokes.length ? strokes.length + '／' + returned + ' 拍' : '缺測',
      detail:
        '截擊 ' +
        volleys +
        ' 拍、丁克 ' +
        dinks +
        ' 拍、其他落地回擊 ' +
        (strokes.length - volleys - dinks) +
        ' 拍。只計接自對手且可分類的球，未分類 ' +
        (returned - strokes.length) +
        ' 拍。可到擊球時間軸篩選。',
      time: strokes[0]?.start,
    })
  }
  const partial = m.data.retimed ? undefined : partialPlay(m, id, plays, metrics, evidence)
  const visible = visiblePositions(m, [id], evidence)
  if (!seen.length) metrics.unshift(...visible)
  else metrics.push(...visible)
  const strong = seen.filter((p) => p.strong).length
  const inferred = own.filter((p) => p.shot.inferred).length
  const observed = seen.filter((p) => p.hit.score >= 0.6 && p.actor!.player.score >= 0.6 && !p.hit.bridged)
  const dimensions = [made, aim, recovery, challenge]
  const supported = dimensions.filter((c) => c.n >= 2).length
  const reasons = [
    '可串連 ' +
      seen.length +
      ' 拍，含 ' +
      strong +
      ' 拍較清楚，另有 ' +
      isolated +
      ' 拍未成交換。' +
      '共 ' +
      inferred +
      ' 拍依位置、揮拍或球路推定歸屬。',
    '已判 ' +
      made.n +
      ' 拍，' +
      unknown +
      ' 拍結果不明。' +
      returned +
      ' 拍接自對手，涵蓋 ' +
      rallies +
      ' 段。',
  ]
  let level: number | null = null,
    range: [number, number] | null = null
  let confidence: MatchPlayer['confidence'] = '不足'
  // Stop before both rating routes, including the fallback for fragmented tracks.
  if (!partial) {
    reasons.unshift('原速未確認，已停用個人估級、節奏和公里時速。可回看影片中的站位與交換。')
    const advice = '請用連續原速影片重新分析。回看重播畫面時，先核對球員編號與雙腳位置。'
    return { id, hits: own.length, rallies, level, range, confidence, metrics, reasons, advice, evidence }
  }
  if (seen.length < 5 || rallies < 2 || returned < 2 || made.n < 4 || ratio(made.n, seen.length) < 0.5) {
    reasons.push('至少需兩段交換、本人 5 拍、其中 2 拍接自對手，且結果可判至少 4 拍及一半以上。')
  } else if (observed.length < 0.5 * seen.length || strong < 2 || seen.length < 0.35 * own.length) {
    reasons.push('可連續核對的擊球或人選不足。請檢查換邊、遮擋或同場其他球員。')
  } else if (supported < 2) {
    reasons.push('需補足落點、回位或快速來回資料，至少有一項能比較兩次。')
  } else {
    // Sensitivity to censored shots: treat each uncategorised attempt as
    // a miss or a make. Missing domains contribute their full possible span.
    // Attendance, detection score and ball speed never enter the weighted sum.
    function projection(upper: boolean) {
      const result = (c: OutcomeCount, missing: number, min: number, baseline = 0, top = 1) => {
        if (c.n < min) return Number(upper)
        return clamp(((c.yes + (upper ? missing : 0)) / (c.n + missing) - baseline) / (top - baseline))
      }
      const score =
        0.4 * result(made, unknown, 4, 0.5, 0.98) +
        0.2 * result(aim, 0, 2) +
        0.2 * result(recovery, 0, 2) +
        0.2 * result(challenge, pressureUnknown, 2, 0.35, 0.95)
      return 2 + 3 * score
    }
    const lo = projection(false),
      hi = projection(true)
    const varied = (near.yes >= 2 && near.n - near.yes >= 2) || (deep.yes >= 2 && deep.n - deep.yes >= 2)
    const complete =
      made.n >= 12 &&
      rallies >= 5 &&
      strong >= 8 &&
      observed.length >= 0.75 * seen.length &&
      aim.n >= 4 &&
      recovery.n >= 4 &&
      challenge.n >= 3 &&
      ((hi + lo) / 2 < 4.25 || varied) &&
      hi - lo <= 0.6 &&
      seen.length >= 0.6 * own.length
    const many =
      complete &&
      made.n >= 30 &&
      rallies >= 10 &&
      aim.n >= 10 &&
      recovery.n >= 10 &&
      challenge.n >= 7 &&
      strong >= 0.7 * seen.length &&
      hi - lo <= 0.35
    if (complete) {
      level = half((lo + hi) / 2)
      confidence = many ? '較充分' : '中等'
      range = [half(lo), half(hi)]
    } else if (hi - lo <= 1.6) {
      confidence = '初步'
      range = [Math.max(2, Math.floor(2 * lo - 0.5) / 2), Math.min(5, Math.ceil(2 * hi + 0.5) / 2)]
      reasons.push('資料只適合呈現區間。補拍多個完整回合並保留失誤，有助於縮小範圍。')
      if (!varied && (hi + lo) / 2 >= 4.25)
        reasons.push('站位或落點變化不足，尚無法核對不同情境下的高階表現。')
    } else reasons.push('未判結果與缺項會使估計相差過大。請增加可辨的回合與場地定位。')
    if (range)
      reasons.push(
        '可判回球占 40%，落點、回位、快球或移位後回球各占 20%。區間反映缺項與未判結果，未經真人校準。',
      )
  }
  // Independent corroboration for lower-contrast contacts. A frame on each
  // side of the shot, the same player across the contact, bounded displacement
  // and a connected opponent are required. A stationary box by itself cannot
  // imply a successful return. These observations may support a broad band only.
  const stable = seen.filter((p) => {
    const a = p.actor
    if (!a || !p.position || p.hit.bridged || p.hit.id !== id || a.player.score < 0.6 || p.hit.score < 0.55)
      return false
    const at = p.hit.time
    return [-1, 1].every((sign) => {
      const obs = nearby(m, at + sign * 0.21).get(id)
      if (
        !obs ||
        crossesBreak(m, at, obs.time) ||
        obs.player.score < 0.6 ||
        sign * (obs.time - a.time) < 0.08 ||
        Math.abs(obs.time - at) > 0.35
      )
        return false
      const q = position(m, obs.player)
      return q && far(q) === far(p.position!) && Math.hypot(q.x - p.position!.x, q.y - p.position!.y) < 5
    })
  })
  const corroborated =
    new Set(stable.map((p) => p.shot.rally)).size >= 4 &&
    stable.filter((p) => p.linked).length >= 2 &&
    stable.filter((p) => p.hit.score >= 0.6).length >= 3 &&
    stable.at(-1)!.hit.time - stable[0].hit.time >= 15 &&
    partial.strong >= 1 &&
    partial.twoWay >= 2 &&
    partial.windows >= 5 &&
    returned >= 3 &&
    made.n >= 3
  const repeatedDirections = partial.strong >= 2 && partial.twoWay >= 3
  if (stable.length)
    metrics.push({
      label: '擊球前後持續定位',
      value: stable.length + ' 拍',
      detail: '本人與對手交換時，至少有三個不同時間的球員位置，前後位置在合理移動範圍。',
      time: stable[0].hit.time,
    })
  if (
    !range &&
    m.court &&
    seen.length >= 5 &&
    rallies >= 3 &&
    returned >= 2 &&
    made.n >= 2 &&
    seen.length >= 0.2 * own.length &&
    partial.windows >= 3 &&
    (repeatedDirections || corroborated) &&
    partial.named >= 8 &&
    partial.exits >= 5 &&
    partial.positions >= 4
  ) {
    const centre = 2.5 + 0.5 * partial.behaviors.length
    range = [half(centre - 1), half(centre + 1 + (partial.shapeKnown ? 0 : 0.5))]
    confidence = '初步'
    reasons[2] = '完整估級未達門檻。' + reasons[2]
    reasons.unshift('本次依可見行為估寬區間，未能核對結果的球不當作成功或失敗。')
    reasons.push(
      '來回方向可辨 ' +
        partial.twoWay +
        ' 拍，離拍方向可辨 ' +
        partial.exits +
        ' 拍，其中 ' +
        partial.positions +
        ' 拍可核後續位置。',
      partial.behaviors.length
        ? '可核對的行為包括' + partial.behaviors.join('、') + '。'
        : '尚未觀察到反覆出現的多種打法。',
    )
    if (!repeatedDirections) {
      reasons.push(
        '另以 ' +
          stable.length +
          ' 拍交換前後的連續位置佐證擊球歸屬。雙向球路或高品質觸球不足，只供選擇練習內容。',
      )
      proof(evidence, stable[0].hit.time, '連續定位', '請核對擊球前後是否為同一人，並確認對手的回擊。')
    }
    if (!partial.shapeKnown) reasons.push('回位或隊形可核次數較少，已擴大估計上界。')
  }
  if (!evidence.length && own.length)
    proof(evidence, own[0].hit.time, '核對人選', '回看球拍與球路是否確實交會，再確認前後拍。')
  const advice =
    confidence === '不足'
      ? '請回看人選與球路，在固定機位下保留發球至回合結束，包含未成功的球。'
      : challenge.n >= 3 && rate(challenge) < 0.7
        ? '先練習小幅拉拍，把快球擋回去，逐次比較出界與穩定回球。'
        : recovery.n >= 3 && rate(recovery) < 0.6
          ? doubles
            ? '在對手觸球時停格，和搭檔確認前後距離與中路分工。'
            : '回看對手觸球時的位置，檢查直線和斜線兩側是否都能啟動。'
          : aim.n >= 3 && rate(aim) < 0.6
            ? '在兩個底線深區放目標，交替回深後再練網前短球。分開記錄成功次數。'
            : '比較每段的前兩次接球，記下同樣來球時選擇深球或短球後，對手下一拍的位置。'
  return { id, hits: own.length, rallies, level, range, confidence, metrics, reasons, advice, evidence }
}

export function analyzeMatch(data: MatchData): MatchReport {
  const ids = data.format === 'doubles' ? [1, 2, 3, 4] : [1, 3]
  const m: Match = {
    data,
    ids,
    court: data.corners ? courtTransform(data.corners) : undefined,
    lineups: data.lineups.filter((p) => inRange(data, p.time)).sort(byTime),
    rawBounces: data.events.filter((e) => e.kind === 'bounce' && inRange(data, e.time)).sort(byTime),
    breaks: (data.resumedAt ?? [])
      .filter((t) => inRange(data, t))
      .map((time) => ({ time }))
      .sort(byTime),
    points: data.points
      .filter((p) => inRange(data, p.time) && imagePoint(p) && validScore(p.score, 0.4))
      .sort(byTime),
  }
  const plays = collect(m)
  const { series, rallies } = interpret(m, plays)
  markReceives(m, plays)
  const shots = plays.map((p) => p.shot)
  const unknownHits = shots.filter((s) => s.id === null).length
  const players = ids.map((id) => playerReport(m, id, plays, series))
  const motion = changes(m, series)
  const teams = (['A', 'B'] as const).map((t) => teamReport(m, t, series, rallies, motion[t]))
  const warnings = ['影片估級反映這次可辨的比賽表現，尚未以教練盲評校準，不能當作 DUPR、正式分級或賽事排名。']
  if (data.retimed)
    warnings.unshift(
      '原速未確認，已停用節奏、公里時速與個人估級。時間沿用影片時間軸，變速可能切斷交換，重播會重複計數。',
    )
  if (!m.court) warnings.push('沒有可靠的球場四角校正。可定位前無法完整估算落點、站位與回位。')
  if (!rallies.length) warnings.push('尚未辨識到可串連的雙方交換。請確認球體清楚、所有球員入鏡且鏡頭固定。')
  if (unknownHits) warnings.push('另有 ' + unknownHits + ' 拍無法確認球員，已排除。')
  const bridged = plays.filter((p) => p.hit.bridged).length
  if (bridged) warnings.push('有 ' + bridged + ' 拍由短暫遮擋前後的折返推定，請回看確認。')
  const summary =
    '辨識 ' +
    rallies.length +
    ' 段交換、' +
    shots.length +
    ' 個擊球候選，' +
    (shots.length - unknownHits) +
    ' 拍可以歸屬球員。' +
    '可判勝負 ' +
    rallies.filter((r) => r.winner !== null).length +
    ' 段。片段可能從回合中途開始或因漏測中斷。'
  return { format: data.format, players, teams, rallies, shots, warnings, summary, unknownHits }
}

export function matchSkillText(report: MatchReport) {
  const ts = (time: number) => time.toFixed(3) + ' 秒'
  const list = (metrics: MatchMetric[]) =>
    metrics.map(
      (m) => m.label + '　' + m.value + '　' + m.detail + (m.time === undefined ? '' : '　' + ts(m.time)),
    )
  const clips = (evidence: MatchEvidence[]) =>
    evidence.map((e) => ts(e.time) + '　' + e.label + '　' + e.detail)
  return [
    '比賽分析 · ' + (report.format === 'singles' ? '單打' : '雙打'),
    report.summary,
    ...report.warnings,
    ...report.players.flatMap((p) => [
      '',
      '球員 ' +
        label(p.id) +
        ' · ' +
        (p.level !== null ? '估級 ' + p.level.toFixed(1) : p.range ? '初步估計' : '暫不估級') +
        (p.range && p.range[0] !== p.range[1] ? '　範圍 ' + p.range.map((v) => v.toFixed(1)).join('–') : '') +
        '　資料 ' +
        p.confidence,
      ...p.reasons,
      ...list(p.metrics),
      p.advice,
      ...clips(p.evidence),
    ]),
    ...report.teams.flatMap((t) => [
      '',
      t.team + ' 隊',
      ...list(t.metrics),
      t.advice,
      ...clips(t.evidence),
      ...t.transitions.map(
        (s) => '第 ' + s.rally + ' 段　' + ts(s.start) + '–' + ts(s.end) + '　' + s.label + '　' + s.detail,
      ),
    ]),
    '',
    '交換片段',
    ...report.rallies.map(
      (r, i) =>
        '第 ' +
        (i + 1) +
        ' 段　' +
        ts(r.start) +
        '–' +
        ts(r.end) +
        '　' +
        r.hits +
        ' 拍　' +
        r.label +
        '　' +
        (r.winner ? r.winner + ' 隊可能勝出　' : '') +
        r.reason,
    ),
    '',
    '擊球候選',
    ...report.shots.map(
      (s) =>
        ts(s.time) +
        '　' +
        (s.rally ? '第 ' + s.rally + ' 段' : '未成交換') +
        '　' +
        (s.id ? label(s.id) : '歸屬不明') +
        (s.hidden ? '（遮擋推定）' : s.inferred ? '（推定）' : '') +
        (s.receive ? '　發球 ' + ts(s.receive.serve) + '　落地 ' + ts(s.receive.landing) : '') +
        '　' +
        s.kind +
        (s.stroke
          ? '　' + s.stroke.label + '　來球始於 ' + ts(s.stroke.start) + '　' + s.stroke.detail
          : '') +
        '　' +
        s.result +
        (s.bounce === undefined ? '' : '　彈跳 ' + ts(s.bounce)),
    ),
  ].join('\n')
}
