import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assessmentHistory,
  formatLabels,
  formatOf,
  grade,
  gradingNotice,
  levels,
  minimumHits,
  skills,
  tenBallTests,
  type Assessment,
  type SkillId,
} from '../src/grading.ts'

const ratings = (value: number) => Object.fromEntries(skills.map(({ id }) => [id, value]))
const hits = (value: number) => Object.fromEntries(tenBallTests.map(({ id }) => [id, value]))
function record(change: Partial<Assessment> = {}): Assessment {
  return {
    id: 'evaluation-1',
    date: '2026-06-01',
    observer: 'coach',
    games: 3,
    ratings: ratings(4),
    tests: hits(9),
    ...change,
  }
}

test('match format groups observations without changing the scoring scale or inventing legacy data', () => {
  const legacy = record()
  assert.equal(formatOf(legacy), 'unspecified')
  assert.equal(formatLabels[formatOf(legacy)], '未註明')
  for (const format of ['singles', 'doubles', 'unspecified'] as const) {
    const a = record({ format })
    assert.equal(formatOf(a), format)
    assert.deepEqual(grade(a), grade(legacy))
  }
  assert.equal(grade(record({ format: 'invalid' as 'singles' })).level, null)
})

test('recent trends stay separate across formats, keep drafts visible, and leave source records untouched', () => {
  const entries = Array.from({ length: 11 }, (_, i) =>
    record({
      id: 's' + i,
      date: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
      format: 'singles',
      ratings: i === 10 ? {} : ratings(3.5),
    }),
  )
  entries.push(record({ id: 'd', format: 'doubles' }), record({ id: 'old' }))
  const original = structuredClone(entries)
  const all = assessmentHistory(entries, 'all')
  assert.equal(all.rows.length, entries.length)
  const trend = (name: string) => all.trends.find((t) => t.format === name)?.points.map(({ a }) => a.id)
  assert.deepEqual(trend('singles'), ['s2', 's3', 's4', 's5', 's6', 's7', 's8', 's9'])
  assert.deepEqual(trend('doubles'), ['d'])
  assert.deepEqual(trend('unspecified'), ['old'])
  const singles = assessmentHistory(entries, 'singles')
  assert.equal(singles.trends.length, 1)
  assert.equal(singles.rows[0]!.a.id, 's10')
  assert.equal(singles.rows[0]!.result.level, null)
  assert.equal(singles.rows.length, 11)
  assert.equal(assessmentHistory(entries, 'doubles').rows[0]!.a.id, 'd')
  assert.equal(assessmentHistory(entries, 'unspecified').rows[0]!.a.id, 'old')
  assert.deepEqual(assessmentHistory(entries.slice(0, 1), 'doubles'), { rows: [], trends: [] })
  assert.deepEqual(entries, original)
})

test('every observed skill has a task, seven descriptions, and a drill', () => {
  assert.equal(skills.length, 8)
  assert.equal(new Set(skills.map((skill) => skill.id)).size, 8)
  for (const { anchors, task, drill } of skills) {
    assert.equal(anchors.length, levels.length)
    assert.equal(new Set(anchors).size, levels.length)
    assert.ok(anchors.every(Boolean) && task && drill)
  }
  assert.match(gradingNotice, /未經官方認證/)
})

test('without all eight observations, no estimate is issued, even with perfect volleys', () => {
  const none = grade(record({ ratings: {}, videoId: 'v1', tests: hits(10) }))
  assert.equal(none.level, null)
  assert.equal(none.confidence, '不足')
  assert.equal(none.covered, 0)
  assert.equal(none.missing.length, 8)
  assert.deepEqual(none.priorities, [])
  for (const skill of skills) {
    const incomplete = ratings(5)
    delete incomplete[skill.id]
    const result = grade(record({ ratings: incomplete }))
    assert.equal(result.level, null)
    assert.equal(result.covered, 7)
    assert.deepEqual(result.missing, [skill.label])
    assert.ok(result.next.includes(skill.label))
  }
})

test('only half-level entries in the rubric are accepted', () => {
  for (const wrong of [NaN, Infinity, -1, 0, 1.5, 3.1, 5.5, '4', null, true]) {
    const bad = { ...ratings(4), third: wrong } as Assessment['ratings']
    const result = grade(record({ ratings: bad }))
    assert.equal(result.level, null)
    assert.deepEqual(result.missing, ['第三拍'])
  }
})

test('invalid games, observer, or entered counts block a grade instead of being silently skipped', () => {
  for (const games of [-1, NaN, 0.1, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(grade(record({ games })).level, null)
  }
  const invalid = grade(record({ observer: 'unknown' as Assessment['observer'] }))
  assert.equal(invalid.level, null)
  for (const serve of [-1, NaN, Infinity, 7.1, 11, '8', null]) {
    const bad = { serve } as NonNullable<Assessment['tests']>
    const result = grade(record({ tests: bad }))
    assert.equal(result.level, null)
    assert.match(result.next, /發球/)
  }
})

test('uniform observations and matching test results yield each level', () => {
  for (const level of levels) {
    const result = grade(record({ ratings: ratings(level), tests: hits(minimumHits[level]) }))
    assert.equal(result.level, level)
    assert.equal(result.confidence, '較充分')
    assert.equal(result.covered, 8)
    assert.ok(result.label && result.reasons.length && result.next)
  }
})

test('six skills are required at the proposed level, including strategy, and none may lag by a full level', () => {
  const score = (changes: Partial<Record<SkillId, number>>) =>
    grade(record({ ratings: { ...ratings(4), ...changes } })).level
  assert.equal(score({ forehand: 3.5, backhand: 3.5 }), 4)
  assert.equal(score({ forehand: 3.5, backhand: 3.5, dink: 3.5 }), 3.5)
  assert.equal(score({ strategy: 3.5 }), 3.5)
  assert.equal(score({ dink: 3 }), 3.5)
  assert.equal(score({ strategy: 2 }), 2)
})

test('the highest estimate requires every skill, even with a perfect set of tests', () => {
  const estimate = (forehand: number) =>
    grade(record({ ratings: { ...ratings(5), forehand }, tests: hits(10) }))
  assert.equal(estimate(4.5).level, 4.5)
  assert.equal(estimate(5).level, 5)
  assert.deepEqual(estimate(5).priorities, [])
})

test('each set of ten independently limits the estimate and identifies the priority', () => {
  const expected = [2, 2, 2, 2, 2, 2.5, 2.5, 3, 3.5, 4, 5]
  for (const { id, label, skill } of tenBallTests) {
    for (const [count, limit] of expected.entries()) {
      const result = grade(record({ ratings: ratings(5), tests: { ...hits(10), [id]: count } }))
      assert.equal(result.level, limit)
      if (limit < 5) {
        assert.equal(result.priorities[0], skill)
        assert.ok(result.reasons.some((reason) => reason.includes(label) && reason.includes(`${count}/10`)))
        assert.ok(result.next.includes(label))
        assert.ok(result.next.includes(`${minimumHits[levels[levels.indexOf(result.level!) + 1]!]}/10`))
      }
    }
  }
})

test('missing tests never turn into failed attempts, and a zero still counts', () => {
  const none = grade(record({ tests: {} }))
  assert.equal(none.level, 4)
  assert.equal(none.confidence, '初步')
  assert.ok(none.reasons.some((reason) => reason.includes('0/5')))
  const missed = grade(record({ tests: { serve: 0 } }))
  assert.equal(missed.level, 2)
  assert.equal(missed.confidence, '初步')
  assert.ok(missed.reasons.some((reason) => reason.includes('1/5')))
})

test('no repeated priority for tied forehand/backhand tests in the same skill', () => {
  const assessment = record({ tests: { ...hits(9), volleyForehand: 8, volleyBackhand: 8 } })
  const result = grade(assessment)
  assert.equal(result.priorities[0], 'volley')
  assert.equal(result.priorities.length, new Set(result.priorities).size)
  assert.ok(result.priorities.length <= 2)
})

test('skill targets identify the gating task and avoid repeating its exercise', () => {
  const result = grade(record({ ratings: { ...ratings(4), strategy: 3, third: 3 } }))
  assert.deepEqual(result.priorities, ['strategy', 'third'])
  const skill = skills.find((item) => item.id === 'strategy')!
  assert.ok(result.next.includes(skill.anchors[levels.indexOf(3.5)]!))
  assert.notEqual(result.next, skill.drill)
  const balanced = grade(record())
  assert.match(balanced.next, /同一級/)
  assert.deepEqual(balanced.priorities, ['dink', 'strategy'])
})

test('an observed mismatch, incomplete sets or missing games temper the evidence label', () => {
  assert.equal(grade(record({ tests: hits(7) })).confidence, '初步')
  assert.equal(grade(record({ games: 0 })).confidence, '初步')
  assert.equal(grade(record({ games: 1 })).confidence, '中等')
  assert.equal(grade(record({ games: 2 })).confidence, '中等')
  assert.equal(grade(record({ observer: 'self', games: 10 })).confidence, '中等')
  assert.equal(grade(record({ observer: 'coach', games: 3 })).confidence, '較充分')
  assert.equal(grade(record({ observer: 'self', games: 0 })).level, 4)
})

test('attaching a video or notes does not alter the rating and private fields do not leak', () => {
  const source = record()
  const linked = { ...source, notes: 'private note', videoId: 'footage-id' }
  const before = JSON.stringify(linked)
  assert.deepEqual(grade(linked), grade(source))
  assert.equal(JSON.stringify(linked), before)
  assert.doesNotMatch(JSON.stringify(grade(linked)), /footage-id|private note|evaluation-1/)
})

test('raising a single observation cannot lower the estimate', () => {
  for (const base of levels) {
    for (const { id } of skills) {
      let previous = 0
      for (const current of levels) {
        const result = grade(record({ ratings: { ...ratings(base), [id]: current }, tests: hits(10) }))
        assert.ok(result.level !== null && result.level >= previous)
        previous = result.level
      }
    }
  }
})
