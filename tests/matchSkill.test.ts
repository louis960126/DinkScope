import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeMatch, matchSkillText } from '../src/matchSkill'
import type { Athlete, BallEvent, MatchData } from '../src/matchTypes'
import { courtTransform, type Corners } from '../src/court'
const corners: Corners = [
  { x: 0.18, y: 0.2 },
  { x: 0.82, y: 0.2 },
  { x: 0.9, y: 0.88 },
  { x: 0.1, y: 0.88 },
]
const project = courtTransform(corners)!.image

// A controlled event stream is independent of the pixel detectors. Coordinates
// and times are synthetic, including the opponent's deliberately bad fourth hit.
function tape(format: MatchData['format'] = 'doubles'): MatchData {
  return {
    format,
    width: 960,
    height: 540,
    start: 0,
    end: 240,
    corners,
    lineups: [],
    points: [],
    events: [],
    speeds: [],
  }
}
function athlete(id: number, x: number, y: number): Athlete {
  const feet = project(x, y)
  return {
    id,
    score: 0.93,
    court: { x, y },
    feet,
    box: { x: feet.x - 0.04, y: feet.y - 0.19, w: 0.08, h: 0.19 },
    paddle: { x: feet.x, y: feet.y - 0.085, score: 0.8 },
  }
}
function fill(d: MatchData) {
  d.points = []
  const ordered = d.events.slice().sort((a, b) => a.time - b.time)
  for (const [index, a] of ordered.entries()) {
    const b = ordered[index + 1]
    d.points.push({ x: a.x, y: a.y, time: a.time, segment: 1, score: 0.9 })
    if (!b || b.time - a.time > 2.6) continue
    const n = Math.round((b.time - a.time) * 24)
    for (let k = 1; k < n; k++) {
      const u = k / n
      d.points.push({
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        time: a.time + (b.time - a.time) * u,
        score: 0.87,
        segment: 1,
      })
    }
  }
  return d
}
function bounce(t: number, x: number, y: number): BallEvent {
  return { kind: 'bounce', time: t, ...project(x, y), court: { x, y }, score: 0.9 }
}
function rally(
  d: MatchData,
  start = 1,
  order = [1, 3, 2, 4, 1, 3, 2, 4],
  last: 'out' | 'in' | 'two' | 'none' | 'line' = 'out',
  swapped = false,
  offset = 0.5,
) {
  const singles = d.format === 'singles'
  for (const [i, id] of order.entries()) {
    const time = start + i * offset
    const players = (singles ? [1, 3] : [1, 2, 3, 4]).map((x) =>
      athlete(x, singles ? 9 : x % 2 ? 5 : 15, x >= 3 !== swapped ? 6 : 38),
    )
    const p = players.find((x) => x.id === id)!
    d.lineups.push({ time, players })
    d.events.push({ time, id, kind: 'hit', score: 0.89, x: p.paddle!.x, y: p.paddle!.y })
    const t = time + offset * 0.5,
      y = p.court!.y > 22 ? 4 : 40
    if (i < order.length - 1 || last !== 'none') {
      const x = i < order.length - 1 ? 7 : last === 'out' ? -2 : last === 'line' ? -0.1 : 8
      d.events.push(bounce(t, x, y))
      if (i === order.length - 1 && last === 'two') d.events.push(bounce(t + 0.5, x + 0.8, y + 0.8))
    }
  }
  return fill(d)
}
function full(n = 8, format: MatchData['format'] = 'doubles', varied = true) {
  const d = tape(format)
  for (let i = 0; i < n; i++) {
    rally(d, 1 + i * 9, format === 'singles' ? [1, 3, 1, 3, 1, 3] : undefined, 'out', i >= n / 2)
    if (varied && i % 2 === 1) {
      for (const b of d.events) {
        if (b.kind === 'bounce' && b.time >= 1 + i * 9 && b.court && b.court.x > 0)
          Object.assign(b, bounce(b.time, b.court.x, b.court.y < 22 ? 17 : 27))
      }
    }
  }
  return fill(d)
}

test('empty input returns four ungraded players and no implied play', () => {
  const report = analyzeMatch(tape())
  assert.deepEqual(
    report.players.map((p) => p.id),
    [1, 2, 3, 4],
  )
  assert(report.players.every((p) => p.level === null && p.range === null && p.confidence === '不足'))
  assert.equal(report.rallies.length, 0)
  assert(report.teams.every((t) => !t.wins))
  assert.doesNotMatch(matchSkillText(report), /undefined|NaN|Infinity/)
})

test('every player is judged individually from ball evidence even as teams switch ends', () => {
  const d = full()
  const report = analyzeMatch(d)
  assert.equal(report.rallies.length, 8)
  assert(report.rallies.every((r) => r.winner === 'A' && r.hits === 8))
  assert.deepEqual(
    report.teams.map((t) => t.wins),
    [8, 0],
  )
  assert.deepEqual(
    report.players.map((p) => p.hits),
    [16, 16, 16, 16],
  )
  assert.deepEqual(
    report.players.map((p) => p.rallies),
    [8, 8, 8, 8],
  )
  assert.deepEqual(
    report.players.map((p) => p.level),
    [5, 5, 5, 3],
  )
  assert(report.players.every((p) => p.confidence === '中等' && p.evidence.length))
  assert.equal(report.players[3].metrics[0].value, '50%（8／16）')
  assert.equal(report.shots[7].result, '疑似出界')
  assert.deepEqual(
    report.shots.slice(0, 8).map((s) => s.id),
    [1, 3, 2, 4, 1, 3, 2, 4],
  )
  assert.equal(report.teams[0].metrics.find((m) => m.label === '平行且間距適中')?.value, '100%（32／32）')
  const txt = matchSkillText(report)
  assert.match(txt, /球員 B2/)
  assert.match(txt, /DUPR/)
  assert.match(txt, /4.500 秒/)
  assert.doesNotMatch(txt, /undefined|NaN|Infinity/)
})

test('single-player responses use recovery rather than double counting a teammate', () => {
  const report = analyzeMatch(full(18, 'singles'))
  assert.deepEqual(
    report.players.map((p) => p.id),
    [1, 3],
  )
  assert(report.players.every((p) => p.level !== null && p.confidence === '較充分'))
  assert(report.players[0].metrics.some((m) => m.label === '回擊後回位' && m.value.startsWith('100%')))
  assert(report.teams.every((t) => !t.metrics.some((m) => m.label.includes('兩人'))))
  assert.match(matchSkillText(report), /單打/)
})

test('terminal flight alone is unknown, an edge bounce does not award a point, and two bounces require continuity', () => {
  const d = tape('singles')
  for (const [i, last] of (['none', 'line', 'in', 'two', 'out'] as const).entries())
    rally(d, 1 + i * 8, [1, 3], last)
  const report = analyzeMatch(d)
  assert.deepEqual(
    report.rallies.map((r) => r.winner),
    [null, null, null, 'B', 'A'],
  )
  assert.deepEqual(
    report.shots.filter((s) => s.id === 3).map((s) => s.result),
    ['未判定', '落點待查', '對場落地', '對側兩次彈跳', '疑似出界'],
  )
  assert.deepEqual(
    report.teams.map((t) => t.wins),
    [1, 1],
  )
  const end = d.events.at(-5)!
  assert.equal(end.kind, 'bounce')
  d.points = d.points.filter((p) => Math.abs(end.time - 0.25 - p.time) > 0.21)
  assert.equal(analyzeMatch(d).rallies[3]?.winner, null)
})

test('first tracked stroke does not become a serve until there is a baseline, diagonal placement and gap', () => {
  const d = tape('singles')
  rally(d, 1, [1, 3, 1, 3])
  d.lineups[0].players[0] = athlete(1, 6, 44)
  const p = d.lineups[0].players[0].paddle!
  Object.assign(d.events[0], { x: p.x, y: p.y })
  d.events[1] = bounce(1.25, 14, 5)
  d.events[5] = bounce(2.25, 14, 18)
  assert.deepEqual(
    analyzeMatch(fill(d)).shots.map((s) => s.kind),
    ['發球候選', '接發候選', '第三拍放短候選', '落地回擊'],
  )
  assert.deepEqual(analyzeMatch(d).shots[1].receive, { serve: 1, landing: 1.25 })
  d.events[1] = bounce(1.25, 6, 5)
  assert.equal(analyzeMatch(fill(d)).shots[0].kind, '擊球')
})

test('a brief clean sample gives only a band; a single long sequence gives no grade', () => {
  const brief = analyzeMatch(full(3))
  assert(
    brief.players.every(
      (p) => p.range && p.range[0] < p.range[1] && p.level === null && p.confidence === '初步',
    ),
  )
  assert(analyzeMatch(full(1)).players.every((p) => !p.range))
})

test('weak attribution, positions alone, orphaned hits and implausibly stationary trajectories cannot confer a level', () => {
  const d = full()
  d.events = d.events.map((e) => ({ ...e, score: 0.57 }))
  assert(analyzeMatch(d).players.every((p) => p.level === null && p.range === null))
  const shots = d.events
  d.events = []
  assert(analyzeMatch(d).players.every((p) => !p.range))
  d.events = shots.filter((s) => s.id === 1)
  assert.equal(analyzeMatch(d).rallies.length, 0)
  d.events = shots
  d.points = d.points.map((p) => ({ ...p, x: 0.5, y: 0.5 }))
  assert.equal(analyzeMatch(d).rallies.length, 0)
  d.points = []
  assert.equal(analyzeMatch(d).rallies.length, 0)
})

test('fallback uses one unambiguous paddle and declines a tie, a stale track or an invalid number', () => {
  const d = rally(tape())
  delete d.events[0].id
  const r = analyzeMatch(d)
  assert.equal(r.shots[0].id, 1)
  assert.equal(r.shots[0].inferred, true)
  d.lineups[0].players[1].paddle = d.lineups[0].players[0].paddle
  const unresolved = analyzeMatch(d)
  assert.equal(unresolved.shots[0].id, null)
  assert.equal(unresolved.unknownHits, 1)
  assert.equal(unresolved.shots[0].rally, 0)
  d.lineups.shift()
  assert.equal(analyzeMatch(d).shots[0].id, null)
  d.events[0].id = 9
  assert.equal(analyzeMatch(d).shots[0].id, null)
})

test('a track cut, a same-side repeat and a conflicting duplicate break the chain', () => {
  const d = rally(tape(), 1, [1, 2, 3, 1, 4])
  assert.deepEqual(
    analyzeMatch(d).shots.map((s) => s.rally),
    [0, 1, 1, 1, 1],
  )
  d.points = d.points.filter((p) => Math.abs(p.time - 2.25) > 0.17)
  assert.deepEqual(
    analyzeMatch(d).shots.map((s) => s.rally),
    [0, 1, 1, 2, 2],
  )
  d.events.push({ ...d.events[2], id: 1, time: 1.53 })
  const dup = analyzeMatch(d)
  assert.equal(dup.shots.length, 5)
  assert.equal(dup.shots[1].id, null)
})

test('camera uncalibrated still permits fast exchanges, but withholds precise positioning and a level', () => {
  const d = full()
  delete d.corners
  for (const f of d.lineups) for (const p of f.players) delete p.court
  for (const e of d.events) delete e.court
  const r = analyzeMatch(d)
  assert.equal(r.rallies.length, 8)
  assert(
    r.players.every(
      (p) => p.level === null && p.metrics[1].value === '缺測' && p.metrics[2].value === '缺測',
    ),
  )
  assert(r.warnings.some((s) => s.includes('校正')))
  assert(r.rallies.every((r) => !r.winner))
})

test('positioning responds to transitions, depth stagger and a wide middle gap', () => {
  const d = rally(tape(), 1, [1, 3, 2, 4, 2, 4, 2, 3], 'none', false, 0.9)
  const set = (frame: number, id: number, x: number, y: number) => {
    const p = athlete(id, x, y)
    d.lineups[frame].players[id - 1] = p
    const e = d.events.find((e) => e.kind === 'hit' && e.time === d.lineups[frame].time && e.id === id)
    if (e) Object.assign(e, { x: p.paddle!.x, y: p.paddle!.y })
  }
  set(1, 3, 5, 14)
  set(1, 4, 15, 14)
  set(3, 1, 5, 30)
  set(3, 2, 15, 30)
  set(5, 1, 1, 44)
  set(5, 2, 19, 30)
  const team = analyzeMatch(fill(d)).teams[0]
  for (const label of ['從後場化解', '前後分離', '中路空間較大', '推進到前場']) {
    const entry = team.metrics.find((m) => m.label === label)
    assert(entry?.time !== undefined && !entry.value.startsWith('0%'), label)
  }
  assert(team.evidence.some((x) => x.label === '由後場推進'))
})

test('consistent loss of evidence is disclosed instead of lowering the athlete grade', () => {
  const d = full()
  for (const l of d.lineups) for (const p of l.players) if (p.id === 2) p.score = 0.46
  const r = analyzeMatch(d)
  assert.equal(r.players[1].level, null)
  assert.equal(r.players[1].range, null)
  assert.equal(r.players[1].hits, 16)
  assert.equal(r.players[0].metrics[2].value, '缺測')
})

test('short occlusion across two segments is inferred only at a credible hand reversal', () => {
  const d = tape('singles')
  const a = athlete(1, 10, 38)
  d.lineups = [{ time: 2, players: [a] }]
  for (const t of [1.8, 1.85, 1.9, 2.1, 2.15, 2.2]) {
    d.points.push({
      time: t,
      x: a.paddle!.x,
      y: a.paddle!.y - Math.abs(t - 2) * 0.48,
      score: 0.8,
      segment: t < 2 ? 1 : 2,
    })
  }
  const r = analyzeMatch(d)
  assert.equal(r.shots.length, 1)
  assert.equal(r.shots[0].inferred, true)
  assert.equal(r.shots[0].id, 1)
  assert.equal(r.shots[0].rally, 0)
  assert.equal(analyzeMatch({ ...d, resumedAt: [1.9] }).shots.length, 0)
  d.suppressedHits = [1.99]
  assert.equal(analyzeMatch(d).shots.length, 0)
  delete d.suppressedHits
  delete a.paddle
  assert.equal(analyzeMatch(d).shots.length, 0)
})

test('resumed tracking starts a new exchange strictly after the last checked frame', () => {
  const d = rally(tape(), 1, [1, 3, 2, 4])
  const r = analyzeMatch({ ...d, resumedAt: [1.5] })
  assert.deepEqual(
    r.rallies.map((v) => [v.start, v.hits]),
    [
      [1, 2],
      [2, 2],
    ],
  )
  assert.deepEqual(
    r.shots.map((v) => v.rally),
    [1, 1, 2, 2],
  )
  assert.equal(r.shots[1].bounce, undefined)
  assert.equal(r.shots[2].stroke, undefined)
  assert.deepEqual(
    analyzeMatch({ ...d, resumedAt: [2, 1.5] }).shots.map((v) => v.rally),
    [1, 1, 0, 0],
  )
  assert.deepEqual(
    analyzeMatch({ ...d, resumedAt: [1] }).shots.map((v) => v.rally),
    [0, 1, 1, 1],
  )
  const shift = turning()
  assert(analyzeMatch({ ...shift, resumedAt: [2] }).teams.every((t) => !t.transitions.length))
})

test('input order, malformed values and a wider time window do not create extra events or mutate data', () => {
  const d = rally(tape())
  const expected = analyzeMatch(d)
  d.events.reverse()
  d.points.reverse()
  d.lineups.reverse()
  d.events.push(
    { ...d.events[0], time: NaN },
    { ...d.events[1], time: -0.1 },
    { ...d.events[1], time: 0.5, score: 1.1 },
  )
  const before = structuredClone(d)
  assert.deepEqual(analyzeMatch(d), expected)
  assert.deepEqual(d, before)
  d.start = 1.99
  d.end = 3.1
  assert(analyzeMatch(d).shots.every((s) => s.time >= d.start && s.time <= d.end))
})

test('repetitive feeds at one depth do not unlock an upper point level', () => {
  const r = analyzeMatch(full(12, 'doubles', false))
  assert.equal(r.players[0].level, null)
  assert.equal(r.players[0].confidence, '初步')
  assert(r.players[0].reasons.some((x) => x.includes('變化不足')))
  assert.equal(r.players[3].level, 3)
})
test('time-weighted positions describe visible movement while a long dropout cannot create an approach', () => {
  const d = tape()
  for (let i = 0; i < 24; i++) {
    const t = 0.125 * i
    const y = 42 - Math.min(12, Math.max(0, (i - 5) * 1.2))
    d.lineups.push({
      time: t,
      players: [athlete(1, 5, y), athlete(2, 15, y), athlete(3, 5, 14), athlete(4, 15, 14)],
    })
  }
  const r = analyzeMatch(d)
  assert(r.players.every((p) => !p.range && !p.level && p.evidence.length))
  assert.equal(r.players[0].metrics.find((x) => x.label === '從後場到前場')?.value, '1 次')
  assert.equal(r.teams[0].metrics.find((x) => x.label === '共同從後場到前場')?.value, '1 次')
  assert.match(r.teams[0].metrics.find((x) => x.label === '隊形平行時間')!.value, /100%/)
  assert.equal(r.teams[0].metrics.find((x) => x.label === '前後場對峙')?.value, '缺測')
  d.lineups.splice(10, 4)
  assert.equal(analyzeMatch(d).players[0].metrics.find((x) => x.label === '從後場到前場')?.value, '0 次')
})
test('ambiguous contact and a manual correction remain reviewable without inventing a rally', () => {
  const d = tape('singles')
  d.events = [
    { kind: 'hit', x: 0.25, y: 0.25, time: 2, score: 0.51 },
    { kind: 'hit', id: 3, x: 0.3, y: 0.2, time: 2.4, score: 1, manual: true },
  ]
  const r = analyzeMatch(d)
  assert.equal(r.unknownHits, 1)
  assert.equal(r.shots[1].id, 3)
  assert.match(r.shots[1].kind, /人工指定/)
  assert.equal(r.rallies.length, 0)
  assert(r.players.every((p) => !p.range))
})
test('an interrupted trajectory after a landing with another possible hit suppresses the winner', () => {
  const d = rally(tape('singles'), 1, [1, 3, 1], 'out')
  d.events.push({ kind: 'hit', time: 2.8, x: 0.3, y: 0.25, score: 0.51 })
  const r = analyzeMatch(d)
  assert.equal(r.rallies[0].winner, null)
  assert(!r.teams.some((t) => t.wins))
})
test('a calibrated segment belongs only to the matching hitter and speed never changes the rating', () => {
  const d = full()
  const e = analyzeMatch(d)
  d.speeds = [
    { start: 1, end: 1.25, pixelsPerSecond: 680, score: 0.77, kmh: 41, method: '段均速' },
    { start: 1.5, end: 1.75, pixelsPerSecond: 500, score: 0.8 },
    { start: 2, end: 2.25, pixelsPerSecond: 490, score: 0.35, kmh: 30, method: '段均速' },
    { start: 3, end: 3.25, pixelsPerSecond: 1100, score: 0.9, kmh: 59, method: '段均速' },
  ]
  const r = analyzeMatch(d)
  assert.deepEqual(
    r.players.map((p) => p.level),
    e.players.map((p) => p.level),
  )
  assert.deepEqual(
    r.players.map((p) => p.metrics.find((m) => m.label === '離拍後段均速')?.value),
    ['50.0 km/h', undefined, undefined, undefined],
  )
})
test('fragmented evidence requires several clear contacts with both travel directions and yields a wide band only', () => {
  const d = tape('singles')
  for (let j = 0; j < 12; j++) rally(d, 1 + 9 * j, j % 2 ? [3, 1] : [1, 3], 'none', false, 0.9)
  // Add position samples and two short measured legs at the edges of each
  // exchange, omitting the terminal outcome and all measured landings.
  d.events = d.events.filter((e) => e.kind === 'hit')
  fill(d)
  const rows = [...d.lineups]
  for (const row of rows) {
    for (const delta of [0.15, 0.3, 0.45, 0.6])
      d.lineups.push({ time: row.time + delta, players: row.players })
  }
  for (const [i, e] of d.events.entries()) {
    const side = e.id === 1 ? -1 : 1
    for (let k = 1; k <= 5; k++)
      d.points.push({
        segment: 1,
        time: e.time + (i % 2 ? 1 : -1) * k * 0.04,
        x: e.x,
        y: e.y + side * k * 0.012,
        score: 0.92,
      })
  }
  const r = analyzeMatch(d)
  assert(
    r.players.every(
      (p) => p.level === null && p.range && p.range[1] - p.range[0] >= 1.5 && p.confidence === '初步',
    ),
  )
  assert(r.players.every((p) => p.reasons[0].includes('可見行為')))
  assert(r.rallies.every((s) => s.winner === null))
  assert(analyzeMatch({ ...d, retimed: true }).players.every((p) => p.range === null))
  d.events.forEach((e) => (e.score = 0.58))
  assert(analyzeMatch(d).players.every((p) => p.range === null))
  // A single high-quality hit per player and a new set of independent
  // pre-contact positions can corroborate a band, never a point estimate.
  d.events.forEach((e, i) => (e.score = i < 2 ? 0.8 : 0.64))
  for (const row of rows) d.lineups.push({ time: row.time - 0.21, players: row.players })
  const confirmed = analyzeMatch(d)
  assert(
    confirmed.players.every((p) => !p.level && p.range && p.reasons.some((x) => x.includes('連續位置佐證'))),
  )
  d.lineups = d.lineups.filter((r) => rows.includes(r))
  assert(analyzeMatch(d).players.every((p) => p.range === null))
})

test('unconfirmed timing disables both rating paths and tempo even when speed records are supplied', () => {
  const d = full()
  d.speeds.push({ start: 1, end: 1.25, pixelsPerSecond: 750, kmh: 64, score: 0.88, method: '段均速' })
  const original = analyzeMatch(d)
  assert.deepEqual(analyzeMatch({ ...d, retimed: false }), original)
  assert(original.players.every((p) => p.level !== null))
  assert.match(matchSkillText(original), /快速對抽/)
  assert.match(matchSkillText(original), /64.0 km\/h/)
  const r = analyzeMatch({ ...d, retimed: true })
  assert(r.players.every((p) => !p.range && p.level === null && p.reasons[0].includes('停用')))
  assert(r.shots.every((s) => !s.stroke))
  assert.equal(r.rallies.length, original.rallies.length)
  assert.equal(r.teams[0].metrics.find((m) => m.label === '平行且間距適中')?.value, '100%（32／32）')
  const report = matchSkillText(r)
  assert.match(report, /原速未確認/)
  assert.doesNotMatch(report, /快速|快球|快接|km\/h|離拍後段均速|0\.55 秒|估級 [2-5]\./)
})

function strike(time: number, who: Athlete): BallEvent {
  return { time, id: who.id, x: who.paddle!.x, y: who.paddle!.y, kind: 'hit', score: 0.9 }
}
function frontcourt() {
  const d = tape('singles')
  const players = [athlete(1, 6, 30), athlete(3, 7, 14)]
  d.lineups = [
    { time: 1, players },
    { time: 1.5, players },
  ]
  d.events = [strike(1, players[0]), strike(1.5, players[1])]
  return fill(d)
}
test('a volley requires a continuous visible flight and contact, including when a weak bounce was discarded', () => {
  const d = frontcourt()
  const r = analyzeMatch(d)
  assert.equal(r.shots[1].stroke?.label, '截擊候選')
  assert.equal(r.shots[1].stroke?.start, 1)
  assert.equal(r.players[1].metrics.find((m) => m.label === '回擊球種候選')?.value, '1／1 拍')
  assert.match(matchSkillText(r), /截擊候選.*1.000 秒/)
  const no = (v: MatchData) => assert.equal(analyzeMatch(v).shots[1].stroke, undefined)
  no({ ...d, corners: undefined })
  no({ ...d, events: [...d.events, { ...bounce(1.3, 7, 13), score: 0.3 }] })
  no({ ...d, points: d.points.filter((p) => Math.abs(p.time - 1.25) > 0.04) })
  no({ ...d, points: d.points.map((p) => (p.time > 1.2 ? { ...p, segment: 2 } : p)) })
  no({ ...d, points: d.points.map((p) => (p.time === 1.25 ? { ...p, y: p.y + 0.05 } : p)) })
  delete d.lineups[1].players[1].paddle
  no(d)
})

test('a corroborated turn at body height survives a hidden wrist only with opposing landing, reply and stable tracking', () => {
  const d = frontcourt()
  const players = d.lineups[0].players
  d.lineups.push(...[1.33, 1.67, 2.5].map((time) => ({ time, players })))
  d.events[0].score = 0.62
  d.events[1].score = 0.66
  d.events.push(bounce(2, 6, 32), strike(2.5, players[0]))
  delete players[1].paddle
  fill(d)
  const candidate = (v: MatchData) => analyzeMatch(v).shots[1].stroke
  assert.match(candidate(d)?.detail ?? '', /折返/)
  assert.equal(candidate({ ...d, events: d.events.filter((e) => e.kind !== 'bounce') }), undefined)
  assert.equal(candidate({ ...d, events: d.events.slice(0, -1) }), undefined)
  assert.equal(candidate({ ...d, lineups: d.lineups.filter((l) => l.time !== 1.67) }), undefined)
  assert.equal(
    candidate({
      ...d,
      points: d.points.map((p) => (p.time > 1.5 && p.time < 1.58 ? { ...p, y: d.events[1].y - 0.01 } : p)),
    }),
    undefined,
  )
})

test('a low short exchange with two shallow landings can support a dink. One clear landing alone supports a ground return', () => {
  const d = frontcourt()
  d.events[1].time = 1.75
  d.lineups[1].time = 1.75
  d.events.splice(1, 0, bounce(1.4, 7, 18))
  d.events.push(bounce(2.2, 6, 26))
  const kind = () => analyzeMatch(fill(d)).shots[1].stroke?.label
  assert.equal(kind(), '丁克候選')
  d.events[3] = bounce(2.2, 6, 37)
  assert.equal(kind(), '落地回擊候選')
  d.events[3] = { ...bounce(2.2, 6, 26), score: 0.67 }
  assert.equal(kind(), '落地回擊候選')
  d.events.pop()
  assert.equal(kind(), '落地回擊候選')
  d.events[1].score = 0.63
  assert.equal(kind(), undefined)
  d.events[1] = bounce(1.4, 0.2, 18)
  assert.equal(kind(), undefined)
  d.events[1] = bounce(1.4, 7, 18)
  d.events[2].score = 0.58
  assert.equal(kind(), undefined)
})

function turning(format: MatchData['format'] = 'doubles', swapped = false) {
  const d = tape(format)
  for (let i = 0; i <= 16; i++) {
    const time = 1 + i / 8
    const loc = (y: number) => (swapped ? 44 - y : y)
    const players = (format === 'doubles' ? [1, 2, 3, 4] : [1, 3]).map((id) =>
      athlete(id, id % 2 ? 5 : 15, loc((id <= 2 ? 40 : 14) - (i * 10) / 16)),
    )
    d.lineups.push({ time, players })
    if (i % 8 === 0)
      d.events.push(
        strike(
          time,
          players.find((p) => p.id === (i === 8 ? 1 : 3))!,
        ),
      )
  }
  return fill(d)
}
test('team transitions require three alternating shots and continuous tracks, including the non-hitting partner', () => {
  for (const format of ['singles', 'doubles'] as const)
    for (const swapped of [true, false]) {
      const d = turning(format, swapped)
      const r = analyzeMatch(d)
      assert.deepEqual(
        r.teams.map((t) => t.transitions.map((s) => [s.direction, s.start, s.end, s.rally])),
        [[['advance', 1, 3, 1]], [['retreat', 1, 3, 1]]],
      )
      assert(r.teams.every((t) => t.transitions[0].label.includes('前後場互換')))
      assert.match(matchSkillText(r), /B1 → A1 → B1/)
      assert.equal(r.teams[0].transitions[0].detail.includes('A2'), format === 'doubles')
      assert(r.players.every((p) => !p.level && !p.range))
      const retimed = analyzeMatch({ ...d, retimed: true })
      assert.deepEqual(retimed.teams[0].transitions, r.teams[0].transitions)
      assert(retimed.players.every((p) => p.metrics.some((m) => m.label === '前場時間')))
      assert.doesNotMatch(matchSkillText(retimed), /4 秒內|快速|快球/)
    }
  const d = turning()
  d.lineups[6].players.splice(1, 1)
  const r = analyzeMatch(d)
  assert.equal(r.teams[0].transitions.length, 0)
  assert.equal(r.teams[1].transitions.length, 1)
  assert.doesNotMatch(r.teams[1].transitions[0].label, /互換/)
  assert.equal(r.teams[0].metrics.find((m) => m.label === '交換中的攻防走位')?.value, '缺測')
})
test('a cut, teleport, weak hit, one stationary partner or mere footwork cannot prove a transition', () => {
  const d = turning()
  for (const v of [
    { ...d, lineups: d.lineups.filter((f) => Math.abs(f.time - 2.5) > 0.2) },
    { ...d, points: d.points.filter((p) => Math.abs(p.time - 1.5) > 0.2) },
    { ...d, events: d.events.map((e) => (e.time === 2 ? { ...e, score: 0.56 } : e)) },
    { ...d, events: [] },
    { ...d, corners: undefined },
  ])
    assert(analyzeMatch(v).teams.every((t) => t.transitions.length === 0))
  d.lineups[4].players[1] = athlete(2, 15, 29)
  assert.equal(analyzeMatch(d).teams[0].transitions.length, 0)
  for (const f of d.lineups) f.players[1] = athlete(2, 15, 40)
  const t = analyzeMatch(d).teams[0]
  assert.equal(t.transitions.length, 0)
  assert.equal(t.metrics.find((m) => m.label === '交換中的攻防走位')?.value, '推進 0 次 · 後退 0 次')
})
