/** Coordinates use the full, displayed source frame and are independent of crop and screen size. */
export type InkPoint = { x: number; y: number }
export const inkColors = { lime: '#c0f65a', blue: '#70deff', orange: '#ffac53' } as const
export const inkTools = { line: '直線', arrow: '箭頭', angle: '角度', text: '文字' } as const
export type InkTool = keyof typeof inkTools
export type InkColor = keyof typeof inkColors
type Base = { time: number; color: InkColor }
export type InkMark = Base &
  (
    | { kind: 'line' | 'arrow'; points: [InkPoint, InkPoint] }
    | { kind: 'angle'; points: [InkPoint, InkPoint, InkPoint] }
    | { kind: 'text'; points: [InkPoint]; text: string }
  )

export const MAX_INK = 200
export const MAX_INK_TEXT = 48

function invalid(): never {
  throw new Error('畫面註記格式有誤，請檢查工具、座標、時間與文字。')
}

function number(value: unknown, max: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) invalid()
  return value
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid()
  return value as Record<string, unknown>
}

function point(value: unknown): InkPoint {
  const p = object(value)
  return { x: number(p.x, 1), y: number(p.y, 1) }
}

export function inkText(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > MAX_INK_TEXT ||
    !value.trim() ||
    /[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(value)
  ) {
    throw new Error('請輸入 1 至 48 字的單行註記。')
  }
  if (
    /(?:[a-z][a-z\d+.-]*:)?\/\/|(?:https?|ftp|file|data|blob|javascript|mailto|content):|www\./iu.test(value)
  ) {
    throw new Error('畫面註記不支援網址或檔案連結。')
  }
  return value.trim()
}

/** Drops unrecognized fields, including any input pretending to be SVG style or markup. */
export function parseInk(value: unknown, duration: number): InkMark[] {
  if (!Number.isFinite(duration) || duration < 0) invalid()
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_INK) invalid()
  return Array.from(value, (raw): InkMark => {
    const item = object(raw)
    const { color, kind, points } = item
    const time = number(item.time, duration)
    if (color !== 'lime' && color !== 'blue' && color !== 'orange') invalid()
    if (!Array.isArray(points) || points.length !== (kind === 'text' ? 1 : kind === 'angle' ? 3 : 2))
      invalid()
    const a = point(points[0])
    if (kind === 'text') return { kind, time, color, points: [a], text: inkText(item.text) }
    const b = point(points[1])
    if (a.x === b.x && a.y === b.y) invalid()
    if (kind === 'line' || kind === 'arrow') return { kind, time, color, points: [a, b] }
    if (kind === 'angle') {
      const c = point(points[2])
      if (c.x === b.x && c.y === b.y) invalid()
      return { kind, time, color, points: [a, b, c] }
    }
    return invalid()
  })
}

export function inkAngle(points: [InkPoint, InkPoint, InkPoint], width: number, height: number) {
  if (!(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0)) invalid()
  const [a, b, c] = points
  const ax = (a.x - b.x) * width,
    ay = (a.y - b.y) * height
  const cx = (c.x - b.x) * width,
    cy = (c.y - b.y) * height
  if (!(Math.hypot(ax, ay) > 0 && Math.hypot(cx, cy) > 0)) invalid()
  return (Math.atan2(Math.abs(ax * cy - ay * cx), ax * cx + ay * cy) * 180) / Math.PI
}

export function inkTime(t: number) {
  const ms = Math.round(t * 1000)
  return [
    Math.floor(ms / 60000)
      .toString()
      .padStart(2, '0'),
    ((ms % 60000) / 1000).toFixed(3).padStart(6, '0'),
  ].join(':')
}

/** Do not reuse the visual tolerance here. Even the previous sample at 0.25×
 * may be closer to the marker than 4 ms. Ignore only timestamp quantization. */
export function crossedInkTime(marks: readonly InkMark[], last: number, time: number): number | undefined {
  if (time <= last) return
  let earliest: number | undefined
  for (const m of marks) {
    if (m.time > last + 1e-6 && m.time <= time && (earliest === undefined || m.time < earliest))
      earliest = m.time
  }
  return earliest
}

export function inkLabel(mark: InkMark, width: number, height: number) {
  if (mark.kind === 'angle') return '夾角 ' + Math.round(inkAngle(mark.points, width, height)) + '°'
  return mark.kind === 'text' ? mark.text : inkTools[mark.kind]
}

export function inkSummary(marks: readonly InkMark[], width: number, height: number): string {
  if (!marks.length) return ''
  const list = [...marks].sort((a, b) => a.time - b.time)
  return (
    '手動畫面註記（座標為畫面寬、高百分比，左上角為原點）\n' +
    list
      .map(
        (m) =>
          inkTime(m.time) +
          '　' +
          inkLabel(m, width, height) +
          '　' +
          m.points
            .map((p) => '(' + (p.x * 100).toFixed(1) + '%, ' + (p.y * 100).toFixed(1) + '%)')
            .join(' → '),
      )
      .join('\n')
  )
}
