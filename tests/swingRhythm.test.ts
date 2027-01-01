import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { countCue } from '../src/guidedSet'
import { beatWords, rhythmAt, rhythmSchedule } from '../src/swingRhythm'

const strokes = ['forehand', 'backhand', 'serve', 'dink', 'backDink'] as const

test('four steps per swing with a separate ready interval and an explicit return', () => {
  for (const stroke of strokes) {
    const words = rhythmSchedule(stroke, 'words')
    const numbers = rhythmSchedule(stroke, 'numbers')
    assert.equal(words.length, 20)
    assert.deepEqual(rhythmSchedule(stroke, 'off'), [])
    assert.deepEqual(
      numbers.map((c) => c.at),
      words.map((c) => c.at),
    )
    for (let i = 0; i < 5; i++) {
      const group = words.slice(i * 4, i * 4 + 4)
      assert.deepEqual(
        group.map((c) => beatWords[c.key]),
        [
          stroke === 'serve' ? '放低' : '拉拍',
          '擊球',
          stroke === 'dink' || stroke === 'backDink' ? '輕推' : '送拍',
          '回位',
        ],
      )
      assert.equal(
        numbers
          .slice(i * 4, i * 4 + 4)
          .map((c) => beatWords[c.key])
          .join(''),
        '一二三四',
      )
      assert.deepEqual(rhythmAt(i * 6), { swing: i + 1, step: 0, frame: 0 })
      for (const [j, { at }] of group.entries()) {
        assert.equal(Math.round(at * 1000), i * 6000 + 1800 + j * 1000)
        assert.equal(rhythmAt(at - 0.001).step, j)
        assert.deepEqual(rhythmAt(at), { swing: i + 1, step: j + 1, frame: (j + 1) % 4 })
      }
    }
  }
  for (const t of [-9, -0.001, 30, 33]) assert.deepEqual(rhythmAt(t), { swing: 0, step: 0, frame: 0 })
})

test('all ten recorded beats and five-swing announcements fit their PCM slots', () => {
  function duration(file: string) {
    const wav = readFileSync(file)
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wav.readUInt32LE(4), wav.length - 8)
    assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ')
    assert.equal(wav.readUInt16LE(20), 1)
    assert.equal(wav.readUInt16LE(22), 1)
    assert.equal(wav.readUInt32LE(24), 24000)
    assert.equal(wav.readUInt16LE(34), 16)
    assert.equal(wav.toString('ascii', 36, 40), 'data')
    assert.equal(wav.readUInt32LE(40), wav.length - 44)
    assert(wav.subarray(44).some(Boolean))
    return (wav.length - 44) / 48000
  }
  for (const key of Object.keys(beatWords)) {
    const len = duration('src/beatAudio/' + key + '.wav')
    assert(len > 0.2 && len < 1, key)
  }
  for (const stroke of strokes) {
    for (let i = 0; i < 5; i++) assert(duration('public/coach/' + countCue(stroke, i) + '.wav') < 1.8)
  }
})
