import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CueId } from '../src/coachCues'
import { countCue, guidedClosing } from '../src/guidedSet'
import type { Hand, Landmark } from '../src/motion'
import { createStrokeCoach, type StrokeGuidance } from '../src/strokeCoach'
import { armPosition, strokes, type FormStroke } from '../src/strokeReference'
import type { BeatKey, RhythmMode } from '../src/swingRhythm'

type Point = [number, number]
const ready: Point = [0.04, 0.53]
const paths: Record<FormStroke, [Point, Point]> = {
  forehand: [
    [0.76, 0.22],
    [-0.49, 0.94],
  ],
  backhand: [
    [-0.76, 0.22],
    [0.49, 0.94],
  ],
  serve: [
    [0.64, -0.12],
    [0.1, 0.91],
  ],
  dink: [
    [0.47, 0.2],
    [0.08, 0.58],
  ],
  backDink: [
    [-0.47, 0.2],
    [-0.08, 0.58],
  ],
}
// Same physical examples as strokeCoach.test.ts, slowed for the spoken drill.
// The player moves independently of the coach's clock and reported phase.
function swing(age: number, stroke: FormStroke = 'forehand', high = false, finish = paths[stroke][1]): Point {
  const [load] = paths[stroke]
  const points: [number, Point][] = [
    [1.8, ready],
    [2.6, high ? [0.76, 0.66] : load],
    [2.9, high ? [0.76, 0.66] : load],
    [3.9, finish],
    [4.4, finish],
    [4.95, ready],
  ]
  for (let i = 1; i < points.length; i++) {
    const [a, [x, y]] = points[i - 1]
    const [b, [u, v]] = points[i]
    if (age < a || age > b) continue
    const s = (age - a) / (b - a)
    return [x + (u - x) * s, y + (v - y) * s]
  }
  return ready
}
function read([x, y]: Point, hand: Hand = 'right') {
  const p: Landmark[] = []
  const point = (u: number, v: number) => ({
    x: (320 + 120 * u) / 640,
    y: (245 - 120 * v) / 360,
    visibility: 0.98,
    presence: 0.96,
  })
  const right = hand === 'right'
  const side = right ? -1 : 1
  p[11] = point(0.35, 1)
  p[12] = point(-0.35, 1)
  p[23] = point(0.23, 0)
  p[24] = point(-0.23, 0)
  p[right ? 14 : 13] = point((side * (0.35 + x)) / 2, (1 + y) / 2 - 0.09)
  p[right ? 16 : 15] = point(side * x, y)
  return armPosition(hand, [p], 640, 360)
}

type Tick = StrokeGuidance & { t: number; round: number; age: number }
type Options = {
  stroke?: FormStroke
  mode?: RhythmMode
  hand?: Hand
  rounds?: number
  move?: (age: number, round: number) => Point | 'lost' | 'single' | 'drop'
  duration?: (word: BeatKey | CueId) => number
}
function session({
  stroke = 'forehand',
  mode = 'words',
  hand,
  rounds = 1,
  move = (age) => swing(age, stroke),
  duration,
}: Options = {}) {
  const step = createStrokeCoach(stroke, 5, 'live', true, mode)
  const counts = Array.from({ length: 5 }, (_, i) => countCue(stroke, i))
  const ticks: Tick[] = []
  let n = 0,
    start = 0,
    busyUntil = 3.6
  for (let i = 0; i < 20 * (rounds * 12 + 12); i++) {
    const t = i / 20
    const xy = n ? move((i - start) / 20, n) : ready
    // A dropped frame has no inference callback. A lost pose still has one.
    if (xy === 'drop') continue
    const busy = t < busyUntil - 1e-6
    const r = step(typeof xy === 'string' ? { issue: xy } : read(xy, hand), t, busy)
    assert.ok(!(r.cue && r.beat), '同一影格不可同時送出兩句')
    const voice = r.beat ?? r.cue
    if (voice) {
      assert.ok(!busy, voice + ' 打斷前一句，時間 ' + t)
      if (r.cue && counts.includes(r.cue)) {
        assert.equal(r.cue, countCue(stroke, r.form.attempts))
        if (++n > rounds && rounds < 5) break
        start = i
      }
      busyUntil = t + (duration?.(voice) ?? (r.beat ? 0.72 : 1.65))
    }
    ticks.push({ ...r, t, round: n, age: (i - start) / 20 })
  }
  assert.ok(
    ticks.some((r) => r.round === 1),
    '應先報出第一拍',
  )
  return ticks
}
const cues = (ticks: Tick[]) => ticks.flatMap((r) => (r.cue ? [r.cue] : []))
const beats = (ticks: Tick[]) => ticks.filter((r) => r.beat)
const results = (ticks: Tick[]) => ticks.filter((r) => r.form.rhythm?.phase === 'feedback' && r.cue)
function noScore(ticks: Tick[]) {
  assert.ok(ticks.length > 0)
  for (const { form } of ticks) {
    assert.equal(form.attempts, 0)
    assert.equal(form.clean, 0)
    assert.equal(form.latest, undefined)
    assert.equal(form.recent.length, 0)
    assert.deepEqual(form.errors, {})
  }
}

test('相機帶練的四個口令和動作同步，五種球路、左右手與數字模式各只報一次', () => {
  for (const stroke of strokes) {
    for (const hand of ['left', 'right'] as const) {
      for (const mode of ['words', 'numbers'] as const) {
        const ticks = session({ stroke, hand, mode })
        const spoken = beats(ticks)
        const words = [
          stroke === 'serve' ? 'low' : 'draw',
          'hit',
          stroke === 'dink' || stroke === 'backDink' ? 'soft' : 'send',
          'reset',
        ]
        assert.deepEqual(
          spoken.map((r) => r.beat),
          mode === 'numbers' ? ['one', 'two', 'three', 'four'] : words,
        )
        assert.deepEqual(
          spoken.map((r) => r.form.rhythm?.step),
          [1, 2, 3, 4],
        )
        for (const [i, r] of spoken.entries()) {
          assert.ok(r.age >= 1.8 + i - 1e-6 && r.age <= 1.8 + i + 0.051, String(r.age))
        }
        assert.equal(ticks.find((r) => r.cue)?.form.rhythm?.phase, 'count')
        assert.deepEqual(cues(ticks), [countCue(stroke, 0), 'niceSwing'], stroke + ' ' + hand)
        noScore(ticks.filter((r) => r.round && r.t < spoken[3].t + 1 - 1e-6))
        assert.equal(ticks.at(-1)!.form.clean, 1)
      }
    }
  }
})

test('延長報數、拉拍和回位語音時，後續口令順延，不追播、不提早評分', () => {
  const ticks = session({
    duration: (id) => (id === 'oneFore' ? 3.15 : id === 'draw' ? 1.55 : id === 'reset' ? 1.7 : 0.75),
    move: (age) => swing(age - 1.5),
  })
  const spoken = beats(ticks)
  assert.deepEqual(
    spoken.map((r) => r.beat),
    ['draw', 'hit', 'send', 'reset'],
  )
  assert.ok(spoken[0].age >= 3.15)
  for (let i = 1; i < 4; i++) assert.ok(spoken[i].t - spoken[i - 1].t >= (i === 1 ? 1.55 : 1) - 1e-6)
  noScore(ticks.filter((r) => r.t < spoken[3].t + 1.7 - 1e-6))
  assert.deepEqual(cues(ticks), ['oneFore', 'niceSwing'])
})

test('延遲回位且中途移開，必須重新穩住半秒才公布修正與分數', () => {
  const ticks = session({
    move: (age) => {
      if (age < 4.4) return swing(age, 'forehand', true)
      if (age < 6.2 || (age >= 6.55 && age < 6.8)) return paths.forehand[1]
      return ready
    },
  })
  noScore(ticks.filter((r) => r.round && r.age < 7.3))
  assert.ok(ticks.some((r) => r.age >= 5.8 && r.form.rhythm?.phase === 'return'))
  assert.deepEqual(cues(ticks), ['oneFore', 'foreLow'])
  assert.deepEqual(ticks.at(-1)!.form.errors, { foreLow: 1 })
  assert.equal(results(ticks)[0]?.form.rhythm?.message, 'foreLow')
})

test('送拍後停在身體外側，或手腕在身前持續晃動，都不能當作穩定回位', () => {
  for (const outside of [true, false]) {
    const ticks = session({
      move: (age) => {
        if (outside) return swing(Math.min(age, 4.2))
        if (age < 4.95) return swing(age)
        return [0.22 * Math.sin((age - 4.95) * Math.PI * 4), 0.53]
      },
    })
    assert.ok(ticks.some((r) => r.form.stage === 'send'))
    assert.ok(ticks.some((r) => r.round === 1 && r.age > 6))
    noScore(ticks)
    assert.equal(results(ticks).length, 0)
    assert.ok(!cues(ticks).includes('countTwo'))
  }
})

test('靜止或動作過程不在畫面內都應重試原拍，不因聽完口令而得分', () => {
  for (const hidden of [false, true]) {
    const ticks = session({
      rounds: 2,
      move: (age, n) => {
        if (n === 2) return swing(age)
        return hidden && age >= 1.9 && age < 4.95 ? 'lost' : ready
      },
    })
    const missing = ticks.filter((r) => r.round === 1)
    noScore(missing)
    assert.equal(cues(missing).filter((id) => id === 'againPace').length, 1)
    assert.ok(missing.some((r) => r.form.rhythm?.phase === 'retry'))
    assert.deepEqual(cues(ticks.filter((r) => r.round === 2)), ['oneFore', 'niceSwing'])
    assert.equal(ticks.at(-1)?.form.attempts, 1)
  }
})

test('口令時間剛好少一格只延後，不漏唸；拉拍或送拍途中斷訊半秒則重試', () => {
  const brief = session({ move: (age) => (age === 2.8 ? 'drop' : swing(age)) })
  assert.deepEqual(
    beats(brief).map((r) => [r.age, r.beat]),
    [
      [1.8, 'draw'],
      [2.85, 'hit'],
      [3.85, 'send'],
      [4.85, 'reset'],
    ],
  )
  assert.deepEqual(cues(brief), ['oneFore', 'niceSwing'])
  for (const from of [2.45, 3.45]) {
    const ticks = session({ move: (age) => (age >= from && age < from + 0.5 ? 'drop' : swing(age)) })
    noScore(ticks)
    assert.deepEqual(cues(ticks), ['oneFore', 'againPace'])
    assert.equal(ticks.at(-1)?.form.missed, 1)
    assert.ok(beats(ticks).every((r) => r.age < from))
  }
})

test('觀察到送拍後，回位期間漏掉的時間不能累計；多人入鏡時捨棄尚未公布的結果', () => {
  const delayed = session({ move: (age) => (age > 6.15 && age < 7.2 ? 'drop' : swing(age)) })
  noScore(delayed.filter((r) => r.age < 7.7))
  assert.deepEqual(cues(delayed), ['oneFore', 'niceSwing'])
  const crowded = session({ move: (age) => (age === 5 ? 'single' : swing(age)) })
  noScore(crowded)
  assert.deepEqual(cues(crowded), ['oneFore', 'againPace'])
})

test('只拉拍就停住、或直到第四步回位才開始拉拍，都不計入本拍', () => {
  const hold = session({ move: (age) => (age < 5.95 ? swing(Math.min(age, 2.7)) : ready) })
  const late = session({ move: (age) => (age >= 5.2 && age < 7 ? paths.forehand[0] : ready) })
  // Even a complete stroke initiated after the reset cue must wait for a new count.
  const afterReset = session({ move: (age) => swing(age - 3.2) })
  for (const ticks of [hold, late, afterReset]) {
    noScore(ticks)
    assert.deepEqual(cues(ticks), ['oneFore', 'againPace'])
  }
})

test('抽球拉拍後沿原路慢慢收回預備位置不計，明顯跨過中線或往上送仍可計拍', () => {
  for (const stroke of ['forehand', 'backhand'] as const) {
    const retract = session({ stroke, move: (age) => swing(age, stroke, false, ready) })
    noScore(retract)
    assert.deepEqual(cues(retract), [countCue(stroke, 0), 'againPace'])
    const sign = stroke === 'forehand' ? 1 : -1
    const horizontal: Point = [-0.52 * sign, 0.55]
    const upward: Point = [0.2 * sign, 0.98]
    for (const finish of [horizontal, upward]) {
      const ticks = session({ stroke, move: (age) => swing(age, stroke, false, finish) })
      assert.equal(ticks.at(-1)?.form.attempts, 1)
      assert.deepEqual(cues(ticks), [countCue(stroke, 0), 'niceSwing'])
    }
  }
})

test('10 Hz 慢慢收手時，持續移動中的手腕不能提早判成送拍停頓', () => {
  for (const stroke of ['forehand', 'backhand'] as const) {
    const [x, y] = paths[stroke][0]
    const ticks = session({
      stroke,
      move: (age) => {
        // Keep every other 20 Hz sample. A two-second retreat moves little
        // within each group of four frames, but has not stopped at +4.2 s.
        if (Math.round(age * 20) % 2) return 'drop'
        if (age < 2.9) return swing(age, stroke)
        const f = Math.min(1, (age - 2.9) / 2)
        return [x + (ready[0] - x) * f, y + (ready[1] - y) * f]
      },
    })
    assert.equal(ticks.find((r) => r.round === 1 && r.age === 4.2)?.form.stage, 'send')
    noScore(ticks)
    assert.deepEqual(cues(ticks), [countCue(stroke, 0), 'againPace'])
  }
})

test('第五拍回位後只說一次修正，停留畫面也不多報、整組結語不再重播', () => {
  const ticks = session({ rounds: 5, mode: 'numbers', move: (age, n) => swing(age, 'forehand', n === 5) })
  const final = ticks.at(-1)!.form
  assert.deepEqual([final.attempts, final.clean, final.recent.length], [5, 4, 5])
  assert.deepEqual(cues(ticks), [
    'oneFore',
    'niceSwing',
    'countTwo',
    'niceSwing',
    'countThree',
    'niceSwing',
    'countFour',
    'niceSwing',
    'countFive',
    'foreLow',
  ])
  assert.equal(beats(ticks).length, 20)
  const last = results(ticks).at(-1)!
  assert.equal(last.cue, 'foreLow')
  assert.ok(last.age >= 5.8)
  assert.deepEqual(guidedClosing(final, last.cue), ['fiveDone'])
})

test('關閉短口令仍按節奏等回位並給單句結果，匯入影片與非逐拍模式不啟用四拍', () => {
  const ticks = session({ mode: 'off' })
  assert.equal(beats(ticks).length, 0)
  noScore(ticks.filter((r) => r.round && r.age < 5.8))
  assert.deepEqual(cues(ticks), ['oneFore', 'niceSwing'])
  for (const [source, guided] of [
    ['clip', true],
    ['live', false],
  ] as const) {
    const ordinary = createStrokeCoach('forehand', 5, source)
    const compare = createStrokeCoach('forehand', 5, source, guided, 'words')
    for (let i = 0; i < 180; i++) {
      const arm = read(swing(i / 20 - 2))
      assert.deepEqual(compare(arm, i / 20, true), ordinary(arm, i / 20))
    }
  }
})
