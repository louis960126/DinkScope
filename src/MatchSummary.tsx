import { memo, useMemo, useState, type ReactNode } from 'react'
import { Plus, Timer, ChevronLeft, ChevronRight, LocateFixed } from 'lucide-react'
import { timeLabel, type Notify } from './data'
import { code, ids, nameFor, speedLabel, caution, landing } from './matchReview'
import type { MatchMetric, MatchReport, MatchPlayer, MatchTeam } from './matchSkill'
import type { MatchIndex } from './matchArchive'
import { colors } from './MatchView'
import { VideoAbilities } from './AbilityPanel'
import type { MatchResult } from './matchRun'
import type { Actions } from './ui'

type Seek = (t: number) => void
function Jump({ time, seek, children }: { time: number; seek: Seek; children?: ReactNode }) {
  return (
    <button className="mx-jump" onClick={() => seek(time)}>
      <Timer size={15} />
      {timeLabel(time)}
      {children}
    </button>
  )
}
function Metric({ m, seek }: { m: MatchMetric; seek: Seek }) {
  return (
    <details className="mx-metric">
      <summary>
        <span>{m.label}</span>
        <b>{m.value}</b>
      </summary>
      <small>{m.detail}</small> {m.time !== undefined && <Jump time={m.time} seek={seek} />}
    </details>
  )
}
function Metrics({
  v,
  seek,
  actions,
  label,
}: {
  v: MatchTeam | MatchPlayer
  seek: Seek
  actions: Actions
  label: string
}) {
  const valid = v.metrics.filter((m) => m.value !== '缺測'),
    missing = v.metrics.filter((m) => m.value === '缺測')
  return (
    <>
      <div>
        {valid.map((m) => (
          <Metric key={m.label} m={m} seek={seek} />
        ))}
        {missing.length > 0 && (
          <details className="mx-metric">
            <summary>缺測項目（{missing.length}）</summary>
            {missing.map((m) => (
              <Metric key={m.label} m={m} seek={seek} />
            ))}
          </details>
        )}
      </div>
      <div className="mx-tip stack compact">
        <b>下次練習</b>
        <p>{v.advice}</p>
        <button className="link" onClick={() => actions.add(label + ' · 比賽回顧', label + '　' + v.advice)}>
          <Plus size={17} />
          加入訓練計畫
        </button>
      </div>
      {v.evidence.length > 0 && (
        <div className="stack compact">
          <b>回看片段</b>
          {v.evidence.slice(0, 6).map((e, i) => (
            <div className="mx-evidence" key={i}>
              <Jump time={e.time} seek={seek}>
                {e.label}
              </Jump>
              <small>{e.detail}</small>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
function levelText(p: MatchPlayer) {
  if (p.level != null) return p.level.toFixed(1)
  if (p.range)
    return p.range[0] === p.range[1] ? p.range[0].toFixed(1) : p.range.map((v) => v.toFixed(1)).join('–')
  return '待補資料'
}
function PlayerPanel({
  p,
  idx,
  data,
  actions,
  seek,
  rename,
}: {
  p: MatchPlayer
  idx: MatchIndex
  data: MatchResult
  actions: Actions
  seek: Seek
  rename: (v: string) => void
}) {
  const [at, setAt] = useState(0)
  const { samples, paddles } = useMemo(() => {
    const samples = data.lineups.filter((f) => f.players.some((a) => a.id === p.id))
    return { samples, paddles: samples.filter((f) => f.players.some((a) => a.id === p.id && a.paddle)) }
  }, [data, p.id])
  const detail =
    p.range && p.level != null && p.range[0] !== p.range[1]
      ? ' · ' + p.range.map((x) => x.toFixed(1)).join('–')
      : ''
  return (
    <>
      <div className="stack compact">
        <label>
          {code(p.id)} 暱稱
          <input
            value={idx.labels[p.id - 1]}
            placeholder="可留空"
            maxLength={24}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <b>
          {data.retimed ? '原速未確認 · 已停用估級' : '估級依據 · 資料' + p.confidence}
          {detail}
        </b>
        {p.reasons.map((s, i) => (
          <small key={i}>{s}</small>
        ))}
      </div>
      <VideoAbilities
        p={p}
        format={data.format}
        retimed={!!data.retimed}
        name={nameFor(idx, p.id)}
        add={actions.add}
        seek={seek}
      />
      <div className="mx-samples stack compact">
        <div className="between wrap">
          <b>追蹤覆蓋</b>
          <small>
            {samples.length} / {data.lineups.length} 次
          </small>
        </div>
        <progress value={samples.length} max={Math.max(1, data.lineups.length)} />
        <div className="between wrap">
          <small>拍面候選 {paddles.length} 次</small>
          {paddles.length > 0 && (
            <button
              className="link"
              onClick={() => {
                seek(paddles[at % paddles.length].time)
                setAt(at + 1)
              }}
            >
              <LocateFixed size={16} />
              查看拍面 {(at % paddles.length) + 1}
            </button>
          )}
        </div>
      </div>
      <Metrics v={p} seek={seek} actions={actions} label={nameFor(idx, p.id)} />
    </>
  )
}
type PanelProps = {
  idx: MatchIndex
  data: MatchResult
  actions: Actions
  selected: number
  choose: (id: number) => void
  seek: Seek
  report: MatchReport
  rename: (value: string) => void
}
export const Summary = memo(function Summary({
  idx,
  data,
  actions,
  selected,
  choose,
  seek,
  report,
  rename,
}: PanelProps) {
  const [tab, setTab] = useState(0)
  const player = report.players.find((p) => p.id === selected) ?? report.players[0]
  const team = report.teams[tab - 1]
  return (
    <div className="panel stack mx-summary">
      <div className="mx-tabs">
        {['個人估級', 'A 隊戰術', 'B 隊戰術'].map((l, i) => (
          <button key={l} aria-pressed={tab === i} onClick={() => setTab(i)}>
            {l}
          </button>
        ))}
      </div>
      {tab === 0 ? (
        <>
          <div className="mx-players">
            {report.players.map((p) => (
              <button key={p.id} aria-pressed={p.id === player.id} onClick={() => choose(p.id)}>
                <span style={{ color: colors[p.id] }}>{nameFor(idx, p.id)}</span>
                <b>{data.retimed ? '停用估級' : levelText(p)}</b>
                {p.range && p.level == null && <small>初步區間</small>}
                <small>
                  {p.hits} 拍 · {p.rallies} 段交換
                </small>
              </button>
            ))}
          </div>
          <PlayerPanel
            key={player.id}
            p={player}
            idx={idx}
            data={data}
            actions={actions}
            seek={seek}
            rename={rename}
          />
        </>
      ) : (
        <div className="stack" key={tab}>
          <h3>
            {team.team} 隊 · 可能勝出 {team.wins} 段
          </h3>
          <p>勝負只計可辨的結尾，片段未必是完整一分。</p>
          {team.transitions.length > 0 && (
            <div className="stack compact">
              <b>攻防走位 · {team.transitions.length} 次</b>
              <small>比較連續三拍的前後場轉換。位置變化無法單獨判定主動權或受迫原因。</small>
              <Paged
                items={team.transitions}
                empty="尚無連續走位。"
                render={(i) => {
                  const s = team.transitions[i]
                  return (
                    <>
                      <span className="stack compact">
                        <Jump time={s.start} seek={seek}>
                          起
                        </Jump>
                        <Jump time={s.end} seek={seek}>
                          迄
                        </Jump>
                      </span>
                      <span>
                        第 {s.rally} 段 · {s.label}
                        <small>{s.detail}</small>
                      </span>
                    </>
                  )
                }}
              />
            </div>
          )}
          <Metrics v={team} actions={actions} seek={seek} label={team.team + ' 隊'} />
        </div>
      )}
    </div>
  )
})
function Paged({
  items,
  empty,
  render,
}: {
  items: unknown[]
  empty: string
  render: (i: number) => ReactNode
}) {
  const [page, setPage] = useState(0)
  const max = Math.max(0, Math.ceil(items.length / 8) - 1)
  const pg = Math.min(max, page)
  return !items.length ? (
    <small>{empty}</small>
  ) : (
    <>
      <div className="mx-rows">
        {items.slice(pg * 8, pg * 8 + 8).map((_, i) => (
          <div className="mx-event" key={pg * 8 + i}>
            {render(pg * 8 + i)}
          </div>
        ))}
      </div>
      {max > 0 && (
        <div className="between">
          <button className="icon" aria-label="上一頁" disabled={!pg} onClick={() => setPage(pg - 1)}>
            <ChevronLeft />
          </button>
          <small>
            第 {pg + 1} / {max + 1} 頁
          </small>
          <button className="icon" aria-label="下一頁" disabled={pg === max} onClick={() => setPage(pg + 1)}>
            <ChevronRight />
          </button>
        </div>
      )}
    </>
  )
}
type LedgerProps = {
  data: MatchResult
  idx: MatchIndex
  seek: Seek
  report: MatchReport
  notify: Notify
  dismiss?: (time: number) => void
}
export const Ledger = memo(function Ledger({ data, idx, report, seek, dismiss }: LedgerProps) {
  const [tab, setTab] = useState(0),
    [person, setPerson] = useState(0),
    [stroke, setStroke] = useState(''),
    [units, setUnits] = useState(false)
  const bounces = useMemo(() => data.events.filter((e) => e.kind === 'bounce'), [data.events])
  const filter = data.retimed && !['接發候選', '發球候選', '遮擋推定'].includes(stroke) ? '' : stroke
  const shots = useMemo(
    () =>
      report.shots.filter(
        (s) =>
          (!person || s.id === person) &&
          (!filter || s.kind === filter || (filter === '遮擋推定' && s.hidden) || s.stroke?.label === filter),
      ),
    [report, person, filter],
  )
  const km = useMemo(() => (data.retimed ? [] : data.speeds.filter((s) => s.kmh != null)), [data])
  const speeds = units && !data.retimed ? km : data.speeds
  return (
    <section className="panel stack">
      <div className="between wrap">
        <h2>比賽時間軸</h2>
        <small>點時間定位</small>
      </div>
      <div className="mx-tabs">
        {[
          '交換 ' + report.rallies.length,
          '擊球 ' + report.shots.length,
          '落點 ' + bounces.length,
          (data.retimed ? '畫面位移 ' : '球速 ') + data.speeds.length,
        ].map((l, i) => (
          <button key={i} aria-pressed={i === tab} onClick={() => setTab(i)}>
            {l}
          </button>
        ))}
      </div>
      {tab === 0 ? (
        <Paged
          key="rally"
          items={report.rallies}
          empty="未辨識到連續交換。可以查看其他分頁的單拍資料。"
          render={(i) => {
            const s = report.rallies[i]
            return (
              <>
                <Jump time={s.start} seek={seek} />
                <span>
                  第 {i + 1} 段 · {s.hits} 拍 · {s.label}
                  <small>
                    {s.winner ? s.winner + ' 隊可能勝出 · ' : ''}
                    {s.reason}
                  </small>
                </span>
              </>
            )
          }}
        />
      ) : tab === 1 ? (
        <>
          <select
            aria-label="篩選擊球球員"
            value={person}
            onChange={(e) => setPerson(Number(e.target.value))}
          >
            <option value="0">全部球員</option>
            {ids(data.format).map((id) => (
              <option key={id} value={id}>
                {nameFor(idx, id)}
              </option>
            ))}
          </select>
          <select aria-label="篩選回擊球種" value={filter} onChange={(e) => setStroke(e.target.value)}>
            <option value="">全部球種（含未分類）</option>
            {[
              '接發候選',
              '發球候選',
              '遮擋推定',
              ...(data.retimed ? [] : ['截擊候選', '丁克候選', '落地回擊候選']),
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <small>
            符合 {shots.length} 拍。
            {filter === '接發候選'
              ? '依序點發球、落地、接發，核對球路。'
              : filter === '遮擋推定'
                ? '由前後球路推定時間，請回看確認。推定點不參與估速或判勝負。'
                : '點選時間回看。球員或球路不清時，請核對原片。'}
          </small>
          <Paged
            key={'hit' + person + filter}
            items={shots}
            empty="尚未找到符合的擊球。"
            render={(i) => {
              const s = shots[i]
              return (
                <>
                  <span className="stack compact">
                    {s.receive && (
                      <>
                        <Jump time={s.receive.serve} seek={seek}>
                          發球
                        </Jump>
                        <Jump time={s.receive.landing} seek={seek}>
                          落地
                        </Jump>
                      </>
                    )}
                    <Jump time={s.time} seek={seek}>
                      {s.receive ? '接發' : null}
                    </Jump>
                    {s.stroke && !s.receive && (
                      <Jump time={s.stroke.start} seek={seek}>
                        來球
                      </Jump>
                    )}
                  </span>
                  <span>
                    {s.id ? nameFor(idx, s.id) : '待確認'} · {s.kind}
                    {s.hidden ? '（遮擋推定）' : s.inferred ? '（推定）' : ''}
                    {s.hidden && <small>請回看片段，確認是否擊中球。</small>}
                    {s.recovered && dismiss && (
                      <button className="link" onClick={() => dismiss(s.time)}>
                        略過這次推定
                      </button>
                    )}
                    {s.stroke && (
                      <small>
                        <b>{s.stroke.label}</b> · {s.stroke.detail}
                      </small>
                    )}
                    <small>
                      {s.rally ? '第 ' + s.rally + ' 段' : '未成交換'} · {s.result}
                    </small>
                  </span>
                </>
              )
            }}
          />
        </>
      ) : tab === 2 ? (
        <>
          <small>遠端左角為原點，往右與往近端為正向。線邊落點請回看核對。</small>
          <Paged
            key="bounce"
            items={bounces}
            empty="尚未找到可辨的彈跳。"
            render={(i) => {
              const e = bounces[i]
              return (
                <>
                  <Jump time={e.time} seek={seek} />
                  <span>
                    {landing(e.court)}
                    <small>{e.manual ? '人工修訂' : '自動推測'}</small>
                  </span>
                </>
              )
            }}
          />
        </>
      ) : (
        <>
          {data.retimed ? (
            <small>原速未確認。只列影片畫面每秒移動的像素，無法換算實際球速。</small>
          ) : (
            <label className="row">
              <input type="checkbox" checked={units} onChange={() => setUnits(!units)} />
              只看可估公里時速的 {km.length} 段
            </label>
          )}
          <Paged
            key={'speeds' + units}
            items={speeds}
            empty={
              data.speed ? '無符合條件的球路。請確認四角、球體與連續畫面都清楚。' : '本次未啟用公里時速估算。'
            }
            render={(i) => {
              const s = speeds[i]
              return (
                <>
                  <Jump time={s.start} seek={seek} />
                  <span>
                    {speedLabel(data.retimed ? { ...s, kmh: undefined } : s)}
                    <small>
                      至 {timeLabel(s.end)} · {data.retimed ? '僅有畫面位移' : (s.method ?? '僅有畫面位移')}
                    </small>
                  </span>
                </>
              )
            }}
          />
        </>
      )}
      <small>{caution}</small>
    </section>
  )
})
