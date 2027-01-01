import type { MatchFormat } from './matchTypes'

export type ScoreTeam = 'A' | 'B'
export type ScoreOutcome = ScoreTeam | 'replay' | null
export type ScoreRules = {
  format: MatchFormat
  firstServe: ScoreTeam
  scoring?: 'sideout' | 'rally'
  target?: number
  bestOf?: 1 | 3 | 5
  firstNear?: ScoreTeam
  /** Disable automatic rotations if ends are annotated explicitly. */
  switchEnds?: boolean
  /** Single game or deciding game only. null suppresses the mid-game rotation. */
  changeAt?: number | null
  winBy?: 1 | 2
  /** Optional local sudden-death ceiling. USA Pickleball has no default cap. */
  cap?: number
}
// A/B are fixed identities throughout the match, even after a change of ends.
export type ScoreRally = {
  time: number
  winner: ScoreOutcome
  near?: ScoreTeam
  /** Imported estimate. Never used as a confirmed result. */
  candidate?: ScoreTeam | null
}
export type ScoreBoardData = { rules: ScoreRules; rallies: ScoreRally[] }
export type EndRally = { time: number; winner: 'near' | 'far' | null | 'replay'; near?: ScoreTeam }
type Tally = Readonly<Record<ScoreTeam, number>>
export type ScoreState = Readonly<{
  game: number
  points: Tally
  wins: Tally
  serving: ScoreTeam
  /** Service rotation number, not an athlete ID. Only side-out doubles use 2. */
  server: 1 | 2
  /** As seen by the server facing the net. */
  side: 'left' | 'right'
  near: ScoreTeam
  winner: ScoreTeam | null
  call: string
}>
export type ScoredGame = { game: number; points: Tally; winner: ScoreTeam; time: number }
export type ScoreRow = {
  time: number
  winner: ScoreOutcome
  before: ScoreState
  after: ScoreState
  /** Points at the end of this rally, before a possible reset for the next game. */
  points: Tally
  point: ScoreTeam | null
  sideOut: boolean
  changedEnds: boolean
  gameWinner: ScoreTeam | null
  status: 'applied' | 'replay' | 'unknown' | 'blocked' | 'finished'
}
export type ScoreReport = {
  initial: ScoreState
  /** Last uninterrupted state, never extrapolated past a missing rally. */
  state: ScoreState
  games: ScoredGame[]
  rows: ScoreRow[]
  winner: ScoreTeam | null
  /** Zero-based row index. The unresolved rally itself has status unknown. */
  blockedAt: number | null
}

const other = (team: ScoreTeam): ScoreTeam => (team === 'A' ? 'B' : 'A')
const team = (v: unknown): v is ScoreTeam => v === 'A' || v === 'B'
const positive = (n: number) => Number.isSafeInteger(n) && n > 0
const increment = (score: Tally, who: ScoreTeam): Tally => ({ ...score, [who]: score[who] + 1 })

function prepare({
  format,
  firstServe,
  scoring = 'sideout',
  target = 11,
  bestOf = 1,
  firstNear = 'A',
  switchEnds = true,
  changeAt = Math.ceil(target / 2),
  winBy = 2,
  cap,
}: ScoreRules) {
  if (
    !team(firstServe) ||
    !team(firstNear) ||
    (format !== 'singles' && format !== 'doubles') ||
    (scoring !== 'sideout' && scoring !== 'rally') ||
    !positive(target) ||
    ![1, 3, 5].includes(bestOf) ||
    (winBy !== 1 && winBy !== 2) ||
    typeof switchEnds !== 'boolean' ||
    (cap !== undefined && (!positive(cap) || cap < target)) ||
    (changeAt !== null && (!positive(changeAt) || changeAt > target))
  )
    throw Error('請核對賽制、首發、換邊設定與目標分數。')

  const twoServers = format === 'doubles' && scoring === 'sideout'
  function call(state: Omit<ScoreState, 'call'>): ScoreState {
    const { points, serving, server, winner } = state
    const score = points[serving] + '-' + points[other(serving)]
    return { ...state, call: winner ? '' : score + (twoServers ? '-' + server : '') }
  }
  function startGame(game: number, near: ScoreTeam, wins: Tally): ScoreState {
    return call({
      game,
      points: { A: 0, B: 0 },
      wins,
      serving: game % 2 ? firstServe : other(firstServe),
      server: twoServers ? 2 : 1,
      side: 'right',
      near,
      winner: null,
    })
  }

  // USAP 2026 sections 4–6, 14.A, 15.C, 21.B and 21.F. Always advance a
  // confirmed rally atomically. Serving order and camera-side mapping differ.
  function advance(before: ScoreState, winner: ScoreTeam) {
    const kept = winner === before.serving
    const point = kept || scoring === 'rally' ? winner : null
    const points = point ? increment(before.points, point) : before.points
    const won =
      point &&
      points[point] >= target &&
      (points[point] - points[other(point)] >= winBy || points[point] === cap)
    if (won) {
      const wins = increment(before.wins, winner)
      const over = wins[winner] > bestOf / 2
      const changedEnds = !over && switchEnds
      const after = over
        ? call({ ...before, points, wins, winner })
        : startGame(before.game + 1, changedEnds ? other(before.near) : before.near, wins)
      return { point, points, gameWinner: winner, changedEnds, sideOut: false, after }
    }

    const changedEnds =
      switchEnds &&
      changeAt !== null &&
      before.game === bestOf &&
      point !== null &&
      points[point] === changeAt &&
      points[other(point)] < changeAt
    const near = changedEnds ? other(before.near) : before.near
    const sideOut = !kept && (!twoServers || before.server === 2)
    // A new doubles rotation always starts on the right. Keeping the serve
    // switches areas, as does passing it to a partner after a loss.
    const after = sideOut
      ? call({
          ...before,
          points,
          near,
          serving: winner,
          server: 1,
          side: format === 'singles' && points[winner] % 2 ? 'left' : 'right',
        })
      : call({
          ...before,
          points,
          near,
          server: kept ? before.server : 2,
          side: before.side === 'right' ? 'left' : 'right',
        })
    return { point, points, gameWinner: null, changedEnds, sideOut, after }
  }
  return { initial: startGame(1, firstNear, { A: 0, B: 0 }), advance }
}

function replay(
  rallies: readonly (ScoreRally | EndRally)[],
  rules: ScoreRules,
  fromEnds: boolean,
): ScoreReport {
  const { initial, advance } = prepare(rules)
  let state = initial
  let blockedAt: number | null = null
  const rows: ScoreRow[] = []
  const games: ScoredGame[] = []
  let last = -1
  for (const rally of rallies) {
    const { time, near, winner: raw } = rally
    if (!Number.isFinite(time) || time < 0 || time <= last) throw Error('回合時間應由小到大排列，不可重複。')
    last = time
    if (near !== undefined && !team(near)) throw Error('請核對鏡頭近端的隊伍。')
    const pending = blockedAt !== null
    const finished = !!state.winner
    if (!pending && !finished && near && near !== state.near) state = { ...state, near }
    const before = state
    let winner: ScoreOutcome
    if (raw === null || raw === 'replay') winner = raw
    else if (fromEnds && (raw === 'near' || raw === 'far')) {
      const n = near ?? (pending || finished ? null : before.near)
      winner = n ? (raw === 'near' ? n : other(n)) : null
    } else if (!fromEnds && team(raw)) winner = raw
    else throw Error('請使用對應的隊伍或場端，未能確認的回合請留為未知。')

    if (!finished && !pending && team(winner)) {
      const delta = advance(before, winner)
      if (delta.gameWinner) games.push({ game: before.game, points: delta.points, winner, time })
      rows.push({ time, winner, before, status: 'applied', ...delta })
      state = delta.after
    } else {
      const status = finished ? 'finished' : pending ? 'blocked' : winner === null ? 'unknown' : 'replay'
      if (status === 'unknown') blockedAt = rows.length
      rows.push({
        time,
        winner,
        before,
        after: before,
        points: before.points,
        point: null,
        sideOut: false,
        changedEnds: false,
        gameWinner: null,
        status,
      })
    }
  }
  return { initial, state, rows, games, winner: state.winner, blockedAt }
}

/** Recompute from the original start whenever an earlier decision changes. */
export function scoreMatch(rallies: readonly ScoreRally[], rules: ScoreRules): ScoreReport {
  return replay(rallies, rules, false)
}

/** Map near/far observations with the end assignment before each rally. */
export function scoreFromEnds(rallies: readonly EndRally[], rules: ScoreRules): ScoreReport {
  return replay(rallies, rules, true)
}

const invalidBoard = (): never => {
  throw Error('整場比賽的計分紀錄格式不正確，請確認賽制、時間與回合結果。')
}
function object(v: unknown) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return invalidBoard()
  return v as Record<string, unknown>
}
export const maxScoreRows = 50_000

/** Only replayable input is persisted. Ignore cached scores and unrelated fields. */
export function parseScoreboard(
  raw: unknown,
  ref: { format: MatchFormat; start: number; end: number },
): ScoreBoardData {
  const board = object(raw)
  const r = object(board.rules)
  if (
    !Number.isFinite(ref.start) ||
    !Number.isFinite(ref.end) ||
    ref.start < 0 ||
    ref.end <= ref.start ||
    r.format !== ref.format ||
    !team(r.firstServe) ||
    !Array.isArray(board.rallies) ||
    board.rallies.length > maxScoreRows
  )
    return invalidBoard()
  const rules: ScoreRules = { format: ref.format, firstServe: r.firstServe }
  for (const key of [
    'scoring',
    'target',
    'bestOf',
    'firstNear',
    'switchEnds',
    'changeAt',
    'winBy',
    'cap',
  ] as const) {
    if (r[key] !== undefined) Object.assign(rules, { [key]: r[key] })
  }
  try {
    prepare(rules)
  } catch {
    return invalidBoard()
  }
  let last = -1
  const rallies = Array.from(board.rallies, (item): ScoreRally => {
    const { time, winner, near, candidate } = object(item)
    if (
      typeof time !== 'number' ||
      !Number.isFinite(time) ||
      time < ref.start ||
      time > ref.end ||
      time <= last ||
      (!team(winner) && winner !== null && winner !== 'replay') ||
      (near !== undefined && !team(near)) ||
      (candidate !== undefined && candidate !== null && !team(candidate))
    )
      return invalidBoard()
    last = time
    return {
      time,
      winner,
      ...(near !== undefined ? { near } : {}),
      ...(candidate !== undefined ? { candidate } : {}),
    }
  })
  return { rules, rallies }
}

export function scoreDetail(row: ScoreRow) {
  if (row.status === 'unknown') return '待確認，暫停計分'
  if (row.status === 'blocked') return '較早的回合待確認，尚未計分'
  if (row.status === 'finished') return '完賽後的紀錄，未計入'
  if (row.status === 'replay') return '重打，保留原發球'
  const result = [
    row.point ? row.point + ' 隊得 1 分' : '',
    row.gameWinner
      ? row.gameWinner + ' 隊贏得本局'
      : row.sideOut
        ? '換 ' + row.after.serving + ' 隊發球'
        : !row.point
          ? '改由搭檔發球'
          : '',
    row.changedEnds ? '換邊' : '',
  ]
  return result.filter(Boolean).join(' · ')
}

export function scoreText(data: ScoreBoardData) {
  const r = data.rules
  const { state: s, blockedAt, games, rows } = scoreMatch(data.rallies, r)
  const threshold = r.changeAt === undefined ? Math.ceil((r.target ?? 11) / 2) : r.changeAt
  const endRule =
    r.switchEnds === false
      ? '手動換邊'
      : threshold === null
        ? '僅局間換邊'
        : '局間及單局或決勝局先到 ' + threshold + ' 分換邊'
  return [
    '比賽計分',
    [
      r.format === 'doubles' ? '雙打' : '單打',
      r.scoring === 'rally' ? '每球得分' : '發球得分',
      r.bestOf === 5 ? '五局三勝' : r.bestOf === 3 ? '三局兩勝' : '單局',
      (r.target ?? 11) + ' 分制，領先 ' + (r.winBy ?? 2) + ' 分' + (r.cap ? '，封頂 ' + r.cap + ' 分' : ''),
      r.firstServe + ' 隊首發',
      (r.firstNear ?? 'A') + ' 隊開局在近端',
      endRule,
    ].join(' · '),
    '以 0 比 0 開始，依輸入順序重算。候選交換可能斷裂，請確認實際完整回合。',
    ...games.map(
      (g) => '第 ' + g.game + ' 局　A ' + g.points.A + ' 比 ' + g.points.B + ' B　' + g.winner + ' 隊勝',
    ),
    '局數　A ' +
      s.wins.A +
      ' 比 ' +
      s.wins.B +
      ' B' +
      (s.winner ? '　' + s.winner + ' 隊獲勝' : '　尚未完賽'),
    ...(blockedAt === null ? [] : ['第 ' + (blockedAt + 1) + ' 筆待確認，分數僅計至中斷前。']),
    ...(s.winner
      ? []
      : [
          '第 ' +
            s.game +
            ' 局　A ' +
            s.points.A +
            ' 比 ' +
            s.points.B +
            ' B　' +
            s.serving +
            ' 隊發球　報分 ' +
            s.call,
        ]),
    ...rows.map((row, i) => {
      const result = row.winner === 'replay' ? '重打' : row.winner ? row.winner + ' 勝' : '待確認'
      const event = data.rallies[i]
      const proposal =
        event.candidate === undefined
          ? ''
          : event.candidate
            ? '　候選 ' + event.candidate + ' 勝'
            : '　交換候選'
      const start = i + 1 + '　' + row.time.toFixed(3) + ' 秒　' + result + proposal
      const assignment = event.near ? '　指定近端 ' + event.near : ''
      if (row.status === 'blocked' || row.status === 'finished')
        return start + assignment + '　' + scoreDetail(row)
      const serve =
        '第 ' +
        row.before.game +
        ' 局　近端 ' +
        row.before.near +
        '　' +
        row.before.serving +
        ' 發 ' +
        row.before.call
      const points = row.status === 'unknown' ? '' : '　A ' + row.points.A + ' 比 ' + row.points.B + ' B'
      return start + assignment + '　' + serve + '　' + scoreDetail(row) + points
    }),
  ].join('\n')
}
