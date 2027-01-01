import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cueVolume, setCueVolume, watchCueVolume } from '../src/cueVolume'
test('耳機陪練相同分頁共享音量，限制為原始 10–100%，移除監聽後不再更新', () => {
  const heard: number[] = []
  const stop = watchCueVolume(() => heard.push(cueVolume()))
  assert.equal(cueVolume(), 100)
  for (const n of [70, 68, NaN, Infinity, -50, 12, 80, 100, 150]) setCueVolume(n)
  stop()
  setCueVolume(50)
  assert.equal(cueVolume(), 50)
  assert.deepEqual(heard, [70, 10, 80, 100])
  setCueVolume(100)
})
