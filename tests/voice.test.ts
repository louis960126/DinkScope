import test from 'node:test'
import assert from 'node:assert/strict'
import { packVoice, parseVoice, voiceWave, voiceRate } from '../src/voice'
test('PCM backup restores only signed mono samples and rebuilds a fixed WAV header', async () => {
  const pcm = packVoice(new Float32Array([-2, 0, 0.5, 2]))
  const [v] = parseVoice([{ pcm, time: 1, url: 'bad' }], 2)
  assert.deepEqual(v, { pcm, time: 1 })
  const wave = await voiceWave(v).arrayBuffer(),
    view = new DataView(wave)
  assert.equal(view.getUint32(24, true), voiceRate)
  assert.equal(view.getUint32(40, true), 8)
  assert.deepEqual(
    [44, 46, 48, 50].map((i) => view.getInt16(i, true)),
    [-32767, 0, 16384, 32767],
  )
})
test('voice restoration rejects malformed PCM, timestamps and over-limit items', () => {
  const good = { time: 0, pcm: 'AAA=' }
  assert.deepEqual(parseVoice(undefined, 1), [])
  for (const raw of [
    [{ ...good, time: 2 }],
    [{ ...good, time: NaN }],
    ...['A===', 'AAAA', 'AAAA\n', 'AA==', 'blob:test', 'A'.repeat(1280004)].map((pcm) => [{ pcm, time: 0 }]),
    Array(5).fill(good),
  ])
    assert.throws(() => parseVoice(raw, 1))
})
