import { test } from 'node:test'
import assert from 'node:assert/strict'
import { continuousServes } from '../src/serveContinuous'
import type { ServeFrame } from '../src/serveVision'

function row(
  time: number,
  backMotion: number,
  baseMotion: number,
  frontMotion: number,
  share = 0.5,
): ServeFrame {
  return {
    time,
    backMotion,
    baseMotion,
    frontMotion,
    centerMotion: baseMotion * share,
    signature: Array(12).fill(0),
    center: 0,
    front: 0,
    base: 0,
    ball: 0,
    ballX: 0,
    ballY: 0,
  }
}
// Simulated 6 Hz motion features only. No recording or match labels required.
function cycle(start: number, near: boolean) {
  const data: ServeFrame[] = []
  for (let i = 0; i < 120; i++) {
    const time = start + i / 6
    const share = near ? 0.76 : 0.12
    if (i < 18) data.push(row(time, 40, 170, 35, share))
    else if (i < 35) data.push(row(time, 310, 1300, 130, share))
    else if (i < 90) data.push(row(time, 360, 35, 750))
    else if (i < 105) data.push(row(time, 140, 1150, 220))
    else data.push(row(time, 50, 150, 50, share))
  }
  return data
}
test('長鏡反覆從底線進入網前，發球和接發的動作只計一次', () => {
  const rows = Array.from({ length: 5 }, (_, i) => cycle(20 * i, i % 2 === 0)).flat()
  const result = continuousServes(rows, 'doubles')
  assert.deepEqual(
    result.map((r) => r.end),
    ['near', 'far', 'near', 'far', 'near'],
  )
  for (const [i, r] of result.entries()) {
    assert.ok(Math.abs(r.time - (i * 20 + 3)) < 1)
    assert.ok(r.start <= r.time && r.time + 2 < r.stop && r.stop < (i + 1) * 20)
    assert.equal(r.sideView, false)
    assert.equal(r.uncertain, false)
  }
})

test('光照基準及動作量改變仍能找出兩端交換', () => {
  const left = cycle(0, true),
    right = cycle(20, false)
  const input = left.concat(right)
  const changed = input.map((f) => ({
    ...f,
    base: 3100,
    front: 6100,
    center: 900,
    baseMotion: f.baseMotion * 1.8,
    centerMotion: f.centerMotion * 1.8,
    backMotion: f.backMotion * 0.68,
    frontMotion: f.frontMotion * 1.3,
  }))
  assert.deepEqual(continuousServes(changed, 'doubles'), continuousServes(input, 'doubles'))
  assert.deepEqual(
    continuousServes(input, 'singles').map((r) => r.end),
    ['near', 'far'],
  )
})

test('間斷或跳接後才看到發球回合時，標為不確定，不跨接轉場取樣', () => {
  const a = cycle(0, true).slice(18, 85)
  const b = cycle(20, false).slice(18, 85)
  const cut = cycle(40, true).slice(18, 85)
  cut[0] = row(cut[0].time, 1800, 3800, 1500)
  for (const [i, f] of cut.entries()) f.time = b.at(-1)!.time + (i + 1) / 6
  const windows = continuousServes([...a, ...b, ...cut], 'doubles')
  assert.deepEqual(
    windows.map((r) => r.end),
    ['near', 'far', 'near'],
  )
  assert.ok(windows.every((r) => r.sideView && r.uncertain))
  assert.ok(windows[0].stop < b[0].time && windows[1].stop < cut[0].time)
})

test('靜止、鏡頭只拍網前、單幀亮度突變與短片均保留空白', () => {
  const quiet = Array.from({ length: 420 }, (_, i) => row(i / 6, 0, 0, 0))
  const net = quiet.map((f) => row(f.time, 450, 0, 770))
  const flash = quiet.slice()
  flash[90] = row(15, 1400, 3500, 1200)
  for (const clip of [[], quiet, net, flash, cycle(0, true).slice(18, 25)]) {
    assert.deepEqual(continuousServes(clip, 'doubles'), [])
  }
})

test('拒絕失序時間或異常動作值，避免把錯誤輸入當作發球', () => {
  const input = cycle(0, true)
  for (const bad of [
    { time: NaN },
    { time: 0 },
    { time: -1 },
    { backMotion: Infinity },
    { baseMotion: NaN },
  ]) {
    const changed = input.slice()
    changed[8] = { ...changed[8], ...bad }
    assert.deepEqual(continuousServes(changed, 'doubles'), [])
  }
})
