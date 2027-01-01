import type { Stroke } from './motion'
import { uid } from './uid'
export type Span = { start: number; end: number }
export type Take = Span & {
  id: string
  selected: boolean
  peak?: number
  strength?: number
  stroke?: Stroke
}
export const seconds = (n: number) => Math.round(n * 1000) / 1000
export const orderTakes = (xs: Take[]) => [...xs].sort((a, b) => a.start - b.start || a.end - b.end)
export const takenDuration = (xs: readonly Span[]) => xs.reduce((n, x) => n + x.end - x.start, 0)
export function usableSpan(x: Span, duration: number) {
  return (
    [x.start, x.end, duration].every(Number.isFinite) &&
    x.start >= 0 &&
    x.end <= duration + 1e-6 &&
    x.end - x.start >= 1 - 1e-8 &&
    x.end - x.start <= 30.001
  )
}
export function checkSelection(xs: readonly Span[], duration: number) {
  if (!xs.length) return '請先勾選片段。'
  let prev = -1
  for (const x of xs) {
    if (!usableSpan(x, duration)) return '每段須在原片內，長度 1 至 30 秒。'
    if (x.start < prev - 1e-6) return '勾選的片段重疊，請先合併或調整起訖時間。'
    prev = x.end
  }
  return ''
}
// Keep half-open boundaries so tags on a split go to exactly one take.
export function inside(time: number, span: Span, duration: number) {
  return time >= span.start && (time < span.end || (time === duration && span.end === duration))
}
export function splitTake(xs: Take[], id: string, time: number) {
  const old = xs.find((x) => x.id === id),
    p = seconds(time)
  if (!old || !Number.isFinite(p) || p - old.start < 1 - 1e-8 || old.end - p < 1 - 1e-8)
    throw Error('請將播放位置移到片段內，左右各留至少一秒。')
  const base = { selected: old.selected, stroke: old.stroke }
  return orderTakes([
    ...xs.filter((x) => x.id !== id),
    { ...base, id: old.id, start: old.start, end: p },
    { ...base, id: uid(), start: p, end: old.end },
  ])
}
export function joinTake(xs: Take[], id: string) {
  const i = xs.findIndex((x) => x.id === id),
    a = xs[i],
    b = xs[i + 1]
  if (!a || !b) throw Error('後面沒有可以合併的片段。')
  const end = Math.max(a.end, b.end)
  if (end - a.start > 30.001) throw Error('連同中間空檔超過 30 秒，請先縮短片段。')
  const merged: Take = {
    id: a.id,
    start: a.start,
    end,
    selected: false,
    stroke: a.stroke === b.stroke ? a.stroke : undefined,
  }
  return [...xs.slice(0, i), merged, ...xs.slice(i + 2)]
}
export function takeTitle(name: string, span: Span, stroke: string) {
  const suffix = ' · ' + stroke + ' ' + span.start.toFixed(2) + '–' + span.end.toFixed(2) + 's'
  let prefix = (name.trim() || '練習').slice(0, Math.max(1, 60 - suffix.length))
  if (/[\ud800-\udbff]$/.test(prefix)) prefix = prefix.slice(0, -1)
  return prefix + suffix
}
// This local grouping hint helps avoid double counting re-imports by the same
// player. It isn't a guarantee of equal content or a stable player identity.
export async function groupForMovie(file: Blob, player: string): Promise<string> {
  try {
    const bytes = 4096
    const parts: BlobPart[] = [player + '|' + file.size + '|']
    const count = Math.min(12, Math.ceil(file.size / bytes))
    for (let i = 0; i < count; i++) {
      const at = Math.floor((Math.max(file.size - bytes, 0) * i) / Math.max(1, count - 1))
      parts.push(file.slice(at, at + bytes))
    }
    const digest = await crypto.subtle.digest('SHA-256', await new Blob(parts).arrayBuffer())
    return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('')
  } catch {
    return uid()
  }
}
