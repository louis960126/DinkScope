import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readMatchWave, irregularPeaks, readImpactTimes } from '../src/matchAudio.ts'

const rate = 16000
const clip = () => new File(['local'], 'match.mp4')
const signal = () => new AbortController().signal

function mockDecoder(t: TestContext, channels: Float32Array[], onDecode?: () => void) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'OfflineAudioContext')
  class Decoder {
    constructor(count: number, size: number, sampleRate: number) {
      assert.deepEqual([count, size, sampleRate], [1, 1, rate])
    }
    async decodeAudioData() {
      onDecode?.()
      const length = channels[0].length
      return {
        sampleRate: rate,
        numberOfChannels: channels.length,
        getChannelData: (index: number) => channels[index],
        length,
        duration: length / rate,
      }
    }
  }
  Object.defineProperty(globalThis, 'OfflineAudioContext', { configurable: true, value: Decoder })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'OfflineAudioContext', original)
    else Reflect.deleteProperty(globalThis, 'OfflineAudioContext')
  })
}

test('waveform uses just the selected seconds and preserves original times and opposite stereo phases', async (t) => {
  const left = new Float32Array(rate * 4)
  left[rate / 2] = 1
  left[rate * 1.25] = 0.25
  left[rate * 2.5] = 0.5
  left[rate * 3] = 1
  mockDecoder(t, [left, left.map((x) => -x)])
  const result = await readMatchWave(clip(), 1, 3, signal(), 4)
  assert.deepEqual([result.start, result.end], [1, 3])
  assert.deepEqual(result.transients, [1.25, 2.5])
  assert.ok(result.peaks.every((p) => p >= 0 && p <= 1))
  assert.equal(Math.max(...result.peaks), 1)
  assert.equal(result.peaks.filter((p) => p > 0).length, 2)
})

test('merges nearby peaks, rejects sustained noise, and limits marker and waveform density', async (t) => {
  const samples = new Float32Array(rate * 120).fill(0.05)
  samples[rate * 1.125] = 0.3
  samples[rate * 1.25] = 0.5
  for (let i = 3; i < 120; i++) samples[rate * i] = 0.65
  mockDecoder(t, [samples])
  assert.deepEqual((await readMatchWave(clip(), 0, 1, signal(), 120)).transients, [])
  assert.deepEqual((await readMatchWave(clip(), 1, 2, signal(), 120)).transients, [1.25])
  const all = await readMatchWave(clip(), 0, 120, signal(), 120)
  assert.equal(all.peaks.length, 1800)
  assert.equal(all.transients.length, 64)
  assert.ok(all.transients.every((x, i) => !i || x - all.transients[i - 1] >= 0.16))
})

test('rejects oversized files, long sources, bogus ranges and cancellation before allocating', async (t) => {
  const file = clip()
  const read = t.mock.method(file, 'arrayBuffer')
  await assert.rejects(readMatchWave(file, 2, 4, signal(), 300), /2 分鐘/)
  await assert.rejects(readMatchWave(file, -1, 2, signal(), 4), /時間範圍/)
  await assert.rejects(readMatchWave(file, 2, 3, signal(), NaN), /時間範圍/)
  await assert.rejects(readMatchWave(file, 0, 3, signal(), 1), /時間範圍/)
  await assert.rejects(readMatchWave(file, 0, 2, AbortSignal.abort(), 4), { name: 'AbortError' })
  Object.defineProperty(file, 'size', { value: 64 * 1024 * 1024 + 1 })
  await assert.rejects(readMatchWave(file, 0, 2, signal(), 4), /64 MB/)
  assert.equal(read.mock.callCount(), 0)
})

test('silent and badly misaligned tracks have distinct failures', async (t) => {
  mockDecoder(t, [new Float32Array(rate)])
  await assert.rejects(readMatchWave(clip(), 0, 1, signal(), 1), /聲音/)
  await assert.rejects(readMatchWave(clip(), 0, 1, signal(), 4), /無法對齊/)
})

test('an unreadable audio track returns a local error', async (t) => {
  mockDecoder(t, [], () => {
    throw Error('container')
  })
  await assert.rejects(readMatchWave(clip(), 0, 1, signal(), 1), /音軌/)
})

test('cancelling while decoding discards the result', async (t) => {
  const controller = new AbortController()
  mockDecoder(t, [new Float32Array(rate)], () => controller.abort())
  await assert.rejects(readMatchWave(clip(), 0, 1, controller.signal, 1), { name: 'AbortError' })
})
test('regular percussion gives no support while an isolated off-beat impact remains', () => {
  const pulse = Array.from({ length: 19 }, (_, i) => ({ time: i * 0.24, strength: 0.7 }))
  const offBeat = { time: 1.08, strength: 0.8 }
  assert.deepEqual(irregularPeaks([...pulse, offBeat].sort((a, b) => a.time - b.time)), [offBeat])
})
test('long clips and aborted reads never decode entire containers', async (t) => {
  const f = clip(),
    read = t.mock.method(f, 'arrayBuffer')
  await assert.rejects(readImpactTimes(f, 0, 121, signal(), 122), /2 分鐘/)
  await assert.rejects(readImpactTimes(f, 0, 4, AbortSignal.abort(), 130), { name: 'AbortError' })
  await assert.rejects(readImpactTimes(f, 0, 4, signal(), 130))
  assert.equal(read.mock.callCount(), 0)
})
