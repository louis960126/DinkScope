import type { Corners, Point } from './court'
import type { Landmark } from './motion'
import type { Pixels } from './matchTypes'
import type { PersonBox } from './matchPose'
import { findCourt } from './matchCourt'

export type Check = { status: 'good' | 'wait' | 'adjust'; title: string; detail: string }
export type GuideReading = {
  steady: Check
  court: Check
  body: Check
  corners?: Corners
  boxes: PersonBox[]
  complete: number
}
type People = { people: Landmark[][]; boxes: PersonBox[] }
const good = (title: string, detail: string): Check => ({ status: 'good', title, detail })
const wait = (title: string, detail: string): Check => ({ status: 'wait', title, detail })
const adjust = (title: string, detail: string): Check => ({ status: 'adjust', title, detail })
function visible(p?: Landmark) {
  return (
    p &&
    (p.visibility ?? 1) >= 0.5 &&
    (p.presence ?? 1) >= 0.5 &&
    p.x > 0.02 &&
    p.x < 0.98 &&
    p.y > 0.025 &&
    p.y < 0.975
  )
}
function completeBody(row: Landmark[]) {
  const nose = row[0]
  if (![0, 11, 12, 23, 24, 25, 26, 27, 28].every((i) => visible(row[i]))) return false
  if (row[27].y < nose.y + 0.08 || row[28].y < nose.y + 0.08) return false
  // The head extends above the nose. Allow space below each ankle for the foot.
  const height = Math.max(row[27].y, row[28].y) - nose.y
  if (nose.y < 0.02 + 0.085 * height || Math.max(row[27].y, row[28].y) > 0.98 - 0.045 * height) return false
  return [29, 30, 31, 32].every((i) => !row[i] || (row[i].visibility ?? 1) < 0.5 || visible(row[i]))
}
const clearBox = (b: PersonBox) => b.x >= 0.015 && b.y >= 0.015 && b.x + b.w <= 0.985 && b.y + b.h <= 0.985

export function checkBodies(input?: People | null) {
  const boxes = (input?.boxes ?? []).filter((b) => b.score >= 0.28 && b.w > 0 && b.h > 0)
  const complete = (input?.people ?? []).filter(completeBody).length
  let body: Check
  if (input === null) body = wait('全身辨識未就緒', '請從畫面確認頭頂、手臂和雙腳都留有空間。')
  else if (!input) body = wait('載入身體辨識', '先站到預計擊球的位置，讓頭頂和鞋底都入鏡。')
  else if (boxes.some((b) => !clearBox(b)))
    body = adjust('有人靠近畫面邊緣', '把鏡頭稍微拉遠，為頭頂、鞋底和揮拍留空間。')
  else if (!boxes.length && !input.people.length)
    body = wait('等待球員入鏡', '請到預定位置站好，避免逆光和前後遮擋。')
  else if (!complete || complete < boxes.length || complete < input.people.length)
    body = adjust('全身尚未看清', '讓頭、肩、髖、膝和雙腳都可見，並請場邊人員避開鏡頭。')
  else body = good('可見 ' + complete + ' 人全身', '請試著向兩側跨步，確認揮拍時仍留在畫面內。')
  return { boxes, complete, body }
}

type Thumb = { data: Uint8Array; width: number; height: number }
function thumb(img: Pixels): Thumb {
  const { width: w, height: h, data } = img
  const width = 96,
    height = 60
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const cx = Math.floor(((x + 0.5) * w) / width),
        cy = Math.floor(((y + 0.5) * h) / height)
      let sum = 0
      for (const yy of [Math.max(cy - 1, 0), cy])
        for (const xx of [Math.max(cx - 1, 0), cx]) {
          const k = (yy * w + xx) * 4
          sum += data[k] + 2 * data[k + 1] + data[k + 2]
        }
      out[y * width + x] = sum >> 4
    }
  return { data: out, width: w, height: h }
}

// Follow textured patches around the whole frame. Ignore isolated motion
// (e.g. a player walking), and decline to declare a blank wall steady.
function cameraMotion(old: Thumb, now: Thumb) {
  if (old.width !== now.width || old.height !== now.height) return 'reset'
  const a = old.data,
    b = now.data
  let textured = 0,
    still = 0,
    shifted = 0
  const shifts = new Map<number, number>()
  for (let y = 6; y <= 52; y += 7)
    for (let x = 6; x <= 89; x += 7) {
      let low = 255,
        high = 0
      const origin = y * 96 + x
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++) {
          const c = a[origin + i * 96 + j]
          low = Math.min(low, c)
          high = Math.max(high, c)
        }
      if (high - low < 32) continue
      textured++
      function difference(shift: number) {
        let sum = 0
        for (let i = -2; i <= 2; i++)
          for (let j = -2; j <= 2; j++) {
            const at = origin + i * 96 + j
            sum += Math.abs(a[at] - b[at + shift])
          }
        return sum / 25
      }
      const direct = difference(0)
      if (direct < 8) {
        still++
        continue
      }
      let best = direct,
        vector = 0
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -4; dx <= 4; dx++) {
          const shift = dy * 96 + dx
          const cost = difference(shift)
          if (cost < best) {
            best = cost
            vector = shift
          }
        }
      if (vector && best < 18 && best < direct * 0.68) {
        const n = (shifts.get(vector) ?? 0) + 1
        shifts.set(vector, n)
        shifted = Math.max(n, shifted)
      }
    }
  if (textured < 6) return 'unknown'
  if (shifted >= textured * 0.35 || still < textured * 0.25) return 'moving'
  if (still >= textured * 0.63) return 'still'
  return 'unknown'
}
function closeCorners(a: Corners, b: Corners) {
  return a.every((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y) < 0.023)
}
const margin = (p: Point) => Math.min(p.x, p.y, 1 - p.x, 1 - p.y)

export function createGuide() {
  let previous: Thumb | undefined,
    corners: Corners | undefined,
    last = -Infinity,
    settled = 0
  return function inspect(img: Pixels, seconds: number, bodies?: People | null): GuideReading {
    const now = thumb(img)
    const next = findCourt(img)?.corners
    const continuous = !!previous && seconds > last && seconds - last <= 2.5
    const motion = continuous ? cameraMotion(previous!, now) : 'reset'
    const comparable = continuous && motion !== 'reset' && !!corners && !!next
    const aligned = comparable && closeCorners(corners!, next!)
    const moving = motion === 'moving' || (comparable && !aligned)
    if (moving || motion === 'reset' || (!aligned && motion !== 'still')) settled = 0
    else settled++
    const steady = moving
      ? adjust('鏡頭移動中', '請固定支架，停止移動或變焦，稍候再看。')
      : settled >= 3
        ? good('近期畫面穩定', '錄影時保持目前角度和焦距。')
        : motion === 'unknown' && !aligned
          ? wait('背景特徵不足', '讓球場線或其他清楚的固定物入鏡。')
          : wait('正在檢查穩定度', '固定手機，等待數次取樣。')
    const court = !next
      ? adjust('尚未找到四角', '拍整場時從底線後方架高，讓兩條底線和邊線都入鏡。')
      : next.some((p) => margin(p) < 0.025)
        ? adjust('場角太靠近邊緣', '稍微退後，讓四角周圍都留有空間。')
        : !aligned
          ? wait('核對場地位置', '請確認畫面中的四個點落在球場外角。')
          : good('四角位置可辨', '核對連線是否貼齊兩側邊線與前後底線。')
    previous = now
    corners = next
    last = seconds
    return { steady, court, corners: next, ...checkBodies(bodies) }
  }
}

export function cameraError(error: unknown) {
  const name = (error as { name?: string } | null)?.name
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '相機權限未開啟。可在系統或瀏覽器設定中允許相機，或直接匯入已錄好的影片。'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return '找不到可用的相機。請檢查鏡頭連線，或使用系統相機錄影後匯入。'
    case 'NotReadableError':
    case 'AbortError':
      return '相機可能正由其他程式使用。請先關閉其他相機程式再試。'
    default:
      return '預覽無法繼續。可改用系統相機錄影後匯入。'
  }
}
