import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { coachCues, type CueId } from '../src/coachCues'
import { cueStage, followIntro, motion, playlists } from '../src/formPlaylist'
import { beginCues, strokes } from '../src/strokeReference'

test('每句本機提示均為完整單聲道 PCM，語音早於下一個可能的提示結束', () => {
  const files = new Set<string>()
  for (const key of Object.keys(coachCues) as CueId[]) {
    const bytes = readFileSync('public/coach/' + key + '.wav')
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', key)
    assert.equal(bytes.readUInt32LE(4) + 8, bytes.length, key)
    assert.equal(bytes.toString('ascii', 8, 12), 'WAVE', key)
    let pcm: Buffer | undefined,
      found = false
    for (let i = 12; i + 8 <= bytes.length;) {
      const id = bytes.toString('ascii', i, i + 4),
        len = bytes.readUInt32LE(i + 4)
      if (id === 'fmt ') {
        assert.equal(bytes.readUInt16LE(i + 8), 1, key)
        assert.equal(bytes.readUInt16LE(i + 10), 1, key)
        assert.equal(bytes.readUInt32LE(i + 12), 24000, key)
        assert.equal(bytes.readUInt16LE(i + 22), 16, key)
        found = true
      }
      if (id === 'data') {
        assert.ok(i + 8 + len <= bytes.length && len % 2 === 0, key)
        pcm = bytes.subarray(i + 8, i + 8 + len)
      }
      i += 8 + len + (len % 2)
    }
    assert.ok(found && pcm, key)
    const hash = createHash('sha256').update(pcm).digest('hex')
    assert.equal(files.has(hash), false, 'unexpected repeated cue ' + key)
    files.add(hash)
    const seconds = pcm.length / 48000
    const latest = [
      'startForm',
      'fiveStart',
      'stanceStart',
      'stanceFive',
      'guidedStart',
      'guidedFull',
    ].includes(key)
      ? 2.44
      : key === 'ready'
        ? 2.24
        : 2.59
    assert.ok(seconds > 0.4 && seconds < latest, key + ' ' + seconds)
    let max = 0,
      nonQuiet = 0
    for (let j = 0; j < pcm.length; j += 2) {
      const level = Math.abs(pcm.readInt16LE(j))
      max = Math.max(max, level)
      if (level > 460) nonQuiet++
    }
    assert.ok(max < 32767 && nonQuiet > 2400, key + ' ' + max + ' ' + nonQuiet)
  }
})
test('各球種試聽的口令與引導階段完整，且未重複', () => {
  for (const s of strokes) assert.equal(motion[s][0][0], beginCues[s])
  for (const list of playlists) {
    const seen = new Set()
    for (const [key, label, phase] of list) {
      assert.ok(coachCues[key]?.length)
      assert.ok(label.length && [0, 1, 2].includes(phase))
      assert.ok(!seen.has(key))
      seen.add(key)
    }
  }
})
test('試聽口令對到預備、拉拍、送拍，五拍開場跟著口令換示範', () => {
  assert.deepEqual([cueStage(0), cueStage(1), cueStage(2)], [0, 1, 3])
  const expected = {
    forehand: [
      ['turnFore', 1],
      ['turnTogether', 1],
    ],
    backhand: [
      ['turnBack', 1],
      ['turnTogether', 1],
    ],
    serve: [
      ['serveStart', 1],
      ['turnServe', 3],
    ],
    dink: [
      ['dinkSide', 1],
      ['quietDink', 3],
    ],
    backDink: [
      ['backDinkSide', 1],
      ['quietDink', 3],
    ],
  }
  const embedded = new Set(playlists.flatMap((rows) => rows.map(([key]) => key)))
  for (const stroke of strokes) {
    const intro = followIntro[stroke].map(([key, phase]) => {
      assert.ok(embedded.has(key))
      return [key, cueStage(phase)]
    })
    assert.deepEqual(intro, expected[stroke])
  }
})
