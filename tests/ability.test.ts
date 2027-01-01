import test from 'node:test'
import assert from 'node:assert/strict'
import { previousAbility, profileText, skillProfile } from '../src/ability'
import { grade, skills, type Assessment } from '../src/grading'

const current: Assessment & { player: string } = {
  id: 'a',
  player: 'p',
  date: '2026-01-02T00:00:00Z',
  format: 'singles',
  observer: 'self',
  games: 2,
  ratings: { forehand: 3.5, backhand: 5, serve: 4, return: 2 },
  tests: { serve: 0, returnForehand: 7 },
}
test('eight distinct skills, missing observations stay unknown, 0/10 is real, no goal above 5', () => {
  const before = structuredClone(current)
  const rows = skillProfile(current)
  assert.equal(rows.length, 8)
  assert.deepEqual(
    rows.map((x) => x.level),
    [3.5, 5, 4, 2, null, null, null, null],
  )
  assert.equal(rows[0].next, 4)
  assert.equal(rows[1].next, null)
  assert.equal(rows[6].next, null)
  assert.equal(rows[2].tests[0].hits, 0)
  assert.ok(rows[2].tests[0].below)
  assert.equal(rows[3].tests[1].hits, null)
  assert.ok(rows.every((x) => x.basis && x.drill))
  assert.match(rows[7].drill, /單打/)
  assert.match(profileText(current).join(' '), /待觀察/)
  assert.equal(grade(current).level, null)
  assert.deepEqual(current, before)
})
test('comparison respects player, observer, format, date and draft identity', () => {
  const prev = {
    ...current,
    id: 'b',
    date: '2026-01-01T00:00:00Z',
    ratings: { forehand: 3, backhand: 5, serve: 4.5 },
  }
  const history = [{ ...prev, id: 'c', date: '2025-07-23T00:00:00Z' }, prev]
  const wrong = { ...prev, id: 'wrong', date: '2026-01-01T04:00:00Z' }
  const found = previousAbility(current, [
    ...history,
    { ...wrong, player: 'other' },
    { ...wrong, observer: 'coach' },
    { ...wrong, format: 'doubles' },
    { ...wrong, format: undefined },
    { ...wrong, date: current.date },
    { ...wrong, date: '2026-04-01T00:00:00Z' },
    { ...wrong, id: current.id },
  ])
  assert.equal(found, prev)
  assert.deepEqual(
    skillProfile(current, found).map((x) => x.change),
    [0.5, 0, -0.5, null, null, null, null, null],
  )
  assert.equal(previousAbility(prev, [current]), undefined)
})
test('ten-ball limits stay separate from per-skill observations and displayed overall grade', () => {
  const all = {
    ...current,
    format: 'doubles' as const,
    ratings: Object.fromEntries(skills.map((s) => [s.id, 4])),
  }
  assert.equal(grade(all).level, 2)
  assert.equal(skillProfile(all)[2].level, 4)
  assert.match(skillProfile(all)[7].drill, /雙打/)
  assert.equal(skillProfile({ ...current, ratings: { forehand: 3.25 } })[0].level, null)
})
