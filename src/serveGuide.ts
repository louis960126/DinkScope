import type { ScoreBoardData, ScoreRules, ScoreTeam } from './matchScore'
import type { CourtEnd } from './serveWindows'
import type { MatchFormat } from './matchTypes'

export type Turn = 'game' | 'swap' | 'same'
export type ServeMark = {
  time: number
  end: CourtEnd
  relation: number
  player?: 'same' | 'partner'
  uncertain?: boolean
  repeat?: boolean
  skip?: boolean
  turn?: Turn
}
export type ServeHint = {
  index: number
  mark: ServeMark
  server: ScoreTeam
  near: ScoreTeam
  game: number
  turn?: Turn
  candidate: ScoreTeam | null
  reason: string
  check: boolean
}
export type GuideRules = {
  format: MatchFormat
  target: number
  winBy: 1 | 2
  bestOf: 1 | 3 | 5
  firstNear: ScoreTeam
}
export type ServeGuide = { marks: ServeMark[]; settings: GuideRules }
const other = (s: ScoreTeam) => (s === 'A' ? 'B' : 'A')
const endToTeam = (s: CourtEnd, near: ScoreTeam) => (s === 'near' ? near : other(near))
export function newGuide(marks: ServeMark[], format: MatchFormat): ServeGuide {
  return {
    marks: marks.map(({ time, end, relation, uncertain, repeat }) => ({
      time,
      end,
      relation,
      ...(uncertain ? { uncertain } : {}),
      ...(repeat ? { repeat, skip: true } : {}),
    })),
    settings: { format, firstNear: 'A', target: 11, winBy: 2, bestOf: 3 },
  }
}

export function readGuide(
  value: unknown,
  match: { start: number; end: number; format: MatchFormat },
): ServeGuide {
  const invalid = (): never => {
    throw Error('整場比賽的發球候選不完整，請核對備份。')
  }
  if (!value || typeof value !== 'object') return invalid()
  const { settings: s, marks } = value as ServeGuide
  if (
    !s ||
    s.format !== match.format ||
    !['A', 'B'].includes(s.firstNear) ||
    ![7, 11, 15, 21].includes(s.target) ||
    ![1, 2].includes(s.winBy) ||
    ![1, 3, 5].includes(s.bestOf) ||
    !Array.isArray(marks) ||
    marks.length > Math.ceil((match.end - match.start) * 2) + 1
  )
    return invalid()
  let previous = -1
  return {
    settings: {
      format: s.format,
      target: s.target,
      winBy: s.winBy,
      firstNear: s.firstNear,
      bestOf: s.bestOf,
    },
    marks: Array.from(marks, (r) => {
      if (
        !r ||
        !Number.isFinite(r.time) ||
        r.time <= previous ||
        r.time < match.start ||
        r.time > match.end ||
        !['near', 'far'].includes(r.end) ||
        !Number.isFinite(r.relation) ||
        Math.abs(r.relation) > 1 ||
        (r.turn !== undefined && !['swap', 'same', 'game'].includes(r.turn)) ||
        (r.player !== undefined && !['same', 'partner'].includes(r.player)) ||
        [r.skip, r.uncertain, r.repeat].some((x) => x !== undefined && typeof x !== 'boolean')
      )
        return invalid()
      previous = r.time
      return {
        time: r.time,
        end: r.end,
        relation: r.relation,
        ...(r.turn ? { turn: r.turn } : {}),
        ...(r.player ? { player: r.player } : {}),
        ...(r.skip ? { skip: true } : {}),
        ...(r.repeat ? { repeat: true } : {}),
        ...(r.uncertain ? { uncertain: true } : {}),
      }
    }),
  }
}

// Count completed service rotations without guessing when doubles switched
// partners. This provisional tally only suggests changes of ends for review.
export function guideHints({ settings: s, marks }: ServeGuide) {
  const kept = marks.flatMap((mark, index) => (mark.skip ? [] : [{ mark, index }]))
  const rows: ServeHint[] = []
  const single = s.format === 'singles'
  let game = 1,
    near = s.firstNear,
    opening = true,
    run = 0,
    changed = false
  let points = { A: 0, B: 0 }
  let runFirst = 0
  function projected(side: ScoreTeam, end: number) {
    const second =
      !single &&
      !opening &&
      rows
        .slice(runFirst + 1, end)
        .some((x) => (x.mark.player ? x.mark.player === 'partner' : x.mark.relation <= -0.2))
    return points[side] + run - Number(second)
  }
  const qualifies = (side: ScoreTeam, end: number) => {
    const p = projected(side, end)
    return p >= s.target && p - points[other(side)] >= s.winBy
  }
  for (const { index, mark } of kept) {
    const prev = rows.at(-1)
    const side = prev?.server
    let turn = mark.turn
    if (prev && side) {
      const gap = mark.time - prev.mark.time
      if (!turn && gap >= 40) {
        if (game < s.bestOf && qualifies(side, rows.length)) turn = 'game'
        else if (
          game === s.bestOf &&
          !changed &&
          mark.end !== prev.mark.end &&
          projected(side, rows.length) === Math.ceil(s.target / 2) &&
          points[other(side)] < Math.ceil(s.target / 2)
        )
          turn = 'swap'
      }
      if (turn === 'game' || turn === 'swap') {
        near = other(near)
        changed = true
      }
      if (turn === 'game') {
        game++
        opening = true
        changed = false
        run = 0
        runFirst = rows.length
        points = { A: 0, B: 0 }
      } else if (endToTeam(mark.end, near) !== side) {
        points[side] += Math.max(0, run - (single || opening ? 1 : 2))
        run = 0
        runFirst = rows.length
        opening = false
      }
    }
    run++
    rows.push({
      mark,
      index,
      server: endToTeam(mark.end, near),
      near,
      game,
      turn: prev ? turn : undefined,
      candidate: null,
      reason: '待核對發球',
      check: !!mark.uncertain,
    })
  }
  let start = 0
  while (start < rows.length) {
    const first = rows[start],
      team = first.server
    let end = start + 1
    while (end < rows.length && rows[end].game === first.game && rows[end].server === team) end++
    const began = !start || rows[start - 1].game !== first.game
    const complete = rows[end]?.game === first.game
    const changes: number[] = []
    const unknown: number[] = []
    for (let i = start; i < end - 1; i++) {
      const next = rows[i + 1]
      if (next.mark.player) {
        if (next.mark.player === 'partner') changes.push(i)
        continue
      }
      if (next.turn === 'swap' || next.index !== rows[i].index + 1 || Math.abs(next.mark.relation) < 0.2)
        unknown.push(i)
      else if (next.mark.relation < 0) changes.push(i)
    }
    const contradictory = began
      ? rows.slice(start + 1, end).some((r) => r.mark.player === 'partner')
      : complete && end > start + 1 && rows.slice(start + 1, end).every((r) => r.mark.player === 'same')
    const inconsistent =
      !single && ((!began && complete && end - start < 2) || changes.length > 1 || contradictory)
    for (let i = start; i < end; i++) {
      const r = rows[i]
      const set = (winner: ScoreTeam | null, reason: string, check = false) => {
        r.candidate = winner
        r.reason = reason
        r.check = r.check || check
      }
      if (i === end - 1) {
        if (complete) set(other(team), '換隊發球', inconsistent)
        else if (end < rows.length || qualifies(team, end)) set(team, '推測局末，請確認', true)
        else set(null, '沒有下一球', true)
      } else if (inconsistent) set(null, '發球次序不連續', true)
      else if (single || began) set(team, single ? '同隊續發' : '開局由同一人續發')
      else if (end - start === 2 && complete) set(other(team), '兩球後換隊，推測下一球由搭檔發球', true)
      else if (changes.length === 1)
        set(
          i === changes[0] ? other(team) : team,
          i === changes[0] ? '下一球改由搭檔發球' : '推測原發球員續發',
          unknown.includes(i),
        )
      else if (complete && unknown.length === 1)
        set(i === unknown[0] ? other(team) : team, '依發球輪次推測', true)
      else if (unknown.includes(i) || complete) set(null, '同隊換人時刻不明', true)
      else set(team, '推測原發球員續發')
      if (rows[i + 1]?.mark.uncertain || rows[i + 1]?.turn || rows[i + 1]?.index !== r.index + 1)
        r.check = true
    }
    start = end
  }
  const rules: ScoreRules = { ...s, firstServe: rows[0]?.server ?? s.firstNear, scoring: 'sideout' }
  const board: ScoreBoardData = {
    rules,
    rallies: rows.map((r) => ({
      time: r.mark.time,
      winner: null,
      candidate: r.candidate,
      ...(r.turn === 'game' || r.turn === 'swap' ? { near: r.near } : {}),
    })),
  }
  return { rows, board }
}
