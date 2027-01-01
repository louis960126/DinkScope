import { CoachInbox } from './CoachExchange'
import { useState } from 'react'
import {
  ArrowUpRight,
  ChevronRight,
  ChartNoAxesCombined,
  Headphones,
  Check,
  Plus,
  Trash2,
  Save,
  Film,
  Dumbbell,
  CalendarCheck,
  UserRound,
  Search,
  ChevronDown,
  BookOpen,
} from 'lucide-react'
import {
  dateLabel,
  eraseEntry,
  eraseClip,
  eraseMatch,
  timeLabel as matchTime,
  gradeText,
  nameOf,
  now,
  pct,
  saveDrill,
  saveGrade,
  uid,
  type Evaluation,
  type Clip,
  type Practice,
  storageError,
} from './data'
import {
  assessmentHistory,
  formatFocus,
  formatLabels,
  formatOf,
  skills,
  grade,
  gradingNotice,
  levels,
  tenBallTests,
  type MatchFormat,
  type SkillId,
} from './grading'
import { strokeLabels, viewLabels, handLabels } from './motion'
import { Export, Choice, Modal, type Actions } from './ui'
import { Twin } from './Twin'
import { planRetest, practiceKey, practiceSeries, type PracticeSeries } from './practice'
import './practice.css'
import { countPractice } from './drillTest'
import { Evidence } from './Evidence.tsx'
import { AssessmentAbilities } from './AbilityPanel'

export function ClipRow({ clip, actions }: { clip: Clip; actions: Actions }) {
  return (
    <button className="cliprow" onClick={() => actions.open(clip)}>
      <span className="tileicon">
        <Film />
      </span>
      <span className="grow">
        <b>{clip.name}</b>
        <small>
          {strokeLabels[clip.options.stroke]} · {viewLabels[clip.options.view]} · {dateLabel(clip.date)}
        </small>
      </span>
      <span className="chip">{clip.hasVideo ? '含原片' : '骨架'}</span>
      <ChevronRight />
    </button>
  )
}
function Compare({ clips }: { clips: Clip[] }) {
  const [first, setFirst] = useState(clips[0]?.id)
  const [second, setSecond] = useState(clips[1]?.id)
  const a = clips.find((c) => c.id === first) ?? clips[0],
    b = clips.find((c) => c.id === second && c.id !== a.id) ?? clips.find((c) => c.id !== a.id)!
  const choices = Object.fromEntries(clips.map((c, i) => [c.id, '#' + (clips.length - i) + ' ' + nameOf(c)]))
  const same =
    a.options.view === b.options.view &&
    a.options.hand === b.options.hand &&
    a.options.stroke === b.options.stroke &&
    a.rate === b.rate
  const metrics = a.report.metrics.flatMap((m) => {
    const other = b.report.metrics.find((v) => v.id === m.id && v.unit === m.unit)
    return other ? [{ ...m, previous: other.value }] : []
  })
  return (
    <div className="stack">
      <div className="pair">
        <Choice label="本次" options={choices} value={a.id} onChange={setFirst} />
        <Choice
          label="對照"
          options={Object.fromEntries(Object.entries(choices).filter(([id]) => id !== a.id))}
          value={b.id}
          onChange={setSecond}
        />
      </div>
      <div className="pair">
        {[a, b].map((c) => (
          <small key={c.id}>
            {strokeLabels[c.options.stroke]} · {viewLabels[c.options.view]} · {handLabels[c.options.hand]} ·{' '}
            {c.rate} Hz · 可用 {pct(c.report.coverage)}
          </small>
        ))}
      </div>
      <Twin a={a} b={b} />
      {!same ? (
        <p className="warn">請選相同項目、拍攝方向、持拍手及取樣頻率的紀錄，才能比較數據。</p>
      ) : !metrics.length ? (
        <p>兩段影片沒有共同可用的指標。</p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>動作指標</th>
                <th>本次</th>
                <th>對照</th>
                <th>差值</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map((m) => (
                <tr key={m.id}>
                  <td>
                    {m.label} ({m.unit})
                  </td>
                  <td>{m.value}</td>
                  <td>{m.previous}</td>
                  <td>
                    {m.value > m.previous ? '+' : ''}
                    {+(m.value - m.previous).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <small>差值為本次減去對照。機位、距離和來球不同都會改變結果，數字變大未必代表進步。</small>
        </>
      )}
    </div>
  )
}
export function History({ actions }: { actions: Actions }) {
  const { data, refresh, open, evaluate, notify } = actions
  const [tab, setTab] = useState(false)
  const [formatFilter, setFormatFilter] = useState<MatchFormat | 'all'>('all')
  const [q, setQ] = useState('')
  const [remove, setRemove] = useState<{ title: string; run: () => Promise<void> }>()
  const { clips, grades } = data
  const matches = (data.matches ?? []).filter((m) =>
    [m.name, dateLabel(m.date), ...m.labels, m.format === 'singles' ? '單打' : '雙打']
      .join(' ')
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  )
  const listed = clips.filter((c) =>
    (c.name + strokeLabels[c.options.stroke] + dateLabel(c.date) + c.notes)
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  )
  const { rows, trends } = assessmentHistory(tab ? grades : [], formatFilter)
  return (
    <section className="stack">
      <div className="between wrap">
        <h1>紀錄庫</h1>
        <CoachInbox notify={notify} />
        <Export data={data} notify={notify} />
      </div>
      <div className="row">
        <button className="btn" aria-pressed={!tab} onClick={() => setTab(false)}>
          影片分析 {clips.length + (data.matches?.length ?? 0)}
        </button>
        <button className="btn" aria-pressed={tab} onClick={() => setTab(true)}>
          技能評估 {grades.length}
        </button>
      </div>
      {!tab ? (
        <>
          <div className="panel stack">
            <label className="row">
              <Search />
              <input
                aria-label="搜尋紀錄"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜尋名稱、項目、日期或筆記"
              />
            </label>
            {matches.map((m) => (
              <div className="row item" key={m.id}>
                <button className="match-open" onClick={() => actions.match(m)}>
                  <Film />
                  <span>
                    <b>{m.name}</b>
                    <small>
                      整場{m.format === 'singles' ? '單打' : '雙打'} · {matchTime(m.end - m.start)} ·{' '}
                      {dateLabel(m.date)}
                    </small>
                  </span>
                </button>
                <button
                  className="icon"
                  aria-label={'刪除 ' + m.name}
                  onClick={() => setRemove({ title: m.name, run: () => eraseMatch(m.id) })}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            {listed.map((c) => (
              <div className="row item" key={c.id}>
                <ClipRow actions={actions} clip={c} />
                <button
                  className="icon"
                  aria-label={'刪除 ' + c.name}
                  onClick={() => setRemove({ title: c.name, run: () => eraseClip(c.id) })}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            {!listed.length && !matches.length && (
              <p>{q ? '沒有符合的紀錄。' : '在分析室儲存第一段影片，回到這裡就能重播並比較動作。'}</p>
            )}
          </div>
          <div className="panel stack">
            <h2 className="row">
              <ChartNoAxesCombined />
              比較兩次分析
            </h2>
            {clips.length >= 2 ? (
              <Compare clips={clips} />
            ) : (
              <p>儲存兩筆同項目的分析後，就能逐項比較動作指標。</p>
            )}
          </div>
        </>
      ) : (
        <>
          {grades.length > 0 && (
            <div className="panel stack">
              <h2>最近技能估級</h2>
              <Choice
                label="篩選賽制"
                options={{ all: '全部賽制', ...formatLabels }}
                value={formatFilter}
                onChange={setFormatFilter}
              />
              {trends.map(({ format, points }) => (
                <div className="stack compact item" key={format}>
                  <h3>{formatLabels[format]}</h3>
                  <div className="bars" role="group" aria-label={formatLabels[format] + '估級趨勢'}>
                    {points.map(({ a, result }) => (
                      <button
                        key={a.id}
                        aria-label={
                          dateLabel(a.date) + ' ' + formatLabels[format] + ' ' + result.level!.toFixed(1)
                        }
                        onClick={() => evaluate(undefined, a)}
                      >
                        <b>{result.level!.toFixed(1)}</b>
                        <i style={{ height: (result.level! - 1.5) * 30 }} />
                        <small>{dateLabel(a.date).slice(5)}</small>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {trends.length ? (
                <small>每種賽制分開顯示最近八筆有效估級。請對照評估者、實戰局數與十球測試。</small>
              ) : (
                <small>
                  {rows.length ? '這些紀錄尚未完成估級，可點選下方紀錄繼續評估。' : '這個賽制尚無紀錄。'}
                </small>
              )}
            </div>
          )}
          <div className="panel stack">
            {!grades.length && <p>尚未儲存技能評估。</p>}
            {rows.map(({ a, result: g }) => {
              const video = clips.find((c) => c.id === a.videoId)
              return (
                <div key={a.id} className="item stack">
                  <div className="between">
                    <button className="grow left" onClick={() => evaluate(undefined, a)}>
                      <b>
                        {g.level?.toFixed(1) ?? '—'}　{g.label} · {g.covered}/8
                      </b>
                      <small>
                        {dateLabel(a.date)} · {formatLabels[formatOf(a)]} ·{' '}
                        {a.observer === 'self' ? '自評' : '教練觀察'} · {a.games} 局
                      </small>
                    </button>
                    <button
                      className="icon"
                      aria-label="刪除評估"
                      onClick={() =>
                        setRemove({ title: '這筆技能評估', run: () => eraseEntry('grades', a.id) })
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                  {video && (
                    <button className="link" onClick={() => open(video)}>
                      <Film />
                      {video.name}
                    </button>
                  )}
                </div>
              )
            })}
            <button className="btn primary" onClick={() => evaluate()}>
              <Plus />
              新增評估
            </button>
          </div>
        </>
      )}
      {remove && (
        <Modal close={() => setRemove(undefined)} title="刪除紀錄">
          <p>
            確定要刪除「{remove.title}」嗎？這項操作無法復原。刪除分析也會一併刪除保留的影片，並解除評估連結。
          </p>
          <button
            className="btn danger"
            onClick={async () => {
              try {
                await remove.run()
                await refresh()
              } catch {
                notify(storageError)
              }
              setRemove(undefined)
            }}
          >
            確認刪除
          </button>
        </Modal>
      )}
    </section>
  )
}
export function Radar({ a }: { a?: Evaluation }) {
  const coords = (i: number, f: number) =>
    [100 + Math.sin((i * Math.PI) / 4) * f * 85, 100 - Math.cos((i * Math.PI) / 4) * f * 85].join(',')
  const poly = (f: number) => skills.map((_, i) => coords(i, f)).join(' ')
  return (
    <svg viewBox="0 0 200 200" className="radar" aria-label="八項技能分布" role="img">
      {[0.2, 0.4, 0.6, 0.8, 1].map((n) => (
        <polygon key={n} points={poly(n)} stroke="#435052" fill="#23302f" fillOpacity=".1" />
      ))}
      {skills.map((s, i) => (
        <line
          key={s.id}
          x1="100"
          y1="100"
          x2={coords(i, 1).split(',')[0]}
          y2={coords(i, 1).split(',')[1]}
          stroke="#374444"
        />
      ))}
      {a && skills.every((s) => levels.some((level) => level === a.ratings[s.id])) && (
        <polygon
          points={skills.map((s, i) => coords(i, a.ratings[s.id]! / 5)).join(' ')}
          fill="#c0f65a44"
          stroke="#c0f65a"
          strokeWidth="2"
        />
      )}
      {a &&
        skills.map((s, i) => {
          const value = a.ratings[s.id]
          if (value === undefined || !levels.some((level) => level === value)) return null
          const [x, y] = coords(i, value / 5).split(',')
          return (
            <circle key={s.id} cx={x} cy={y} r="4.5" fill="#c0f65a">
              <title>
                {s.label} {value.toFixed(1)}
              </title>
            </circle>
          )
        })}
    </svg>
  )
}
export function Grading({
  actions,
  initial,
  linked,
  dirty,
}: {
  actions: Actions
  initial?: Evaluation
  linked?: string
  dirty: (v: boolean) => void
}) {
  const { data, notify, refresh, add, evaluate } = actions
  const [a, setA] = useState<Evaluation>(
    () =>
      initial ?? {
        id: uid(),
        date: now(),
        player: data.player.id,
        ratings: {},
        observer: 'self',
        format: 'unspecified',
        games: 0,
        videoId: linked,
      },
  )
  const [saved, setSaved] = useState(!!initial)
  const [expand, setExpand] = useState<SkillId | undefined>(initial ? undefined : 'forehand')
  const [all, setAll] = useState(false)
  const g = grade(a)
  const format = formatOf(a)
  const focus = formatFocus[format]
  const linkedClip = data.clips.find((c) => c.id === a.videoId)
  const groups = linkedClip ? countPractice(linkedClip.tags).filter((t) => a.tests?.[t.id] === undefined) : []
  function change(p: Partial<Evaluation>) {
    setA({ ...a, ...p })
    dirty(true)
    setSaved(false)
  }
  async function save() {
    if (!Number.isInteger(a.games) || a.games < 0 || a.games > 999) {
      notify('實戰局數請填 0 到 999 的整數')
      return
    }
    try {
      await saveGrade(a)
      await refresh()
      dirty(false)
      setSaved(true)
      notify('評估已儲存')
    } catch {
      notify(storageError)
    }
  }
  return (
    <section className="stack">
      <div className="between wrap">
        <h1>球員分級</h1>
        <div className="row wrap">
          <button
            className="link"
            onClick={() => {
              const panel = document.getElementById('ability-panel')
              panel?.focus({ preventScroll: true })
              panel?.scrollIntoView({ block: 'start' })
            }}
          >
            <ChartNoAxesCombined />
            查看分項評分
          </button>
          {initial && (
            <button className="btn" onClick={() => evaluate()}>
              <Plus />
              新增評估
            </button>
          )}
          <button className="btn primary" onClick={save} disabled={saved}>
            <Save />
            {saved ? '已儲存' : '儲存評估'}
          </button>
        </div>
      </div>
      <div className="split">
        <div className="panel stack">
          <h2>八項技能觀察</h2>
          <p>
            請依反覆觀察到的表現，選擇每項能穩定做到的最高一級。未觀察到的項目可先留白，填完八項後才會估級。
          </p>
          <div className="pair">
            <Choice
              label="評估方式"
              options={{ self: '球員自評', coach: '教練觀察' }}
              value={a.observer}
              onChange={(observer) => change({ observer })}
            />
            <label>
              實戰觀察局數
              <input
                type="number"
                min="0"
                max="999"
                step="1"
                value={a.games}
                onChange={(e) => change({ games: +e.target.value })}
              />
            </label>
          </div>
          <div className="pair">
            <Choice
              label="評估賽制"
              options={formatLabels}
              value={format}
              onChange={(format) => change({ format })}
            />
            <Choice
              label="關聯影片"
              options={{ '': '不連結影片', ...Object.fromEntries(data.clips.map((c) => [c.id, nameOf(c)])) }}
              value={a.videoId ?? ''}
              onChange={(v) => change({ videoId: v || undefined })}
            />
          </div>
          <small>{focus.task}</small>
          <Evidence clips={data.clips} player={a.player} focus={expand} onFocus={setExpand} />
          {linkedClip && (
            <div className="quality stack">
              <b>影片觀察 · {strokeLabels[linkedClip.options.stroke]}</b>
              <p>{linkedClip.report.summary}</p>
              {groups.length ? (
                <>
                  <p>
                    按本人逐球標記找到以下十球組。延續與致勝計為成功。請確認每組都是固定條件連續測試、成功球均合法，且含所有失誤。實戰精華請勿採用。
                  </p>
                  {groups.map((t) => (
                    <button
                      key={t.id}
                      className="btn"
                      onClick={() => change({ tests: { ...a.tests, [t.id]: t.hits } })}
                    >
                      確認帶入{t.label} {t.hits}/10
                    </button>
                  ))}
                </>
              ) : (
                <small>
                  動作量測供回看。若逐球標記中有剛好十筆同類型「本人」測試，這裡會提示帶入尚未填寫的成績。接發和截擊還需標記正反手。
                </small>
              )}
            </div>
          )}
          {skills.map((s, i) => (
            <article key={s.id} className="item">
              <button
                className="between skill"
                id={'grade-' + s.id}
                aria-expanded={expand === s.id}
                onClick={() => setExpand(expand === s.id ? undefined : s.id)}
              >
                <b>
                  <small>0{i + 1}</small>　{s.label}
                </b>
                <span className="row">
                  {a.ratings[s.id]?.toFixed(1) ?? '未評'} <ChevronDown />
                </span>
              </button>
              {expand === s.id && (
                <div className="stack compact">
                  <p>{s.id === 'strategy' && format !== 'unspecified' ? focus.task : s.task}</p>
                  {levels.map((level, j) => (
                    <button
                      key={level}
                      className="anchor"
                      aria-pressed={a.ratings[s.id] === level}
                      onClick={() => {
                        change({
                          ratings: { ...a.ratings, [s.id]: a.ratings[s.id] === level ? undefined : level },
                        })
                        if (a.ratings[s.id] !== level)
                          setExpand(skills.slice(i + 1).find((x) => !a.ratings[x.id])?.id)
                      }}
                    >
                      <strong>{level.toFixed(1)}</strong>
                      <span>{s.anchors[j]}</span>
                    </button>
                  ))}
                  <small>再次選取同一級即可清除。</small>
                </div>
              )}
            </article>
          ))}
          <details className="item">
            <summary>十球測試（選填）</summary>
            <p>
              發球左右區各五球，其餘每組固定餵球速度及方向。各組做滿十球再填合法成功球數。未完成請留白，已填成績可能限制估級上限。
            </p>
            <div className="pair">
              {tenBallTests.map((t) => (
                <label key={t.id}>
                  {t.label}
                  <select
                    value={a.tests?.[t.id] ?? ''}
                    onChange={(e) =>
                      change({
                        tests: { ...a.tests, [t.id]: e.target.value === '' ? undefined : +e.target.value },
                      })
                    }
                  >
                    <option value="">未測</option>
                    {Array.from({ length: 11 }, (_, i) => (
                      <option key={i} value={i}>
                        {i} / 10
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </details>
          <label>
            評估筆記
            <textarea
              maxLength={3000}
              value={a.notes ?? ''}
              onChange={(e) => change({ notes: e.target.value })}
            />
          </label>
        </div>
        <aside className="panel stack sticky">
          <div className="between">
            <h2>技能估級</h2>
            <small>{g.covered} / 8 項</small>
          </div>
          <div className="row rating">
            <div className="grow">
              <strong>{g.level?.toFixed(1) ?? '—'}</strong>
              <h3>{g.label}</h3>
            </div>
            <Radar a={a} />
          </div>
          <progress value={g.covered} max={8} />
          <AssessmentAbilities
            a={a}
            records={data.grades}
            add={add}
            edit={(id) => {
              setExpand(id)
              requestAnimationFrame(() => {
                const el = document.getElementById('grade-' + id)
                el?.focus({ preventScroll: true })
                el?.scrollIntoView({ block: 'start' })
              })
            }}
          />
          <b>證據完整度 · {g.confidence}</b>
          <p>{g.next}</p>
          <button className="link" onClick={() => setAll(!all)}>
            <BookOpen />
            查看判斷依據 <ChevronDown />
          </button>
          {all && (
            <div className="stack">
              {g.reasons.map((r) => (
                <p key={r}>{r}</p>
              ))}
              <small>
                分布圖從正上方起順時針排列，最外圈為 5.0。僅標出已評的技能，八項齊全後才連成面積。
              </small>
            </div>
          )}
          {g.priorities.slice(0, 2).map((id) => {
            const skill = skills.find((s) => s.id === id)!
            const drill = id === 'strategy' && focus.drill ? focus.drill : skill.drill
            const title = format === 'unspecified' ? skill.label : formatLabels[format] + ' · ' + skill.label
            return (
              <div className="item stack" key={id}>
                <h3>{title}</h3>
                <p>{drill}</p>
                <button className="link" onClick={() => add(title, drill)}>
                  <Plus />
                  加入訓練計畫
                </button>
              </div>
            )
          })}
          <small>{gradingNotice}</small>
          <button className="btn primary" disabled={saved} onClick={save}>
            {saved ? '已儲存' : '儲存評估'}
          </button>
          <Export data={data} notify={notify} body={gradeText(a)} />
        </aside>
      </div>
    </section>
  )
}
function practiceStamp(done: string) {
  return (
    dateLabel(done) +
    ' ' +
    new Date(done).toLocaleTimeString('zh-TW', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  )
}

function PracticeHistory({
  series,
  planned,
  busy,
  schedule,
  edit,
  remove,
}: {
  series: PracticeSeries
  planned: boolean
  busy: boolean
  schedule: (p: Practice) => void
  edit: (p: Practice) => void
  remove: (p: Practice) => void
}) {
  const [selected, setSelected] = useState('')
  const { entries, measured, conditions, change } = series
  const latest = entries[0]
  const entry = entries.find((p) => p.id === selected) ?? latest
  const recent = measured.slice(0, 6).reverse()
  return (
    <article className="item stack practice-record">
      <div className="between wrap">
        <h3>{latest.title}</h3>
        <button className="link" disabled={planned || busy} onClick={() => schedule(latest)}>
          {planned ? <Check /> : <Plus />}
          {planned ? '已排入待練' : '安排複測'}
        </button>
      </div>
      <p>{latest.detail}</p>
      {conditions && <b className="practice-conditions">測試條件 · {conditions}</b>}
      {recent.length > 1 && (
        <div className="practice-trend">
          <div className="between wrap">
            <b>近 {recent.length} 次十球命中</b>
            {change !== undefined && (
              <small>
                {change === 0
                  ? '最近兩次命中數相同'
                  : '最近一次比上次' + (change > 0 ? '多 ' : '少 ') + Math.abs(change) + ' 球'}
              </small>
            )}
          </div>
          <div className="practice-chart" role="group" aria-label="十球測試，依完成時間由早到晚">
            {recent.map((p) => (
              <button
                key={p.id}
                aria-label={practiceStamp(p.done) + ' 命中 ' + p.score + ' / 10，查看明細'}
                aria-pressed={entry.id === p.id}
                onClick={() => setSelected(p.id)}
              >
                <span>{p.score}/10</span>
                <i aria-hidden="true">
                  <span style={{ height: p.score * 10 + '%' }} />
                </i>
                <small>{dateLabel(p.done).slice(5)}</small>
              </button>
            ))}
          </div>
          <small>
            {conditions
              ? '請核對兩次餵球速度、落點與目標區是否一致。'
              : '未記錄難度。餵球速度和目標區可能不同，請逐次回看。'}
          </small>
        </div>
      )}
      {entries.length > 1 ? (
        <label>
          歷次明細（共 {entries.length} 次）
          <select value={entry.id} onChange={(e) => setSelected(e.target.value)}>
            {entries.map((p, i) => (
              <option key={p.id} value={p.id}>
                第 {entries.length - i} 次 · {p.score === undefined ? '未測' : p.score + '/10'} ·{' '}
                {dateLabel(p.done)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <small>
          {practiceStamp(entry.done)} ·{' '}
          {entry.score === undefined ? '未測' : '十球命中 ' + entry.score + '/10'}
        </small>
      )}
      {entry.notes && <p className="practice-note">{entry.notes}</p>}
      <div className="between">
        <button className="link" onClick={() => edit(entry)}>
          <Check />
          編輯成果
        </button>
        <button className="icon" aria-label="移除練習" onClick={() => remove(entry)}>
          <Trash2 />
        </button>
      </div>
    </article>
  )
}

export function Training({ actions }: { actions: Actions }) {
  const { data, notify, refresh, add } = actions
  const [edit, setEdit] = useState<Practice>()
  const [remove, setRemove] = useState<Practice>()
  const [planning, setPlanning] = useState(false)
  const series = practiceSeries(data.practice, data.player.id)
  const completed = series.reduce((n, group) => n + group.entries.length, 0)
  const active = data.practice.filter((p) => !p.done)
  const planned = new Set(active.map(practiceKey))
  const previous =
    edit &&
    !edit.done &&
    (active.find((p) => p.id === edit.id)?.conditions ||
      series.find((group) => group.task === practiceKey(edit) && group.conditions)?.conditions)
  async function schedule(p: Practice) {
    if (planning || planned.has(practiceKey(p))) return
    setPlanning(true)
    try {
      await saveDrill(planRetest(p, uid(), now()))
      await refresh()
      notify('已安排複測，完成時請確認本次條件')
      document.querySelector('.practice-plan')?.scrollIntoView({ block: 'start' })
    } catch {
      notify(storageError)
    } finally {
      setPlanning(false)
    }
  }
  return (
    <section className="stack practice-plan">
      <div className="between wrap">
        <h1>訓練計畫</h1>
        <span className="row">
          <UserRound />
          {data.player.name}
        </span>
      </div>
      <button className="live-link" aria-label="動作練習" onClick={() => actions.go('live')}>
        <span className="live-link-icon">
          <Headphones />
        </span>
        <span>
          <b>動作練習</b>
          <small>四拍跟練 · 動作示範 · 練習影片比對</small>
        </span>
        <ChevronRight />
      </button>
      <div className="split">
        <div className="panel stack">
          <div className="between">
            <h2 className="row">
              <Dumbbell />
              待練項目
            </h2>
            <small>{active.length} 項</small>
          </div>
          {!active.length && (
            <p>
              {completed
                ? '可從下方已完成的練習安排複測。'
                : '從專項練習、分析報告或技能評估加入練習，完成後記下訓練成果。'}
            </p>
          )}
          {active.map((p) => (
            <div className="item stack" key={p.id}>
              <div className="between">
                <h3>{p.title}</h3>
                <button className="icon" aria-label="移除練習" onClick={() => setRemove(p)}>
                  <Trash2 />
                </button>
              </div>
              <p>{p.detail}</p>
              {p.conditions && <small>預計複測條件 · {p.conditions}</small>}
              <button className="link" onClick={() => setEdit({ ...p, conditions: undefined })}>
                <Check />
                完成練習
              </button>
            </div>
          ))}
          {completed > 0 && (
            <h2 className="row">
              <CalendarCheck />
              已完成 {completed} 次
            </h2>
          )}
          {series.map((group) => (
            <PracticeHistory
              key={group.key + group.entries[0].id}
              series={group}
              planned={planned.has(group.task)}
              busy={planning}
              schedule={schedule}
              edit={setEdit}
              remove={setRemove}
            />
          ))}
        </div>
        <aside className="panel stack">
          <h2>專項練習</h2>
          {skills.map((s) => (
            <details key={s.id} className="item">
              <summary>{s.label}</summary>
              <p>{s.drill}</p>
              <button className="link" onClick={() => add(s.label, s.drill)}>
                <ArrowUpRight />
                加入計畫
              </button>
            </details>
          ))}
        </aside>
      </div>
      {edit && (
        <Modal title={edit.title} close={() => setEdit(undefined)}>
          <p>{edit.detail}</p>
          <label>
            若有十球測試，請記錄命中球數
            <select
              value={edit.score ?? ''}
              onChange={(e) =>
                setEdit({ ...edit, score: e.target.value === '' ? undefined : +e.target.value })
              }
            >
              <option value="">未測</option>
              {Array.from({ length: 11 }, (_, i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </label>
          <label>
            測試條件（選填）
            <input
              maxLength={64}
              value={edit.conditions ?? ''}
              placeholder="例如　定點慢球，目標為對方場內靠近底線的深區"
              onChange={(e) => setEdit({ ...edit, conditions: e.target.value })}
            />
          </label>
          {previous && previous !== edit.conditions && (
            <button className="practice-repeat" onClick={() => setEdit({ ...edit, conditions: previous })}>
              沿用相同條件 <span>{previous}</span>
            </button>
          )}
          <small>同一項練習會依條件文字分組。餵球速度、距離或目標區改變時，請另填條件。</small>
          <label>
            訓練心得
            <textarea
              value={edit.notes ?? ''}
              maxLength={1500}
              onChange={(e) => setEdit({ ...edit, notes: e.target.value })}
            />
          </label>
          <button
            className="btn primary"
            onClick={async () => {
              try {
                await saveDrill({
                  ...edit,
                  conditions: edit.conditions?.trim() || undefined,
                  done: edit.done ?? now(),
                })
                await refresh()
                setEdit(undefined)
              } catch {
                notify(storageError)
              }
            }}
          >
            儲存成果
          </button>
        </Modal>
      )}
      {remove && (
        <Modal title="移除練習" close={() => setRemove(undefined)}>
          <p>
            刪除「{remove.title}」
            {remove.done ? '在 ' + practiceStamp(remove.done) + ' 的這次成果' : '的待練安排'}
            ？其他紀錄會保留。
          </p>
          <button
            className="btn danger"
            onClick={async () => {
              try {
                await eraseEntry('practice', remove.id)
                await refresh()
                setRemove(undefined)
              } catch {
                notify(storageError)
              }
            }}
          >
            確認移除
          </button>
        </Modal>
      )}
    </section>
  )
}
