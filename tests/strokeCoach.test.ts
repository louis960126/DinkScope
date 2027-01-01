import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CueId } from '../src/coachCues'
import { countCue, guidedClosing, guidedExamples } from '../src/guidedSet'
import type { Hand, Landmark } from '../src/motion'
import { createStrokeCoach, type StrokeGuidance } from '../src/strokeCoach'
import {
  armPosition,
  inspectSwing,
  readyFault,
  type FormReading,
  type FormStroke,
} from '../src/strokeReference'

type Point = [x: number, y: number]
type Path = [time: number, x: number, y: number][]
const neutral: Point = [0.04, 0.53]
const landscape = { width: 640, height: 360, cx: 320, cy: 245, torso: 120 }

// Project a front-facing player into camera coordinates before any preview mirroring.
// Deliberately omit the opposite arm and legs. Only the chosen arm is in view.
function person([x, y]: Point, hand: Hand = 'right', camera = landscape) {
  const { width, height, cx, cy, torso } = camera
  const pt = (u: number, v: number): Landmark => ({
    x: (cx + u * torso) / width,
    y: (cy - v * torso) / height,
    visibility: 0.98,
    presence: 0.96,
  })
  const p: Landmark[] = []
  p[11] = pt(0.35, 1)
  p[12] = pt(-0.35, 1)
  p[23] = pt(0.23, 0)
  p[24] = pt(-0.23, 0)
  const right = hand === 'right'
  const side = right ? -1 : 1
  p[right ? 14 : 13] = pt((side * (0.35 + x)) / 2, (1 + y) / 2 - 0.09)
  p[right ? 16 : 15] = pt(side * x, y)
  return p
}
const pose = (xy: Point, hand: Hand = 'right') => armPosition(hand, [person(xy, hand)], 640, 360)
const close = (v: number, goal: number) => assert.ok(Math.abs(v - goal) < 1e-8, v + ' ≠ ' + goal)

// Keyframes describe physical examples independently of the coach's thresholds.
function swing(load: Point, finish: Point, hold = 0.16): Path {
  return [
    [0, ...neutral],
    [0.43, ...load],
    [0.61, ...load],
    [1.08, ...finish],
    [1.08 + hold, ...finish],
    [1.47 + hold, ...neutral],
  ]
}
const good: Record<FormStroke, Path> = {
  forehand: swing([0.76, 0.22], [-0.49, 0.94]),
  backhand: swing([-0.76, 0.22], [0.49, 0.94]),
  serve: swing([0.64, -0.12], [0.1, 0.91]),
  dink: swing([0.47, 0.2], [0.08, 0.58]),
  backDink: swing([-0.47, 0.2], [-0.08, 0.58]),
}
function wrist(path: Path, t: number): Point {
  if (t <= path[0][0]) return [path[0][1], path[0][2]]
  for (let i = 1; i < path.length; i++) {
    const [a, x, y] = path[i - 1]
    const [b, u, v] = path[i]
    if (t <= b) return [x + (u - x) * ((t - a) / (b - a)), y + (v - y) * ((t - a) / (b - a))]
  }
  const [, x, y] = path.at(-1)!
  return [x, y]
}
type Options = {
  hand?: Hand
  hz?: number
  phase?: number
  start?: number
  stretch?: number
  interval?: number
  seconds?: number
  repeat?: number
  replace?: (time: number, point: Point, previous?: StrokeGuidance) => FormReading | undefined
}
function play(stroke: FormStroke, path = good[stroke], options: Options = {}) {
  const {
    hand,
    hz = 10,
    phase = 0,
    start = 4,
    stretch = 1,
    interval = 5,
    seconds = 9,
    repeat,
    replace,
  } = options
  const step = createStrokeCoach(stroke, interval)
  const frames: StrokeGuidance[] = []
  const spoken: { time: number; cue: CueId }[] = []
  const stages: string[] = []
  for (let i = 0; i < seconds * hz; i++) {
    const time = (i + phase) / hz
    const t = (time - start) / stretch
    const point = wrist(path, repeat && t > 0 ? t % repeat : t)
    const r = step(replace?.(time, point, frames.at(-1)) ?? pose(point, hand), time)
    if (r.cue) spoken.push({ time, cue: r.cue })
    if (r.form.stage !== stages.at(-1)) stages.push(r.form.stage)
    frames.push(r)
  }
  return { frames, stages, spoken, cues: spoken.map((s) => s.cue), ...frames.at(-1)!.form }
}

// A virtual player reacts to counts, with a deliberately slow voice channel.
function follow(stroke: FormStroke, hand: Hand, paths: Path[], seconds = 70) {
  const step = createStrokeCoach(stroke, 5, 'live', true)
  let go = -Infinity
  let until = 3.65
  const order: CueId[] = []
  let active = good[stroke]
  const ticks: StrokeGuidance[] = []
  for (let i = 0; i < seconds * 15; i++) {
    const t = i / 15
    const busy = t < until
    const p = go === -Infinity ? neutral : wrist(active, t - go)
    const frame = step(pose(p, hand), t, busy)
    ticks.push(frame)
    if (frame.cue) {
      assert.ok(!busy, '不能打斷上一句 ' + frame.cue)
      order.push(frame.cue)
      until = t + 2.96
      if (frame.cue === frame.form.count) {
        assert.equal(frame.cue, countCue(stroke, frame.form.attempts))
        go = t + 1.1
        active = paths[frame.form.attempts] ?? good[stroke]
      }
    }
    if (frame.form.attempts === 5) break
  }
  return { order, ticks, form: ticks.at(-1)!.form }
}
test('逐拍帶練等語音播完並且回位再報數，五種練法左右手都能完成，最後不會多報', () => {
  for (const hand of ['left', 'right'] as const) {
    for (const stroke of Object.keys(good) as FormStroke[]) {
      const { form, order, ticks } = follow(stroke, hand, [])
      const sample = guidedExamples(stroke, false)
      assert.equal(sample[0], 'guidedStart')
      assert.equal(guidedExamples(stroke, true)[0], 'guidedFull')
      assert.deepEqual(
        order.filter((x) => sample.includes(x)),
        sample.slice(1, -1),
      )
      assert.equal(countCue(stroke, 5), undefined)
      assert.equal(form.attempts, 5)
      assert.equal(form.clean, 5)
      assert.deepEqual(guidedClosing(form), ['fiveClean'])
      assert.ok(ticks.some((x) => x.form.waitingForCount))
      assert.ok(ticks.slice(0, 55).every((x) => !x.form.started))
    }
  }
})
test('逐拍模式每拍優先說一個調整，最後一拍與整組重點不會重複播放', () => {
  const ok = good.forehand
  const high = swing([0.76, 0.66], [-0.49, 0.99])
  const wrong = good.backhand
  const { form, order } = follow('forehand', 'left', [high, high, wrong, ok, ok])
  assert.equal(order.filter((x) => x === 'foreLow').length, 2)
  assert.deepEqual(guidedClosing(form), ['fiveDone', 'lastTip', 'foreLow'])
  const last = follow('forehand', 'right', [ok, ok, ok, ok, high]).form
  assert.deepEqual(guidedClosing(last), ['foreLow', 'fiveDone'])
  assert.deepEqual(guidedClosing(last, 'foreLow'), ['fiveDone'])
  const recovered = follow('forehand', 'right', [high, ok, ok, high, ok]).form
  assert.deepEqual(guidedClosing(recovered), ['fiveDone'])
  assert.deepEqual(guidedClosing(follow('forehand', 'right', [], 4).form), ['timedOut'])
})
test('匯入片段不受逐拍模式或語音的影響。沒有回位就不報下一拍', () => {
  const step = createStrokeCoach('forehand', 5, 'live', true)
  let last: StrokeGuidance | undefined
  const heard = []
  for (let i = 0; i < 180; i++) {
    const t = i / 15
    const xy = wrist(good.forehand, Math.min(1.14, t - 4))
    last = step(pose(xy), t)
    if (last.cue) heard.push(last.cue)
  }
  assert.equal(last?.form.attempts, 1)
  assert.ok(!heard.includes('countTwo'))
  const normal = createStrokeCoach('forehand', 5, 'clip')
  const paced = createStrokeCoach('forehand', 5, 'clip', true)
  for (let i = 0; i < 90; i++) {
    const t = i / 15,
      a = pose(wrist(good.forehand, t - 1))
    assert.deepEqual(normal(a, t), paced(a, t, true))
  }
})
test('持拍手在不同畫幅、尺度與位置下仍以身體為基準，左右手影像方向相反', () => {
  for (const hand of ['left', 'right'] as const) {
    for (const c of [landscape, { width: 720, height: 1280, cx: 406, cy: 840, torso: 216 }]) {
      const p = person([0.6, 0.25], hand, c)
      const a = armPosition(hand, [p], c.width, c.height)
      assert.ok('value' in a)
      close(a.x, 0.6)
      close(a.y, 0.25)
      close(a.value, 25)
      close(a.scale, c.torso)
      close(a.breadth, 0.7)
      close(a.origin.x, c.cx)
      close(a.origin.y, c.cy)
      close(a.points[3].x, c.cx + (hand === 'right' ? -0.6 : 0.6) * c.torso)
      assert.deepEqual(armPosition(hand === 'right' ? 'left' : 'right', [p], c.width, c.height), {
        issue: 'upper',
      })
    }
  }
})

test('畫面空白、多人、過遠、側身、出框與手臂位置不合理時不提供數值', () => {
  const read = (...people: Landmark[][]) => armPosition('right', people, 640, 360)
  const p = person(neutral)
  assert.deepEqual(read(), { issue: 'lost' })
  assert.deepEqual(read(p, p), { issue: 'single' })
  assert.deepEqual(armPosition('right', [p], 0, 360), { issue: 'lost' })
  assert.deepEqual(read(person(neutral, 'right', { ...landscape, torso: 40 })), { issue: 'closer' })
  const side = person(neutral)
  side[11].x = side[12].x
  assert.deepEqual(read(side), { issue: 'front' })
  const crossed = person(neutral)
  ;[crossed[23], crossed[24]] = [crossed[24], crossed[23]]
  assert.deepEqual(read(crossed), { issue: 'front' })
  for (const x of [NaN, -0.1, 0.999, 0.92]) {
    const arm = person(neutral)
    arm[16].x = x
    assert.deepEqual(read(arm), { issue: 'upper' })
  }
})

test('肩髖、手肘、手腕各自需要可信的可見度和存在度，含臨界值', () => {
  for (const i of [11, 12, 23, 24, 14, 16]) {
    for (const key of ['presence', 'visibility'] as const) {
      const p = person(neutral)
      p[i][key] = 0.58
      assert.ok('value' in armPosition('right', [p], 640, 360))
      p[i][key] = 0.579
      assert.deepEqual(armPosition('right', [p], 640, 360), {
        issue: i === 14 || i === 16 ? 'upper' : 'bothHips',
      })
    }
  }
})

test('正手發球與丁克練習，持續從另一側開始時提示方向，單一離群點除外', () => {
  const rows = [
    [0.16, 0.05],
    [-0.7, 0.04],
    [-0.61, 0.04],
    [0.1, 0.4],
    [0.2, 0.65],
    [0.23, 0.67],
  ].map(([x, y], i) => ({ x, y, t: i * 0.1 }))
  for (const stroke of ['serve', 'dink'] as const) {
    assert.equal(inspectSwing(stroke, rows, 2)?.fix, stroke === 'dink' ? 'dinkSide' : 'foreSide')
    const front = rows.map((p, i) => (i === 2 ? { ...p, x: 0.12 } : p))
    assert.equal(inspectSwing(stroke, front, 2)?.fix, undefined)
    assert.ok(inspectSwing(stroke, front, 2))
  }
})

test('比對採用畫面標示的精度，不提示已在顯示範圍內的量測', () => {
  const rows = [0.153, 0.153, 0.154, 0.3, 0.632, 0.632].map((y, i) => ({
    x: i <= 2 ? 0.65 : 0.1,
    y,
    t: i / 10,
  }))
  const r = inspectSwing('serve', rows, 2)
  assert.deepEqual(
    r?.checks.map((c) => c.observed),
    ['15%', '48%'],
  )
  assert.equal(r?.fix, undefined)
  assert.equal(
    inspectSwing(
      'serve',
      rows.map((p) => ({ ...p, y: p.y + 0.01 })),
      2,
    )?.fix,
    'serveLow',
  )
})

test('錯誤起始姿勢不會被學成標準，回正穩定後才開練', () => {
  const cases: [Point, CueId][] = [
    [[0.04, -0.07], 'readyLow'],
    [[0.04, 1.23], 'readyHigh'],
    [[-0.72, 0.23], 'centerHand'],
  ]
  for (const [bad, cue] of cases) {
    const result = play('backhand', good.backhand, {
      start: 6,
      seconds: 10,
      replace: (t) => (t < 4 ? pose(bad) : undefined),
    })
    assert.ok(result.frames.slice(0, 40).every((r) => !r.form.started && r.action === cue))
    assert.equal(result.frames[44].form.started, false)
    assert.deepEqual(result.cues, [cue, 'backStart', 'niceSwing'])
    assert.equal(result.clean, 1)
  }
  const turned = person(neutral)
  turned[11].x = 0.53
  turned[12].x = 0.47
  const reading = armPosition('right', [turned], 640, 360)
  assert.ok('value' in reading)
  assert.equal(readyFault(reading), 'front')
})

test('未就緒前已經拉拍的動作不算，第一次回到身前才可開始', () => {
  const result = play('backhand', good.backhand.slice(1))
  assert.equal(result.attempts, 0)
  assert.equal(result.clean, 0)
  assert.deepEqual(result.cues, ['centerHand', 'backStart'])
  assert.deepEqual(result.stages, ['setup', 'ready'])
})

const examples: [FormStroke, CueId, string[]][] = [
  ['forehand', 'foreStart', ['持拍側', '22%', '72%']],
  ['backhand', 'backStart', ['另一側', '22%', '72%']],
  ['serve', 'serveStart', ['-12%', '103%']],
  ['dink', 'dinkStart', ['47%', '58%', '38%']],
  ['backDink', 'backDinkStart', ['47%', '58%', '38%']],
]
for (const [stroke, begin, observed] of examples) {
  test(stroke + ' 左右手完整動作都只計一次，包含拉拍、送拍和回位', () => {
    for (const hand of ['left', 'right'] as const) {
      const result = play(stroke, good[stroke], { hand })
      assert.deepEqual(result.stages, ['setup', 'ready', 'load', 'send', 'recover', 'ready'])
      assert.deepEqual([result.attempts, result.clean, result.missed], [1, 1, 0])
      assert.deepEqual(result.errors, {})
      assert.deepEqual(result.cues, [begin, 'niceSwing'])
      assert.deepEqual(
        result.latest?.checks.map((c) => c.observed),
        observed,
      )
      assert.ok(result.frames.some((r) => r.form.feedback === 'niceSwing'))
      assert.equal(result.feedback, undefined)
    }
  })
}

test('方向、高度、上送、收拍及幅度錯誤分別給對應回饋，左右手一致', () => {
  const mistakes: [FormStroke, Path, CueId][] = [
    ['forehand', good.backhand, 'foreSide'],
    ['backhand', good.forehand, 'backSide'],
    ['dink', good.backDink, 'dinkSide'],
    ['backDink', good.dink, 'backDinkSide'],
    ['backDink', swing([-1.08, 0.24], [-0.05, 0.54]), 'dinkSmall'],
    ['backDink', swing([-0.45, 0.21], [-0.06, 1.33]), 'dinkFinish'],
    ['backDink', swing([-0.53, 0.23], [-0.05, 0.24], 0.9), 'dinkLift'],
    ['forehand', swing([0.76, 0.62], [-0.03, 1.1]), 'foreLow'],
    ['backhand', swing([-0.76, 0.62], [0.03, 1.1]), 'backLow'],
    ['forehand', swing([0.76, 0.18], [-0.03, 0.27], 0.9), 'foreLift'],
    ['backhand', swing([-0.76, 0.18], [0.03, 0.27], 0.9), 'backLift'],
    ['serve', swing([0.64, 0.33], [0.1, 1.1]), 'serveLow'],
    ['serve', swing([0.75, 0.03], [0.1, 0.29], 0.9), 'serveLift'],
    ['dink', swing([1.08, 0.24], [0.05, 0.54]), 'dinkSmall'],
    ['dink', swing([0.45, 0.21], [0.06, 1.33]), 'dinkFinish'],
    ['dink', swing([0.53, 0.23], [0.05, 0.24], 0.9), 'dinkLift'],
  ]
  for (const [stroke, path, cue] of mistakes) {
    for (const hand of ['left', 'right'] as const) {
      const r = play(stroke, path, { hand })
      assert.deepEqual([r.attempts, r.clean, r.missed], [1, 0, 0], cue)
      assert.deepEqual(r.errors, { [cue]: 1 })
      assert.equal(r.latest?.fix, cue)
      assert.deepEqual(
        r.latest?.checks.flatMap((c) => (c.fix ? [c.fix] : [])),
        [cue],
      )
      assert.deepEqual(r.cues.slice(1), [cue])
    }
  }
})

test('低位平推後短暫停拍，回預備姿勢的抬手不能抵銷丁克上送不足', () => {
  const push = swing([0.53, 0.23], [0.05, 0.24])
  const result = play('dink', push, { hz: 10 })
  assert.equal(result.latest?.fix, 'dinkLift')
  assert.deepEqual(result.errors, { dinkLift: 1 })
  assert.equal(result.clean, 0)
  assert.ok(result.latest.path.every((p) => p.t < 4 + 1.47 + 0.16))
  const lifted = play('dink', swing([0.53, 0.23], [0.05, 0.41]), { hz: 10 })
  assert.equal(lifted.clean, 1)
})

test('單格手腕突跳、靜止和微幅晃動不能拿到稱讚或動作錯誤', () => {
  for (const point of [neutral, [-0.72, 0.23], [0.14, 0.46]] as Point[]) {
    const result = play('backhand', [[0, ...neutral]], {
      replace: (time) => (time === 4 ? pose(point) : undefined),
    })
    assert.equal(result.attempts, 0)
    assert.equal(result.latest, undefined)
    assert.deepEqual(result.errors, {})
    assert.deepEqual(result.cues, ['backStart'])
  }
})

test('拉拍與收拍的單格離群點無法救回真正的高拉拍、低上送或扭轉拉拍方向', () => {
  const rows = [
    { x: -0.65, y: 0.62, t: 0 },
    { x: -0.73, y: 0.61, t: 0.1 },
    { x: 1.1, y: -0.17, t: 0.2 },
    { x: -0.59, y: 0.62, t: 0.3 },
    { x: -0.1, y: 0.66, t: 0.4 },
    { x: 0.28, y: 1.4, t: 0.5 },
    { x: 0.46, y: 0.7, t: 0.6 },
    { x: 0.51, y: 0.7, t: 0.7 },
  ]
  const r = inspectSwing('backhand', rows, 3)
  assert.equal(r?.fix, 'backLow')
  assert.deepEqual(
    r.checks.map((c) => c.fix),
    [undefined, 'backLow', 'backLift'],
  )
  assert.equal(inspectSwing('forehand', rows, 3)?.fix, 'foreSide')
  assert.equal(inspectSwing('backhand', rows.slice(2), 1), undefined)
  assert.equal(inspectSwing('backhand', rows.slice(0, 5), 3), undefined)
  assert.equal(
    inspectSwing(
      'backhand',
      rows.map((p) => ({ ...p, t: p.t / 5 })),
      3,
    ),
    undefined,
  )
})

function hiddenWrist(point: Point) {
  const p = person(point)
  p[16].visibility = 0.1
  return armPosition('right', [p], 640, 360)
}

test('短暫遮蔽可延續動作，持續遮蔽、多人入鏡或鏡頭突移必須中止並等回位', () => {
  const brief = play('backhand', good.backhand, {
    replace: (t, p) => (t === 4.8 ? hiddenWrist(p) : undefined),
  })
  assert.equal(brief.frames[48].status, 'position')
  assert.equal(brief.frames[48].value, undefined)
  assert.deepEqual([brief.attempts, brief.clean, brief.missed], [1, 1, 0])
  const interruptions: Options['replace'][] = [
    (t, p) => (t >= 4.6 && t < 5 ? hiddenWrist(p) : undefined),
    (t, p) => (t === 4.6 ? armPosition('right', [person(p), person(p)], 640, 360) : undefined),
    (t, p) =>
      t === 4.6 ? armPosition('right', [person(p, 'right', { ...landscape, cx: 190 })], 640, 360) : undefined,
    (t, p) =>
      t === 4.6
        ? armPosition('right', [person(p, 'right', { ...landscape, torso: 72 })], 640, 360)
        : undefined,
  ]
  for (const replace of interruptions) {
    const r = play('backhand', good.backhand, { replace, repeat: 3, seconds: 9 })
    assert.equal(r.frames[60].form.attempts, 0)
    assert.deepEqual([r.attempts, r.clean, r.missed], [1, 1, 1])
    assert.deepEqual(r.errors, {})
    assert.ok(r.latest && r.latest.start > 7)
  }
})

test('不連續或倒退的時間戳不能把兩段揮拍拼在一起', () => {
  for (const offset of [-0.2, -0.1, 0.8]) {
    const step = createStrokeCoach('forehand', 5)
    const frames = Array.from({ length: 80 }, (_, i) => {
      const t = i / 10
      return step(pose(wrist(good.forehand, t - 4)), i >= 46 ? (i + offset * 10) / 10 : t)
    })
    assert.equal(frames[45].form.stage, 'load')
    assert.equal(frames[46].form.stage, 'recover')
    assert.equal(frames[46].form.trail.length, 0)
    assert.equal(frames.at(-1)!.form.attempts, 0)
    assert.equal(frames.at(-1)!.form.missed, 1)
  }
})

test('五種練法在不同取樣率和起始偏移下仍各辨識一次', () => {
  for (const [stroke] of examples) {
    for (const hz of [7, 8, 9, 10, 12, 15]) {
      for (const phase of [0, 0.25, 0.5, 0.75]) {
        const r = play(stroke, good[stroke], { hz, phase })
        assert.deepEqual([r.attempts, r.clean, r.missed], [1, 1, 0], [stroke, hz, phase].join(' '))
      }
    }
  }
})

test('反手低位橫掃後才上送，慢練至三倍時間不應提早評成上送不足', () => {
  const sweep: Path = [
    [0, ...neutral],
    [0.4, -0.73, 0.22],
    [0.5, -0.61, 0.18],
    [0.68, -0.07, 0.19],
    [0.93, 0.51, 0.78],
    [1.08, 0.65, 0.91],
    [1.35, ...neutral],
  ]
  for (const stretch of [1, 2.5, 3]) {
    for (const hz of [7, 10, 15]) {
      for (const phase of [0, 0.5]) {
        const r = play('backhand', sweep, { stretch, hz, phase, seconds: 10 })
        assert.deepEqual([r.attempts, r.clean, r.missed], [1, 1, 0], [stretch, hz, phase].join(' '))
        assert.ok(r.latest && r.latest.at > 4 + stretch * 0.93)
        assert.deepEqual(r.errors, {})
      }
    }
  }
})

test('取樣速度過慢會提示原因，恢復後需重新穩定才能開始', () => {
  const step = createStrokeCoach('serve', 5)
  const states = Array.from({ length: 15 }, (_, i) => step(pose(neutral), i / 3))
  assert.ok(states.every((s) => !s.form.started))
  assert.deepEqual(
    states.flatMap((s) => (s.cue ? [s.cue] : [])),
    ['slowCamera'],
  )
  const recovered = Array.from({ length: 42 }, (_, i) => step(pose(neutral), 4.8 + i * 0.1))
  assert.ok(!recovered[3].form.started)
  assert.ok(recovered.at(-1)?.form.started)
  assert.deepEqual(
    recovered.flatMap((s) => (s.cue ? [s.cue] : [])),
    ['serveStart'],
  )
})

test('在身前來回移動仍需停穩，連續兩次看不清才發出重試提示', () => {
  const move = play('dink', [[0, ...neutral]], {
    seconds: 9,
    replace: (t) => (t < 5 ? pose([t % 1 < 0.5 ? -0.21 : 0.21, 0.5]) : undefined),
  })
  assert.deepEqual(move.cues, ['holdStill', 'dinkStart'])
  assert.equal(move.attempts, 0)
  const vertical = play('serve', swing([0.04, -0.03], neutral), { repeat: 3, seconds: 10 })
  assert.deepEqual(vertical.cues, ['serveStart', 'lostSwing'])
  assert.equal(vertical.missed, 2)
  assert.equal(vertical.attempts, 0)
})

test('快速反手只看到一格拉拍時放棄評分，不能根據收拍側糾正方向', () => {
  const quick: Path = [
    [0, ...neutral],
    [0.38, -0.7, 0.23],
    [0.51, -0.56, 0.23],
    [0.77, 0.5, 0.86],
    [0.94, 0.77, 0.97],
    [1.34, ...neutral],
  ]
  const sparse = play('backhand', quick, { hz: 7, phase: 0.5, stretch: 0.6 })
  assert.deepEqual([sparse.attempts, sparse.missed], [0, 1])
  assert.deepEqual(sparse.errors, {})
  assert.deepEqual(sparse.cues, ['backStart'])
  const visible = play('backhand', quick, { hz: 15, phase: 0.5, stretch: 0.6 })
  assert.equal(visible.clean, 1)
})

test('不回預備姿勢時不重複計次，回正後才可再揮', () => {
  const sustained = play('forehand', good.forehand.slice(0, -1))
  assert.equal(sustained.clean, 1)
  assert.equal(sustained.stage, 'recover')
  assert.equal(sustained.frames.at(-1)?.action, 'resetHand')
  const reset = play('forehand', good.forehand, { repeat: 3 })
  assert.deepEqual([reset.attempts, reset.clean, reset.missed], [2, 2, 0])
})

test('首拍的糾正語音避開開場提示，短暫掉點後仍提示一次，長時間失去追蹤時取消', () => {
  const high = swing([-0.71, 0.65], [0.61, 1.12])
  for (const missing of [0, 1, 7]) {
    const r = play('backhand', high, {
      start: 3,
      replace: (t, point, previous) => {
        const done = previous?.form.latest?.at
        if (done && t - done < (missing + 0.5) / 10) return hiddenWrist(point)
      },
    })
    assert.deepEqual(r.errors, { backLow: 1 })
    assert.equal(r.attempts, 1)
    if (missing === 7) assert.deepEqual(r.cues, ['backStart'])
    else {
      assert.deepEqual(r.cues, ['backStart', 'backLow'])
      assert.ok(r.spoken[1].time - r.spoken[0].time >= 2.7)
      assert.ok(r.spoken[1].time > r.latest!.at)
    }
  }
})

test('上一拍有修正建議且這次符合全部項目，才針對改善給予台灣華語回饋', () => {
  for (const hand of ['left', 'right'] as const) {
    for (const stroke of ['forehand', 'backhand'] as const) {
      const sign = stroke === 'forehand' ? 1 : -1
      for (const fault of ['low', 'side'] as const) {
        const bad = swing(
          [0.76 * sign * (fault === 'low' ? 1 : -1), fault === 'low' ? 0.66 : 0.22],
          [-0.49 * sign, 0.99],
        )
        const path: Path = [
          ...bad,
          ...good[stroke].map(([t, x, y]) => [t + 4, x, y] as [number, number, number]),
        ]
        const result = play(stroke, path, { hand, seconds: 13 })
        const key = fault === 'low' ? 'matchLow' : 'recovered'
        assert.deepEqual(
          result.recent.map((p) => p.praise),
          [undefined, key],
        )
        assert.equal(result.cues.at(-1), key)
        assert.equal(result.clean, 1)
      }
    }
  }
})

test('每球都記錄結果，語音糾正依所選間隔節流，稱讚的間隔更長', () => {
  for (const interval of [5, 8]) {
    const options = { interval, repeat: 2, seconds: 24 }
    const wrong = play('backhand', good.forehand, options)
    const correct = play('backhand', good.backhand, options)
    assert.deepEqual(wrong.errors, { backSide: 10 })
    assert.equal(correct.clean, 10)
    for (const [r, cue, min] of [
      [wrong, 'backSide', interval],
      [correct, 'niceSwing', interval === 5 ? 12 : 16],
    ] as const) {
      assert.equal(r.cues[0], 'backStart')
      const notices = r.spoken.slice(1)
      assert.ok(notices.length >= 2 && notices.length < r.attempts)
      for (const [i, event] of notices.entries()) {
        assert.equal(event.cue, cue)
        if (i) assert.ok(event.time - notices[i - 1].time >= min)
      }
    }
  }
})
