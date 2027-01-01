import { useId, useMemo, useState } from 'react'
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Pencil,
  Play,
  Plus,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import type { Stroke } from './motion'
import {
  chronological,
  contextLabel,
  filterRallies,
  isError,
  putTag,
  rallyActors,
  rallyResults,
  rallyStats,
  rallyStrokes,
  rallyTime,
  rallyWings,
  rallyZones,
  tagLabel,
  type RallyContext,
  type RallyFilters,
  type RallyResult,
  type RallyStroke,
  type RallyTag,
  type RallyZone,
} from './rally.ts'
import './rally.css'
import { uid as newTagId } from './uid'

const zoneKeys = Object.keys(rallyZones) as RallyZone[]
const resultKeys = Object.keys(rallyResults) as RallyResult[]
const pageSize = 8

type Props = {
  tags: RallyTag[]
  initialStroke?: Stroke
  onChange: (tags: RallyTag[]) => void
  time: number
  seek: (time: number) => void
}

function choices(labels: Record<string, string>) {
  return Object.entries(labels).map(([key, label]) => (
    <option key={key} value={key}>
      {label}
    </option>
  ))
}

function ContextFields({
  value,
  change,
  edit = false,
}: {
  value: RallyContext
  change: (ctx: RallyContext) => void
  edit?: boolean
}) {
  const label = edit ? '修改' : '本拍'
  return (
    <div className="rly-context">
      <select
        aria-label={label + '球員'}
        value={value.actor ?? ''}
        onChange={(e) => change({ actor: (e.target.value as RallyContext['actor']) || undefined })}
      >
        <option value="">不分球員</option>
        {choices(rallyActors)}
      </select>
      <select
        aria-label={label + '正反手'}
        value={value.wing ?? ''}
        onChange={(e) => change({ wing: (e.target.value as RallyContext['wing']) || undefined })}
      >
        <option value="">不分正反手</option>
        {choices(rallyWings)}
      </select>
      <div>
        <input
          aria-label={label + '回合編號'}
          type="text"
          inputMode="numeric"
          maxLength={4}
          placeholder="回合編號"
          value={value.rally ?? ''}
          onChange={(e) => {
            if (/^[0-9]{0,4}$/.test(e.target.value)) change({ rally: Number(e.target.value) || undefined })
          }}
        />
        {!edit && (
          <button
            type="button"
            title="下一回合"
            aria-label="下一回合"
            disabled={value.rally === 9999}
            onClick={() => change({ rally: (value.rally ?? 0) + 1 })}
          >
            <Plus size={17} />
          </button>
        )}
      </div>
    </div>
  )
}

function Court({
  selected,
  choose,
  zones,
}: {
  selected: RallyZone | undefined
  choose: (zone: RallyZone | undefined) => void
  zones?: Map<RallyZone, number>
}) {
  return (
    <div className="rly-court" role="group" aria-label={zones ? '依落點篩選' : '本拍落點'}>
      {zoneKeys.map((zone) => {
        const count = zones?.get(zone) ?? 0
        return (
          <button
            type="button"
            key={zone}
            disabled={!!zones && !count}
            aria-pressed={selected === zone}
            onClick={() => choose(selected === zone ? undefined : zone)}
          >
            {rallyZones[zone]}
            {zones && <strong>{count}</strong>}
          </button>
        )
      })}
    </div>
  )
}

function EditTag({
  tag,
  current,
  close,
  save,
}: {
  tag: RallyTag
  current: number
  close: () => void
  save: (draft: RallyTag) => void
}) {
  const [draft, set] = useState(tag)
  return (
    <div className="rly-edit" role="group" aria-label="修改這一拍">
      <div className="rly-row">
        <strong>{rallyTime(draft.time)}</strong>
        <button
          type="button"
          className="rly-small"
          onClick={() => set({ ...draft, time: current })}
          disabled={!Number.isFinite(current) || current < 0}
        >
          改用目前時間
        </button>
      </div>
      <ContextFields edit value={draft} change={(ctx) => set({ ...draft, ...ctx })} />
      <div className="rly-edit-controls">
        <select
          aria-label="修改球種"
          value={draft.stroke}
          onChange={(e) => set({ ...draft, stroke: e.target.value as RallyStroke })}
        >
          {choices(rallyStrokes)}
        </select>
        <select
          aria-label="修改結果"
          value={draft.result}
          onChange={(e) => set({ ...draft, result: e.target.value as RallyResult })}
        >
          {choices(rallyResults)}
        </select>
        <select
          aria-label="修改落點"
          disabled={isError(draft.result)}
          value={isError(draft.result) ? '' : (draft.zone ?? '')}
          onChange={(e) => set({ ...draft, zone: (e.target.value || undefined) as RallyZone | undefined })}
        >
          <option value="">無落點</option>
          {choices(rallyZones)}
        </select>
        <button type="button" className="rly-confirm" onClick={() => save(draft)}>
          <Check size={16} />
          儲存
        </button>
        <button type="button" className="rly-small" onClick={close}>
          取消
        </button>
      </div>
    </div>
  )
}

export function Rally({ tags, initialStroke, onChange, time, seek }: Props) {
  const uid = useId()
  const [pickedStroke, setStroke] = useState<RallyStroke>()
  const stroke = pickedStroke ?? (initialStroke && initialStroke !== 'footwork' ? initialStroke : 'dink')
  const [zone, setZone] = useState<RallyZone>()
  const [context, setContext] = useState<RallyContext>({})
  const [more, setMore] = useState(false)
  const [picking, setPicking] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [previous, setPrevious] = useState<RallyTag[]>()
  const [feedback, setFeedback] = useState('')
  const [editing, setEditing] = useState<string>()
  const [filters, setFilters] = useState<RallyFilters>({})
  const [page, setPage] = useState(0)
  const sorted = useMemo(() => chronological(tags), [tags])
  const stats = useMemo(() => rallyStats(sorted), [sorted])
  const { all } = stats
  const rounds = useMemo(
    () => [...new Set(sorted.flatMap((t) => (t.rally ? [t.rally] : [])))].sort((a, b) => a - b),
    [sorted],
  )
  const filtered = useMemo(() => filterRallies(sorted, filters), [sorted, filters])
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const index = Math.min(page, pages - 1)

  function filter(next: RallyFilters = {}) {
    setFilters(next)
    setPage(0)
    setEditing(undefined)
  }
  function commit(changes: RallyTag[], message: string) {
    setFeedback(message)
    setPrevious(tags)
    setEditing(undefined)
    onChange(changes)
  }
  function save(tag: RallyTag, adding: boolean) {
    const same = sorted.find((t) => t.id !== tag.id && Math.abs(t.time - tag.time) < 0.08)
    if (same) {
      setFeedback(`${rallyTime(same.time)} 已有標記，請編輯或換一個時間。`)
      if (adding) {
        filter()
        setPage(Math.floor(sorted.indexOf(same) / pageSize))
        setExpanded(true)
        setEditing(same.id)
      }
      return
    }
    const changed = putTag(sorted, tag)
    const saved = changed.find((t) => t.id === tag.id)!
    commit(changed, `${adding ? '已記' : '已改'} ${rallyTime(tag.time)} ${tagLabel(saved)}`)
    filter()
    setPage(Math.floor(changed.indexOf(saved) / pageSize))
    if (adding) {
      setZone(undefined)
      setContext({ ...context, wing: undefined })
      setPicking(false)
    }
  }

  return (
    <section className="rly-panel" aria-labelledby={uid + '-title'}>
      <div className="rly-row rly-head">
        <h3 id={uid + '-title'}>
          <BookmarkPlus size={19} aria-hidden="true" />
          逐球標記
        </h3>
        <span className="rly-clock">{rallyTime(time)}</span>
      </div>
      <p className="rly-note">選我方球種，點結果就記下當前一拍。落點只套用一次。</p>
      <button
        type="button"
        className="rly-more"
        aria-controls={uid + '-more'}
        aria-expanded={more}
        onClick={() => setMore(!more)}
      >
        {contextLabel(context) || '回合、球員與正反手'}
        <ChevronDown size={15} />
      </button>
      <div id={uid + '-more'} hidden={!more}>
        <ContextFields value={context} change={(ctx) => setContext({ ...context, ...ctx })} />
        <p className="rly-note">球員與回合會沿用。正反手只套用一次，按 ＋ 切到下一回合。</p>
      </div>
      <div className="rly-actions">
        <select
          value={stroke}
          aria-label="我方球種"
          onChange={(e) => setStroke(e.target.value as RallyStroke)}
        >
          {choices(rallyStrokes)}
        </select>
        <button
          type="button"
          className="rly-map"
          aria-expanded={picking}
          aria-controls={uid + '-court'}
          onClick={() => setPicking(!picking)}
        >
          <MapPin size={16} aria-hidden="true" />
          {zone ? rallyZones[zone] : '落點'}
          <ChevronDown size={15} />
        </button>
        <div className="rly-results" role="group" aria-label="記錄本拍結果">
          {resultKeys.map((result) => (
            <button
              type="button"
              key={result}
              data-kind={result}
              disabled={!Number.isFinite(time) || time < 0}
              onClick={() => save({ ...context, id: newTagId(), time, stroke, result, zone }, true)}
            >
              {rallyResults[result]}
            </button>
          ))}
        </div>
      </div>
      <div id={uid + '-court'} hidden={!picking}>
        <div className="rly-breakdown">
          <Court
            selected={zone}
            choose={(value) => {
              setZone(value)
              setPicking(false)
            }}
          />
          <div>
            <strong>對方半場</strong>
            <p className="rly-note">
              以我方面對球網的方向看。上方是對手底線，下方是非截擊區。只在看見球落地時標記，失誤不計落點。
            </p>
            <button
              type="button"
              className="rly-small"
              onClick={() => {
                setZone(undefined)
                setPicking(false)
              }}
            >
              不記落點
            </button>
          </div>
        </div>
      </div>
      <div className="rly-feedback">
        <span role="status">{feedback}</span>
        {previous && (
          <button
            type="button"
            onClick={() => {
              onChange(previous)
              filter()
              setFeedback('已復原上次操作')
              setPrevious(undefined)
            }}
          >
            <Undo2 size={15} />
            復原
          </button>
        )}
      </div>
      {all.total > 0 && (
        <>
          <button
            type="button"
            className="rly-expand"
            aria-controls={uid + '-history'}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <strong>統計與回放 · {all.total} 拍</strong>
            <span>
              延續 {all.kept}　致勝 {all.winner}　失誤 {all.errors}
            </span>
            <ChevronDown size={17} aria-hidden="true" />
          </button>
          <div id={uid + '-history'} hidden={!expanded}>
            {expanded && (
              <>
                <div className="rly-breakdown">
                  <div>
                    <table>
                      <caption>我方已標記拍次</caption>
                      <thead>
                        <tr>
                          <th>球種</th>
                          <th>總計</th>
                          <th>延續</th>
                          <th>致勝</th>
                          <th>失誤</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from(stats.strokes, ([key, count]) => (
                          <tr key={key}>
                            <th scope="row">{rallyStrokes[key]}</th>
                            <td>{count.total}</td>
                            <td>{count.kept}</td>
                            <td>{count.winner}</td>
                            <td>{count.errors}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="rly-note">
                      掛網 {all.net} · 出界 {all.out} · 其他失誤 {all.fault}
                    </p>
                  </div>
                  <div>
                    <strong>我方視角 · 已記 {stats.located} 拍落點</strong>
                    {stats.located > 0 && (
                      <Court
                        zones={stats.zones}
                        selected={filters.zone}
                        choose={(zone) => filter({ ...filters, zone })}
                      />
                    )}
                    <p className="rly-note">
                      {stats.located ? '點落點篩選回放。上方為對手底線。' : '可先選落點，再標記延續或致勝。'}
                    </p>
                  </div>
                </div>
                <div className="rly-row">
                  <strong>回放 · {filtered.length} 拍</strong>
                  {Object.values(filters).some(Boolean) && (
                    <button type="button" className="rly-small" onClick={() => filter()}>
                      <X size={15} />
                      清除篩選{filters.zone && ' · ' + rallyZones[filters.zone]}
                    </button>
                  )}
                </div>
                <div className="rly-filters">
                  <select
                    aria-label="篩選回放球種"
                    value={filters.stroke ?? ''}
                    onChange={(e) =>
                      filter({ ...filters, stroke: (e.target.value as RallyStroke) || undefined })
                    }
                  >
                    <option value="">全部球種</option>
                    {choices(rallyStrokes)}
                  </select>
                  <select
                    aria-label="篩選回放結果"
                    value={filters.result ?? ''}
                    onChange={(e) =>
                      filter({ ...filters, result: (e.target.value as RallyFilters['result']) || undefined })
                    }
                  >
                    <option value="">全部結果</option>
                    <option value="error">所有失誤</option>
                    {choices(rallyResults)}
                  </select>
                  <select
                    aria-label="篩選回放球員"
                    value={filters.actor ?? ''}
                    onChange={(e) =>
                      filter({ ...filters, actor: (e.target.value as RallyFilters['actor']) || undefined })
                    }
                  >
                    <option value="">全部球員</option>
                    {choices(rallyActors)}
                  </select>
                  <select
                    aria-label="篩選回放正反手"
                    value={filters.wing ?? ''}
                    onChange={(e) =>
                      filter({ ...filters, wing: (e.target.value as RallyFilters['wing']) || undefined })
                    }
                  >
                    <option value="">全部正反手</option>
                    {choices(rallyWings)}
                  </select>
                  {rounds.length > 0 && (
                    <select
                      aria-label="篩選回放回合"
                      value={filters.rally ?? ''}
                      onChange={(e) => filter({ ...filters, rally: Number(e.target.value) || undefined })}
                    >
                      <option value="">全部回合</option>
                      {rounds.map((r) => (
                        <option key={r} value={r}>
                          第 {r} 回合
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {!filtered.length && <p className="rly-note">沒有符合條件的標記。</p>}
                {filtered.slice(index * pageSize, (index + 1) * pageSize).map((tag) =>
                  editing === tag.id ? (
                    <EditTag
                      key={tag.id}
                      tag={tag}
                      close={() => setEditing(undefined)}
                      current={time}
                      save={(draft) => save(draft, false)}
                    />
                  ) : (
                    <div className="rly-record" key={tag.id}>
                      <button type="button" className="rly-seek" onClick={() => seek(tag.time)}>
                        <Play size={13} aria-hidden="true" />
                        <b>{rallyTime(tag.time)}</b>
                        <span>{tagLabel(tag)}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={'編輯 ' + rallyTime(tag.time)}
                        onClick={() => setEditing(tag.id)}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        aria-label={'刪除 ' + rallyTime(tag.time)}
                        onClick={() => {
                          if (filtered.length === 1) filter()
                          commit(
                            tags.filter((t) => t.id !== tag.id),
                            '已移除 ' + rallyTime(tag.time) + ' 的標記',
                          )
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ),
                )}
                {pages > 1 && (
                  <div className="rly-page">
                    <button
                      type="button"
                      disabled={!index}
                      aria-label="上一頁"
                      onClick={() => {
                        setPage(index - 1)
                        setEditing(undefined)
                      }}
                    >
                      <ChevronLeft size={17} />
                    </button>
                    <span>
                      {index + 1} / {pages}
                    </span>
                    <button
                      type="button"
                      disabled={index + 1 >= pages}
                      aria-label="下一頁"
                      onClick={() => {
                        setPage(index + 1)
                        setEditing(undefined)
                      }}
                    >
                      <ChevronRight size={17} />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </section>
  )
}
