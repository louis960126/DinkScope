import { analyzeBallPath } from './matchBall'
import { matchTransform as courtTransform, courtZone, zoneLabels, type Point } from './court'
import { matchSkillText, type MatchReport } from './matchSkill'
import { matchAbilityText } from './matchAbility'
import { scoreText, scoreMatch, type ScoreBoardData } from './matchScore'
import type { BallEvent, BallSpeed, MatchFormat } from './matchTypes'
import type { MatchResult } from './matchRun'
import type { MatchIndex } from './matchArchive'

export function ids(format: MatchFormat) {
  return format === 'singles' ? [1, 3] : [1, 2, 3, 4]
}
export function code(id: number) {
  return (id <= 2 ? 'A' : 'B') + (id % 2 ? 1 : 2)
}
export function nameFor(idx: MatchIndex, id: number) {
  return [code(id), idx.labels[id - 1]].filter(Boolean).join(' ')
}
export function speedLabel(s: BallSpeed) {
  return s.kmh != null ? '約 ' + s.kmh + ' km/h' : Math.round(s.pixelsPerSecond) + ' px/s'
}
export function landing(p?: Point) {
  return p ? zoneLabels[courtZone(p)] + ' · (' + p.x.toFixed(1) + ', ' + p.y.toFixed(1) + ') 呎' : '位置不明'
}
export function lowerTime<T extends { time: number }>(list: T[], target: number) {
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const k = (lo + hi) >>> 1
    if (list[k].time < target) lo = k + 1
    else hi = k
  }
  return lo
}
export function closest<T extends { time: number }>(
  list: T[],
  target: number,
  within: number,
): T | undefined {
  const i = lowerTime(list, target)
  const next = list[i],
    prev = list[i - 1]
  const best = prev && (!next || next.time - target > target - prev.time) ? prev : next
  return best && Math.abs(best.time - target) <= within ? best : undefined
}
export function swapPartners(data: MatchResult, id: number, at: number) {
  if (data.format !== 'doubles' || !ids(data.format).includes(id) || at < data.start || at > data.end)
    throw Error('請選擇雙打球員及起始時間。')
  const mate = id + (id % 2 ? 1 : -1)
  function swap(n: number) {
    return n === id ? mate : n === mate ? id : n
  }
  return {
    ...data,
    lineups: data.lineups.map((f) =>
      f.time < at ? f : { ...f, players: f.players.map((p) => ({ ...p, id: swap(p.id) })) },
    ),
    events: data.events.map((e) =>
      e.time >= at && e.id && swap(e.id) !== e.id ? { ...e, id: swap(e.id), manual: true } : e,
    ),
  }
}
export function revise(data: MatchResult, old?: BallEvent, add?: BallEvent) {
  const events = data.events.filter((e) => e !== old)
  if (add) {
    const { time, x, y } = add
    if (!(time >= data.start && time <= data.end && x >= 0 && x <= 1 && y >= 0 && y <= 1))
      throw Error('超出分析範圍。')
    if (add.id != null && !ids(data.format).includes(add.id)) throw Error('請確認球員編號。')
    if (events.some((e) => Math.abs(e.time - time) < 0.015)) throw Error('這一格已有事件，請先移除或修正。')
    const court =
      add.kind === 'bounce' && data.corners ? courtTransform(data.corners)?.project(add) : undefined
    events.push({ ...add, court, manual: true, score: 1 })
  }
  events.sort((a, b) => a.time - b.time)
  const { speeds } = analyzeBallPath(data, data.points, data.lineups, events)
  if (!data.speed)
    for (const s of speeds) {
      delete s.kmh
      delete s.method
    }
  const suppressedHits = (data.suppressedHits ?? []).filter(
    (t) => !add || add.kind !== 'hit' || Math.abs(t - add.time) > 0.15,
  )
  if (old?.kind === 'hit' && add?.kind !== 'hit' && !suppressedHits.includes(old.time))
    suppressedHits.push(old.time)
  return { ...data, events, speeds, suppressedHits: suppressedHits.sort((a, b) => a - b) }
}
export const caution =
  '球速是場地校正與飛行模型推算的段均速，僅適用於原速定鏡。px/s 表示畫面移動速度。球拍圓圈為拍面中心候選，模糊或遮擋時會漏測。'
function scoreSummary(board: ScoreBoardData) {
  const end = scoreMatch(board.rallies, board.rules).rows.findIndex((r) => r.status === 'finished')
  const note =
    end < 0
      ? ''
      : '請先核對局制及回合。依目前設定第 ' +
        end +
        ' 筆已完賽，後 ' +
        (board.rallies.length - end) +
        ' 筆未計入。\n'
  return note + scoreText(board)
}
export function reportText(idx: MatchIndex, data: MatchResult, report: MatchReport) {
  if (data.mode.startsWith('發球掃描') && idx.guide) {
    const marks = idx.guide.marks
    const active = marks.filter((m) => !m.skip)
    return [
      idx.name,
      '快速發球掃描 · ' + (idx.format === 'singles' ? '單打' : '雙打'),
      '回合候選 ' +
        active.length +
        ' 筆，略過 ' +
        (marks.length - active.length) +
        ' 筆。快速掃描未進行球路追蹤或估級。',
      '位置和換人線索可能誤判，確認回合勝方後才會計分。',
      '',
      idx.scoreboard ? scoreSummary(idx.scoreboard) : '尚未建立計分表。',
      '',
      '發球觀察（候選）',
      ...marks.map(
        (m, i) =>
          i +
          1 +
          '　' +
          m.time.toFixed(2) +
          ' 秒　' +
          (m.end === 'near' ? '近端' : '遠端') +
          '發球' +
          (m.skip ? '　已略過' : '') +
          (m.repeat ? '　疑似重播' : ''),
      ),
    ].join('\n')
  }
  return [
    idx.name,
    data.start.toFixed(3) +
      '–' +
      data.end.toFixed(3) +
      ' 秒 · ' +
      data.width +
      ' × ' +
      data.height +
      ' · ' +
      data.frames +
      ' 格，略過 ' +
      data.skipped +
      ' 格',
    '追蹤球點 ' +
      data.points.length +
      ' 個 · ' +
      (data.autoCourt ? '自動' : '手動') +
      '定位 · 人工修訂 ' +
      idx.edits +
      ' 次',
    ...ids(idx.format).map((id) => {
      const samples = data.lineups.flatMap((l) => l.players.filter((p) => p.id === id))
      return (
        nameFor(idx, id) +
        '　球員 ' +
        samples.length +
        '/' +
        data.lineups.length +
        ' 格　拍面候選 ' +
        samples.filter((a) => a.paddle).length +
        ' 格'
      )
    }),
    caution,
    ...(idx.scoreboard ? ['', scoreSummary(idx.scoreboard), ''] : []),
    ...(data.retimed ? ['此片未確認原速，已停用估級及公里時速。'] : []),
    ...(data.resumedAt?.length
      ? [
          '中斷續算於 ' +
            data.resumedAt.map((t) => t.toFixed(3)).join('、') +
            ' 秒，請核對銜接處的球員與球路。',
        ]
      : []),
    matchSkillText(report),
    '',
    ...report.players.map((p) => matchAbilityText(p, report.format, !!data.retimed)),
    '',
    '彈跳候選 · 以遠端左角為原點，往右、往近端為正向',
    ...data.events
      .filter((e) => e.kind === 'bounce')
      .map((e) => e.time.toFixed(3) + ' 秒　' + landing(e.court) + (e.manual ? '　人工修訂' : '')),
    '速度',
    ...data.speeds.map(
      (s) =>
        s.start.toFixed(3) +
        '–' +
        s.end.toFixed(3) +
        ' 秒　' +
        speedLabel(s) +
        '　' +
        (s.method ?? '影像位移'),
    ),
  ].join('\n')
}
