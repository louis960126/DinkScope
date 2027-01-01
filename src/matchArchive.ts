import { matchTransform as courtTransform, type Corners, type Point } from './court'
import { parseReview, type Review } from './coach'
import { parseScoreboard, type ScoreBoardData } from './matchScore'
import { readGuide, type ServeGuide } from './serveGuide'
import type { MatchResult } from './matchRun'
import type { Athlete, BallEvent, BallPoint, BallSpeed, MatchFormat } from './matchTypes'

export type MatchIndex = {
  player: string
  id: string
  date: string
  name: string
  start: number
  end: number
  format: MatchFormat
  source: string
  labels: string[]
  edits: number
  review?: Review
  scoreboard?: ScoreBoardData
  guide?: ServeGuide
}
export type MatchRecord = { index: MatchIndex; result: MatchResult }
type Header = Omit<MatchResult, 'lineups' | 'points' | 'events' | 'speeds'>
export type PackedMatch = Header & {
  version: 1
  bytes: ArrayBuffer
  methods: string[]
  checksum: number
}

function invalid(field: string): never {
  throw Error('整場比賽的「' + field + '」格式不正確，請確認檔案完整。')
}
function number(v: unknown, min: number, max: number, field: string) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) invalid(field)
  return v
}
function integer(v: unknown, min: number, max: number, field: string) {
  if (!Number.isSafeInteger(v)) invalid(field)
  return number(v, min, max, field)
}
function text(v: unknown, max: number, field: string, empty = false) {
  if (typeof v !== 'string' || v.length > max || (!empty && !v.trim()) || /[\x00-\x1f\x7f]/u.test(v))
    invalid(field)
  return v
}
function identifier(v: unknown) {
  const id = text(v, 128, '識別碼')
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id)) invalid('識別碼')
  return id
}
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) invalid('資料')
  return v as Record<string, unknown>
}
function list(v: unknown, max: number, field: string): unknown[] {
  if (!Array.isArray(v) || v.length > max) invalid(field)
  return v
}
function flag(v: unknown) {
  if (typeof v !== 'boolean') invalid('設定')
  return v
}
const unit = (v: unknown) => number(v, 0, 1, '比例或信心分數')
function image(v: unknown): Point {
  const p = object(v)
  return { x: unit(p.x), y: unit(p.y) }
}
function ground(p: Point) {
  number(p.x, -5, 25, '場地橫向位置')
  number(p.y, -8, 52, '場地縱向位置')
}
function interval(raw: Record<string, unknown>) {
  const start = number(raw.start, 0, 604800, '起點')
  const end = number(raw.end, start + 1, Math.min(604800.001, start + 5400), '終點')
  const format: MatchFormat =
    raw.format === 'singles' || raw.format === 'doubles' ? raw.format : invalid('賽制')
  return { start, end, format }
}
export function matchIndex(raw: unknown): MatchIndex {
  const r = object(raw)
  const labels = list(r.labels, 4, '球員名稱')
  if (labels.length !== 4) invalid('球員人數')
  const date = text(r.date, 24, '日期')
  if (date.length !== 24 || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString() !== date)
    invalid('日期')
  return {
    id: identifier(r.id),
    player: identifier(r.player),
    date,
    name: text(r.name, 80, '名稱'),
    source: identifier(r.source),
    labels: Array.from(labels, (v) => text(v, 24, '球員名稱', true)),
    edits: integer(r.edits, 0, 1_000_000, '編修次數'),
    ...interval(r),
    ...(r.scoreboard !== undefined ? { scoreboard: parseScoreboard(r.scoreboard, interval(r)) } : {}),
    ...(r.guide !== undefined ? { guide: readGuide(r.guide, interval(r)) } : {}),
    ...(r.review !== undefined
      ? {
          review: parseReview(r.review, {
            ...interval(r),
            edits: integer(r.edits, 0, 1_000_000, '編修次數'),
          }),
        }
      : {}),
  }
}

function header(index: MatchIndex, raw: unknown): Header {
  const r = object(raw)
  const { start, end, format } = interval(r)
  if (index.start !== start || index.end !== end || index.format !== format) invalid('索引')
  const frames = integer(r.frames, 3, Math.ceil((end - start) * 32) + 1, '影格數量')
  const h: Header = {
    start,
    end,
    format,
    frames,
    width: integer(r.width, 1, 65536, '寬度'),
    height: integer(r.height, 1, 65536, '高度'),
    sourceDuration: number(r.sourceDuration, Math.max(1, end - 0.001), 604800, '片長'),
    skipped: integer(r.skipped, 0, frames, '略過張數'),
    mode: text(r.mode, 64, '取樣方式'),
    autoCourt: flag(r.autoCourt),
    autoFormat: flag(r.autoFormat),
    speed: flag(r.speed),
  }
  if (r.audioStatus !== undefined) {
    if (
      r.audioStatus !== 'off' &&
      r.audioStatus !== 'unavailable' &&
      r.audioStatus !== 'read' &&
      r.audioStatus !== 'long'
    )
      invalid('音訊狀態')
    h.audioStatus = r.audioStatus
    if (h.audioStatus === 'read') h.impactCount = integer(r.impactCount, 0, 480, '音訊標記')
  }
  if (r.camera !== undefined) {
    if (h.speed || !h.autoCourt) invalid('變焦')
    let last = -1
    h.camera = Array.from(list(r.camera, 256, '鏡位'), (raw) => {
      const sample = object(raw)
      const time = number(sample.time, start, end, '鏡位時間')
      if (time <= last) invalid('鏡位時間')
      last = time
      const corners = Array.from(list(sample.corners, 4, '鏡位四角'), (v, i) => {
        if (i < 2) return image(v)
        const p = object(v)
        return { x: number(p.x, -1, 2, '底線投影'), y: number(p.y, 0, 2.6, '底線投影') }
      }) as Corners
      if (!courtTransform(corners)) invalid('鏡位四角')
      return { time, corners }
    })
    if (h.camera.length < 3) invalid('變焦')
  }
  if (r.retimed !== undefined) {
    h.retimed = flag(r.retimed)
    if (h.retimed && h.speed) invalid('變速影片')
  }
  if (r.resumedAt !== undefined) {
    let last = -1
    h.resumedAt = Array.from(list(r.resumedAt, 512, '續算時間'), (v) => {
      const t = number(v, start, end, '續算時間')
      if (t <= last || t >= end) invalid('續算時間')
      last = t
      return t
    })
  }
  if (r.corners !== undefined) {
    h.corners = Array.from(list(r.corners, 4, '球場四角'), (v, i) => {
      if (i < 2 || h.speed) return image(v)
      const p = object(v)
      return { x: number(p.x, -1, 2, '底線投影'), y: number(p.y, 0, 2.6, '底線投影') }
    }) as Corners
    if (!courtTransform(h.corners)) invalid('球場四角')
  }
  if ((h.autoCourt || h.speed) && !h.corners) invalid('場地定位')
  if (r.suppressedHits !== undefined)
    h.suppressedHits = Array.from(list(r.suppressedHits, 100_000, '手動移除的擊球'), (t) =>
      number(t, start, end, '手動移除時間'),
    )
  return h
}

function bounds(h: Header) {
  return {
    lineups: Math.min(h.frames, Math.ceil((h.end - h.start) * 12) + 1),
    points: h.frames - h.skipped,
    events: Math.ceil((h.end - h.start) * 16) + 32,
    speeds: h.frames - h.skipped,
  }
}

function validate(h: Header, r: MatchResult) {
  const limits = bounds(h)
  for (const key of ['lineups', 'points', 'events', 'speeds'] as const) list(r[key], limits[key], '取樣數量')
  const time = (t: number) => number(t, Math.max(0, h.start - 1e-7), h.end, '取樣時間')
  function player(id: number) {
    integer(id, 1, 4, '球員編號')
    if (h.format === 'singles' && id !== 1 && id !== 3) invalid('單打球員編號')
  }
  let prev = -1
  for (const l of r.lineups) {
    if (time(l.time) <= prev) invalid('球員取樣順序')
    prev = l.time
    list(l.players, h.format === 'singles' ? 2 : 4, '球員人數')
    let used = 0
    for (const p of l.players) {
      player(p.id)
      if (used & (1 << p.id)) invalid('球員編號重複')
      used |= 1 << p.id
      image(p.feet)
      unit(p.score)
      const { x, y, w, h: height } = p.box
      if (unit(x) + unit(w) > 1 + 1e-8 || unit(y) + unit(height) > 1 + 1e-8 || w === 0 || height === 0)
        invalid('球員框')
      if (p.court !== undefined) ground(p.court)
      if (p.wrists !== undefined) list(p.wrists, 2, '手腕').forEach(image)
      if (p.paddle !== undefined) {
        image(p.paddle)
        unit(p.paddle.score)
      }
    }
  }
  prev = -1
  let segment = 0
  for (const p of r.points) {
    if (time(p.time) <= prev) invalid('球路順序')
    prev = p.time
    segment = integer(p.segment, segment, 0xffffffff, '球路分段')
    image(p)
    unit(p.score)
  }
  prev = -1
  for (const e of r.events) {
    if (time(e.time) < prev) invalid('事件順序')
    prev = e.time
    image(e)
    unit(e.score)
    if (e.kind !== 'bounce' && e.kind !== 'hit') invalid('事件種類')
    if (e.manual !== undefined) flag(e.manual)
    if (e.id !== undefined) {
      if (e.kind !== 'hit') invalid('落點球員')
      player(e.id)
    }
    if (e.court !== undefined) ground(e.court)
  }
  prev = -1
  for (const s of r.speeds) {
    if (time(s.start) < prev || time(s.end) <= s.start) invalid('速度區間')
    if (h.resumedAt?.some((t) => s.start <= t && s.end > t)) invalid('跨續算點的速度')
    prev = s.end
    unit(s.score)
    number(s.pixelsPerSecond, Number.MIN_VALUE, Math.max(h.width, h.height) * 2.5, '畫面速度')
    if (s.kmh !== undefined || s.method !== undefined) {
      if (!h.speed || !h.corners) invalid('場地球速')
      number(s.kmh, 5, 145, '球速')
      text(s.method, 64, '球速方法')
    }
  }
}

// Fixed little-endian tuples avoid JSON's many repeated keys and decimal
// expansions. All timestamps and measured values stay IEEE 754 binary64.
const maxBytes = 32 * 1024 * 1024
const crcTable = Uint32Array.from({ length: 256 }, (_, x) => {
  for (let i = 0; i < 8; i++) x = x & 1 ? 0xedb88320 ^ (x >>> 1) : x >>> 1
  return x >>> 0
})
function checksum(buffer: ArrayBuffer) {
  let crc = -1
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
  return (crc ^ -1) >>> 0
}
class Writer {
  view = new DataView(new ArrayBuffer(1024))
  cursor = 0
  reserve(n: number) {
    const at = this.cursor
    this.cursor += n
    if (this.cursor > maxBytes) invalid('資料長度')
    if (this.cursor > this.view.byteLength) {
      const b = new Uint8Array(this.view.byteLength * 2)
      b.set(new Uint8Array(this.view.buffer))
      this.view = new DataView(b.buffer)
    }
    return at
  }
  // Resolve this.view after a possible resize.
  u8(x: number) {
    const i = this.reserve(1)
    this.view.setUint8(i, x)
  }
  u32(x: number) {
    const i = this.reserve(4)
    this.view.setUint32(i, x, true)
  }
  real(x: number) {
    const i = this.reserve(8)
    this.view.setFloat64(i, x, true)
  }
  xy(p: Point) {
    this.real(p.x)
    this.real(p.y)
  }
  scored(p: Point & { score: number }) {
    this.xy(p)
    this.real(p.score)
  }
  finish() {
    return this.view.buffer.slice(0, this.cursor)
  }
}

export function packMatch(record: MatchRecord): PackedMatch {
  const { index, result: r } = record
  const h = header(matchIndex(index), r)
  validate(h, r)
  const w = new Writer()
  const methods: string[] = []
  w.u32(r.lineups.length)
  for (const { time, players } of r.lineups) {
    w.real(time)
    w.u8(players.length)
    for (const p of players) {
      w.u8(p.id)
      w.u8((p.court ? 1 : 0) | (p.paddle ? 2 : 0) | (p.wrists ? (p.wrists.length + 1) << 2 : 0))
      w.real(p.score)
      w.xy(p.feet)
      w.xy(p.box)
      w.real(p.box.w)
      w.real(p.box.h)
      if (p.court) w.xy(p.court)
      if (p.paddle) w.scored(p.paddle)
      for (const wrist of p.wrists ?? []) w.xy(wrist)
    }
  }
  w.u32(r.points.length)
  for (const p of r.points) {
    w.real(p.time)
    w.u32(p.segment)
    w.scored(p)
  }
  w.u32(r.events.length)
  for (const e of r.events) {
    w.real(e.time)
    w.u8((e.kind === 'bounce' ? 1 : 0) | (e.court ? 2 : 0) | (e.manual === undefined ? 0 : e.manual ? 4 : 8))
    w.u8(e.id ?? 0)
    w.scored(e)
    if (e.court) w.xy(e.court)
  }
  w.u32(r.speeds.length)
  for (const s of r.speeds) {
    w.real(s.start)
    w.real(s.end)
    w.real(s.pixelsPerSecond)
    w.real(s.score)
    if (s.method && s.kmh !== undefined) {
      if (!methods.includes(s.method)) methods.push(s.method)
      if (methods.length > 32) invalid('球速方法')
      w.u8(methods.indexOf(s.method) + 1)
      w.real(s.kmh)
    } else w.u8(0)
  }
  const bytes = w.finish()
  return { ...h, version: 1, bytes, methods, checksum: checksum(bytes) }
}

class Reader {
  cursor = 0
  view: DataView
  constructor(bytes: ArrayBuffer) {
    this.view = new DataView(bytes)
  }
  take(n: number) {
    const at = this.cursor
    this.cursor += n
    if (this.cursor > this.view.byteLength) invalid('資料長度')
    return at
  }
  u8() {
    return this.view.getUint8(this.take(1))
  }
  u32() {
    return this.view.getUint32(this.take(4), true)
  }
  count(max: number) {
    return integer(this.u32(), 0, max, '取樣數量')
  }
  real() {
    return this.view.getFloat64(this.take(8), true)
  }
  xy() {
    return { x: this.real(), y: this.real() }
  }
  scored() {
    return { ...this.xy(), score: this.real() }
  }
  athlete(): Athlete {
    const id = this.u8()
    const flags = integer(this.u8(), 0, 15, '球員欄位')
    const p: Athlete = {
      id,
      score: this.real(),
      feet: this.xy(),
      box: { ...this.xy(), w: this.real(), h: this.real() },
    }
    if (flags & 1) p.court = this.xy()
    if (flags & 2) p.paddle = this.scored()
    if (flags >> 2) p.wrists = Array.from({ length: (flags >> 2) - 1 }, () => this.xy())
    return p
  }
}
export function unpackMatch(rawIndex: MatchIndex, raw: unknown): MatchRecord {
  const index = matchIndex(rawIndex)
  const data = object(raw)
  if (data.version !== 1) invalid('資料版本')
  const h = header(index, data)
  const methods = Array.from(list(data.methods, 32, '球速方法'), (x) => text(x, 64, '球速方法'))
  const bytes = data.bytes
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > maxBytes || checksum(bytes) !== data.checksum)
    invalid('資料完整性')
  const rd = new Reader(bytes)
  const max = bounds(h)
  const lineups = Array.from({ length: rd.count(max.lineups) }, () => {
    const time = rd.real()
    const n = integer(rd.u8(), 0, h.format === 'singles' ? 2 : 4, '球員人數')
    return { time, players: Array.from({ length: n }, () => rd.athlete()) }
  })
  const points = Array.from({ length: rd.count(max.points) }, (): BallPoint => ({
    time: rd.real(),
    segment: rd.u32(),
    ...rd.scored(),
  }))
  const events = Array.from({ length: rd.count(max.events) }, (): BallEvent => {
    const time = rd.real()
    const flags = integer(rd.u8(), 0, 11, '事件欄位')
    const id = rd.u8()
    const e: BallEvent = { time, kind: flags & 1 ? 'bounce' : 'hit', ...rd.scored() }
    if (id) e.id = id
    if (flags & 2) e.court = rd.xy()
    if (flags & 12) e.manual = !!(flags & 4)
    return e
  })
  const speeds = Array.from({ length: rd.count(max.speeds) }, (): BallSpeed => {
    const s: BallSpeed = { start: rd.real(), end: rd.real(), pixelsPerSecond: rd.real(), score: rd.real() }
    const method = integer(rd.u8(), 0, methods.length, '球速方法')
    if (method) {
      s.kmh = rd.real()
      s.method = methods[method - 1]
    }
    return s
  })
  if (rd.cursor !== bytes.byteLength) invalid('尾端資料')
  const result = { ...h, lineups, points, events, speeds }
  validate(h, result)
  return { index, result }
}

// Browsers predating Uint8Array.toBase64 still support btoa/atob. Multiples
// of three allow independent chunks without intermediate padding or a giant
// argument list on mobile JavaScript engines.
function encode(bytes: ArrayBuffer) {
  const src = new Uint8Array(bytes)
  const chunks: string[] = []
  for (let i = 0; i < src.length; i += 12288)
    chunks.push(btoa(String.fromCharCode(...src.subarray(i, i + 12288))))
  return chunks.join('')
}
function decode(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length % 4 ||
    !value.length ||
    value.length > Math.ceil(maxBytes / 3) * 4 ||
    /[^a-z0-9+/=]/i.test(value)
  )
    invalid('編碼')
  const pad = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0
  const n = (value.length * 3) / 4 - pad
  if (n > maxBytes || value.slice(0, -pad || undefined).includes('=')) invalid('編碼')
  const bytes = new Uint8Array(n)
  for (let i = 0; i < value.length; i += 16384) {
    let part: string
    try {
      part = atob(value.slice(i, i + 16384))
    } catch {
      invalid('編碼')
    }
    const at = (i * 3) / 4
    for (let j = 0; j < part.length; j++) bytes[at + j] = part.charCodeAt(j)
  }
  return bytes.buffer
}

export function exportMatch(index: MatchIndex, stored: PackedMatch) {
  const clean = matchIndex(index)
  if (
    !stored ||
    stored.version !== 1 ||
    !(stored.bytes instanceof ArrayBuffer) ||
    checksum(stored.bytes) !== stored.checksum
  )
    invalid('資料完整性')
  return {
    ...clean,
    data: {
      ...header(clean, stored),
      version: 1,
      methods: stored.methods,
      checksum: stored.checksum,
      bytes: encode(stored.bytes),
    },
  }
}
export function restoreMatch(
  raw: Record<string, unknown>,
  identity: Pick<MatchIndex, 'player' | 'id' | 'date'>,
): MatchRecord {
  const index = matchIndex({ ...raw, ...identity })
  const data = object(raw.data)
  return unpackMatch(index, { ...data, bytes: decode(data.bytes) })
}
