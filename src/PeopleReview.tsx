import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Undo2, LocateFixed, UsersRound, X } from 'lucide-react'
import { timeLabel } from './data'
import { Modal } from './ui'
import {
  listTracks,
  pickPerson,
  nextIssue,
  selectedRuns,
  trackText,
  type Scene,
  type Mode,
  type TrackReview,
} from './selection'
import type { TrackedPerson } from './people'
import './people.css'

const edges = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
  [27, 31],
  [28, 32],
]
function position(p: TrackedPerson) {
  const seen = p.landmarks.filter(
    (k) => (k.visibility ?? 0) >= 0.5 && k.x >= 0 && k.x <= 1 && k.y >= 0 && k.y <= 1,
  )
  if (!seen.length) return
  const x = seen.map((k) => k.x),
    y = seen.map((k) => k.y)
  const left = Math.max(0, Math.min(...x) - 0.016)
  const top = Math.max(0, Math.min(...y) - 0.025)
  const w = Math.min(1, Math.max(...x) + 0.016) - left
  const h = Math.min(1, Math.max(...y) + 0.025) - top
  return { left: 100 * left + '%', top: 100 * top + '%', width: 100 * w + '%', height: 100 * h + '%' }
}

function Target({ p, active, choose }: { p: TrackedPerson; active: boolean; choose: () => void }) {
  const box = position(p)
  if (!box) return null
  return (
    <div className="who-target" data-selected={active} data-unsure={p.uncertain}>
      <svg aria-hidden="true" viewBox="0 0 1000 1000" preserveAspectRatio="none">
        {edges.map(([i, j]) => {
          const a = p.landmarks[i],
            b = p.landmarks[j]
          if ((a?.visibility ?? 0) < 0.6 || (b?.visibility ?? 0) < 0.6) return null
          return (
            <line
              key={i + '-' + j}
              x1={a.x * 1000}
              y1={a.y * 1000}
              x2={b.x * 1000}
              y2={b.y * 1000}
              vectorEffect="non-scaling-stroke"
            />
          )
        })}
      </svg>
      <button aria-label={'畫面人選 ' + p.id} aria-pressed={active} onClick={choose} style={box}>
        <span>
          {active && <Check size={14} />} {p.id}
          {p.uncertain ? ' ?' : ''}
        </span>
      </button>
    </div>
  )
}

type ReviewProps = {
  screen: HTMLDivElement | null
  scene: Scene
  name: string
  time: number
  rate: number
  pause: () => void
  jump: (t: number) => void
  cancel: () => void
  apply: (ids: number[]) => void
  dirty: (v: boolean) => void
}
type Override = { next: number[]; conflict: number; id: number }
export function PeopleReview({
  screen,
  scene,
  name,
  time,
  rate,
  pause,
  jump,
  cancel,
  apply,
  dirty,
}: ReviewProps) {
  const { rows } = scene
  const tracks = useMemo(() => listTracks(rows), [rows])
  const [history, setHistory] = useState<number[][]>([scene.choices])
  const [mode, setMode] = useState<Mode>('track')
  const [change, setChange] = useState<Override>()
  const [discard, setDiscard] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [take, setTake] = useState(8)
  const ids = history[history.length - 1]
  const chosen = ids.filter(Boolean).length
  const current = Math.min(rows.length - 1, Math.max(0, Math.round((time - rows[0].time) * rate)))
  const currentRow = rows[current]
  const gap = nextIssue(rows, ids, current, 'gap')
  const issue = nextIssue(rows, ids, current, 'review')
  function assign(next: number[]) {
    if (next.every((v, i) => ids[i] === v)) return
    setConfirm(false)
    setHistory((prev) => [...prev.slice(-24), next])
    dirty(next.some((id, i) => id !== scene.choices[i]))
  }
  function choose(p: TrackedPerson) {
    pause()
    const edit = pickPerson(rows, ids, current, p.id, mode)
    if (edit.conflict) setChange({ ...edit, id: p.id })
    else assign(edit.next)
  }
  function go(index: number) {
    if (index < 0) return
    jump(rows[index].time)
    screen?.scrollIntoView({ block: 'nearest' })
  }
  function leave() {
    pause()
    if (ids.some((id, i) => id !== scene.choices[i])) setDiscard(true)
    else cancel()
  }
  return (
    <aside className="panel stack who-panel">
      {screen &&
        createPortal(
          currentRow.people.map((p) => (
            <Target p={p} active={ids[current] === p.id} key={p.id} choose={() => choose(p)} />
          )),
          screen,
        )}
      <div className="between">
        <h2 className="row">
          <UsersRound /> 確認球員
        </h2>
        <button className="icon" aria-label="取消選人" onClick={leave}>
          <X />
        </button>
      </div>
      <p>在影片中點選「{name}」的編號。多人追蹤仍在試驗中。換邊或遮擋時可能跟錯人或換號，請逐段核對。</p>
      <div className="who-mode" role="group" aria-label="選取方式">
        {(
          [
            ['track', '整條軌跡'],
            ['tail', '從這張起'],
            ['frame', '只選這張'],
          ] as const
        ).map(([key, label]) => (
          <button key={key} aria-pressed={key === mode} onClick={() => setMode(key)}>
            {label}
          </button>
        ))}
      </div>
      <div className="stack compact">
        <div className="between">
          <b>
            第 {current + 1}／{rows.length} 張
          </b>
          <small className="mono">{timeLabel(currentRow.time)}</small>
        </div>
        <div className="who-targets">
          {currentRow.people.map((p) => (
            <button
              key={p.id}
              className="btn small"
              aria-pressed={ids[current] === p.id}
              onClick={() => choose(p)}
            >
              人選 {p.id}
              {p.uncertain ? ' ?' : ''}
            </button>
          ))}
          {!currentRow.people.length && <small>這一張未辨識到人，會保留空缺。</small>}
        </div>
        {currentRow.people.some((p) => p.uncertain) && (
          <small className="warn">問號表示軌跡不明。點選僅套用到這一張。</small>
        )}
        <div className="who-axis">
          {rows.map((r, i) => (
            <span
              key={i}
              data-state={
                ids[i]
                  ? 'yes'
                  : r.people.some((p) => p.uncertain)
                    ? 'uncertain'
                    : r.people.length
                      ? 'available'
                      : 'none'
              }
            />
          ))}
          <b style={{ left: ((current + 0.5) / rows.length) * 100 + '%' }} />
          <input
            type="range"
            min={0}
            max={rows.length - 1}
            step={1}
            aria-label="選人取樣位置"
            value={current}
            onChange={(e) => jump(rows[Number(e.target.value)].time)}
          />
        </div>
        <small className="who-key">
          <span>已選 {chosen}</span>
          <span>不確定</span>
          <span>未選</span>
          <span>缺測</span>
        </small>
        <div className="row wrap">
          <button className="btn small" disabled={gap < 0} onClick={() => go(gap)}>
            下個空缺
          </button>
          <button className="btn small" disabled={issue < 0} onClick={() => go(issue)}>
            檢查不確定處
          </button>
        </div>
        <div className="between wrap">
          <button
            className="link"
            disabled={!ids[current]}
            onClick={() => {
              pause()
              assign(ids.map((x, i) => (i === current ? 0 : x)))
            }}
          >
            略過這張
          </button>
          <button
            className="link"
            disabled={history.length < 2}
            onClick={() => {
              pause()
              setConfirm(false)
              const prev = history[history.length - 2]
              setHistory(history.slice(0, -1))
              dirty(prev.some((v, i) => v !== scene.choices[i]))
            }}
          >
            <Undo2 /> 復原
          </button>
          <button
            className="link red"
            disabled={!chosen}
            onClick={() => {
              pause()
              assign(ids.map(() => 0))
            }}
          >
            清除選取
          </button>
        </div>
      </div>
      {!!tracks.length && (
        <details className="who-list">
          <summary>瀏覽軌跡 · {tracks.length} 組</summary>
          <small>按編號查看該軌跡的開頭。請在畫面確認人選。</small>
          {tracks.slice(0, take).map((t) => (
            <button
              key={t.id}
              className="between"
              aria-label={'查看軌跡 ' + t.id}
              onClick={() => go(t.first)}
            >
              <span>
                <LocateFixed size={15} /> {t.id}
              </span>
              <small>
                {timeLabel(rows[t.first].time)} – {timeLabel(rows[t.last].time)}
              </small>
              <span>
                {ids.filter((x) => x === t.id).length} / {t.count}
              </span>
            </button>
          ))}
          {tracks.length > take && (
            <button className="link" onClick={() => setTake(take + 16)}>
              顯示更多
            </button>
          )}
        </details>
      )}
      <div className="item stack compact">
        <label className="check">
          <input
            type="checkbox"
            disabled={!chosen}
            checked={confirm}
            onChange={(e) => setConfirm(e.target.checked)}
          />{' '}
          已確認所選軌跡都屬於「{name}」
        </label>
        <small>只會將確認的骨架用於個人報告。未選時段維持缺測。勾選保留原片時仍包含所有入鏡者。</small>
        <button className="btn primary" disabled={!confirm || !chosen} onClick={() => apply(ids)}>
          產生個人報告
        </button>
      </div>
      {change && (
        <Modal title="更換人選" close={() => setChange(undefined)}>
          <p>
            人選 {change.id} 與目前選取的 {change.conflict} 張重疊。只替換重疊時段時，其他已選時段會保留。
          </p>
          <button
            className="btn primary"
            onClick={() => {
              assign(change.next)
              setChange(undefined)
            }}
          >
            替換重疊時段
          </button>
          <button
            className="btn"
            onClick={() => {
              assign(change.next.map((v) => (v === change.id ? v : 0)))
              setChange(undefined)
            }}
          >
            只保留人選 {change.id}
          </button>
          <button className="link" onClick={() => setChange(undefined)}>
            取消
          </button>
        </Modal>
      )}
      {discard && (
        <Modal title="放棄本次選取" close={() => setDiscard(false)}>
          <p>離開後不套用這次的選人變更。原有紀錄仍會保留。</p>
          <button className="btn danger" onClick={cancel}>
            放棄選取
          </button>
          <button className="btn" onClick={() => setDiscard(false)}>
            繼續確認
          </button>
        </Modal>
      )}
    </aside>
  )
}

export function SelectionNote({
  track,
  rate,
  start,
  jump,
}: {
  track: TrackReview
  rate: number
  start: number
  jump: (n: number) => void
}) {
  const [limit, show] = useState(8)
  const ranges = useMemo(() => selectedRuns(track.ids), [track])
  return (
    <details className="who-list">
      <summary>選人紀錄 · {track.ids.filter(Boolean).length} 張</summary>
      <p>{trackText(track)} 編號只在這一次分析內有效。</p>
      {ranges.slice(0, limit).map((r) => (
        <button key={r.first} className="between" onClick={() => jump(start + r.first / rate)}>
          <span>#{r.id}</span>
          <small>
            {timeLabel(start + r.first / rate)} – {timeLabel(start + r.last / rate)}
          </small>
          <span>{r.last - r.first + 1} 張</span>
        </button>
      ))}
      {ranges.length > limit && (
        <button className="link" onClick={() => show(limit + 16)}>
          顯示更多
        </button>
      )}
    </details>
  )
}
