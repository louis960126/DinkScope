import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  analyzeMotion,
  strokeLabels,
  type MotionOptions,
  type MotionReport,
  type Landmark,
  type PoseFrame,
  type Stroke,
} from '../src/motion.ts'

const options: MotionOptions = { width: 1280, height: 720, view: 'side', hand: 'right', stroke: 'dink' }
const read = (report: MotionReport, id: string) => report.metrics.find((m) => m.id === id)

// Analytic fixtures, with 200 px trunk and a start time intentionally far from zero.
function pose(i: number, front = false): Landmark[] {
  const points: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }))
  const set = (n: number, x: number, y: number) => {
    points[n] = { x: x / options.width, y: y / options.height, visibility: 0.99, presence: 0.98 }
  }
  set(12, 600, 140)
  set(24, 600, 340)
  set(11, front ? 460 : 580, 140)
  set(23, front ? 460 : 580, 340)
  set(14, 600, 240)
  set(16, 700, 240 - 6 * i)
  set(13, 560, 220)
  set(15, 470, 250)
  set(26, 600 + i * 4, 480)
  set(28, 600, 620)
  set(25, 520, 480)
  set(27, front ? 460 - i * 7 : 580, 620)
  return points
}

function sample(edit?: (points: Landmark[], i: number) => void, n = 21, front = false) {
  return Array.from({ length: n }, (_, i) => {
    const landmarks = pose(i, front)
    edit?.(landmarks, i)
    return { time: 70 + i * 0.1, landmarks }
  })
}

test('real sample times, symmetric quantiles, axis correction and independent derivative', () => {
  const frames = sample()
  const report = analyzeMotion(frames, options)
  assert.equal(report.status, 'ok')
  assert.equal(report.coverage, 1)
  assert.equal(report.duration, 2)
  assert.equal(read(report, 'wristVertical')?.value, 48)
  assert.equal(read(report, 'wristRate')?.coverage, 17 / 21)
  assert.equal(read(report, 'wristRate')?.value, 0.3) // 60 px / 200 px / s
  assert.equal(read(report, 'knee')?.value, Math.round((2 * Math.atan2(72, 140) * 180) / Math.PI))
  assert.equal(read(report, 'thigh')?.value, 27)
  assert.equal(read(report, 'knee')?.time, frames[18]!.time)
  assert.equal(read(report, 'stance'), undefined)
  assert.ok(report.markers.length >= 2 && report.cues.length === 2)
  assert.match(report.cues[0]!.detail, /這一幀持拍側屈膝約 54°，0.4 秒前約 44°/)
  for (const { time } of [...report.markers, ...report.metrics, ...report.cues]) {
    assert.ok(frames.some((f) => f.time === time))
  }
  assert.ok(report.markers.every((m, i, all) => !i || m.time - all[i - 1]!.time >= 0.15))
})

test('the synchronized lower-body observation never spans an invisible frame', () => {
  const broken = sample((p, i) => {
    if (i === 16) p[26]!.visibility = 0
  })
  const report = analyzeMotion(broken, options)
  assert.equal(report.status, 'ok')
  assert.equal(report.cues.length, 2)
  assert.ok(!report.cues[0]!.detail.includes('這一幀'))
})

test('precision survives portrait canvas, resizing and translation', () => {
  const frames = sample()
  const base = analyzeMotion(frames, options)
  const portrait = { ...options, width: 720, height: 1280 }
  const changed = sample((points, i) => {
    for (const p of points) {
      p.x = ((p.x * options.width - 300 + 3 * i) * 1.25) / portrait.width
      p.y = ((p.y * options.height + 30 + i) * 1.25) / portrait.height
    }
  })
  const alt = analyzeMotion(changed, portrait)
  assert.equal(alt.status, 'ok')
  for (const m of base.metrics) assert.equal(read(alt, m.id)?.value, m.value, m.id)
})

test('the chosen anatomical hand controls which joints are observed', () => {
  const frames = sample()
  const left = analyzeMotion(frames, { ...options, hand: 'left' })
  assert.equal(left.status, 'limited')
  assert.equal(read(left, 'wristVertical')?.value, 0)
  assert.equal(read(left, 'wristRate'), undefined)
  assert.deepEqual([left.cues, left.markers], [[], []])
  const mirrored = sample((points) => {
    for (const index of [11, 13, 15, 23, 25, 27]) {
      const other = points[index + 1]!
      points[index + 1] = points[index]!
      points[index] = other
    }
    for (const p of points) p.x = 1 - p.x
  })
  const mirror = analyzeMotion(mirrored, { ...options, hand: 'left' })
  assert.equal(read(mirror, 'knee')?.value, 54)
  assert.equal(read(mirror, 'wristVertical')?.value, 48)
})

test('front and rear observe base and lateral shift, never flexion or elbow', () => {
  for (const view of ['front', 'back'] as const) {
    const report = analyzeMotion(sample(undefined, 21, true), { ...options, view, stroke: 'footwork' })
    assert.equal(report.status, 'ok')
    assert.deepEqual(
      report.metrics.map((m) => m.id),
      ['stance', 'offset', 'tilt'],
    )
    assert.equal(read(report, 'stance')?.value, 1.1)
    assert.equal(read(report, 'offset')?.value, 0.45)
    assert.ok(report.cues[0]!.title.includes('腳步'))
    assert.ok(report.markers.every((m) => !m.label.includes('手腕')))
    const shifted = sample(
      (p, i) => {
        p[27]!.x = (460 - 4 * i) / options.width
        p[28]!.x = (600 - 4 * i) / options.width
      },
      21,
      true,
    )
    const lateral = analyzeMotion(shifted, { ...options, view, stroke: 'footwork' })
    assert.equal(lateral.markers[0]!.label, '髖部偏移較多')
    assert.ok(lateral.cues.every((c) => !c.title.includes('收窄')))
  }
})

test('inconsistent camera view disables ambiguous angle measurements', () => {
  const report = analyzeMotion(sample(undefined, 21, true), options)
  assert.equal(report.status, 'limited')
  assert.ok(report.warnings.some((s) => s.includes('方向')))
  assert.equal(read(report, 'knee'), undefined)
  assert.equal(read(report, 'elbow'), undefined)
  assert.ok(read(report, 'wristVertical'))
})

test('all seven contexts give specific drills, overhead has relative high point', () => {
  const strokes = Object.keys(strokeLabels) as Stroke[]
  const details = strokes.map((stroke) => {
    const report = analyzeMotion(sample(), { ...options, stroke })
    assert.equal(report.status, 'ok', stroke)
    assert.equal(!!read(report, 'wristHigh'), stroke === 'overhead')
    assert.ok(report.cues[0]!.drill.length > 8)
    return report.cues[0]!.drill
  })
  assert.equal(new Set(details).size, strokes.length)
})

test('missing arms do not zero-fill positions or enter the wrist rate', () => {
  const frames = sample((p, i) => {
    if (i % 4 === 0) p[16]!.visibility = 0.59
  })
  const report = analyzeMotion(frames, options)
  assert.equal(read(report, 'wristRate'), undefined)
  assert.equal(read(report, 'wristVertical')?.coverage, 15 / 21)
  for (const defect of [{ presence: 0.2 }, { x: -0.1 }, { x: NaN }, { visibility: Infinity }]) {
    const partial = analyzeMotion(
      sample((p) => Object.assign(p[16]!, defect)),
      options,
    )
    assert.equal(partial.status, 'limited')
    assert.equal(read(partial, 'wristVertical'), undefined)
    assert.ok(read(partial, 'knee'))
    assert.ok(partial.markers.every((m) => !m.label.includes('手腕')))
    assert.ok(partial.cues.every((c) => !c.title.includes('丁克')))
  }
})

test('partial frame loss and absent visibility are explicit warnings', () => {
  const frames: PoseFrame[] = sample()
  for (let i = 0; i < 5; i++) frames[i]!.landmarks = null
  const report = analyzeMotion(frames, options)
  assert.equal(report.status, 'limited')
  assert.equal(report.coverage, 16 / 21)
  assert.equal(report.usableFrames, 16)
  const noScore = analyzeMotion(
    sample((p) => {
      delete p[16]!.visibility
    }),
    options,
  )
  assert.equal(noScore.status, 'limited')
  assert.ok(noScore.warnings.some((w) => w.includes('可見度')))
})

test('insufficient and implausible tracks withhold metrics, cues and landmarks', () => {
  const cases: PoseFrame[][] = [
    [],
    sample(undefined, 5),
    sample().map((f) => ({ ...f, time: 1 })),
    sample().map((f) => ({ ...f, time: 4 * f.time })),
    sample().map((f, i) => (i >= 10 ? { ...f, landmarks: null } : f)),
    sample((p) => {
      p.length = 32
    }),
    sample((p) => {
      p[12]!.visibility = 0.59
    }),
    sample((p) => {
      p[24]!.y = p[12]!.y + 0.01
    }),
    sample((p, i) => {
      if (i >= 12) for (const landmark of p) landmark.x += 0.32
    }),
  ]
  for (const frames of cases) {
    const r = analyzeMotion(frames, options)
    assert.equal(r.status, 'insufficient')
    assert.ok(r.warnings.length)
    assert.deepEqual([r.markers, r.cues, r.metrics], [[], [], []])
  }
  assert.equal(analyzeMotion(sample(), { ...options, width: 0 }).status, 'insufficient')
})

test('sorting, duplicate suppression, no mutation and a one-frame tracking error', () => {
  const frames = sample().reverse()
  const noisy = [...frames, frames[0]!, { ...frames[0]!, time: Infinity }, { ...frames[0]!, time: -2 }]
  const copy = structuredClone(noisy)
  const report = analyzeMotion(noisy, options)
  assert.deepEqual(copy, noisy)
  assert.equal(report.status, 'limited')
  assert.equal(report.totalFrames, 21)
  assert.deepEqual(report.metrics, analyzeMotion(frames, options).metrics)
  const brief = sample((p, i) => {
    p[16]!.y = i === 2 ? 0 : 0.33
    p[26]!.x = p[24]!.x
  }, 6)
  const spike = analyzeMotion(brief, options)
  assert.equal(spike.status, 'limited')
  assert.deepEqual(spike.cues, [])
  assert.deepEqual(spike.markers, [])
})
