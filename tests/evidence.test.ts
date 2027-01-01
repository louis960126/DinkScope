import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Clip } from '../src/data'
import { collectEvidence, evidenceClips } from '../src/evidence.ts'
import { analyzeMotion, type MotionOptions } from '../src/motion'
import type { RallyTag } from '../src/rally.ts'

const options: MotionOptions = { hand: 'right', view: 'side', stroke: 'dink', width: 1280, height: 720 }
function clip(id: string, tags: RallyTag[], changes?: Partial<Clip>): Clip {
  return {
    id,
    sourceId: id,
    player: 'A',
    name: '共用名稱',
    date: '2026-12-18T08:00:00Z',
    duration: 30,
    start: 0,
    end: 8,
    hasVideo: false,
    options,
    report: analyzeMotion([], options),
    rate: 10,
    ambiguous: 0,
    hits: [],
    notes: '',
    tags,
    ...changes,
  }
}

function tag(time: number, changes?: Partial<RallyTag>): RallyTag {
  return { id: String(time), time, actor: 'self', stroke: 'dink', result: 'kept', ...changes }
}

test('scope is the current player and explicit actors only, with legacy films opt-in', () => {
  const clips = [
    clip('x', [tag(1), tag(2, { actor: 'partner' }), tag(3, { actor: undefined })]),
    clip('y', [tag(1)], { sourceId: undefined }),
    clip('z', [tag(1)], { player: 'B' }),
    clip('empty', []),
  ]
  const { tagged, defaults } = evidenceClips(clips, 'A')
  assert.deepEqual(
    tagged.map((c) => c.id),
    ['x', 'y'],
  )
  assert.deepEqual([...defaults], ['x'])
  const result = collectEvidence(clips, 'A')
  assert.equal(result.total, 1)
  assert.equal(result.partners, 1)
  assert.equal(result.unknown, 1)
  assert.equal(collectEvidence(clips, 'A', new Set(['x', 'y', 'z'])).total, 2)
  assert.equal(collectEvidence(clips, 'A', new Set()).total, 0)
  assert.equal(collectEvidence(clips, 'B').total, 1)
})

test('kept and winners count separately, failures by type, only drives with an explicit wing count for drives', () => {
  const clips = [
    clip('a', [
      tag(1, { stroke: 'drive', wing: 'forehand' }),
      tag(2, { stroke: 'drive', wing: 'backhand', result: 'out' }),
      tag(3, { stroke: 'drive' }),
      tag(4, { stroke: 'return', wing: 'backhand' }),
      tag(5, { stroke: 'volley', wing: 'forehand', result: 'winner' }),
      tag(6, { stroke: 'volley', wing: 'backhand', result: 'net' }),
      tag(7, { stroke: 'volley', result: 'fault' }),
      tag(8, { stroke: 'volley', result: 'out' }),
      tag(9, { stroke: 'volley', result: 'kept' }),
      tag(10, { stroke: 'drop' }),
      tag(11, { stroke: 'overhead' }),
      tag(12, { stroke: 'dink', wing: 'forehand' }),
    ]),
  ]
  const before = structuredClone(clips)
  const { skills, total, missingWing, missingRally } = collectEvidence(clips, 'A')
  assert.equal(total, 12)
  assert.equal(missingWing, 1)
  assert.equal(missingRally, 12)
  assert.equal(skills.forehand.total, 1)
  assert.equal(skills.backhand.errors, 1)
  assert.equal(skills.return.total, 1)
  assert.equal(skills.dink.total, 1)
  assert.equal(skills.third.total, 0)
  assert.equal(skills.strategy.total, 0)
  const v = skills.volley
  assert.equal(v.total, 5)
  assert.equal(v.success, 2)
  assert.equal(v.errors, 3)
  assert.deepEqual([v.winner, v.kept, v.net, v.out, v.fault], [1, 1, 1, 1, 1])
  assert.deepEqual(v.wings, {
    forehand: { success: 1, errors: 0 },
    backhand: { success: 0, errors: 1 },
    unknown: { success: 1, errors: 2 },
  })
  assert.deepEqual(
    v.examples.map((x) => x.tag.time),
    [5, 6, 9],
  )
  assert.deepEqual(clips, before)
})

test('one source may span multiple clips, equivalent marks below 80 ms count once with a replayable example', () => {
  const clips = [
    clip('a', [tag(5), tag(19)]),
    clip('b', [tag(5.079, { id: 'copy' }), tag(19, { id: 'copied' })], { sourceId: 'a', hasVideo: true }),
    clip('c', [tag(25), tag(25.08)], { sourceId: 'a', start: 20, end: 30 }),
    clip('d', [tag(5)]),
  ]
  const { total, duplicates, conflicts, skills } = collectEvidence(clips, 'A')
  assert.equal(total, 5)
  assert.equal(duplicates, 2)
  assert.equal(conflicts.length, 0)
  assert.equal(skills.dink.clips, 3)
  assert.equal(skills.dink.examples[0].clip.id, 'b')
  assert.equal(skills.dink.examples[0].tag.time, 5.079)
})

test('conflicting or ambiguous groups are excluded before actor filtering and can be resolved by selection', () => {
  const fields: Partial<RallyTag>[] = [
    { actor: 'partner' },
    { actor: undefined },
    { wing: 'backhand' },
    { stroke: 'drive' },
    { result: 'fault' },
    { rally: 1 },
    { zone: 'shortLeft' },
  ]
  const clips = [
    clip(
      'a',
      fields.map((_, i) => tag(i)),
    ),
    clip(
      'b',
      fields.map((f, i) => tag(i + 0.04, f)),
      { sourceId: 'a' },
    ),
  ]
  const result = collectEvidence(clips, 'A')
  assert.equal(result.conflicts.length, fields.length)
  assert.equal(result.total, 0)
  assert.equal(result.partners, 0)
  assert.equal(collectEvidence(clips, 'A', new Set(['a'])).total, fields.length)
  const chain = collectEvidence(
    [clip('a', [tag(1), tag(1.12)]), clip('b', [tag(1.06)], { sourceId: 'a' })],
    'A',
  )
  assert.equal(chain.total, 0)
  assert.equal(chain.conflicts[0].length, 3)
})

test('third-shot candidates require a numbered live serve and the next team mark, strategy only counts own shots', () => {
  const serves = [
    tag(1, { rally: 1, stroke: 'serve', actor: 'partner' }),
    tag(2, { rally: 1, stroke: 'drive', wing: 'forehand' }),
    tag(3, { rally: 1, stroke: 'drop', result: 'net' }),
    tag(4, { rally: 2, stroke: 'serve' }),
    tag(5, { rally: 2, stroke: 'drop', result: 'winner' }),
    tag(6, { rally: 3, stroke: 'serve', result: 'fault' }),
    tag(7, { rally: 3, stroke: 'drop' }),
    tag(8, { rally: 4, stroke: 'serve' }),
    tag(9, { rally: 4, stroke: 'drive', actor: 'partner', result: 'out' }),
    tag(10, { rally: 5, stroke: 'serve' }),
    tag(11, { rally: 5, stroke: 'volley', actor: undefined }),
    tag(12, { rally: 5, stroke: 'drop' }),
  ]
  const { skills, total } = collectEvidence([clip('a', serves.reverse())], 'A')
  assert.equal(total, 9)
  assert.equal(skills.serve.total, 4)
  assert.equal(skills.third.total, 2)
  assert.deepEqual(
    skills.third.examples.map((m) => m.tag.time),
    [2, 5],
  )
  assert.equal(skills.strategy.sequences, 3)
  assert.equal(skills.strategy.total, 5)
  assert.equal(skills.strategy.errors, 1)
})

test('do not stitch equal rally numbers across files, disjoint clips, a conflict, or an unnumbered mark', () => {
  const start = tag(1, { stroke: 'serve', rally: 1 })
  const after = tag(3, { stroke: 'drive', rally: 1 })
  const marked = [start, after]
  for (const clips of [
    [clip('a', [start]), clip('b', [after])],
    [clip('a', [start]), clip('b', [after], { sourceId: 'a' })],
    [
      clip('a', marked),
      clip('b', [tag(2)], { sourceId: 'a' }),
      clip('c', [tag(2, { result: 'net' })], { sourceId: 'a' }),
    ],
    [clip('a', [start, tag(2), after])],
  ]) {
    const { skills } = collectEvidence(clips, 'A')
    assert.equal(skills.third.total, 0)
    assert.equal(skills.strategy.total, 0)
  }
  const { skills } = collectEvidence(
    [clip('a', marked), clip('b', marked), clip('c', [start], { sourceId: 'a', hasVideo: true })],
    'A',
  )
  assert.equal(skills.third.total, 2)
  assert.equal(skills.strategy.sequences, 2)
  assert.equal(skills.strategy.total, 4)
})

test('ten game marks remain evidence without assigning any assessment fields', () => {
  const result = collectEvidence(
    [
      clip(
        'a',
        Array.from({ length: 10 }, (_, i) => tag(i, { stroke: 'serve' })),
      ),
    ],
    'A',
  )
  assert.equal(result.skills.serve.total, 10)
  for (const key of ['games', 'tests', 'ratings', 'level']) assert.equal(key in result, false)
})
