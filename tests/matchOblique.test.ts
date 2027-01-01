import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchTransform, type Corners } from '../src/court.ts'
import { obliqueCourt, localFoot, inMatchArea } from '../src/matchArea.ts'
import { createPlayerTracker } from '../src/matchPlayers.ts'
import type { Landmark } from '../src/motion.ts'

const width = 800,
  height = 450
const corners: Corners = [
  { x: 0.13, y: 0.33 },
  { x: 0.41, y: 0.31 },
  { x: 0.88, y: 0.44 },
  { x: 0.35, y: 0.75 },
]
const config = { corners, width, height, format: 'singles' as const }
const tr = matchTransform(corners)!
const pixels = { width, height, data: new Uint8ClampedArray(width * height * 4) }

function athlete(x: number, y: number, scale: number) {
  const feet = tr.image(x, y)
  const pose: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }))
  for (const side of [0, 1]) {
    for (const [key, dx, dy] of [
      [11, 0.3, 2.5],
      [13, 0.45, 2],
      [15, 0.8, 1.8],
      [23, 0.22, 1.5],
      [27, 0.24, 0.12],
      [29, 0.24, 0],
      [31, 0.24, 0],
    ]) {
      pose[key + side] = {
        x: feet.x + ((side ? 1 : -1) * dx * scale) / width,
        y: feet.y - (dy * scale) / height,
        visibility: 0.96,
      }
    }
  }
  const box = {
    x: feet.x - (0.5 * scale) / width,
    y: feet.y - (3 * scale) / height,
    w: scale / width,
    h: (3 * scale) / height,
    score: 0.8,
  }
  return { feet, pose, box }
}

test('斜拍同一底線不同位置的投影比例，左右鏡像也適用', () => {
  assert.ok(obliqueCourt(tr))
  const large = localFoot(tr, { x: 1, y: 48 }, width, height)
  const small = localFoot(tr, { x: 18, y: 48 }, width, height)
  assert.ok(large > 2 * small)
  const mirrored = matchTransform([1, 0, 3, 2].map((i) => ({ x: 1 - corners[i].x, y: corners[i].y })))!
  assert.ok(Math.abs(localFoot(mirrored, { x: 19, y: 48 }, width, height) - large) < 0.01)
})

test('斜拍的遠端底線可落在畫面角落，單獨的小窗人框和另一邊的場地不列入', () => {
  const { feet, pose, box } = athlete(2, 0, 20)
  const tracker = createPlayerTracker(config)
  assert.equal(inMatchArea({ x: 2, y: 0 }, feet), false)
  assert.equal(inMatchArea({ x: 2, y: 0 }, feet, true, tr), true)
  assert.equal(inMatchArea({ x: 2, y: 0 }, { x: 1 - feet.x, y: feet.y }, true, tr), false)
  assert.equal(inMatchArea({ x: 23, y: 4 }, tr.image(23, 4), true, tr), false)
  assert.deepEqual(tracker.push(0, pixels, [], [box]).players, [])
  const [player] = tracker.push(0.2, pixels, [pose], [box]).players
  assert.equal(player.id, 3)
  assert.equal(player.wrists?.length, 2)
})

test('遠端球員與網柱重疊，不用柱底人框替代腳點', () => {
  const { box } = athlete(0, 22, 38)
  const tracker = createPlayerTracker(config)
  assert.deepEqual(tracker.push(0, pixels, [], [box]).players, [])
  const { pose, feet } = athlete(2, 0, 20)
  const [player] = tracker.push(0.2, pixels, [pose], [box]).players
  assert.equal(player.id, 3)
  assert.ok(Math.abs(player.feet.y - feet.y) < 1e-6)
})

test('右側接發球員保留畫面內的單一手腕與腳，沒有腳底證據時留空', () => {
  const { pose } = athlete(18, 48, 44)
  assert.ok(pose[16].x > 1)
  for (const k of [28, 30, 32]) pose[k].visibility = 0
  const tracker = createPlayerTracker(config)
  const [player] = tracker.push(0, pixels, [pose]).players
  assert.equal(player.id, 1)
  assert.deepEqual(player.wrists, [{ x: pose[15].x, y: pose[15].y }])
  assert.ok(Math.abs(player.feet.x - pose[29].x) < 1e-6)
  for (const k of [27, 29, 31]) pose[k].visibility = 0
  assert.deepEqual(tracker.push(0.2, pixels, [pose]).players, [])
})

test('身體在邊界，肩膀落在伸出的手臂上時，改採人框內側衣色但不挪動手腕', () => {
  const tracker = createPlayerTracker(config)
  assert.equal(tracker.push(0, pixels, [athlete(13, 41, 35).pose]).players[0].id, 1)
  const { pose, box } = athlete(16, 48, 44)
  box.x = (width - 60) / width
  box.w = 60 / width
  for (const k of [11, 12]) pose[k].x -= 29 / width
  for (const k of [23, 24]) pose[k].x -= 12 / width
  pose[16].visibility = 0
  const data = pixels.data.slice()
  for (let y = 112; y < 185; y++)
    for (let x = width - 80; x < width - 30; x++) data.set([221, 184, 147], (y * width + x) * 4)
  const [found] = tracker.push(1.5, { ...pixels, data }, [pose], [box]).players
  assert.equal(found.id, 1)
  assert.ok(found.score < 0.75)
  assert.deepEqual(found.wrists, [{ x: pose[15].x, y: pose[15].y }])
})

test('斜後方單打同色球衣，剪接造成的位置跳動不能單獨證明換邊', () => {
  const tracker = createPlayerTracker(config)
  const before = [athlete(19, 30, 32).pose, athlete(19, 14, 20).pose]
  assert.equal(tracker.push(0, pixels, before).players.length, 2)
  const after = [athlete(1, 48, 105).pose, athlete(1, -6, 17).pose]
  const moved = tracker.push(0.85, pixels, after).players
  assert.equal(tracker.checkpoint().flipped, false)
  for (const p of moved) assert.equal(p.id === 1, p.court!.y >= 22)
})

test('接發球員移到鏡頭前，身高突然放大仍以實際落腳位置比較，不能複製舊手腕', () => {
  const tracker = createPlayerTracker(config)
  const previous = athlete(13, 41, 35)
  const current = athlete(2, 48, 97)
  for (const k of [15, 16]) current.pose[k].visibility = 0
  assert.equal(tracker.push(0, pixels, [previous.pose]).players[0].id, 1)
  const [player] = tracker.push(0.6, pixels, [current.pose]).players
  assert.equal(player.id, 1)
  assert.ok(Math.abs(player.feet.y - current.feet.y) < 1e-6)
  assert.equal(player.wrists, undefined)
  assert.deepEqual(tracker.push(0.8, pixels, []).players, [])
})
