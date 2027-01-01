import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPlayerTracker } from '../src/matchPlayers.ts'
import type { MatchConfig, Pixels } from '../src/matchTypes.ts'
import type { Landmark } from '../src/motion.ts'

const width = 640,
  height = 480,
  scale = 40
const config: MatchConfig = {
  width,
  height,
  format: 'doubles',
  corners: [
    { x: 0.12, y: 0.2 },
    { x: 0.88, y: 0.2 },
    { x: 0.88, y: 0.9 },
    { x: 0.12, y: 0.9 },
  ],
}
const red = [220, 35, 35],
  blue = [25, 35, 195],
  white = [239, 233, 235],
  yellow = [235, 200, 27]
const dark = [18, 19, 24]

function court(): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 64
    data[i + 1] = 125
    data[i + 2] = 122
    data[i + 3] = 255
  }
  return { width, height, data }
}
function paint(
  image: Pixels,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: number[],
  ellipse = false,
) {
  for (let i = Math.max(0, Math.floor(x - rx)); i <= Math.min(width - 1, x + rx); i++)
    for (let j = Math.max(0, Math.floor(y - ry)); j <= Math.min(height - 1, y + ry); j++) {
      if (ellipse && ((i + 0.5 - x) / rx) ** 2 + ((j + 0.5 - y) / ry) ** 2 > 1) continue
      image.data.set(color, (j * width + i) * 4)
    }
}
function player(image: Pixels, x: number, y: number, shirt: number[]) {
  const cy = y - 2 * scale
  const pose: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }))
  paint(image, x, cy, scale * 0.29, scale * 0.39, shirt)
  paint(image, x, cy + scale * 0.59, scale * 0.28, scale * 0.18, dark)
  for (const side of [0, 1]) {
    const k = side ? 1 : -1
    const put = (index: number, dx: number, dy: number) => {
      pose[index + side] = {
        x: (x + k * scale * dx) / width,
        y: (cy + scale * dy) / height,
        visibility: 0.97,
      }
    }
    put(11, 0.3, -0.5)
    put(13, 0.53, 0.03)
    put(15, 0.9, 0.06)
    put(19, 1.04, 0.06)
    put(23, 0.23, 0.5)
    put(25, 0.26, 1.23)
    put(27, 0.27, 1.9)
    put(29, 0.23, 2)
    put(31, 0.31, 2)
  }
  const box = {
    x: (x - 0.56 * scale) / width,
    y: (y - 3.15 * scale) / height,
    w: (1.12 * scale) / width,
    h: (3.15 * scale) / height,
    score: 0.8,
  }
  return { pose, box }
}
function shot(hand: -1 | 1, dy = 0) {
  const image = court()
  const { pose } = player(image, 260, 370, red)
  const x = 260 + hand * 1.44 * scale,
    y = 370 - 1.94 * scale + dy
  paint(image, x, y, 0.255 * scale, 0.18 * scale, dark, true)
  return { image, pose, x, y }
}

test('自動指派雙打四人，輸入順序改變、重複姿勢與人框不增加球員', () => {
  const tracker = createPlayerTracker(config)
  function frame(t: number) {
    const image = court()
    const bodies = [
      player(image, 170 + t, 361, red),
      player(image, 431, 376, blue),
      player(image, 240, 139, white),
      player(image, 466 - t, 168, yellow),
    ]
    const order = t === 0 ? [1, 3, 0, 0, 2] : [3, 2, 1, 0]
    return tracker.push(
      t / 60,
      image,
      order.map((i) => bodies[i].pose),
      bodies.map((b) => b.box),
    )
  }
  for (const t of [0, 10, 20]) {
    const { players } = frame(t)
    assert.deepEqual(
      players.map((p) => p.id),
      [1, 2, 3, 4],
    )
    assert.deepEqual(
      players.map((p) => Math.round(p.feet.x * width)),
      [170 + t, 431, 240, 466 - t],
    )
    for (const p of players) {
      assert.ok(p.court && p.score > 0.6 && p.score <= 1)
      assert.equal(p.court.y >= 22, p.id < 3)
      assert.equal(p.wrists?.length, 2)
      assert.equal(p.paddle, undefined)
    }
  }
  const regions = tracker.regions(0.46)
  assert.equal(regions.length, 4)
  assert.ok(regions.every((r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= 1 && r.y + r.h <= 1))
  assert.deepEqual(tracker.regions(2), [])
})

test('換邊後按兩隊完整衣色重配，同隊左右互換仍保留編號', () => {
  const tracker = createPlayerTracker(config)
  const frame = (time: number, colors: number[][]) => {
    const image = court()
    const people = colors.map((color, i) => player(image, i % 2 ? 410 : 210, i < 2 ? 360 : 150, color).pose)
    return tracker.push(time, image, people).players
  }
  frame(0, [red, blue, white, yellow])
  frame(0.15, [red, blue, white, yellow])
  const swapped = frame(3, [yellow, white, blue, red])
  assert.deepEqual(
    swapped.map((p) => [p.id, Math.round(p.feet.x * width), Math.round(p.feet.y * height)]),
    [
      [1, 410, 150],
      [2, 210, 150],
      [3, 410, 360],
      [4, 210, 360],
    ],
  )
  const back = frame(6, [blue, red, white, yellow])
  assert.deepEqual(
    back.map((p) => Math.round(p.feet.x * width)),
    [410, 210, 210, 410],
  )
})

test('同色隊員中斷後無從辨認，保留空缺', () => {
  const tracker = createPlayerTracker(config)
  const image = court()
  const people = [player(image, 180, 360, blue).pose, player(image, 410, 355, blue).pose]
  assert.equal(tracker.push(0, image, people).players.length, 2)
  assert.deepEqual(tracker.push(5, image, people.reverse()).players, [])
})

test('本機暫存可接續換邊後的同一組編號、時間及位置', () => {
  const tracker = createPlayerTracker(config)
  const empty = tracker.checkpoint()
  assert.equal(empty.time, -1)
  assert.deepEqual(createPlayerTracker(config, empty).checkpoint(), empty)
  const frame = (t: number, colors: number[][], target = tracker) => {
    const image = court()
    const people = colors.map((color, i) => player(image, i % 2 ? 410 : 210, i < 2 ? 360 : 150, color).pose)
    return target.push(t, image, people)
  }
  frame(0, [red, blue, white, yellow])
  frame(0.15, [red, blue, white, yellow])
  const swapped = [yellow, white, blue, red]
  frame(3, swapped)
  const state = tracker.checkpoint()
  assert.ok(state.flipped)
  const restored = createPlayerTracker(config, JSON.parse(JSON.stringify(state)))
  assert.deepEqual(restored.regions(3.2), tracker.regions(3.2))
  assert.deepEqual(frame(3, swapped, restored).players, [])
  state.tracks[0].kit.shirt[0] = -1
  assert.deepEqual(restored.checkpoint(), tracker.checkpoint())
  assert.deepEqual(frame(3.2, swapped, restored), frame(3.2, swapped))
  assert.throws(() => createPlayerTracker({ ...config, format: 'singles' }, state))
  assert.throws(() => createPlayerTracker(config, { ...state, tracks: [state.tracks[1], state.tracks[1]] }))
})

test('暫存不含影像、姿勢或拍面模板，重啟後需重新找到拍面', () => {
  const tracker = createPlayerTracker(config)
  const first = shot(1)
  assert.ok(tracker.push(0, first.image, [first.pose]).players[0].paddle)
  const state = tracker.checkpoint()
  assert.doesNotMatch(
    JSON.stringify(state),
    /joints|face|image|paddle|template|wrist|data|pixels|axis|ratio|radius/i,
  )
  const restored = createPlayerTracker(config, state)
  const next = shot(1, 9)
  next.pose[15].visibility = next.pose[16].visibility = 0
  assert.ok(tracker.push(0.2, next.image, [next.pose]).players[0].paddle)
  const p = restored.push(0.2, next.image, [next.pose]).players[0]
  assert.equal(p.id, 1)
  assert.equal(p.paddle, undefined)
})

test('同一球衣前後顏色不同，連續確認過的另一面可在遮擋後接回', () => {
  const tracker = createPlayerTracker(config)
  const front = [65, 65, 65],
    back = [173, 173, 173]
  function frame(time: number, color: number[]) {
    const image = court()
    const { players } = tracker.push(time, image, [
      player(image, 170, 350, color).pose,
      player(image, 430, 365, blue).pose,
    ])
    assert.deepEqual(
      players.map((p) => [p.id, Math.round(p.feet.x * width)]),
      [
        [1, 170],
        [2, 430],
      ],
    )
  }
  for (const [i, color] of [front, front, front, back, back, back, front, front].entries())
    frame(i / 6, color)
  assert.deepEqual(tracker.push(3, court(), []).players, [])
  frame(4, back)
})

test('單打中斷後雙方同色，換邊與留在原側均合理時不強行重配', () => {
  const tracker = createPlayerTracker({ ...config, format: 'singles' })
  const image = court()
  const people = [player(image, 180, 360, blue).pose, player(image, 410, 155, blue).pose]
  assert.equal(tracker.push(0, image, people).players.length, 2)
  assert.equal(tracker.push(0.2, image, people).players.length, 2)
  assert.deepEqual(tracker.push(4, image, people).players, [])
})

test('只有上半身清楚時，人框可支援腳底估計，手腕仍要獨立可見', () => {
  const tracker = createPlayerTracker(config)
  const { image, pose } = shot(1)
  const blank = court()
  const { box } = player(blank, 260, 370, red)
  for (const joint of pose.slice(27)) joint.visibility = 0
  assert.deepEqual(tracker.push(0, blank, [pose]).players, [])
  const [supported] = tracker.push(0.2, image, [pose], [box]).players
  assert.ok(supported.court && supported.wrists && supported.paddle)
  pose[15].visibility = pose[16].visibility = 0
  const [hidden] = tracker.push(0.4, blank, [pose], [box]).players
  assert.ok(hidden.court)
  assert.equal(hidden.wrists, undefined)
  assert.equal(hidden.paddle, undefined)
})

test('短暫漏掉手腕可以重找移動拍面，不能從舊位置續推或無限延長', () => {
  const tracker = createPlayerTracker(config)
  const initial = shot(1)
  const changed = shot(1, 9)
  changed.pose[15].visibility = changed.pose[16].visibility = 0
  assert.ok(tracker.push(0, initial.image, [initial.pose]).players[0].paddle)
  for (const t of [0.16, 0.33, 0.5]) {
    const [p] = tracker.push(t, changed.image, [changed.pose]).players
    assert.equal(p.wrists, undefined)
    assert.ok(p.paddle)
    assert.ok(Math.hypot(p.paddle.x * width - changed.x, p.paddle.y * height - changed.y) < 4)
  }
  assert.equal(tracker.push(0.67, changed.image, [changed.pose]).players[0].paddle, undefined)
})

test('舊拍面附近只有異色圓形、場地直線或空白時拒絕重找', () => {
  const tracker = createPlayerTracker(config)
  const initial = shot(1)
  const blank = court()
  const { pose } = player(blank, 260, 370, red)
  pose[15].visibility = pose[16].visibility = 0
  assert.ok(tracker.push(0, initial.image, [initial.pose]).players[0].paddle)
  assert.equal(tracker.push(0.15, blank, [pose]).players[0].paddle, undefined)
  paint(blank, initial.x, initial.y + 10, 10, 7, yellow, true)
  assert.equal(tracker.push(0.3, blank, [pose]).players[0].paddle, undefined)
  paint(blank, initial.x, initial.y + 10, 70, 6, dark)
  assert.equal(tracker.push(0.45, blank, [pose]).players[0].paddle, undefined)
})

test('近端轉拍後仍須有可見手腕和新輪廓，不能用剪影無限延續', () => {
  const tracker = createPlayerTracker(config)
  const first = shot(1)
  const blank = court()
  const { pose } = player(blank, 260, 370, red)
  const turned = court()
  player(turned, 260, 370, red)
  paint(turned, first.x, first.y - 3, 4, 9, dark, true)
  assert.ok(tracker.push(0, first.image, [pose]).players[0].paddle)
  assert.equal(tracker.push(0.7, blank, [pose]).players[0].paddle, undefined)
  const found = tracker.push(0.9, turned, [pose]).players[0].paddle
  assert.ok(found)
  assert.ok(Math.hypot(found.x * width - first.x, found.y * height - first.y + 3) < 4)
  const hidden = pose.map((p) => ({ ...p }))
  hidden[15].visibility = hidden[16].visibility = 0
  assert.equal(tracker.push(1.1, turned, [hidden]).players[0].paddle, undefined)
  tracker.push(5, blank, [pose])
  assert.equal(tracker.push(5.1, turned, [pose]).players[0].paddle, undefined)
})

test('雙打從兩側靠近時按衣著及移動接回，交錯處無影像就不補', () => {
  const tracker = createPlayerTracker(config)
  for (const [i, x] of [233, 259, 285, 315, 341, 367].entries()) {
    if (i === 3) {
      assert.deepEqual(tracker.push(i / 6, court(), []).players, [])
      continue
    }
    const image = court()
    const { players } = tracker.push(i / 6, image, [
      player(image, 620 - x, 355, blue).pose,
      player(image, x, 355, red).pose,
    ])
    assert.deepEqual(
      players.map((p) => [p.id, Math.round(p.feet.x * width)]),
      [
        [1, x],
        [2, 620 - x],
      ],
    )
  }
})

test('缺姿勢時以完整人框補足單打站位，無腳底、離場及異常框不建立軌跡', () => {
  const tracker = createPlayerTracker({ ...config, format: 'singles' })
  const image = court()
  const near = player(image, 275, 395, blue),
    far = player(image, 340, 146, yellow)
  const boxes = [near.box, far.box]
  assert.deepEqual(
    tracker.push(
      0,
      image,
      [],
      [
        { ...near.box, y: 1 - near.box.h },
        { ...far.box, score: 0.1 },
        { ...near.box, x: NaN },
      ],
    ).players,
    [],
  )
  const out = player(image, 18, 270, white)
  assert.deepEqual(tracker.push(0.05, image, [out.pose], [out.box]).players, [])
  for (const t of [0.2, 0.4, 0.6]) {
    const { players } = tracker.push(t, image, [], boxes)
    assert.deepEqual(
      players.map((p) => p.id),
      [1, 3],
    )
    assert.ok(players.every((p) => p.court && p.score >= 0.6 && !p.wrists && !p.paddle))
  }
  const full = tracker.push(0.8, image, [near.pose], boxes)
  assert.ok(full.players[0].wrists)
  assert.equal(full.players[1].wrists, undefined)
})

test('有影像輪廓才補短暫漏測，無法只靠外推、過時或複製舊手腕補點', () => {
  const tracker = createPlayerTracker(config)
  const { image, pose } = shot(1)
  tracker.push(0, image, [pose])
  tracker.push(0.1, image, [pose])
  const moved = court()
  player(moved, 273, 370, red)
  const restored = tracker.push(0.25, moved, []).players
  assert.equal(restored.length, 1)
  assert.equal(restored[0].id, 1)
  assert.ok(restored[0].feet.x * width > 260)
  assert.equal(restored[0].wrists, undefined)
  assert.equal(restored[0].paddle, undefined)
  assert.deepEqual(tracker.push(0.39, court(), []).players, [])
  assert.deepEqual(tracker.push(0.81, moved, []).players, [])
})

test('由左右手腕附近的實際拍面定位，不把手腕或直線當拍面', () => {
  for (const side of [-1, 1] as const) {
    const tracker = createPlayerTracker(config)
    const blank = court()
    const { pose } = player(blank, 260, 370, red)
    const first = tracker.push(0, blank, [pose]).players[0]
    assert.ok(first.wrists)
    assert.equal(first.paddle, undefined)
    paint(blank, 320, 292, width / 2, 4, white)
    assert.equal(tracker.push(0.13, blank, [pose]).players[0].paddle, undefined)
    const { image, x, y } = shot(side)
    const p = tracker.push(0.26, image, [pose]).players[0]
    assert.ok(p.paddle && p.paddle.score >= 0.55)
    assert.ok(Math.hypot(p.paddle.x * width - x, p.paddle.y * height - y) < 4)
    assert.ok(p.wrists?.every((w) => Math.abs(w.x * width - x) > 0.4 * scale))
    assert.equal(tracker.push(0.39, blank, [pose]).players[0].paddle, undefined)
  }
})

test('無標定時只回影像座標，錯誤時間、尺寸與關節缺漏不影響後續', () => {
  const tracker = createPlayerTracker({ ...config, corners: undefined, format: 'singles' })
  const image = court()
  const people = [player(image, 195, 365, red).pose, player(image, 375, 153, blue).pose]
  const hidden = people[0].map((p) => ({ ...p, visibility: 0 }))
  assert.deepEqual(tracker.push(0, image, [hidden, []]).players, [])
  assert.deepEqual(tracker.push(0.2, { ...image, data: new Uint8ClampedArray() }, people).players, [])
  assert.deepEqual(
    tracker.push(0.1, image, people).players.map((p) => [p.id, p.court]),
    [
      [1, undefined],
      [3, undefined],
    ],
  )
  for (const t of [Number.NaN, -1, 0.1, 0]) assert.deepEqual(tracker.push(t, image, people).players, [])
  assert.equal(tracker.push(0.25, image, people).players.length, 2)
})
