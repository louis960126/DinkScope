import type { PoseFrame } from './motion'
import type { TrackedFrame } from './people'
import { stableTracks } from './tracking'

export type TrackReview = {
  // A positive id is local to this pass only. Zero means no selected candidate.
  ids: number[]
  multi: number[]
  uncertain: number[]
}
export type Mode = 'track' | 'tail' | 'frame'
export type Scene = { rows: TrackedFrame[]; choices: number[]; sourceId: string }

export function listTracks(rows: TrackedFrame[]) {
  const found = new Map<number, { id: number; first: number; last: number; count: number }>()
  rows.forEach(({ people }, i) => {
    for (const p of people) {
      if (p.uncertain) continue
      const item = found.get(p.id) ?? { id: p.id, first: i, last: i, count: 0 }
      item.count++
      item.last = i
      found.set(p.id, item)
    }
  })
  return Array.from(found.values()).sort((a, b) => b.count - a.count || a.first - b.first || a.id - b.id)
}

export function pickPerson(rows: TrackedFrame[], ids: number[], index: number, id: number, mode: Mode) {
  if (ids.length !== rows.length) throw Error('選取紀錄與影片取樣不符。')
  const person = rows[index]?.people.find((p) => p.id === id)
  if (!person) throw Error('這張畫面找不到該人選。')
  let conflict = 0
  const next = ids.map((previous, i) => {
    if (i !== index && (person.uncertain || mode === 'frame' || (mode === 'tail' && i < index)))
      return previous
    const match = rows[i]?.people.find((p) => p.id === id)
    if (!match || (match.uncertain && i !== index)) return previous
    if (previous && previous !== id) conflict++
    return id
  })
  return { next, conflict }
}

export function projectPerson(rows: TrackedFrame[], ids: number[], w: number, h: number) {
  const track: TrackReview = { ids: [...ids], multi: [], uncertain: [] }
  if (rows.length !== ids.length || !ids.some(Boolean)) throw Error('請先選擇球員。')
  const selected = rows.map(({ time, people }, i) => {
    if (people.length > 1) track.multi.push(i)
    const match = people.find((p) => p.id === ids[i])
    if (ids[i] && !match) throw Error('請重新確認球員。')
    if (match?.uncertain) track.uncertain.push(i)
    return { time, landmarks: match?.landmarks ?? null }
  })
  return { frames: stableTracks(selected, w, h), track }
}

export function parseTrack(value: unknown, frames: PoseFrame[]): TrackReview {
  const invalid = () => {
    throw Error('備份中的多人選取紀錄格式不正確。')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const { ids, multi, uncertain } = value as TrackReview
  const n = frames.length
  if (
    !Array.isArray(ids) ||
    ids.length !== n ||
    !ids.some(Boolean) ||
    ids.some((id, i) => !Number.isSafeInteger(id) || id < 0 || id > 4 * n || (!id && frames[i].landmarks))
  )
    return invalid()
  for (const a of [multi, uncertain]) {
    if (
      !Array.isArray(a) ||
      a.length > n ||
      a.some((i, k) => !Number.isSafeInteger(i) || i < 0 || i >= n || (k > 0 && a[k - 1] >= i))
    )
      return invalid()
  }
  const counts = new Map<number, number>()
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
  if (uncertain.some((i) => !ids[i] || counts.get(ids[i]) !== 1)) return invalid()
  return { ids: [...ids], multi: [...multi], uncertain: [...uncertain] }
}

export function trackText(track: TrackReview) {
  const chosen = track.ids.filter(Boolean)
  return (
    '多人追蹤 · 已選 ' +
    chosen.length +
    '／' +
    track.ids.length +
    ' 張，來自 ' +
    new Set(chosen).size +
    ' 組編號。多人同框 ' +
    track.multi.length +
    ' 張。共 ' +
    track.uncertain.length +
    ' 張不確定人選由使用者逐張指定。'
  )
}

export function selectedRuns(ids: number[]) {
  const runs: { id: number; first: number; last: number }[] = []
  ids.forEach((id, i) => {
    if (!id) return
    const previous = runs.at(-1)
    if (previous && previous.id === id && previous.last === i - 1) previous.last = i
    else runs.push({ id, first: i, last: i })
  })
  return runs
}

export function nextIssue(rows: TrackedFrame[], ids: number[], start: number, kind: 'gap' | 'review') {
  const flag = (i: number) => (kind === 'gap' ? !ids[i] : rows[i].people.some((p) => p.uncertain))
  for (let step = 1; step < rows.length; step++) {
    const i = (start + step) % rows.length
    if (flag(i) && (kind === 'review' || i === 0 || !flag(i - 1))) return i
  }
  return -1
}
