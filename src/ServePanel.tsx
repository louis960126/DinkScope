import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, ListPlus, Play, ScanLine } from 'lucide-react'
import { timeLabel } from './data'
import { Modal } from './ui'
import { guideHints, type ServeGuide, type ServeMark, type GuideRules, type Turn } from './serveGuide'
import type { ScoreBoardData, ScoreTeam } from './matchScore'
import './serve.css'

type Props = {
  guide: ServeGuide
  quick: boolean
  linked: boolean
  hasSettings: boolean
  time: number
  start: number
  end: number
  seek: (t: number) => void
  locked: boolean
  update: (g: ServeGuide) => void
  useBoard: (v: ScoreBoardData) => void
}
const turns = { game: '換局並換邊', swap: '局中換邊', same: '不換邊' }
const size = 5

// A player comparison refers to the previous included serve. A skipped
// replay between two serves must not keep that comparison alive after edits.
function resetNextComparison(copy: ServeMark[], index: number) {
  while (copy[index]?.skip) index++
  if (copy[index]) copy[index] = { ...copy[index], relation: 0, player: undefined, uncertain: true }
}

export function ServePanel({
  guide,
  quick,
  linked,
  hasSettings,
  time,
  start,
  end,
  seek,
  locked,
  update,
  useBoard,
}: Props) {
  const [page, move] = useState(0)
  const [filter, setFilter] = useState('all')
  const [confirmImport, setConfirmImport] = useState(false)
  // Reconfirm the continuity of the recording whenever it is opened.
  const [continuous, setContinuous] = useState(false)
  const showScores = continuous || locked
  const { marks, settings } = guide
  const { rows, board } = useMemo(() => guideHints(guide), [guide])
  const singles = settings.format === 'singles'
  const lines = useMemo(() => {
    const byIndex = new Map(
      rows.map((r, n) => {
        const gap = n ? r.mark.time - rows[n - 1].mark.time : 0
        return [r.index, { ...r, n, gap: gap >= 75 ? Math.round(gap) : 0 }]
      }),
    )
    return marks.map((mark, i) => ({ i, mark, r: byIndex.get(i) }))
  }, [rows, marks])
  const list = lines.filter(
    ({ mark, r }) =>
      filter === 'all' ||
      (filter === 'check' && (showScores ? r?.check || r?.gap : r?.mark.uncertain)) ||
      (filter === 'pause' && r?.gap) ||
      (filter === 'unknown' && r && !r.candidate) ||
      (filter === 'break' && ((showScores && r?.turn) || mark.skip)),
  )
  const first = Math.min(Math.max(0, Math.ceil(list.length / size) - 1), page) * size
  const unknown = rows.filter((r) => !r.candidate).length
  const flagged = lines.filter(({ r }) => r?.check || r?.gap).length
  const pauses = lines.filter(({ r }) => r?.gap).length
  const excluded = marks.length - rows.length
  function configure(part: Partial<GuideRules>) {
    update({ ...guide, settings: { ...settings, ...part } })
  }
  function edit(i: number, part: Partial<ServeMark>) {
    const copy = marks.slice()
    copy[i] = { ...copy[i], ...part }
    if (part.end !== undefined || part.skip !== undefined) {
      copy[i] = { ...copy[i], relation: 0, player: undefined, uncertain: true }
      if (part.skip !== undefined || !copy[i].skip) resetNextComparison(copy, i + 1)
    }
    update({ ...guide, marks: copy })
  }
  function insert(side: ServeMark['end']) {
    if (!canAdd) return
    const copy = marks.slice()
    let index = copy.findIndex((m) => m.time > time)
    if (index < 0) index = copy.length
    resetNextComparison(copy, index)
    copy.splice(index, 0, { time, end: side, uncertain: true, relation: 0 })
    setFilter('all')
    move(Math.floor(index / size))
    update({ ...guide, marks: copy })
  }
  const canAdd =
    linked &&
    !locked &&
    time >= start &&
    time <= end &&
    !marks.some((m) => Math.abs(m.time - time) < 0.5) &&
    marks.length < Math.ceil((end - start) * 2) + 1
  return (
    <details className="panel mx-serves" open={(quick && !locked) || undefined}>
      <summary>
        發球候選{' '}
        <small>
          · {rows.length} 球　{showScores ? unknown + ' 球尚無勝方建議' : '只看發球'}
        </small>
      </summary>
      <div className="stack compact">
        <div className="serve-tiles">
          <div>
            <b>{rows.length}</b>回合候選
          </div>
          <div>
            <b>{showScores ? flagged : rows.filter((r) => r.mark.uncertain).length}</b>需留意
          </div>
          <div>
            <b>{excluded}</b>略過
          </div>
        </div>
        {!locked && (
          <>
            <label className="row">
              <input
                type="checkbox"
                aria-label="連續比賽"
                checked={continuous}
                onChange={(e) => {
                  setContinuous(e.target.checked)
                  setFilter('all')
                  move(0)
                }}
              />
              影片從開局開始且沒有漏球，顯示勝方建議
            </label>
            <small>
              {continuous
                ? '依下一次發球、站位和換人推測。請核對換邊、重播和相似球衣造成的誤判。'
                : '精華剪輯或從局中開始的影片請保留此模式。前後兩次發球可能不相連，無法據此推算勝方。'}
            </small>
          </>
        )}
        {locked ? (
          <p className="mx-tip">
            計分表已有紀錄。下方保留原始候選，最後判定請到「比賽計分」修改。候選不會覆蓋已確認的結果。
          </p>
        ) : (
          continuous && (
            <>
              <b>先核對開局設定</b>
              <div className="pair">
                <label>
                  開場近端
                  <select
                    value={settings.firstNear}
                    onChange={(e) => configure({ firstNear: e.target.value as ScoreTeam })}
                  >
                    <option value="A">A 隊</option>
                    <option value="B">B 隊</option>
                  </select>
                </label>
                <label>
                  比賽局制
                  <select
                    value={settings.bestOf}
                    onChange={(e) => configure({ bestOf: +e.target.value as 1 | 3 | 5 })}
                  >
                    <option value="1">單局</option>
                    <option value="3">三局兩勝</option>
                    <option value="5">五局三勝</option>
                  </select>
                </label>
                <label>
                  每局目標
                  <select value={settings.target} onChange={(e) => configure({ target: +e.target.value })}>
                    {[7, 11, 15, 21].map((n) => (
                      <option value={n} key={n}>
                        {n} 分
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  需領先
                  <select
                    value={settings.winBy}
                    onChange={(e) => configure({ winBy: +e.target.value as 1 | 2 })}
                  >
                    <option value="2">2 分</option>
                    <option value="1">1 分</option>
                  </select>
                </label>
              </div>
              <small>
                採發球得分制，首發推測為 {rows[0]?.server ?? '未知'}{' '}
                隊。請先確認換局、換邊和疑似重播。中途換邊和局末勝方均為推測。
              </small>
              {pauses > 0 && (
                <button
                  className="link"
                  onClick={() => {
                    setFilter('pause')
                    move(0)
                  }}
                >
                  檢查 {pauses} 處長停頓，確認有無換局或漏球
                </button>
              )}
              {!rows.length && (
                <span className="warn">
                  沒有可匯入的發球。可拉動影片時間軸補記，或直接用下方「比賽計分」。
                </span>
              )}
              <button
                className="btn primary"
                disabled={!rows.length}
                onClick={() => (hasSettings ? setConfirmImport(true) : useBoard(board))}
              >
                <ListPlus size={18} />
                匯入 {rows.length} 球待核對
              </button>
              <small>只建立待核對清單。每球確認勝方後才計分。匯入後需在計分表修正。</small>
              {confirmImport && (
                <Modal title="改用發球候選的計分設定？" close={() => setConfirmImport(false)}>
                  <p>計分表尚無回合，但已有計分設定。匯入將取代原有設定，包括首發、換邊和封頂分。</p>
                  <p>
                    新設定採發球得分制，
                    {settings.bestOf === 5 ? '五局三勝' : settings.bestOf === 3 ? '三局兩勝' : '單局'}， 每局{' '}
                    {settings.target} 分，需領先 {settings.winBy} 分，無封頂。{board.rules.firstServe}{' '}
                    隊首發，
                    {settings.firstNear} 隊在開局近端。
                  </p>
                  <button
                    className="btn primary"
                    disabled={!rows.length}
                    onClick={() => {
                      setConfirmImport(false)
                      useBoard(board)
                    }}
                  >
                    確認匯入發球候選
                  </button>
                  <button className="btn" onClick={() => setConfirmImport(false)}>
                    保留原設定
                  </button>
                </Modal>
              )}
            </>
          )
        )}
        <div className="between wrap">
          <select
            aria-label="篩選發球"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              move(0)
            }}
          >
            <option value="all">全部發球</option>
            <option value="check">優先回看</option>
            {showScores && <option value="unknown">勝方不明</option>}
            {showScores && <option value="pause">長停頓</option>}
            <option value="break">{showScores ? '換邊與略過' : '已略過'}</option>
          </select>
          {list.length > size && (
            <div className="row">
              <button
                className="icon"
                disabled={!first}
                aria-label="上一頁發球"
                onClick={() => move(first / size - 1)}
              >
                <ChevronLeft />
              </button>
              <small>
                {first / size + 1} / {Math.ceil(list.length / size)}
              </small>
              <button
                className="icon"
                disabled={first + size >= list.length}
                aria-label="下一頁發球"
                onClick={() => move(first / size + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </div>
        {!list.length && <small>這個篩選條件下沒有項目。</small>}
        {list.slice(first, first + size).map(({ i, r, mark: m }) => (
          <div key={m.time} className="serve-mark">
            <div className="between wrap">
              <button
                className="mx-jump"
                disabled={!linked}
                onClick={() => seek(Math.max(start, m.time - 1.5))}
                aria-label={'回看發球第 ' + (i + 1) + ' 筆'}
              >
                {linked && <Play size={15} />}
                {i + 1} · {timeLabel(m.time)}
              </button>
              {r ? (
                <b>
                  {showScores
                    ? '第 ' + r.game + ' 局 · ' + r.server + ' 發球'
                    : m.end === 'near'
                      ? '近端發球'
                      : '遠端發球'}
                </b>
              ) : (
                <small>已略過</small>
              )}
            </div>
            <small className={(showScores ? r?.check || r?.gap : m.uncertain) || m.repeat ? 'warn' : ''}>
              {showScores && !!r?.gap && '距上次發球 ' + r.gap + ' 秒 · '}
              {m.repeat ? '疑似重播 · ' : ''}
              {showScores && r?.turn && r.turn !== 'same' ? turns[r.turn] + ' · ' : ''}
              {r
                ? showScores
                  ? r.reason + (r.candidate ? ' · 建議 ' + r.candidate + ' 勝' : '')
                  : m.uncertain
                    ? '起點或場端需核對'
                    : '發球時間候選'
                : '不列入計分'}
            </small>
            {!locked && (
              <details>
                <summary>{showScores ? '核對站位與換邊' : '核對發球位置'}</summary>
                <div className="pair">
                  <label>
                    發球位置
                    <select
                      aria-label={'發球位置 ' + (i + 1)}
                      value={m.end}
                      onChange={(e) => edit(i, { end: e.target.value as ServeMark['end'] })}
                    >
                      <option value="near">近端發球</option>
                      <option value="far">遠端發球</option>
                    </select>
                  </label>
                  {showScores && r && r.n > 0 && (
                    <label>
                      這球開始
                      <select
                        aria-label={'換邊設定 ' + (i + 1)}
                        value={m.turn ?? ''}
                        onChange={(e) => edit(i, { turn: (e.target.value as Turn) || undefined })}
                      >
                        <option value="">自動判讀</option>
                        {Object.entries(turns).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {showScores &&
                  !singles &&
                  r &&
                  rows[r.n - 1]?.server === r.server &&
                  rows[r.n - 1].game === r.game && (
                    <label>
                      相較上一球
                      <select
                        value={m.player ?? ''}
                        aria-label={'換人設定 ' + (i + 1)}
                        onChange={(e) =>
                          edit(i, { player: (e.target.value as ServeMark['player']) || undefined })
                        }
                      >
                        <option value="">自動判讀</option>
                        <option value="same">同一人續發</option>
                        <option value="partner">換搭檔發球</option>
                      </select>
                    </label>
                  )}
                <button className="link" onClick={() => edit(i, { skip: !m.skip })}>
                  {m.skip ? '恢復這一球' : '略過重播或誤判'}
                </button>
              </details>
            )}
          </div>
        ))}
        {!locked && (
          <>
            <b>
              <ScanLine size={16} /> 補記 {timeLabel(time)} 的發球
            </b>
            <div className="pair">
              <button className="btn" disabled={!canAdd} onClick={() => insert('near')}>
                補近端發球
              </button>
              <button className="btn" disabled={!canAdd} onClick={() => insert('far')}>
                補遠端發球
              </button>
            </div>
            <small>
              {linked
                ? '請先移動時間軸，與已有標記相隔至少半秒。'
                : '請先按「連結原片回看」選擇同一支影片，才能補記發球。'}
              已略過的球可在「{showScores ? '換邊與略過' : '已略過'}」恢復。
            </small>
          </>
        )}
      </div>
    </details>
  )
}
