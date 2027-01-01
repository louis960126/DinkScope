import { readAacIndex } from './frameIndex'
/** Peaks span [start, end) in equal bins. Transients are sound peaks in source seconds, not hits. */
export type Impact = { time: number; strength: number }
export type MatchWave = { start: number; end: number; peaks: Float32Array; transients: number[] }
type SoundAnalysis = MatchWave & { impacts: Impact[] }

// Web Audio decodes the entire container, even when reviewing a short interval.
const maxBytes = 64 * 1024 * 1024
const maxSeconds = 120
const sampleRate = 16000

export function summarize(audio: AudioBuffer, start: number, end: number): SoundAnalysis {
  const rate = audio.sampleRate
  const first = Math.ceil(start * rate)
  const stop = Math.ceil(end * rate)
  const last = Math.min(audio.length, stop)
  const span = end - start
  const peaks = new Float32Array(Math.min(1800, Math.ceil(span * 50)))
  // Keep a separate 10 ms envelope for short attacks, independent of display resolution.
  const step = Math.round(rate / 100)
  const attacks = new Float32Array(Math.max(0, Math.ceil((last - first) / step)))
  const times = new Float64Array(attacks.length)
  let loudest = 0
  for (let c = 0; c < audio.numberOfChannels; c++) {
    // Do not mix down stereo. Opposite phases could otherwise erase an impact.
    const samples = audio.getChannelData(c)
    for (let i = first; i < last; i++) {
      const value = Math.abs(samples[i])
      if (!Number.isFinite(value)) continue
      const bin = Math.floor(((i - first) * peaks.length) / (stop - first))
      if (value > peaks[bin]) peaks[bin] = value
      if (value > loudest) loudest = value
      // Emphasize sudden changes over low-frequency background rumble.
      const change = i === first ? 0 : Math.abs(samples[i] - samples[i - 1])
      const attack = value + change
      const j = Math.floor((i - first) / step)
      if (attack > attacks[j]) {
        attacks[j] = attack
        times[j] = i / rate
      }
    }
  }
  if (loudest < 0.0001) throw Error('這段影片沒有可辨識的聲音。')
  for (let i = 0; i < peaks.length; i++) peaks[i] = Math.sqrt(peaks[i] / loudest)

  // Compare a peak to its surroundings, leaving a gap for the sound to decay.
  const candidates: { time: number; score: number }[] = []
  for (let i = 1; i + 1 < attacks.length; i++) {
    const peak = attacks[i]
    if (peak < loudest * 0.1 || peak <= attacks[i - 1] || peak < attacks[i + 1]) continue
    let total = 0
    let count = 0
    for (let j = Math.max(0, i - 12); j <= Math.min(attacks.length - 1, i + 12); j++) {
      if (Math.abs(i - j) < 4) continue
      total += attacks[j]
      count++
    }
    if (count && peak > (total / count) * 2.2)
      candidates.push({ time: times[i], score: peak - total / count })
  }
  const impacts: Impact[] = []
  for (const p of candidates.sort((a, b) => b.score - a.score)) {
    if (impacts.every((t) => Math.abs(t.time - p.time) >= 0.16))
      impacts.push({ time: p.time, strength: Math.min(1, p.score / loudest) })
    if (impacts.length >= Math.min(480, Math.ceil(span * 2))) break
  }
  const transients = impacts
    .slice(0, Math.min(64, Math.ceil(span * 1.5)))
    .map((p) => p.time)
    .sort((a, b) => a - b)
  return { start, end, peaks, transients, impacts: impacts.sort((a, b) => a.time - b.time) }
}

export async function readMatchWave(
  file: Blob,
  start: number,
  end: number,
  signal: AbortSignal,
  sourceDuration: number,
): Promise<SoundAnalysis> {
  signal.throwIfAborted()
  if (!(
    Number.isFinite(sourceDuration) &&
    sourceDuration > 0 &&
    start >= 0 &&
    end > start &&
    end <= sourceDuration + 0.001
  ))
    throw Error('請先選取有效的影片時間範圍。')
  if (file.size > maxBytes || sourceDuration > maxSeconds)
    throw Error('請先將原片裁成 2 分鐘、64 MB 以內的短片，再讀取聲音。')
  if (typeof OfflineAudioContext === 'undefined') throw Error('此裝置不支援讀取音訊波形。')
  let audio: AudioBuffer
  try {
    const bytes = await file.arrayBuffer()
    signal.throwIfAborted()
    audio = await new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(bytes)
  } catch {
    signal.throwIfAborted()
    throw Error('找不到音軌或無法解碼，請改用含 AAC 音訊的 MP4。')
  }
  signal.throwIfAborted()
  // Decoded audio doesn't expose the track's container start offset. Avoid showing
  // a misleading alignment if the two tracks have materially different lengths.
  if (Math.abs(audio.duration - sourceDuration) > 0.25) throw Error('音軌與影片長度不一致，無法對齊波形。')
  return summarize(audio, start, end)
}

// Repeated drum attacks can overwhelm a court recording. Suppress a peak only when
// several other attacks land on its own grid, not merely at a similar volume.
export function irregularPeaks(peaks: readonly Impact[]) {
  return peaks.filter(({ time }, i) => {
    const near = (t: number, tol: number) => {
      let a = 0,
        b = peaks.length
      while (a < b) {
        const m = (a + b) >>> 1
        if (peaks[m].time < t - tol) a = m + 1
        else b = m
      }
      return a < peaks.length && peaks[a].time <= t + tol
    }
    for (let j = Math.max(0, i - 6); j <= Math.min(peaks.length - 1, i + 6); j++) {
      const dt = Math.abs(peaks[j].time - time)
      if (dt < 0.14 || dt > 1.6) continue
      for (let k = 1; k <= 5; k++) {
        const period = dt / k
        if (period < 0.14 || period > 0.68) continue
        let n = 0,
          samePhase = 0
        for (let m = -10; m <= 10; m++)
          if (m && near(time + m * period, 0.012 + 0.001 * Math.abs(m))) {
            n++
            // Don't reject a lone off-beat hit just because alternate grid slots are filled.
            if (m % 2 === 0) samePhase++
          }
        if (n >= 7 && samePhase >= 1) return false
      }
    }
    return true
  })
}

// Read only the chosen AAC packets. ADTS lets the system decoder consume a bounded
// slice without allocating a full video buffer or uploading the original file.
async function aacSlice(file: Blob, start: number, end: number, duration: number, signal: AbortSignal) {
  const { starts, lengths, rate, delay, channels, freq } = await readAacIndex(file, duration, signal)
  const first = Math.max(0, Math.floor((start * rate + delay) / 1024) - 4)
  const stop = Math.min(starts.length, Math.ceil((end * rate + delay) / 1024) + 1)
  let size = 0
  for (let i = first; i < stop; i++) {
    if (lengths[i] > 8184) throw Error('無法讀取 AAC 封包。')
    size += lengths[i] + 7
  }
  if (size <= 0 || size > 12 * 1024 * 1024) throw Error('音軌過大。')
  const out = new Uint8Array(size)
  let n = 0
  for (let a = first; a < stop;) {
    signal.throwIfAborted()
    let b = a + 1
    while (b < stop && starts[b] + lengths[b] - starts[a] <= 1024 * 1024) b++
    const chunk = new Uint8Array(await file.slice(starts[a], starts[b - 1] + lengths[b - 1]).arrayBuffer())
    for (let i = a; i < b; i++) {
      const l = lengths[i] + 7,
        x = starts[i] - starts[a]
      out.set(
        [
          255,
          241,
          64 | (freq << 2) | (channels >> 2),
          ((channels & 3) << 6) | (l >> 11),
          l >> 3,
          ((l & 7) << 5) | 31,
          252,
        ],
        n,
      )
      out.set(chunk.subarray(x, x + lengths[i]), n + 7)
      n += l
    }
    a = b
  }
  signal.throwIfAborted()
  const audio = await new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(out.buffer)
  signal.throwIfAborted()
  if (Math.abs(audio.duration - ((stop - first) * 1024) / rate) > 0.05) throw Error('音軌時間不符。')
  return { audio, offset: (first * 1024 - delay) / rate }
}
export async function readImpactTimes(
  file: Blob,
  start: number,
  end: number,
  signal: AbortSignal,
  duration: number,
) {
  if (end - start > maxSeconds || start < 0 || end <= start || end > duration + 0.001)
    throw Error('請選取 2 分鐘以內的片段。')
  signal.throwIfAborted()
  if (file.size <= maxBytes && duration <= maxSeconds)
    return irregularPeaks((await readMatchWave(file, start, end, signal, duration)).impacts)
  const { audio, offset } = await aacSlice(file, start, end, duration, signal)
  return irregularPeaks(summarize(audio, start - offset, end - offset).impacts).map((p) => ({
    ...p,
    time: p.time + offset,
  }))
}
