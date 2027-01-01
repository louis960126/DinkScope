import { closest, lowerTime } from './matchReview'
import type { BallEvent, MatchData } from './matchTypes'
import type { MatchWave } from './matchAudio'

export function replayClock(seconds: number) {
  const n = Math.round(Math.max(0, seconds) * 100)
  return (
    [Math.floor(n / 6000), Math.floor(n / 100) % 60].map((s) => String(s).padStart(2, '0')).join(':') +
    '.' +
    String(n % 100).padStart(2, '0')
  )
}

export function replayIndex(data: MatchData) {
  const hits = data.events.filter((e) => e.kind === 'hit')
  const bounces = data.events.filter((e) => e.kind === 'bounce')
  const speeds = data.speeds.map((s) => ({ ...s, time: s.start }))
  return { hits, bounces, speeds }
}

export function replayMoment(index: ReturnType<typeof replayIndex>, time: number) {
  const { hits, bounces, speeds } = index
  // Retain the last registered event, never anticipate an upcoming hit.
  const count = lowerTime(hits, time + 0.00001)
  const speed = speeds[lowerTime(speeds, time + 0.00001) - 1]
  return {
    count,
    hit: hits[count - 1] as BallEvent | undefined,
    bounce: bounces[lowerTime(bounces, time + 0.00001) - 1] as BallEvent | undefined,
    speed: speed && speed.end >= time ? speed : undefined,
    previous: hits[lowerTime(hits, time - 0.003) - 1]?.time,
    next: hits[lowerTime(hits, time + 0.003)]?.time,
  }
}

// A tap near a marker selects the measured time. Dragging and keyboard input
// remain continuous, even for dense footage and long recordings.
export function snapReplay(
  events: BallEvent[],
  peaks: { time: number }[],
  time: number,
  span: number,
  width: number,
) {
  const within = Math.min(0.2, (span * 10) / Math.max(1, width))
  return closest(events, time, within)?.time ?? closest(peaks, time, within)?.time ?? time
}

// The time cursor moves every frame. Only rebuild SVG paths for a new recording or edit.
export function replayTracks(data: MatchData, wave?: MatchWave) {
  const x = (t: number) => Math.round(((1200 * (t - data.start)) / (data.end - data.start)) * 10) / 10
  const stems = (rows: BallEvent[]) =>
    [...new Set(rows.map((e) => x(e.time)))].map((p) => 'M' + p + ' 8V54').join('')
  const peaks = wave
    ? Array.from(wave.peaks, (a, i) => {
        const pos = ((i + 0.5) * 1200) / wave.peaks.length
        const h = Math.round(a * 18)
        return 'M' + pos.toFixed(1) + ' ' + (31 - h) + 'v' + h * 2
      }).join('')
    : ''
  return {
    hits: stems(data.events.filter((e) => e.kind === 'hit')),
    bounces: stems(data.events.filter((e) => e.kind === 'bounce')),
    peaks,
    accents: wave?.transients.map((t) => 'M' + x(t) + ' 48v7').join('') ?? '',
  }
}
