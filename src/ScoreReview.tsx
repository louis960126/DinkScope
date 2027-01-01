import { useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Check, ListChecks, RotateCcw, Undo2 } from 'lucide-react'
import { timeLabel } from './data'
import { scoreMatch, type ScoreBoardData, type ScoreOutcome, type ScoreReport } from './matchScore'
import './scoreReview.css'

type Props = {
  board: ScoreBoardData
  score: ScoreReport
  data: { start: number; end: number }
  stage?: RefObject<HTMLElement | null>
  play: (time: number) => void
  seek: (time: number) => void
  time: number
  go: (index: number) => void
  onChange: (board: ScoreBoardData) => void
}

// Undo covers this review session only. A manual edit, reimport or rule change
// invalidates the previous row indices, even when the number of rows is unchanged.
type Session = { board: ScoreBoardData; history: number[] }
const outcomes = [
  ['A', 'A 勝'],
  ['B', 'B 勝'],
  ['replay', '重打'],
] as const

export function ScoreReview({ board, score, data, stage, play, seek, time, go, onChange }: Props) {
  const [session, setSession] = useState<Session>()
  const [early, setEarly] = useState<number>()
  const anchor = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const { rallies, rules } = board
  const { blockedAt, rows, state } = score
  const total = rallies.length
  const remaining = useMemo(() => rallies.reduce((n, r) => n + Number(r.winner === null), 0), [rallies])
  const previous = session?.history.at(-1)
  const current = blockedAt === null ? undefined : rallies[blockedAt]
  const candidate = current?.candidate
  const active = session?.board === board
  const host = stage?.current

  function watch(index: number) {
    go(index)
    play(Math.max(data.start, Math.min(data.end, rallies[index].time - 1.5)))
  }

  function start() {
    if (blockedAt === null) return
    setEarly(undefined)
    if (!active) setSession({ board, history: [] })
    watch(blockedAt)
    requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }))
  }

  function exit() {
    seek(time)
    setSession(undefined)
    setEarly(undefined)
    requestAnimationFrame(() => {
      anchor.current?.focus({ preventScroll: true })
      anchor.current?.scrollIntoView({ block: 'center' })
    })
  }

  function decide(winner: Exclude<ScoreOutcome, null>) {
    if (!active || !session || blockedAt === null || !current) return
    const next = rallies.slice()
    next[blockedAt] = { ...current, winner }
    // A previously confirmed row beyond this gap may also be the match point.
    const updated = scoreMatch(next, rules)
    if (updated.rows.at(-1)?.status === 'finished') {
      setEarly(updated.rows.findIndex((r) => r.status === 'finished'))
      return
    }
    const changed = { rules, rallies: next }
    setEarly(undefined)
    setSession({ board: changed, history: [...session.history, blockedAt] })
    onChange(changed)
    if (updated.blockedAt !== null) watch(updated.blockedAt)
    else seek(time)
  }

  function undo() {
    if (!active || !session || previous === undefined) return
    const next = rallies.slice()
    next[previous] = { ...next[previous], winner: null }
    const changed = { rules, rallies: next }
    setEarly(undefined)
    setSession({ board: changed, history: session.history.slice(0, -1) })
    onChange(changed)
    watch(previous)
  }

  if (rows.at(-1)?.status === 'finished') {
    const end = rows.findIndex((r) => r.status === 'finished')
    return (
      <div className="stack compact">
        <span className="warn" role="status">
          依目前賽制，第 {end} 筆已完賽。後面 {total - end} 筆未計入，請檢查局制、回合結果與多餘候選。
        </span>
        <button
          className="link"
          onClick={() => {
            go(end - 1)
            seek(rallies[end - 1].time)
          }}
        >
          回看完賽這一球
        </button>
      </div>
    )
  }

  const review = active && (
    <div className="mx-review" role="region" aria-label="逐球核對" tabIndex={-1} ref={panel}>
      <div className="between wrap">
        <b aria-live="polite" aria-atomic="true">
          {blockedAt === null
            ? '已核對全部回合'
            : '第 ' + (blockedAt + 1) + ' 球 · ' + timeLabel(rallies[blockedAt].time)}
        </b>
        <small>
          待核對 {remaining} ／ {total}
        </small>
      </div>
      <progress aria-label="已核對球數" max={total} value={total - remaining} />
      {current && blockedAt !== null ? (
        <>
          <div className="between wrap">
            <small>
              第 {state.game} 局 · A {state.points.A} 比 {state.points.B} B · 近端 {state.near} ·{' '}
              {state.serving} 發球
            </small>
            <button className="link" onClick={() => watch(blockedAt)}>
              <RotateCcw size={15} /> 回看本球
            </button>
          </div>
          {candidate ? (
            <button className="btn primary" onClick={() => decide(candidate)}>
              <Check size={18} /> 採用本球候選 · {candidate} 勝
            </button>
          ) : (
            <small className="mx-no-candidate">沒有勝方建議，請看完本球再判定。</small>
          )}
          <div className="mx-review-choices">
            {outcomes.map(([winner, title]) => (
              <button
                className="btn"
                key={winner}
                aria-label={'本球判定 ' + title}
                onClick={() => decide(winner)}
              >
                {title}
              </button>
            ))}
          </div>
          {early !== undefined && (
            <small className="warn" role="alert">
              此判定會讓比賽在第 {early} 筆結束，後面還有 {total - early}{' '}
              筆。這一球尚未寫入，請重看或回計分板檢查局制與回合。
            </small>
          )}
        </>
      ) : (
        <small role="status">
          {state.winner ? state.winner + ' 隊獲勝。' : '目前紀錄尚未達到完賽條件。'}
          按「儲存整場分析」保留修改。
        </small>
      )}
      <div className="between wrap">
        <button className="link" disabled={previous === undefined} onClick={undo}>
          <Undo2 size={16} /> 撤回上一球
        </button>
        <button className="link" onClick={exit}>
          回到計分板
        </button>
      </div>
    </div>
  )

  return (
    <div className="stack compact" ref={anchor} tabIndex={-1}>
      {current && (!active || host) && (
        <button className="btn" onClick={start}>
          <ListChecks size={18} />
          {active ? '繼續逐球核對' : '開始逐球核對'} · 剩 {remaining} 球
        </button>
      )}
      {active && host ? createPortal(review, host) : review}
    </div>
  )
}
