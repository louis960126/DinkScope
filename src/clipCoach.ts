import { armPosition, isDink, type FormProfile, type FormIssue, type FormReading } from './strokeReference'
import { createStrokeCoach, type FormStats, type StrokeGuidance } from './strokeCoach'
import { coachCues } from './coachCues'
import type { Landmark } from './motion'
import type { TrackStatus } from './practiceTarget'

export const clipLimit = 30
export type WindowBounds = { start: number; end: number }
export function validBounds({ start, end }: WindowBounds, duration: number) {
  return (
    Number.isFinite(duration) &&
    start >= 0 &&
    end <= duration + 0.0001 &&
    end - start >= 1 - 0.0001 &&
    end - start <= clipLimit + 0.0001
  )
}
export type ClipSample = { time: number; reading: FormReading; guidance: StrokeGuidance }
export type ClipReport = {
  frames: ClipSample[]
  stats: FormStats
  visible: number
  note: string
  width: number
  height: number
}
export function nearestFrame(rows: readonly ClipSample[], time: number) {
  if (!Number.isFinite(time) || !rows.length || time < rows[0].time - 0.001) return
  let first = 0,
    last = rows.length - 1
  while (first < last) {
    const i = Math.floor((first + last) / 2)
    if (rows[i].time < time) first = i + 1
    else last = i
  }
  const f = first > 0 && time - rows[first - 1].time < rows[first].time - time ? rows[first - 1] : rows[first]
  return Math.abs(f.time - time) < 0.078 ? f : undefined
}
export function reviewClip(
  { hand, stroke, stance }: FormProfile,
  rows: readonly {
    time: number
    people: readonly (readonly Landmark[])[]
    excluded?: number
    target?: TrackStatus
  }[],
  videoWidth: number,
  videoHeight: number,
): ClipReport {
  if (!rows.length || ![videoWidth, videoHeight].every((n) => Number.isFinite(n) && n > 0))
    throw Error('沒有可讀取的影片畫面。')
  const scale = Math.min(1, 640 / Math.max(videoWidth, videoHeight))
  const width = Math.round(videoWidth * scale),
    height = Math.round(videoHeight * scale)
  const step = createStrokeCoach(stroke, 5, 'clip')
  const issues = new Map<FormIssue, number>()
  const frames: ClipSample[] = []
  let visible = 0
  for (const row of rows) {
    const { time } = row
    if (!Number.isFinite(time) || time < 0 || (frames.length > 0 && frames.at(-1)!.time >= time))
      throw Error('這段影片的畫面時間不連續，請更換片段。')
    const reading = armPosition(hand, row.people, width, height, !!stance && isDink(stroke))
    if ('issue' in reading) issues.set(reading.issue, (issues.get(reading.issue) ?? 0) + 1)
    else visible++
    frames.push({ time, reading, guidance: step(reading, time) })
  }
  const stats = completeSet(frames.at(-1)!.guidance.form)
  const most = [...issues].sort((a, b) => b[1] - a[1])[0]
  const tracking = rows.some((row) => row.target)
  const excluded = rows.some((row) => row.excluded)
  const note =
    tracking && !rows.some((row) => row.target === 'matched')
      ? '無法確認點選的人。請選清楚的正面畫面，點在胸口，避開旁人和角落小窗。'
      : tracking && rows.some((row) => row.target !== 'matched')
        ? '部分畫面無法確認是同一人，已略過。請縮短選段，避開遮擋或人員交錯。'
        : !visible && excluded
          ? '已排除角落小窗。主畫面沒有可比對的手腕，請改用單人正面近拍。'
          : most && most[1] >= rows.length * 0.2
            ? '部分畫面未能追蹤。' + coachCues[most[0]]
            : !stats.started && stance && stats.preparation?.key.startsWith('feet')
              ? '找不到符合參考的預備站距。' + coachCues[stats.preparation.key] + '近拍可關閉站距檢查。'
              : !stats.started
                ? '找不到穩定的預備姿勢。片頭請保留一秒，讓手腕在身前停穩。'
                : !stats.attempts
                  ? stats.relocated
                    ? ''
                    : '已找到預備姿勢。請保留完整拉拍、送拍與回位，手腕不要出框。'
                  : stats.missed
                    ? '不完整或不確定的動作沒有列入比對。'
                    : ''
  return { frames, stats, visible, note, width, height }
}
export function completeSet(stats: FormStats): FormStats {
  return stats.stage === 'load' || stats.stage === 'send' ? { ...stats, missed: stats.missed + 1 } : stats
}
