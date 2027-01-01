import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { matchAbility, matchAbilityText } from '../src/matchAbility'
import { analyzeMatch, type MatchMetric, type MatchPlayer } from '../src/matchSkill'
import type { MatchData } from '../src/matchTypes'

function metric(label: string, value: string, time?: number): MatchMetric {
  return { label, value, detail: '', time }
}

function player(): MatchPlayer {
  return {
    id: 3,
    hits: 15,
    rallies: 2,
    level: null,
    range: null,
    confidence: '不足',
    metrics: [
      metric('深區比例', '100%（2／2）'),
      metric('快球或移位後回球', '0%（0／2）', 2.381),
      metric('回擊後回位', '100%（2／2）', 3),
      metric('可判回球', '75%（3／4）', 0),
      metric('深、短或邊路落點', '67%（2／3）', 12.537),
    ],
    reasons: [],
    advice: '',
    evidence: [],
  }
}

test('four exact labels produce raw rounded percentages, including a measured zero, and leave the report untouched', () => {
  const p = player()
  const before = structuredClone(p)
  const rows = matchAbility(p, 'singles', false)
  assert.deepEqual(
    rows.map((r) => [r.id, r.score, r.yes, r.n, r.min, r.time]),
    [
      ['consistency', 75, 3, 4, 4, 0],
      ['placement', 67, 2, 3, 2, 12.537],
      ['recovery', 100, 2, 2, 2, 3],
      ['pressure', 0, 0, 2, 2, 2.381],
    ],
  )
  assert(rows.every((r) => r.reason === undefined && r.detail && r.drill))
  assert.equal(new Set(rows.map((r) => r.drill)).size, 4)
  const text = matchAbilityText(p, 'singles', false)
  assert.match(text, /B1 · 單打/)
  assert.match(text, /回球穩定性 · 75%（符合 3／可判 4 拍） · 回看 0.000 秒/)
  assert.match(text, /快球或移位後回球 · 0%/)
  assert.match(text, /不能換算為等級或排名/)
  assert.doesNotMatch(text, /待觀察|undefined|Infinity|NaN/)
  assert.deepEqual(p, before)
  // The player's overall grade and non-scoring observations are independent.
  assert.deepEqual(
    matchAbility({ ...p, level: 4.5, range: [4, 5], confidence: '較充分' }, 'singles', false),
    rows,
  )
})

test('singles recovery and doubles spacing use different sources and drills', () => {
  const p = player()
  const one = matchAbility(p, 'singles', false)[2]
  assert.equal(matchAbility(p, 'doubles', false)[2].score, null)
  p.metrics.push(metric('回擊後隊形', '50%（1／2）', 6))
  const two = matchAbility(p, 'doubles', false)[2]
  assert.equal(two.score, 50)
  assert.equal(two.time, 6)
  assert.notEqual(two.drill, one.drill)
  assert.match(two.detail, /搭檔/)
  assert.deepEqual(matchAbility(p, 'singles', false)[2], one)
})

test('two exchanges and each row’s independent sample minimum are required without hiding smaller counts', () => {
  const p = player()
  for (const rallies of [0, 1, 1.5, NaN, Infinity, 16]) {
    const rows = matchAbility({ ...p, rallies }, 'singles', false)
    assert(rows.every((r) => r.score === null && r.reason?.includes('2 段')))
  }
  p.metrics = [
    metric('可判回球', '100%（3／3）'),
    metric('深、短或邊路落點', '100%（1／1）'),
    metric('回擊後回位', '0%（0／1）'),
    metric('快球或移位後回球', '50%（1／2）'),
  ]
  const rows = matchAbility(p, 'singles', false)
  assert.deepEqual(
    rows.map((r) => [r.score, r.yes, r.n]),
    [
      [null, 3, 3],
      [null, 1, 1],
      [null, 0, 1],
      [50, 1, 2],
    ],
  )
  assert(rows.slice(0, 3).every((r) => r.reason?.includes('至少需要 ' + r.min + ' 拍')))
  const text = matchAbilityText(p, 'singles', false)
  assert.match(text, /待觀察（符合 3／可判 3 拍）/)
  assert.doesNotMatch(text, /100%/)
})

test('retimed clips never emit scores even if measurements look sufficient or a field is missing', () => {
  const p = player()
  assert(matchAbility(p, 'singles', true).every((r) => r.score === null && r.reason?.includes('原速')))
  p.metrics = []
  const text = matchAbilityText(p, 'singles', true)
  assert.equal(text.match(/待觀察/g)?.length, 4)
  assert.match(text, /原速未確認/)
  assert.doesNotMatch(text, /%|0／0|NaN|undefined/)
})

test('ambiguous labels, malformed counts, wrong percentages and unrelated times are never reused', () => {
  const p = player()
  const check = (metrics: MatchMetric[]) => {
    const r = matchAbility({ ...p, metrics }, 'singles', false)[0]
    assert.equal(r.score, null)
    assert.equal(r.n, 0)
    assert.equal(r.yes, 0)
    assert.equal(r.time, undefined)
    assert(r.reason)
  }
  check([])
  check([metric('可判回球 ', '75%（3／4）'), metric('快球或移位後回球', '75%（3／4）')])
  check([metric('可判回球', '75%（3／4）', 1), metric('可判回球', '75%（3／4）', 2)])
  for (const value of [
    '缺測',
    '75%',
    '75% (3/4)',
    '75%（3／4） 秒',
    '75%（3／4）\n',
    '74%（3／4）',
    '0%（0／0）',
    '125%（5／4）',
    '100%（5／4）',
    '075%（3／4）',
    '75%（03／04）',
    '75%（3.0／4）',
    '75%（-3／4）',
    '0%（0／16）',
    '50%（4503599627370496／9007199254740992）',
    null as unknown as string,
  ])
    check([metric('可判回球', value, 9)])
  for (const time of [NaN, -0.1, Infinity]) {
    const row = matchAbility(
      { ...p, metrics: [metric('可判回球', '75%（3／4）', time)] },
      'singles',
      false,
    )[0]
    assert.equal(row.score, 75)
    assert.equal(row.time, undefined)
  }
})

test('the live analysis format supplies independently usable counts for two visible exchanges', () => {
  const d: MatchData = {
    format: 'singles',
    width: 960,
    height: 540,
    start: 0,
    end: 10,
    lineups: [],
    events: [],
    speeds: [],
    points: [],
  }
  for (const start of [1, 6]) {
    const players = [1, 3].map((id) => {
      const y = id === 1 ? 0.8 : 0.35
      return {
        id,
        score: 0.93,
        feet: { x: 0.5, y },
        court: { x: 10, y: id === 1 ? 38 : 6 },
        box: { x: 0.45, y: y - 0.2, w: 0.1, h: 0.2 },
      }
    })
    for (let i = 0; i < 4; i++) {
      const time = start + i * 0.5
      const p = players[i % 2]
      d.lineups.push({ time, players })
      d.events.push({ kind: 'hit', id: p.id, time, score: 0.9, x: 0.5, y: p.feet.y - 0.1 })
      d.events.push({
        kind: 'bounce',
        time: time + 0.25,
        score: 0.91,
        x: 0.5,
        y: p.id === 1 ? 0.32 : 0.84,
        court: { x: 10, y: p.id === 1 ? 4 : 40 },
      })
    }
  }
  for (const [i, e] of d.events.entries()) {
    const next = d.events[i + 1]
    d.points.push({ time: e.time, x: e.x, y: e.y, score: 0.95, segment: 1 })
    if (next && next.time - e.time < 0.5)
      for (let k = 1; k < 6; k++)
        d.points.push({
          time: e.time + k / 24,
          x: e.x,
          y: e.y + ((next.y - e.y) * k) / 6,
          score: 0.95,
          segment: 1,
        })
  }
  const a = analyzeMatch(d).players[0]
  assert.equal(a.rallies, 2)
  assert.deepEqual(
    matchAbility(a, d.format, false).map((r) => [r.score, r.n]),
    [
      [100, 4],
      [100, 4],
      [100, 4],
      [100, 2],
    ],
  )
})
