import { strokeLabels } from './motion'

export const rallyStrokes = {
  serve: strokeLabels.serve,
  return: '接發球',
  drive: strokeLabels.drive,
  drop: strokeLabels.drop,
  dink: strokeLabels.dink,
  volley: strokeLabels.volley,
  reset: '卸力重置',
  lob: '挑高球',
  overhead: strokeLabels.overhead,
  other: '其他球種',
}
export const rallyResults = {
  kept: '延續',
  winner: '致勝',
  net: '掛網',
  out: '出界',
  fault: '其他失誤',
}
export const rallyActors = { self: '本人', partner: '搭檔' }
export const rallyWings = { forehand: '正手', backhand: '反手' }
// Always from the tagged team's perspective facing the opponent.
export const rallyZones = {
  deepLeft: '左深',
  deepCenter: '中深',
  deepRight: '右深',
  midLeft: '左中',
  midCenter: '中央',
  midRight: '右中',
  shortLeft: '左短',
  shortCenter: '中短',
  shortRight: '右短',
}
export type RallyStroke = keyof typeof rallyStrokes
export type RallyResult = keyof typeof rallyResults
export type RallyZone = keyof typeof rallyZones
export type RallyContext = {
  actor?: keyof typeof rallyActors
  wing?: keyof typeof rallyWings
  rally?: number
}
export type RallyTag = RallyContext & {
  id: string
  time: number
  stroke: RallyStroke
  result: RallyResult
  zone?: RallyZone
}
export type RallyFilters = Partial<Pick<RallyTag, 'actor' | 'wing' | 'rally' | 'zone' | 'stroke'>> & {
  result?: RallyResult | 'error'
}
export const isError = (result: RallyResult) => result !== 'kept' && result !== 'winner'
export const chronological = (tags: readonly RallyTag[]) => [...tags].sort((a, b) => a.time - b.time)

export function filterRallies(tags: readonly RallyTag[], filters: RallyFilters) {
  const { stroke, actor, wing, rally, zone, result } = filters
  return tags.filter(
    (t) =>
      (!stroke || t.stroke === stroke) &&
      (!actor || t.actor === actor) &&
      (!wing || t.wing === wing) &&
      (!rally || t.rally === rally) &&
      (!zone || t.zone === zone) &&
      (!result || (result === 'error' ? isError(t.result) : t.result === result)),
  )
}

export function contextLabel({ rally, actor, wing }: RallyContext) {
  return [rally && `第 ${rally} 回合`, actor && rallyActors[actor], wing && rallyWings[wing]]
    .filter(Boolean)
    .join(' · ')
}

export function tagLabel(tag: RallyTag) {
  return [
    contextLabel(tag),
    rallyStrokes[tag.stroke],
    rallyResults[tag.result],
    tag.zone && !isError(tag.result) && rallyZones[tag.zone],
  ]
    .filter(Boolean)
    .join(' · ')
}

export function rallyTime(time: number) {
  if (!Number.isFinite(time) || time < 0) return '--:--.-'
  const tenths = Math.round(time * 10)
  const pad = (n: number) => n.toString().padStart(2, '0')
  const minutes = Math.floor(tenths / 600)
  const hours = minutes >= 60 ? pad(Math.floor(minutes / 60)) + ':' : ''
  return hours + pad(minutes % 60) + ':' + pad(Math.floor(tenths / 10) % 60) + '.' + (tenths % 10)
}

export function putTag(tags: readonly RallyTag[], draft: RallyTag): RallyTag[] {
  if (!Number.isFinite(draft.time) || draft.time < 0) throw new RangeError('影片時間無效')
  const { id, time, result, stroke, zone, actor, wing, rally } = draft
  if (
    !id ||
    !Object.hasOwn(rallyStrokes, stroke) ||
    !Object.hasOwn(rallyResults, result) ||
    (actor !== undefined && !Object.hasOwn(rallyActors, actor)) ||
    (wing !== undefined && !Object.hasOwn(rallyWings, wing)) ||
    (zone !== undefined && !Object.hasOwn(rallyZones, zone))
  )
    throw new TypeError('標記資料無效')
  if (rally !== undefined && (!Number.isInteger(rally) || rally < 1 || rally > 9999))
    throw new RangeError('回合編號須在 1 到 9999 之間')
  const tag: RallyTag = { id, time, result, stroke }
  if (!isError(result) && zone) tag.zone = zone
  if (actor) tag.actor = actor
  if (wing) tag.wing = wing
  if (rally) tag.rally = rally
  return chronological([...tags.filter((t) => t.id !== id), tag])
}

type Count = {
  total: number
  kept: number
  winner: number
  errors: number
  net: number
  out: number
  fault: number
}
const empty = (): Count => ({ total: 0, kept: 0, winner: 0, errors: 0, net: 0, out: 0, fault: 0 })

export function rallyStats(tags: readonly RallyTag[]) {
  const all = empty()
  const strokes = new Map<RallyStroke, Count>()
  const zones = new Map<RallyZone, number>()
  let located = 0
  for (const { result, stroke, zone } of tags) {
    const counts = strokes.get(stroke) ?? empty()
    for (const count of [all, counts]) {
      count.total++
      count[result]++
      if (isError(result)) count.errors++
    }
    strokes.set(stroke, counts)
    if (zone && !isError(result)) {
      located++
      zones.set(zone, (zones.get(zone) ?? 0) + 1)
    }
  }
  return { all, strokes, zones, located }
}

export function rallySummary(tags: RallyTag[]): string {
  if (!tags.length) return '尚無逐球標記'
  const sorted = chronological(tags)
  const { all, strokes, zones, located } = rallyStats(sorted)
  const rallyCount = new Set(sorted.flatMap((t) => (t.rally ? [t.rally] : []))).size
  const line = (count: Count) =>
    `${count.total} 拍，延續 ${count.kept}、致勝 ${count.winner}、失誤 ${count.errors}`
  return [
    `我方手動標記 ${line(all)}（掛網 ${all.net}、出界 ${all.out}、其他 ${all.fault}）`,
    ...Array.from(strokes, ([stroke, count]) => `${rallyStrokes[stroke]} ${line(count)}`),
    located
      ? `已記落點 ${located} 拍（我方視角） ${Array.from(zones, ([zone, n]) => rallyZones[zone] + ' ' + n).join('、')}`
      : '尚無落點紀錄',
    ...(rallyCount ? [`已標 ${rallyCount} 個不同回合編號`] : []),
    '只統計已標記的拍次，無法代表整場比分或勝率。',
    ...sorted.map((t) => rallyTime(t.time) + '　' + tagLabel(t)),
  ].join('\n')
}
