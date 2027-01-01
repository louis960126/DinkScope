import { createBallTracker } from '../src/matchBall.ts'
import { findBall, displayedBall } from '../src/ballAssist.ts'
import { readSync } from 'node:fs'
function read(n) {
  const view = Buffer.allocUnsafe(n)
  for (let i = 0; i < n;) {
    const count = readSync(0, view, i, n - i)
    if (!count) {
      if (!i) return null
      throw Error('short read')
    }
    i += count
  }
  return view
}
let tracker,
  reference,
  probes = []
function flush() {
  const points = tracker?.finish([]).points ?? []
  for (const { key, time, guess } of probes) {
    const b = displayedBall(points, time)
    const base = b ? [b.x, b.y] : null
    console.log(JSON.stringify({ key, base, guess, assisted: base ?? guess }))
  }
  probes = []
}
for (;;) {
  const head = read(4)
  if (!head) break
  const { first, config, width, height, time, key, w, h, ref } = JSON.parse(read(head.readUInt32LE(0)))
  if (ref) {
    reference = { width: w, height: h, data: read(w * h * 4) }
    continue
  }
  if (first) {
    flush()
    tracker = config ? createBallTracker(config) : null
  }
  if (tracker) tracker.push(time, { width, height, data: read(width * height * 4) })
  if (key != null) {
    const p = findBall({ width: w, height: h, data: read(w * h * 4) }, tracker ? reference : undefined)
    probes.push({ key, time, guess: p ? [p.x, p.y] : null })
  }
}
flush()
