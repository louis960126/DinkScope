import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { clipLimit, completeSet, nearestFrame, reviewClip, validBounds } from '../src/clipCoach'
import { coachCues, type CueId } from '../src/coachCues'
import { focusList, nextDrill } from '../src/formPractice'
import type { Hand, Landmark } from '../src/motion'
import { createStrokeCoach, recentLimit } from '../src/strokeCoach'
import { armPosition, formNames, type FormStroke } from '../src/strokeReference'

// The original video clock starts at 18 s. A frame spans 0.1 s and each
// repetition spans 15 frames, including the return to a neutral position.
type Point = [number, number]
const profile = { hand: 'right', stroke: 'forehand' } as const
const ready: Point = [0, 0.5]
const hold = (point: Point, count: number): Point[] => Array.from({ length: count }, () => point)
const lead = hold(ready, 6)
function turn(x = 0.8, low = 0.2, high = 0.9): Point[] {
  const side = Math.sign(x)
  return [
    [x * 0.68, low],
    [x, low],
    [x, low],
    [x * 0.42, low + 0.1],
    [0, low + 0.18],
    [-0.3 * side, high],
    ...hold([-0.5 * side, high], 4),
    ...hold(ready, 5),
  ]
}
const clean = turn()
const high = turn(0.8, 0.7, 1.18)
const wrongSide = turn(-0.8)
const flat = turn(0.8, 0.33, 0.45)
function people([x, y]: Point, hand: Hand = 'right') {
  const p: Landmark[] = []
  const side = hand === 'right' ? -1 : 1
  const pt = (u: number, v: number): Landmark => ({
    x: (320 + 100 * u) / 640,
    y: (240 - 100 * v) / 360,
    visibility: 0.94,
    presence: 0.91,
  })
  p[11] = pt(0.34, 1)
  p[12] = pt(-0.34, 1)
  p[23] = pt(0.22, 0)
  p[24] = pt(-0.22, 0)
  p[hand === 'right' ? 14 : 13] = pt((side * (0.34 + x)) / 2, 0.42 + y / 2)
  p[hand === 'right' ? 16 : 15] = pt(side * x, y)
  return [p]
}
function rows(sequence: (Point | null)[], hand: Hand = 'right') {
  return sequence.map((p, i) => ({ time: 18 + i / 10, people: p ? people(p, hand) : [] }))
}
function clip(sequence: (Point | null)[], hand: Hand = 'right') {
  return reviewClip({ ...profile, hand }, rows(sequence, hand), 1920, 1080)
}

test('片段限制為 1 到 30 秒，保留原片起點與浮點尾差容許值', () => {
  assert.equal(clipLimit, 30)
  for (const [start, end] of [
    [0, 1],
    [29.5, 30.5],
    [12, 42],
    [12.1, 42.00001],
  ]) {
    assert.equal(validBounds({ start, end }, 42), true)
  }
  for (const [start, end, duration] of [
    [-0.1, 3, 42],
    [5, 5, 42],
    [6, 4, 42],
    [0, 0.999, 42],
    [11.999, 42, 42],
    [16, 42.001, 42],
    [NaN, 42, 42],
    [0, Infinity, 42],
    [0, 1, NaN],
    [0, 1, Infinity],
  ]) {
    assert.equal(validBounds({ start, end }, duration), false)
  }
})

test('拒絕空影片、無效尺寸、重複、逆序或非有限的原片時間', () => {
  assert.throws(() => reviewClip(profile, [], 640, 360), /影片畫面/)
  for (const [w, h] of [
    [0, 360],
    [640, -10],
    [NaN, 360],
    [Infinity, 360],
    [640, Infinity],
  ]) {
    assert.throws(() => reviewClip(profile, rows(lead), w, h), /影片畫面/)
  }
  for (const time of [-1, 18, 18.1, NaN, Infinity]) {
    const input = rows(lead)
    input[2].time = time
    assert.throws(() => reviewClip(profile, input, 640, 360), /時間不連續/)
  }
  const small = reviewClip(profile, rows(lead), 480, 270)
  assert.deepEqual([small.width, small.height], [480, 270])
})

test('拖曳與回跳取最靠近的原片畫面，跨空檔或遠離片段時不顯示舊資料', () => {
  const frames = clip([...lead, ...clean]).frames
  const sparse = [frames[0], frames[1], frames[2], frames[15]]
  assert.equal(nearestFrame(sparse, 19.5), frames[15])
  assert.equal(nearestFrame(sparse, 18.14), frames[1])
  assert.equal(nearestFrame(sparse, 18.16), frames[2])
  assert.equal(nearestFrame(sparse, 18), frames[0])
  assert.equal(nearestFrame(sparse, 19.57), frames[15])
  for (const t of [17.99, 18.29, 19, 19.59, NaN, Infinity]) assert.equal(nearestFrame(sparse, t), undefined)
  assert.equal(nearestFrame([], 18), undefined)
})

test('影片毋須等候開場語音，仍要五格且有足夠停穩時間，現場模式保留等待', () => {
  const { frames, stats } = clip([...lead, ...clean])
  assert.ok(frames.slice(0, 4).every((f) => !f.guidance.form.started))
  assert.equal(frames[4].guidance.status, 'ready')
  assert.equal(stats.clean, 1)
  const live = createStrokeCoach('forehand', 5)
  for (const f of frames.slice(0, 6)) assert.equal(live(f.reading, f.time).form.started, false)
  const rapid = rows(lead).map((r, i) => ({ ...r, time: i / 60 }))
  assert.equal(reviewClip(profile, rapid, 640, 360).stats.started, false)
  const broken = [ready, ready, ready, null, ready, ready, ready, ready]
  assert.equal(clip(broken).stats.started, false)
  const motion = Array.from({ length: 14 }, (_, i): Point => [i % 2 ? 0.29 : -0.29, 0.5])
  assert.equal(clip(motion).stats.started, false)
  for (const incomplete of [clean.slice(0, 10), [...lead.slice(0, 4), ...clean.slice(0, 10)]]) {
    const r = clip(incomplete)
    assert.equal(r.stats.started, false)
    assert.equal(r.stats.attempts, 0)
    assert.match(r.note, /預備姿勢/)
  }
})

test('先記錄持續的錯誤起姿與提示原片時間，回正後依固定基準判斷，不把起姿算成一拍', () => {
  const starts: [Point, CueId][] = [
    [[0.1, 1.25], 'readyHigh'],
    [[0, -0.12], 'readyLow'],
    [[-0.65, 0.45], 'centerHand'],
  ]
  for (const [point, key] of starts) {
    const bad = hold(point, 8)
    const { frames, stats } = clip([...bad, ...lead, ...clean])
    assert.ok(frames.slice(0, 8).every((f) => !f.guidance.form.started && f.guidance.action === key))
    assert.equal(frames[2].guidance.form.preparation, undefined)
    assert.deepEqual(stats.preparation, { key, t: 18.4 })
    assert.equal(nearestFrame(frames, stats.preparation!.t)?.guidance.action, key)
    assert.deepEqual([stats.attempts, stats.clean, stats.missed], [1, 1, 0])
    assert.deepEqual(focusList(stats), [])
    assert.equal(clip([...bad.slice(0, 2), ...lead]).stats.preparation, undefined)
  }
  const mixed = clip([...hold([0, -0.12], 8), ...hold([0, 1.3], 8)])
  assert.equal(mixed.stats.preparation?.key, 'readyLow')
  assert.equal(mixed.stats.attempts, 0)
  assert.equal(mixed.stats.recent.length, 0)
})

test('相機模式持續錯誤起姿只標一次，穩定後可回聽提示且錯誤次數不受影響', () => {
  const live = createStrokeCoach('forehand', 5)
  const sequence = [...hold([0.1, -0.1], 32), ...hold(ready, 32), ...clean]
  const frames = rows(sequence).map((row) => live(armPosition('right', row.people, 640, 360), row.time))
  assert.equal(frames[8].form.preparation, undefined)
  const reminder = frames[15].form.preparation
  assert.ok(reminder && reminder.key === 'readyLow' && reminder.t >= 19 && reminder.t <= 19.5)
  assert.equal(frames.at(-1)!.form.preparation, reminder)
  assert.deepEqual(
    frames
      .filter((f) => f.cue)
      .map((f) => f.cue)
      .slice(0, 2),
    ['readyLow', 'foreStart'],
  )
  assert.deepEqual(frames.at(-1)!.form.errors, {})
  assert.equal(frames.at(-1)!.form.clean, 1)
})

test('連續三拍的高度與方向使用同一標準，原片起點、拉拍轉折與結束都可逐格定位', () => {
  for (const hand of ['right', 'left'] as const) {
    const { frames, width, height, visible, stats, note } = clip(
      [...lead, ...high, ...clean, ...wrongSide],
      hand,
    )
    assert.deepEqual([width, height, visible, frames.length], [640, 360, 51, 51])
    assert.equal(note, '')
    assert.deepEqual([stats.attempts, stats.clean, stats.missed], [3, 1, 0])
    assert.deepEqual(stats.errors, { foreLow: 1, foreSide: 1 })
    assert.deepEqual(
      stats.recent.map((r) => r.fix),
      ['foreLow', undefined, 'foreSide'],
    )
    assert.deepEqual(
      stats.recent.map((r) => r.checks[1].observed),
      ['70%', '20%', '20%'],
    )
    assert.deepEqual(
      stats.recent.map((r) => r.checks.map((c) => c.target)),
      Array(3).fill(['持拍側', '≤ 46%', '≥ 30%']),
    )
    for (const [i, report] of stats.recent.entries()) {
      const index = 6 + i * 15
      assert.equal(report.start, frames[index].time)
      assert.equal(report.at, frames[index + 9].time)
      assert.equal(report.path[report.split].t, frames[index + 2].time)
      assert.equal(nearestFrame(frames, report.path[report.split].t), frames[index + 2])
      assert.deepEqual(
        report.path.map((p) => p.t),
        frames.slice(index, index + 10).map((f) => f.time),
      )
      assert.equal(frames[index + 8].guidance.form.recent.length, i)
      assert.equal(frames[index + 9].guidance.form.latest, report)
      assert.equal(report.praise, i === 1 ? 'matchLow' : undefined)
      assert.equal(frames[index + 9].guidance.form.feedback, report.fix ?? 'matchLow')
    }
    assert.equal(stats.latest, stats.recent[2])
    assert.deepEqual(frames[15].guidance.form.errors, { foreLow: 1 })
  }
})

test('未完成拉拍或送拍只計為未比對，保留原始逐格狀態與先前完成的拍數', () => {
  for (const length of [3, 5]) {
    const partial = clean.slice(0, length)
    const r = clip([...lead, ...partial])
    const raw = r.frames.at(-1)!.guidance.form
    assert.equal(raw.stage, length === 3 ? 'load' : 'send')
    assert.equal(raw.missed, 0)
    assert.deepEqual(completeSet(raw), r.stats)
    assert.equal(raw.missed, 0)
    assert.deepEqual([r.stats.attempts, r.stats.clean, r.stats.missed], [0, 0, 1])
    assert.deepEqual(r.stats.recent, [])
    assert.equal(r.stats.latest, undefined)
    assert.deepEqual(focusList(r.stats), [])
    assert.match(r.note, /完整拉拍/)
    const mixed = clip([...lead, ...high, ...partial])
    assert.deepEqual([mixed.stats.attempts, mixed.stats.clean, mixed.stats.missed], [1, 0, 1])
    assert.equal(mixed.stats.recent.length, 1)
    assert.equal(mixed.stats.latest?.fix, 'foreLow')
    assert.match(mixed.note, /不完整/)
  }
  assert.equal(clip(lead).stats.missed, 0)
})

test('追蹤缺失不推定動作，五分之一畫面失聯時提供主要原因', () => {
  const r = clip([null, null, ...hold(ready, 8)])
  assert.equal(r.visible, 8)
  assert.ok(r.note.includes(coachCues.lost))
  assert.equal(r.stats.attempts, 0)
  assert.equal(r.stats.preparation, undefined)
  const goodView = clip([null, ...lead, ...clean])
  assert.equal(goodView.note, '')
  assert.equal(goodView.stats.clean, 1)
  const hidden = clip([...lead, ...clean.slice(0, 3), null, null, null, null, ...clean.slice(7)])
  assert.deepEqual([hidden.stats.attempts, hidden.stats.missed], [0, 1])
})

test('長時間練習保留最近 30 拍，總次數和已移出歷史的錯誤仍可核對', () => {
  assert.equal(recentLimit, 30)
  const live = createStrokeCoach('forehand', 5)
  const swings = [
    flat,
    flat,
    high,
    ...Array.from({ length: 31 }, (_, i) => (i % 4 === 0 ? wrongSide : i % 7 === 0 ? high : clean)),
  ]
  const input = rows([...hold(ready, 35), ...swings.flat()])
  const snapshots = input.map(({ time, people }) => live(armPosition('right', people, 640, 360), time).form)
  const stats = snapshots.at(-1)!
  assert.deepEqual([stats.attempts, stats.clean, stats.missed, stats.recent.length], [34, 20, 0, 30])
  assert.equal(stats.latest, stats.recent[29])
  assert.deepEqual(
    stats.recent.map((r) => r.start),
    Array.from({ length: 30 }, (_, i) => 27.5 + i * 1.5),
  )
  const early = snapshots[49]
  assert.equal(early.recent.length, 1)
  assert.deepEqual(early.errors, { foreLift: 1 })
  assert.equal(early.recent[0].start, 21.5)
  const summary = focusList({ ...stats, errors: { ...stats.errors, backSide: 0 } })
  assert.deepEqual(summary, [
    { key: 'foreSide', label: coachCues.foreSide, count: 8, index: 27 },
    { key: 'foreLow', label: coachCues.foreLow, count: 4, index: 20 },
    { key: 'foreLift', label: coachCues.foreLift, count: 2, index: -1 },
  ])
  assert.equal(stats.recent[summary[0].index].fix, 'foreSide')
  assert.equal(stats.recent[summary[1].index].fix, 'foreLow')
})

test('同一拍出現多個問題時只記主要修正，複習可定位到最後一次同類錯誤', () => {
  const several = turn(-0.8, 0.65, 0.74)
  const { stats } = clip([...lead, ...several, ...high, ...several, ...clean])
  assert.equal(stats.recent[0].checks.filter((c) => c.fix).length, 3)
  assert.deepEqual(stats.errors, { foreSide: 2, foreLow: 1 })
  assert.deepEqual(
    focusList(stats).map((r) => [r.key, r.index]),
    [
      ['foreSide', 2],
      ['foreLow', 1],
    ],
  )
})

test('下一組按球路和修正給可重練的文字，計畫不包含影像、軌跡、座標和個人量測', () => {
  const corrections: Record<FormStroke, CueId[]> = {
    forehand: ['foreSide', 'foreLow', 'foreLift', 'readyLow', 'readyHigh', 'centerHand'],
    backhand: ['backSide', 'backLow', 'backLift'],
    serve: ['serveLow', 'serveLift'],
    dink: ['dinkSide', 'dinkSmall', 'dinkFinish', 'dinkLift'],
    backDink: ['backDinkSide', 'dinkSmall', 'dinkFinish', 'dinkLift'],
  }
  for (const stroke of Object.keys(corrections) as FormStroke[]) {
    const steady = nextDrill(stroke)
    assert.ok(steady.title.includes(formNames[stroke]))
    assert.match(steady.title, /穩定/)
    const unique = new Set<string>()
    for (const fix of [undefined, ...corrections[stroke]]) {
      const plan = nextDrill(stroke, fix)
      assert.deepEqual(Object.keys(plan).sort(), ['detail', 'focus', 'repeat', 'title'])
      assert.ok(Object.values(plan).every((v) => typeof v === 'string' && !!v.trim()))
      assert.ok(plan.detail.includes(plan.focus) && plan.detail.includes(plan.repeat))
      assert.match(plan.repeat, /慢練 5 次/)
      assert.doesNotMatch(plan.title + plan.detail.replace('5 次', ''), /[0-9%°]|座標|身高|量測|data:|blob:/)
      assert.deepEqual(nextDrill(stroke, fix), plan)
      if (fix) assert.match(plan.title, /修正/)
      unique.add(plan.focus)
    }
    assert.equal(unique.size, corrections[stroke].length + 1)
  }
})

test('預備、修正與鼓勵均可由複習資料找到離線語音，即使當時沒有即時提示', () => {
  const { stats, frames } = clip([...hold([0.1, 1.2], 8), ...lead, ...high, ...clean, ...wrongSide])
  assert.ok(frames.every((f) => f.guidance.cue === undefined))
  const keys = [stats.preparation!.key, ...stats.recent.map<CueId>((r) => r.fix ?? 'niceSwing')]
  assert.deepEqual(keys, ['readyHigh', 'foreLow', 'niceSwing', 'foreSide'])
  for (const key of keys) {
    assert.ok(coachCues[key].trim())
    const audio = readFileSync('public/coach/' + key + '.wav')
    assert.equal(audio.toString('ascii', 8, 12), 'WAVE')
    assert.ok(audio.subarray(44).some((byte) => byte !== 0))
  }
})
