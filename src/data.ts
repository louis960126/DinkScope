import { openDB, type DBSchema } from 'idb'
import { profileText } from './ability'
import {
  type Hand,
  type MotionReport,
  type MotionOptions,
  type PoseFrame,
  type Stroke,
  strokeLabels,
  handLabels,
  viewLabels,
} from './motion'
import { type Assessment, formatLabels, formatOf, grade, gradingNotice, tenBallTests } from './grading'
import { type RallyTag, rallySummary } from './rally.ts'
import { Capacitor } from '@capacitor/core'
import { deliverNative, type Output } from './delivery'
import { inkSummary, type InkMark } from './ink.ts'
import { MAX_BACKUP_BYTES, type RestoredBackup } from './restore'
import { courtText, type CourtData } from './court'
import { trackText, type TrackReview } from './selection'
import {
  exportMatch,
  matchIndex,
  packMatch,
  unpackMatch,
  type MatchIndex,
  type MatchRecord,
  type PackedMatch,
} from './matchArchive'

export type Player = { id: string; name: string; hand: Hand }
export type Area = { x: number; y: number; w: number; h: number }
export type Clip = {
  court?: CourtData
  track?: TrackReview
  sourceId?: string
  ink?: InkMark[]
  voices?: import('./voice').VoiceNote[]
  id: string
  player: string
  name: string
  date: string
  duration: number
  start: number
  end: number
  options: MotionOptions
  hasVideo: boolean
  report: MotionReport
  area?: Area
  notes: string
  tags: RallyTag[]
  hits: number[]
  ambiguous: number
  rate: number
}
export type Analysis = { clip: Clip; frames: PoseFrame[]; file?: Blob }
export type Evaluation = Assessment & { player: string }
export type Practice = {
  id: string
  player: string
  title: string
  detail: string
  conditions?: string
  date: string
  done?: string
  score?: number
  notes?: string
}
export type Library = {
  player: Player
  players: Player[]
  clips: Clip[]
  grades: Evaluation[]
  practice: Practice[]
  matches?: MatchIndex[]
}
export type Notify = (text: string) => void
export type Pending = {
  file: File
  stroke: Stroke
  framing?: 'side' | 'pair'
  start?: number
  end?: number
  partner?: boolean
  view?: MotionOptions['view']
}
import { uid } from './uid'
export { uid }
export const now = () => new Date().toISOString()
export const dateLabel = (s: string) =>
  new Date(s).toLocaleDateString('zh-TW', { month: '2-digit', day: '2-digit', year: 'numeric' })
export const timeLabel = (s: number) =>
  Math.floor(s / 60)
    .toString()
    .padStart(2, '0') +
  ':' +
  ((Math.floor(s * 10) % 600) / 10).toFixed(1).padStart(4, '0')
export const pct = (n: number) => Math.round(n * 100) + '%'
export const nameOf = (v: Clip) => v.name + ' · ' + dateLabel(v.date)
export const newest = <T extends { date: string }>(list: T[]) =>
  list.sort((a, b) => b.date.localeCompare(a.date))
export const storageError = '無法儲存，請檢查可用空間與裝置的儲存權限。'
import type { MatchDraft } from './matchDraft'
interface Tables extends DBSchema {
  matchDrafts: { key: string; value: MatchDraft }
  players: { key: string; value: Player }
  config: { key: string; value: string }
  clips: { key: string; value: Clip }
  frames: { key: string; value: PoseFrame[] | Blob }
  media: { key: string; value: Blob | { bytes: ArrayBuffer; type: string } }
  grades: { key: string; value: Evaluation }
  practice: { key: string; value: Practice }
  matches: { key: string; value: MatchIndex }
  matchData: { key: string; value: PackedMatch }
}
const tables = [
  'matchDrafts',
  'players',
  'config',
  'clips',
  'frames',
  'media',
  'grades',
  'practice',
  'matches',
  'matchData',
] as const
// Request a disk flush before confirming a write. Keep long series out of
// the inline journal while accepting the arrays written by earlier versions.
const durable = { durability: 'strict' } as const
let supportsBlob: Promise<boolean> | undefined
// Some WebKit stores reject Blob/File during commit. Probe with a dummy
// value and remove it in the same transaction before storing any player data.
async function probeStore() {
  const tx = (await db).transaction('media', 'readwrite', durable)
  try {
    await Promise.all([
      tx.store.put(new Blob(['probe']), '__blob_probe'),
      tx.store.delete('__blob_probe'),
      tx.done,
    ])
    return true
  } catch {
    await tx.done.catch(() => {})
    return false
  }
}
function encodeSeries(frames: PoseFrame[], binary: boolean) {
  return binary ? new Blob([JSON.stringify(frames)], { type: 'application/json' }) : frames
}
async function decodeSeries(stored?: PoseFrame[] | Blob): Promise<PoseFrame[]> {
  if (!stored) throw Error('Missing pose series')
  if (Array.isArray(stored)) return stored
  const frames = JSON.parse(await stored.text())
  if (!Array.isArray(frames)) throw Error('Invalid pose series')
  return frames
}
const db = openDB<Tables>('dinkscope', 3, {
  upgrade(d) {
    for (const t of tables) if (!d.objectStoreNames.contains(t)) d.createObjectStore(t)
  },
})
export async function load(): Promise<Library> {
  const d = await db
  const tx = d.transaction(
    ['players', 'config', 'clips', 'grades', 'practice', 'matches'],
    'readwrite',
    durable,
  )
  const [players, current, clips, grades, practice, matches] = await Promise.all([
    tx.objectStore('players').getAll(),
    tx.objectStore('config').get('current'),
    tx.objectStore('clips').getAll(),
    tx.objectStore('grades').getAll(),
    tx.objectStore('practice').getAll(),
    tx.objectStore('matches').getAll(),
  ])
  if (!players.length) {
    const initial: Player = { id: uid(), name: '我的球員', hand: 'right' }
    await tx.objectStore('players').put(initial, initial.id)
    players.push(initial)
  }
  await tx.done
  const player = players.find((p) => p.id === current) || players[0]
  const mine = (v: { player: string }) => v.player === player.id
  return {
    player,
    players,
    clips: newest(clips.filter(mine)),
    grades: newest(grades.filter(mine)),
    practice: newest(practice.filter(mine)),
    matches: newest(matches.filter(mine)),
  }
}
export async function selectPlayer(p: Player) {
  const tx = (await db).transaction(['players', 'config'], 'readwrite', durable)
  await Promise.all([
    tx.objectStore('players').put(p, p.id),
    tx.objectStore('config').put(p.id, 'current'),
    tx.done,
  ])
}
export async function importLibrary(b: RestoredBackup) {
  const binary = await (supportsBlob ??= probeStore())
  const series = b.clips.map((c) => encodeSeries(c.frames, binary))
  const matches = (b.matches ?? []).map((m) => ({ index: matchIndex(m.index), data: packMatch(m) }))
  const tx = (await db).transaction(
    ['players', 'config', 'clips', 'frames', 'grades', 'practice', 'matches', 'matchData'],
    'readwrite',
    durable,
  )
  await Promise.all([
    tx.objectStore('players').add(b.player, b.player.id),
    tx.objectStore('config').put(b.player.id, 'current'),
    ...b.clips.flatMap(({ clip }, i) => [
      tx.objectStore('clips').add(clip, clip.id),
      tx.objectStore('frames').add(series[i], clip.id),
    ]),
    ...b.grades.map((a) => tx.objectStore('grades').add(a, a.id)),
    ...b.practice.map((a) => tx.objectStore('practice').add(a, a.id)),
    ...matches.flatMap(({ index, data }) => [
      tx.objectStore('matches').add(index, index.id),
      tx.objectStore('matchData').add(data, index.id),
    ]),
    tx.done,
  ])
}
export async function erasePlayer(id: string) {
  const tx = (await db).transaction(tables, 'readwrite', durable)
  for (const k of ['clips', 'grades', 'practice', 'matches'] as const) {
    for (const entry of await tx.objectStore(k).getAll())
      if (entry.player === id) {
        await tx.objectStore(k).delete(entry.id)
        if (k === 'clips') {
          await tx.objectStore('frames').delete(entry.id)
          await tx.objectStore('media').delete(entry.id)
        }
        if (k === 'matches') await tx.objectStore('matchData').delete(entry.id)
      }
  }
  await tx.objectStore('matchDrafts').delete(id)
  await tx.objectStore('players').delete(id)
  await tx.done
}
export async function loadDraft(player: string) {
  return (await db).get('matchDrafts', player)
}
export async function storeDraft(draft: MatchDraft, previous?: string) {
  const tx = (await db).transaction(['players', 'matchDrafts'], 'readwrite', durable)
  const store = tx.objectStore('matchDrafts')
  const [owner, prior] = await Promise.all([
    tx.objectStore('players').getKey(draft.player),
    store.get(draft.player),
  ])
  if (!owner || prior?.id !== previous) {
    await tx.done
    throw Error('續算進度已變更，請重新開啟整場分析。')
  }
  await store.put(draft, draft.player)
  await tx.done
}
export async function discardDraft(player: string, id: string) {
  const tx = (await db).transaction('matchDrafts', 'readwrite', durable)
  if ((await tx.store.get(player))?.id === id) await tx.store.delete(player)
  await tx.done
}
export async function saveMatch(record: MatchRecord, draftId?: string) {
  const index = matchIndex(record.index)
  const data = packMatch(record)
  const tx = (await db).transaction(['players', 'matches', 'matchData', 'matchDrafts'], 'readwrite', durable)
  const [owner, existing] = await Promise.all([
    tx.objectStore('players').getKey(index.player),
    tx.objectStore('matches').get(index.id),
  ])
  if (!owner || (existing && existing.player !== index.player)) {
    await tx.done
    throw Error('找不到這筆比賽所屬的球員，請重新開啟紀錄。')
  }
  if (draftId) {
    const drafts = tx.objectStore('matchDrafts')
    const d = await drafts.get(index.player)
    if (d && d.id === draftId && d.source === index.source) await drafts.delete(index.player)
  }
  await Promise.all([
    tx.objectStore('matches').put(index, index.id),
    tx.objectStore('matchData').put(data, index.id),
    tx.done,
  ])
}
async function readMatchRecord(index: MatchIndex) {
  const tx = (await db).transaction(['matches', 'matchData'])
  const [current, stored] = await Promise.all([
    tx.objectStore('matches').get(index.id),
    tx.objectStore('matchData').get(index.id),
    tx.done,
  ])
  if (!current || !stored || current.player !== index.player) throw Error('找不到這筆比賽的完整資料。')
  return { current, stored }
}
export async function getMatch(index: MatchIndex): Promise<MatchRecord> {
  const { current, stored } = await readMatchRecord(index)
  return unpackMatch(current, stored)
}
export async function eraseMatch(id: string) {
  const tx = (await db).transaction(['matches', 'matchData'], 'readwrite', durable)
  await Promise.all([tx.objectStore('matches').delete(id), tx.objectStore('matchData').delete(id), tx.done])
}
export async function saveAnalysis({ clip, frames, file }: Analysis) {
  if (clip.hasVideo && !file) throw Error('Missing file')
  const binary = await (supportsBlob ??= probeStore())
  const series = encodeSeries(frames, binary)
  let media: Blob | { bytes: ArrayBuffer; type: string } | undefined = clip.hasVideo ? file : undefined
  if (!binary && media) {
    // Avoid reading an unbounded video into the WebView heap.
    if (media.size > 64 * 1024 * 1024)
      throw new RangeError('此裝置僅能另存 64 MiB 以內的原片。請取消保留原片，再儲存骨架與報告。')
    media = { bytes: await media.arrayBuffer(), type: media.type }
  }
  const tx = (await db).transaction(['clips', 'frames', 'media'], 'readwrite', durable)
  await Promise.all([
    tx.objectStore('clips').put(clip, clip.id),
    tx.objectStore('frames').put(series, clip.id),
    media ? tx.objectStore('media').put(media, clip.id) : tx.objectStore('media').delete(clip.id),
    tx.done,
  ])
}
export async function getAnalysis(clip: Clip): Promise<Analysis> {
  const d = await db
  const [frames, media] = await Promise.all([d.get('frames', clip.id), d.get('media', clip.id)])
  const file = media && !(media instanceof Blob) ? new Blob([media.bytes], { type: media.type }) : media
  return { clip, frames: await decodeSeries(frames), file }
}
export async function eraseClip(id: string) {
  const tx = (await db).transaction(['clips', 'frames', 'media', 'grades'], 'readwrite', durable)
  for (const t of ['clips', 'frames', 'media'] as const) await tx.objectStore(t).delete(id)
  for (const a of await tx.objectStore('grades').getAll())
    if (a.videoId === id) {
      delete a.videoId
      await tx.objectStore('grades').put(a, a.id)
    }
  await tx.done
}
export async function saveGrade(a: Evaluation) {
  const tx = (await db).transaction('grades', 'readwrite', durable)
  await Promise.all([tx.store.put({ ...a, format: formatOf(a) }, a.id), tx.done])
}
export async function saveDrill(a: Practice) {
  const tx = (await db).transaction('practice', 'readwrite', durable)
  await Promise.all([tx.store.put(a, a.id), tx.done])
}
export async function eraseEntry(t: 'grades' | 'practice', id: string) {
  const tx = (await db).transaction(t, 'readwrite', durable)
  await Promise.all([tx.store.delete(id), tx.done])
}
export function clipText(c: Clip, frames?: readonly PoseFrame[]) {
  const r = c.report
  return [
    c.name,
    dateLabel(c.date),
    strokeLabels[c.options.stroke] + ' · ' + viewLabels[c.options.view] + ' · ' + handLabels[c.options.hand],
    timeLabel(c.start) +
      ' – ' +
      timeLabel(c.end) +
      '　' +
      c.rate +
      ' Hz　有效取樣 ' +
      r.usableFrames +
      '/' +
      r.totalFrames,
    r.summary,
    c.track ? trackText(c.track) : '',
    ...r.warnings,
    ...r.metrics.map((m) => timeLabel(m.time) + '　' + m.label + ' ' + m.value + m.unit + '　' + m.detail),
    ...r.cues.map((m) => timeLabel(m.time) + '　' + m.title + '\n' + m.detail + '\n' + m.drill),
    '手動擊球標記　' + (c.hits.map(timeLabel).join('、') || '無'),
    rallySummary(c.tags),
    inkSummary(c.ink ?? [], c.options.width, c.options.height),
    c.voices?.length
      ? '語音註記時間　' + c.voices.map((v) => timeLabel(v.time)).join('、') + '（音訊另存本機）'
      : '',
    c.court ? courtText(c.court, frames, c.options.width, c.options.height) : '',
    c.notes,
    '二維影像估計受視角與遮擋影響，僅供動作回顧。',
  ]
    .filter(Boolean)
    .join('\n')
}
export function gradeText(a: Evaluation) {
  const g = grade(a)
  return [
    dateLabel(a.date) + '　' + (a.observer === 'coach' ? '教練觀察' : '自評') + '　' + a.games + ' 局',
    '賽制　' + formatLabels[formatOf(a)],
    (g.level?.toFixed(1) ?? '—') + ' ' + g.label + '　證據完整度 ' + g.confidence,
    ...profileText(a),
    ...tenBallTests.map(
      (t) => t.label + '　' + (a.tests?.[t.id] !== undefined ? a.tests[t.id] + '/10' : '未測'),
    ),
    ...g.reasons,
    g.next,
    a.notes,
    gradingNotice,
  ].join('\n')
}
export async function download(text: string, ext = 'txt', destination: Output = 'share') {
  const name = 'DinkScope-' + Date.now() + '.' + ext
  if (Capacitor.isNativePlatform()) {
    return deliverNative(name, new Blob([text]), destination)
  } else {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([text], { type: ext === 'json' ? 'application/json' : 'text/plain;charset=utf-8' }),
    )
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
}
export async function clearExports() {
  if (!Capacitor.isNativePlatform()) return
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  const directory = Directory.Cache
  const { files } = await Filesystem.readdir({ directory, path: '' })
  for (const f of files)
    if (
      f.type === 'file' &&
      /^DinkScope-(?:\d+\.(txt|json)|preview-[0-9a-f-]{32,36}\.(mp4|mov)|reel-[0-9a-f-]{32,36}\.(webm|mp4))$/.test(
        f.name,
      )
    )
      await Filesystem.deleteFile({ directory, path: f.name })
}
export async function exportFor(
  data: Library,
  text?: string,
  destination: Output = 'share',
  includeAudio = false,
) {
  if (text !== undefined)
    return download('DinkScope　' + data.player.name + '\n\n' + text, 'txt', destination)
  const d = await db
  const clips = await Promise.all(
    data.clips.map(async (c) => ({
      ...c,
      voices: includeAudio ? c.voices : undefined,
      frames: await decodeSeries(await d.get('frames', c.id)),
    })),
  )
  const matches = []
  for (const index of data.matches ?? []) {
    const { current, stored } = await readMatchRecord(index)
    matches.push(exportMatch(current, stored))
  }
  const payload = JSON.stringify({
    version: 1,
    exportedAt: now(),
    player: data.player,
    clips,
    matches,
    grades: data.grades.map((a) => ({ ...a, format: formatOf(a) })),
    practice: data.practice,
  })
  const result = await download(payload, 'json', destination)
  if (new Blob([payload]).size > MAX_BACKUP_BYTES) return '已匯出。檔案超過 32 MiB，僅供查閱，無法整檔還原。'
  return result
}
