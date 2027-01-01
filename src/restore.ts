import type { Area, Clip, Evaluation, Player, Practice } from './data'
import { formatLabels, levels, skills, tenBallTests } from './grading'
import { parseVoice } from './voice'
import { parseInk } from './ink.ts'
import { parseCourt } from './court'
import { parseTrack } from './selection'
import { restoreMatch, type MatchRecord } from './matchArchive'
import { uid } from './uid'
import {
  analyzeMotion,
  handLabels,
  strokeLabels,
  viewLabels,
  type Landmark,
  type MotionOptions,
  type PoseFrame,
} from './motion'
import {
  isError,
  rallyActors,
  rallyResults,
  rallyStrokes,
  rallyWings,
  rallyZones,
  type RallyTag,
} from './rally.ts'

export const MAX_BACKUP_BYTES = 32 * 1024 * 1024
export type RestoredBackup = {
  player: Player
  clips: { clip: Clip; frames: PoseFrame[] }[]
  grades: Evaluation[]
  practice: Practice[]
  matches?: MatchRecord[]
}

// Decode into new, allow-listed records. No source object or source identifier
// is passed to a component or database, including objects attached to a note.
function invalid(label: string): never {
  throw new Error(`備份中的「${label}」格式不正確，請重新匯出球員資料。`)
}

function object(v: unknown, label: string): Record<string, unknown> {
  if (v === null || Array.isArray(v) || typeof v !== 'object') invalid(label)
  return v as Record<string, unknown>
}

function list(v: unknown, max: number, label: string): unknown[] {
  if (!Array.isArray(v) || v.length > max) invalid(label)
  return v
}

function num(v: unknown, min: number, max: number, label: string) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) invalid(label)
  return v
}

function integer(v: unknown, min: number, max: number, label: string) {
  if (!Number.isSafeInteger(v)) invalid(label)
  return num(v, min, max, label)
}

function choice<K extends string>(v: unknown, labels: Record<K, string>, label: string): K {
  if (typeof v !== 'string' || !Object.hasOwn(labels, v)) invalid(label)
  return v as K
}

function text(v: unknown, max: number, label: string, empty = false) {
  if (
    typeof v !== 'string' ||
    v.length > max ||
    (!empty && !v.trim()) ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(v)
  )
    invalid(label)
  // Notes can include a coaching reference. These fields are displayed as
  // literal text only, never treated as HTML, media sources or navigation.
  return v
}

function iso(v: unknown) {
  if (
    typeof v !== 'string' ||
    v.length !== 24 ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString() !== v
  )
    invalid('日期時間')
  return v
}

function sourceId(v: unknown) {
  if (typeof v !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(v)) invalid('紀錄識別碼')
  return v
}

function options(v: unknown): MotionOptions {
  const opts = object(v, '影片設定')
  return {
    width: integer(opts.width, 1, 65536, '影片寬度'),
    height: integer(opts.height, 1, 65536, '影片高度'),
    view: choice(opts.view, viewLabels, '拍攝方向'),
    stroke: choice(opts.stroke, strokeLabels, '分析項目'),
    hand: choice(opts.hand, handLabels, '持拍手'),
  }
}

function area(v: unknown): Area {
  const a = object(v, '框選範圍')
  const x = num(a.x, 0, 1, '框選位置'),
    y = num(a.y, 0, 1, '框選位置')
  const w = num(a.w, 0.08, 1, '框選寬度'),
    h = num(a.h, 0.1, 1, '框選高度')
  if (x + w > 1 + 1e-8 || y + h > 1 + 1e-8) invalid('框選範圍')
  return { x, y, w, h }
}

function point(v: unknown): Landmark {
  const p = object(v, '姿勢座標')
  const visibility = num(p.visibility, 0, 1, '關節可見度')
  // inference.ts flags off-canvas predictions with zero visibility. Preserve
  // the missing measurement without importing a drawable off-canvas point.
  const coordinate = (n: unknown) =>
    visibility === 0 ? Math.max(0, Math.min(1, num(n, -10, 10, '姿勢座標'))) : num(n, 0, 1, '姿勢座標')
  const result: Landmark = { x: coordinate(p.x), y: coordinate(p.y), visibility }
  if (p.presence !== undefined) result.presence = num(p.presence, 0, 1, '關節存在機率')
  return result
}

function poses(v: unknown, start: number, end: number, rate: number): PoseFrame[] {
  const count = Math.ceil((end - start) * rate - 1e-6)
  const rows = list(v, 901, '取樣畫面')
  if (rows.length !== count) invalid('取樣張數')
  return rows.map((raw, i) => {
    const row = object(raw, '取樣畫面')
    const time = num(row.time, start, end, '取樣時間')
    if (Math.abs(time - (start + i / rate)) > 1e-6) invalid('取樣間隔')
    if (row.landmarks === null) return { time, landmarks: null }
    const landmarks = list(row.landmarks, 33, '關節')
    if (landmarks.length !== 33) invalid('關節數量')
    return { time, landmarks: landmarks.map(point) }
  })
}

function decode(text: string) {
  if (typeof text !== 'string' || !text.length) invalid('備份內容')
  if (
    text.length > MAX_BACKUP_BYTES ||
    (text.length * 3 > MAX_BACKUP_BYTES && new Blob([text]).size > MAX_BACKUP_BYTES)
  ) {
    throw new Error('備份超過 32 MiB，無法還原。')
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error('無法讀取 JSON，請選擇完整的球員備份檔。')
  }
  const data = object(value, '備份內容')
  if (data.version !== 1) throw new Error('只支援第 1 版球員備份，請確認匯出版本。')
  iso(data.exportedAt)
  return data
}

/** Pure file-to-record boundary. Persist all records in a single transaction
 * only after this function succeeds and the new profile has been confirmed. */
export function parseBackup(input: string): RestoredBackup {
  const data = decode(input)
  const seen = new Set<string>()
  const clipIds = new Map<string, string>()
  const sourceGroups = new Map<string, string>()
  function fresh(v: unknown) {
    const id = sourceId(v)
    if (seen.has(id)) throw new Error('備份含有重複的識別碼，無法確認紀錄關聯。')
    if (seen.size >= 50000) throw new Error('備份的紀錄與標記合計超過 50,000 筆。')
    seen.add(id)
    return uid()
  }

  const profile = object(data.player, '球員')
  const player: Player = {
    id: fresh(profile.id),
    name: text(profile.name, 24, '球員名稱').trim(),
    hand: choice(profile.hand, handLabels, '慣用手'),
  }
  function record(item: Record<string, unknown>) {
    if (item.player !== profile.id) throw new Error('備份混有其他球員的紀錄，已停止還原。')
    return { id: fresh(item.id), player: player.id, date: iso(item.date) }
  }

  function clip(raw: unknown) {
    const c = object(raw, '影片分析')
    const identity = record(c)
    clipIds.set(sourceId(c.id), identity.id)
    const duration = num(c.duration, 1, 604800, '影片長度')
    const start = num(c.start, 0, duration, '片段起點')
    const end = num(c.end, start, duration + 0.001, '片段終點')
    if (end - start < 1 || end - start > 30.001) invalid('分析片段長度')
    const rate = integer(c.rate, 8, 30, '取樣率')
    if (![8, 12, 20, 30].includes(rate)) invalid('取樣率')
    if (typeof c.hasVideo !== 'boolean') invalid('原片狀態')
    const opts = options(c.options)
    const frames = poses(c.frames, start, end, rate)
    const ambiguous = integer(
      c.ambiguous,
      0,
      frames.filter((f) => f.landmarks === null).length,
      '多人畫面數量',
    )
    const hits = list(c.hits, 30000, '擊球時間').map((t) => num(t, 0, duration + 0.001, '擊球時間'))
    if (hits.some((t, i) => i > 0 && t - hits[i - 1]! < 0.03 - 1e-6)) invalid('擊球時間順序')
    const tags = list(c.tags, 20000, '逐球標記').map((v) => {
      const t = object(v, '逐球標記')
      const tag: RallyTag = {
        id: fresh(t.id),
        time: num(t.time, 0, duration + 0.001, '標記時間'),
        stroke: choice(t.stroke, rallyStrokes, '標記球種'),
        result: choice(t.result, rallyResults, '標記結果'),
      }
      if (t.zone !== undefined) {
        if (isError(tag.result)) invalid('失誤落點')
        tag.zone = choice(t.zone, rallyZones, '標記落點')
      }
      if (t.actor !== undefined) tag.actor = choice(t.actor, rallyActors, '標記球員')
      if (t.wing !== undefined) tag.wing = choice(t.wing, rallyWings, '標記正反手')
      if (t.rally !== undefined) tag.rally = integer(t.rally, 1, 9999, '回合編號')
      return tag
    })
    if (tags.some((t, i) => i > 0 && t.time - tags[i - 1]!.time < 0.08 - 1e-6)) invalid('標記時間順序')
    const report = analyzeMotion(frames, opts)
    if (ambiguous)
      report.warnings.unshift(
        `有 ${ambiguous} 個取樣畫面偵測到多人，已略過。可縮小範圍再分析，或使用「多人追蹤」確認人選。`,
      )
    const restored: Clip = {
      ...identity,
      duration,
      start,
      end,
      rate,
      ambiguous,
      hits,
      tags,
      report,
      hasVideo: false,
      options: opts,
      ink: parseInk(c.ink, duration),
      voices: parseVoice(c.voices, duration),
      name: text(c.name, 60, '紀錄名稱'),
      notes: text(c.notes, 3000, '教練筆記', true),
    }
    if (c.area !== undefined) restored.area = area(c.area)
    if (c.court !== undefined) restored.court = parseCourt(c.court, duration)
    if (c.track !== undefined) {
      if (ambiguous) invalid('多人選取紀錄')
      restored.track = parseTrack(c.track, frames)
    }
    if (c.sourceId !== undefined) {
      const group = sourceId(c.sourceId)
      if (!sourceGroups.has(group)) sourceGroups.set(group, uid())
      restored.sourceId = sourceGroups.get(group)
    }
    return { clip: restored, frames }
  }

  function evaluation(raw: unknown): Evaluation {
    const a = object(raw, '技能評估')
    if (a.observer !== 'self' && a.observer !== 'coach') invalid('評估方式')
    const result: Evaluation = {
      ...record(a),
      format: a.format === undefined ? 'unspecified' : choice(a.format, formatLabels, '評估賽制'),
      observer: a.observer,
      games: integer(a.games, 0, 999, '實戰局數'),
      ratings: {},
    }
    const ratings = object(a.ratings, '技能觀察')
    for (const { id } of skills) {
      const value = ratings[id]
      if (value === undefined) continue
      if (typeof value !== 'number' || !levels.some((level) => value === level)) invalid('技能等級')
      result.ratings[id] = value
    }
    if (a.tests !== undefined) {
      const tests = object(a.tests, '十球測試')
      result.tests = {}
      for (const { id } of tenBallTests) {
        const hits = tests[id]
        if (hits !== undefined) result.tests[id] = integer(hits, 0, 10, '十球測試成績')
      }
    }
    if (a.videoId !== undefined) {
      const videoId = clipIds.get(sourceId(a.videoId))
      if (!videoId) throw new Error('技能評估連結的影片紀錄不存在，請重新匯出。')
      result.videoId = videoId
    }
    if (a.notes !== undefined) result.notes = text(a.notes, 3000, '評估筆記', true)
    return result
  }

  function practice(raw: unknown): Practice {
    const p = object(raw, '練習')
    const result: Practice = {
      ...record(p),
      title: text(p.title, 120, '練習名稱'),
      detail: text(p.detail, 3000, '練習內容'),
    }
    if (p.conditions !== undefined) result.conditions = text(p.conditions, 64, '練習條件', true)
    if (p.done !== undefined) result.done = iso(p.done)
    if (p.score !== undefined) result.score = integer(p.score, 0, 10, '練習成績')
    if (p.notes !== undefined) result.notes = text(p.notes, 1500, '訓練心得', true)
    return result
  }

  const clips = list(data.clips, 512, '影片分析清單').map(clip)
  const grades = list(data.grades, 5000, '技能評估清單').map(evaluation)
  const matches =
    data.matches === undefined
      ? []
      : list(data.matches, 512, '整場比賽清單').map((value) => {
          const raw = object(value, '整場比賽')
          return restoreMatch(raw, record(raw))
        })
  return {
    player,
    clips,
    grades,
    matches,
    practice: list(data.practice, 10000, '訓練計畫清單').map(practice),
  }
}
