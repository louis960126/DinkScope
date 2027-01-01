import { useMemo, useState, type RefObject } from 'react'
import { ChevronLeft, ChevronRight, Timer } from 'lucide-react'
import { timeLabel } from './data'
import { Modal } from './ui'
import type { MatchResult } from './matchRun'
import type { MatchReport } from './matchSkill'
import { ScoreReview } from './ScoreReview'
import {
  maxScoreRows,
  scoreDetail,
  scoreMatch,
  type ScoreBoardData,
  type ScoreOutcome,
  type ScoreRally,
  type ScoreRules,
  type ScoreState,
  type ScoreTeam,
} from './matchScore'

type Props = {
  data: Pick<MatchResult, 'format' | 'start' | 'end'>
  report: Pick<MatchReport, 'rallies'>
  time: number
  seek: (time: number) => void
  reviewStage?: RefObject<HTMLElement | null>
  reviewSeek?: (time: number) => void
  value?: ScoreBoardData
  onChange: (value: ScoreBoardData | undefined) => void
}

const perPage = 6
const teamOptions = [
  ['A', 'A 隊'],
  ['B', 'B 隊'],
] as const
const winnerOptions = [
  ['', '待確認'],
  ['A', 'A 勝'],
  ['B', 'B 勝'],
  ['replay', '重打'],
] as const
function Choice({
  label,
  options,
  value,
  set,
}: {
  label: string
  options: readonly (readonly [string, string])[]
  value: string
  set: (value: string) => void
}) {
  return (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}
function RulePicker({ rules: r, set }: { rules: ScoreRules; set: (r: ScoreRules) => void }) {
  const target = r.target ?? 11
  const targets = [...new Set([7, 11, 15, 21, target])].map((n) => [String(n), n + ' 分'] as const)
  const caps = [...new Set([target, target + 2, target + 4, ...(r.cap ? [r.cap] : [])])].filter(
    Number.isSafeInteger,
  )
  const rotations: [string, string][] = [
    ['auto', '局間與半局'],
    ['game', '僅局間'],
    ['off', '手動換邊'],
  ]
  const custom = r.changeAt && r.changeAt !== Math.ceil(target / 2)
  if (custom) rotations.push(['custom', '局間與第 ' + r.changeAt + ' 分'])
  const update = (delta: Partial<ScoreRules>) => set({ ...r, ...delta })
  return (
    <details className="mx-metric">
      <summary>計分設定</summary>
      <div className="stack compact">
        <div className="pair">
          <Choice
            label="第一局首發"
            value={r.firstServe}
            options={teamOptions}
            set={(s) => update({ firstServe: s as ScoreTeam })}
          />
          <Choice
            label="開局近端"
            value={r.firstNear ?? 'A'}
            options={teamOptions}
            set={(s) => update({ firstNear: s as ScoreTeam })}
          />
          <Choice
            label="計分方式"
            value={r.scoring ?? 'sideout'}
            options={[
              ['sideout', '發球得分'],
              ['rally', '每球得分'],
            ]}
            set={(s) => update({ scoring: s as ScoreRules['scoring'] })}
          />
          <Choice
            label="局制"
            value={String(r.bestOf ?? 1)}
            options={[
              ['1', '單局'],
              ['3', '三局兩勝'],
              ['5', '五局三勝'],
            ]}
            set={(s) => update({ bestOf: Number(s) as ScoreRules['bestOf'] })}
          />
          <Choice
            label="目標分"
            value={String(target)}
            options={targets}
            set={(s) =>
              update({
                target: Number(s),
                cap: undefined,
                changeAt: r.changeAt === null ? null : undefined,
              })
            }
          />
          <Choice
            label="勝分差"
            value={String(r.winBy ?? 2)}
            options={[
              ['2', '領先 2 分'],
              ['1', '領先 1 分'],
            ]}
            set={(s) => update({ winBy: Number(s) as 1 | 2 })}
          />
          <Choice
            label="封頂分"
            value={r.cap ? String(r.cap) : ''}
            options={[['', '無封頂'], ...caps.map((n) => [String(n), n + ' 分'] as const)]}
            set={(s) => update({ cap: s ? Number(s) : undefined })}
          />
          <Choice
            label="交換場地"
            value={r.switchEnds === false ? 'off' : r.changeAt === null ? 'game' : custom ? 'custom' : 'auto'}
            options={rotations}
            set={(s) =>
              update({
                switchEnds: s !== 'off',
                changeAt: s === 'game' ? null : s === 'custom' ? r.changeAt : undefined,
              })
            }
          />
        </div>
        <small>
          每局輪換首發。半局換邊只在單局或決勝局先達 {r.changeAt ?? Math.ceil(target / 2)}{' '}
          分時發生。調整目標分會重設封頂和半局門檻。
        </small>
        <small>
          發球得分制只在發球方贏回合時加分。本頁的每球得分制每輪由一人發球，接發方也能得分並直接贏下比賽。
        </small>
      </div>
    </details>
  )
}

function serveText(state: ScoreState) {
  return state.serving + ' 隊發球 · ' + (state.side === 'right' ? '右區' : '左區') + ' · 報分 ' + state.call
}
function previousIndex(list: ScoreRally[], time: number) {
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (list[mid].time <= time + 1e-6) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}
export function MatchBoard({ data, report, time, seek, reviewStage, reviewSeek, value, onChange }: Props) {
  const [opened, setOpened] = useState(false)
  const [page, setPage] = useState(0)
  const [remove, askRemove] = useState<number | 'all'>()
  const defaults = useMemo<ScoreBoardData>(
    () => ({ rules: { format: data.format, firstServe: 'A' }, rallies: [] }),
    [data.format],
  )
  const board = value ?? defaults
  const { rallies, rules } = board
  const result = useMemo(() => scoreMatch(rallies, rules), [rallies, rules])
  const { rows, state, initial, games, blockedAt } = result
  const finishedEarly = rows.at(-1)?.status === 'finished'
  const candidates = useMemo(
    () =>
      report.rallies.flatMap((r, i) =>
        Number.isFinite(r.start) &&
        r.start >= data.start &&
        r.start <= data.end &&
        (!i || r.start > report.rallies[i - 1].start)
          ? [{ time: r.start, winner: null, candidate: r.winner }]
          : [],
      ),
    [report.rallies, data.start, data.end],
  )
  const pages = Math.ceil(rows.length / perPage)
  const first = Math.max(0, Math.min(page, pages - 1)) * perPage
  const previous = previousIndex(rallies, time)
  const cursor = previous < 0 ? initial : rows[previous].after
  const close = (i: number) => !!rallies[i] && Math.abs(rallies[i].time - time) < 0.016
  const duplicate = close(previous) ? previous : close(previous + 1) ? previous + 1 : -1
  const outside =
    !Number.isFinite(time) || time < data.start || time > data.end || rallies.length >= maxScoreRows
  const canInsert = duplicate < 0 && !outside && !cursor.winner
  const firstUnknown = blockedAt === null ? null : blockedAt + 1
  const go = (i: number) => setPage(Math.floor(Math.max(0, i) / perPage))
  function replace(i: number, edit: Partial<ScoreRally>) {
    const next = rallies.slice()
    next[i] = { ...next[i], ...edit }
    onChange({ rules, rallies: next })
  }
  function record(winner: ScoreOutcome) {
    if (!canInsert) return
    const next = rallies.slice()
    next.splice(previous + 1, 0, { time, winner })
    go(previous + 1)
    onChange({ rules, rallies: next })
  }
  function discard() {
    if (remove === undefined) return
    if (remove === 'all') {
      setPage(0)
      onChange(undefined)
    } else {
      const next = rallies.filter((_, i) => i !== remove)
      go(Math.min(next.length - 1, remove))
      onChange({ rules, rallies: next })
    }
    askRemove(undefined)
  }
  return (
    <details className="panel mx-board" onToggle={(e) => setOpened(e.currentTarget.open)}>
      <summary>
        比賽計分
        {rows.length > 0 && (
          <small>
            {' '}
            ·{' '}
            {finishedEarly
              ? '完賽位置待核對'
              : state.winner
                ? state.winner + ' 隊勝'
                : firstUnknown
                  ? '第 ' + firstUnknown + ' 筆待確認'
                  : '第 ' + state.game + ' 局　A ' + state.points.A + ' 比 ' + state.points.B + ' B'}
          </small>
        )}
      </summary>
      {opened && (
        <div className="stack">
          <small>原片需從 0 比 0 開始。候選交換可能斷裂，請確認實際完整回合。換邊後 A、B 仍代表原隊。</small>
          <div className="stack compact" aria-label="計分結果">
            <div className="between wrap">
              <b>
                {finishedEarly
                  ? '完賽位置待核對'
                  : state.winner
                    ? state.winner + ' 隊獲勝'
                    : '第 ' + state.game + ' 局'}
                {firstUnknown ? ' · 計分暫停' : ''}
              </b>
              <small>
                局數　A {state.wins.A} 比 {state.wins.B} B
              </small>
            </div>
            <div className="mx-stats" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
              {(['A', 'B'] as const).map((id) => (
                <div key={id}>
                  <small>
                    {id} 隊 · {state.near === id ? '近端' : '遠端'}
                  </small>
                  <b aria-label={id + ' 隊分數'}>{state.points[id]}</b>
                </div>
              ))}
            </div>
            {!state.winner && (
              <div className="mx-tip">
                <b>{serveText(state)}</b>
              </div>
            )}
            {games.map((g) => (
              <button key={g.game} className="mx-jump" onClick={() => seek(g.time)}>
                第 {g.game} 局　A {g.points.A} 比 {g.points.B} B　{g.winner} 隊勝
              </button>
            ))}
            {blockedAt !== null && (
              <div className="stack compact">
                <span role="status" className="warn">
                  第 {firstUnknown} 筆待確認，目前只計到這筆之前。
                </span>
                <button
                  className="link"
                  onClick={() => {
                    go(blockedAt)
                    seek(rows[blockedAt].time)
                  }}
                >
                  回看第一筆待確認
                </button>
              </div>
            )}
            {!!rows.length && (
              <ScoreReview
                board={board}
                score={result}
                data={data}
                stage={reviewStage}
                play={reviewSeek ?? seek}
                seek={seek}
                time={time}
                go={go}
                onChange={onChange}
              />
            )}
            <small>
              {data.format === 'singles' ? '單打' : '雙打'} ·{' '}
              {rules.scoring === 'rally' ? '每球得分' : '發球得分'} · {rules.target ?? 11} 分 ·{' '}
              {rules.bestOf === 5 ? '五局三勝' : rules.bestOf === 3 ? '三局兩勝' : '單局'} · 領先{' '}
              {rules.winBy ?? 2} 分{rules.cap ? ' · ' + rules.cap + ' 分封頂' : ''}
            </small>
            <RulePicker rules={rules} set={(rules) => onChange({ rules, rallies })} />
          </div>
          {!rows.length && (
            <div className="stack compact">
              <button
                className="btn"
                disabled={!candidates.length || candidates.length > maxScoreRows}
                onClick={() => {
                  setPage(0)
                  onChange({ rules, rallies: candidates })
                }}
              >
                匯入交換候選
              </button>
              <small>
                找到 {candidates.length}{' '}
                段交換。匯入後逐筆核對，未確認的建議不會自動加分。也可直接從空表記錄。
              </small>
            </div>
          )}
          <div className="stack compact">
            <div className="between wrap">
              <b>記錄當前回合</b>
              <small className="mono">{timeLabel(time)}</small>
            </div>
            {blockedAt !== null && previous >= blockedAt ? (
              <small>此刻比分未定，仍可先記錄後續勝方。</small>
            ) : cursor.winner ? (
              <small>此刻已完賽，請回到較早時間補記或更正。</small>
            ) : (
              <small>
                此刻 · 第 {cursor.game} 局　A {cursor.points.A} 比 {cursor.points.B} B<br />
                {serveText(cursor)} · 近端 {cursor.near}
              </small>
            )}
            <div className="pair">
              <button className="btn primary" disabled={!canInsert} onClick={() => record('A')}>
                A 勝
              </button>
              <button className="btn primary" disabled={!canInsert} onClick={() => record('B')}>
                B 勝
              </button>
              <button className="btn" disabled={!canInsert} onClick={() => record('replay')}>
                重打
              </button>
              <button className="btn" disabled={!canInsert} onClick={() => record(null)}>
                待確認
              </button>
            </div>
            {duplicate >= 0 && (
              <button className="link" onClick={() => go(duplicate)}>
                此刻已登記，查看第 {duplicate + 1} 筆
              </button>
            )}
            {outside && <small className="warn">時間超出分析範圍或紀錄已達上限。</small>}
            <small>請以每個完整回合的開始時間記錄。比分會依時間順序重算。按「儲存整場分析」保留修改。</small>
          </div>
          {!!rows.length && (
            <div className="stack compact">
              <div className="between wrap">
                <b>回合明細 · {rows.length} 筆</b>
                <button className="link red" onClick={() => askRemove('all')}>
                  清空計分
                </button>
              </div>
              <small>可修正勝方或指定此回合開始時的近端隊伍。調整球路後請再核對已匯入的候選。</small>
              {pages > 1 && (
                <div className="between wrap">
                  <button
                    className="icon"
                    aria-label="前頁回合"
                    disabled={!first}
                    onClick={() => go(first - perPage)}
                  >
                    <ChevronLeft />
                  </button>
                  <span>
                    {first / perPage + 1} ／ {pages}
                  </span>
                  <button
                    className="icon"
                    aria-label="後頁回合"
                    disabled={first + perPage >= rows.length}
                    onClick={() => go(first + perPage)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              )}
              {rows.slice(first, first + perPage).map((row, offset) => {
                const i = first + offset,
                  n = i + 1,
                  event = rallies[i]
                const pending = row.status === 'blocked' || row.status === 'finished'
                return (
                  <div key={row.time} className="mx-edit stack compact">
                    <div className="between wrap">
                      <button
                        className="mx-jump"
                        aria-label={'回看計分第 ' + n + ' 筆'}
                        onClick={() => seek(row.time)}
                      >
                        <Timer size={16} />
                        {n} · {timeLabel(row.time)}
                      </button>
                      <button
                        className="link red"
                        aria-label={'刪除計分第 ' + n + ' 筆'}
                        onClick={() => askRemove(i)}
                      >
                        刪除
                      </button>
                    </div>
                    {!pending && (
                      <small>
                        第 {row.before.game} 局 · {serveText(row.before)} · 近端 {row.before.near}
                      </small>
                    )}
                    {event.candidate !== undefined && (
                      <small>
                        交換候選 · {event.candidate ? event.candidate + ' 隊可能勝出' : '未辨識勝方'}
                        {event.candidate && event.winner === null && (
                          <button className="link" onClick={() => replace(i, { winner: event.candidate })}>
                            採用建議
                          </button>
                        )}
                      </small>
                    )}
                    <div className="pair">
                      <Choice
                        label={'第 ' + n + ' 筆結果'}
                        value={row.winner ?? ''}
                        options={winnerOptions}
                        set={(v) => replace(i, { winner: (v || null) as ScoreOutcome })}
                      />
                      <Choice
                        label={'第 ' + n + ' 筆近端'}
                        value={event.near ?? ''}
                        options={[['', '沿用'], ...teamOptions]}
                        set={(v) => replace(i, { near: (v || undefined) as ScoreTeam | undefined })}
                      />
                    </div>
                    <small>
                      {scoreDetail(row)}
                      {row.status === 'applied' ? '　A ' + row.points.A + ' 比 ' + row.points.B + ' B' : ''}
                    </small>
                  </div>
                )
              })}
            </div>
          )}
          {remove !== undefined && (
            <Modal title={remove === 'all' ? '清空計分' : '刪除這筆計分'} close={() => askRemove(undefined)}>
              <p>
                {remove === 'all'
                  ? '會清空所有回合與計分設定，保留影片分析和交換候選。'
                  : '移除第 ' + (remove + 1) + ' 筆並重新計算之後的比分與發球順序。'}
              </p>
              <button className="btn danger" onClick={discard}>
                {remove === 'all' ? '確認清空計分' : '確認刪除這筆'}
              </button>
              <button className="btn" onClick={() => askRemove(undefined)}>
                取消
              </button>
            </Modal>
          )}
        </div>
      )}
    </details>
  )
}
