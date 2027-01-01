import { test } from 'node:test'
import assert from 'node:assert/strict'
import { replayClock, replayIndex, replayMoment, replayTracks, snapReplay } from '../src/replayTimeline'
import type { MatchData } from '../src/matchTypes'

const e = { x: 0.5, y: 0.5, score: 1 }
const data: MatchData = {
  width: 720,
  height: 480,
  format: 'singles',
  start: 20,
  end: 30,
  points: [],
  lineups: [],
  events: [
    { ...e, kind: 'hit', time: 21, id: 1 },
    { ...e, kind: 'bounce', time: 22 },
    { ...e, kind: 'hit', time: 23, id: 3, manual: true },
  ],
  speeds: [{ start: 21, end: 22, score: 0.9, pixelsPerSecond: 310 }],
}
test('Replay clock carries at minute boundaries', () => {
  assert.equal(replayClock(59.997), '01:00.00')
  assert.equal(replayClock(3600.042), '60:00.04')
})
test('Replay navigation respects original times, manual hits, and missing speeds', () => {
  const i = replayIndex(data)
  assert.equal(replayMoment(i, 20.999).hit, undefined)
  assert.equal(replayMoment(i, 20).previous, undefined)
  assert.equal(replayMoment(i, 21).next, 23)
  assert.equal(replayMoment(i, 21).speed?.pixelsPerSecond, 310)
  assert.equal(replayMoment(i, 22).bounce?.time, 22)
  assert.equal(replayMoment(i, 22.01).speed, undefined)
  assert.equal(replayMoment(i, 23).previous, 21)
  assert.equal(replayMoment(i, 23).count, 2)
  assert.equal(replayMoment(i, 23).hit?.manual, true)
  assert.equal(replayMoment(i, 23).next, undefined)
  assert.equal(replayMoment(replayIndex({ ...data, events: [] }), 23).hit, undefined)
})
test('Time strip aligns peaks with non-zero source offsets and favours confirmed event times on tap', () => {
  const wave = { start: 20, end: 30, peaks: Float32Array.of(1, 0), transients: [21.02, 25] }
  const tracks = replayTracks(data, wave)
  assert.equal(tracks.hits, 'M120 8V54M360 8V54')
  assert.equal(tracks.bounces, 'M240 8V54')
  assert.match(tracks.accents, /M600 48/)
  assert.equal(snapReplay(data.events, [{ time: 21.02 }], 21.02, 10, 340), 21)
  assert.equal(snapReplay(data.events, [{ time: 25 }], 25.03, 10, 340), 25)
  assert.equal(snapReplay(data.events, [], 21.21, 600, 340), 21.21)
})
