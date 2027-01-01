import { useRef, useState } from 'react'
import {
  Film,
  Trash2,
  Scissors,
  Check,
  Play,
  X,
  ScanLine,
  Plus,
  ChevronDown,
  ArrowDownToLine,
  Merge,
  PenLine,
} from 'lucide-react'
import { timeLabel, pct, type Area, type Clip } from './data'
import { strokeLabels, handLabels, viewLabels, type MotionOptions, type Stroke } from './motion'
import { scanActivity } from './segment'
import { renderHighlights, supportsHighlights } from './highlights'
import { exportReel } from './reelFile'
import { supportsSaveAs, type Output } from './delivery'
import { uid } from './uid'
import { Modal, type Actions } from './ui'
import {
  type Take,
  type Span,
  splitTake,
  joinTake,
  orderTakes,
  checkSelection,
  takenDuration,
  usableSpan,
} from './sequence'
import './sequence.css'

export type SequenceTask = (
  video: HTMLVideoElement,
  signal: AbortSignal,
  progress: (p: number, title?: string, chooser?: boolean) => void,
) => Promise<void>
type Props = {
  duration: number
  area?: Area
  time: number
  current: Span
  opts: MotionOptions
  hz: number
  busy: boolean
  onPreview: (t: Take, play: boolean) => void
  onTask: (label: string, task: SequenceTask) => Promise<void>
  analyze: (
    video: HTMLVideoElement,
    t: Take,
    signal: AbortSignal,
    progress: (n: number) => void,
  ) => Promise<Clip>
  actions: Actions
  edited: (b: boolean) => void
  close: () => void
}
const describe = (t: Span) => timeLabel(t.start) + ' – ' + timeLabel(t.end)
type Confirm = 'scan' | 'clear' | 'merge' | 'analyze' | 'export'
export function SequencePanel({
  duration,
  area,
  time,
  current,
  opts,
  hz,
  busy,
  onPreview,
  onTask,
  analyze,
  actions,
  edited,
  close,
}: Props) {
  const [takes, setTakes] = useState<Take[]>([])
  const [active, focus] = useState('')
  const [scope, setScope] = useState<Span>({ start: 0, end: duration })
  const [limited, setLimited] = useState(false)
  const [status, setStatus] = useState(''),
    [message, setMessage] = useState('')
  const [saved, setSaved] = useState<Record<string, Clip>>({})
  const [visible, setVisible] = useState(12)
  const [confirm, ask] = useState<Confirm | null>(null)
  const container = useRef<HTMLElement>(null)
  const selected = takes.filter((t) => t.selected)
  const selectedSeconds = takenDuration(selected)
  const issue = checkSelection(selected, duration)
  const [canExport] = useState(supportsHighlights)
  const { refresh, notify } = actions
  const bounds = limited ? scope : { start: 0, end: duration }
  const rangeValid =
    Number.isFinite(bounds.start) &&
    Number.isFinite(bounds.end) &&
    bounds.start >= 0 &&
    bounds.end <= duration &&
    bounds.end - bounds.start >= 1
  function visit() {
    requestAnimationFrame(() => {
      const panel = container.current
      if (!panel) return
      const error = panel.closest('.split')?.querySelector('.controls [role="alert"]')
      if (error) error.scrollIntoView({ block: 'center' })
      else panel.scrollIntoView({ block: 'start' })
    })
  }
  function update(list: Take[], changed = true) {
    setMessage('')
    setTakes(orderTakes(list))
    edited(changed && list.some((t) => !saved[t.id] && (t.selected || t.strength === undefined || t.stroke)))
  }
  function revise(item: Take) {
    const value = { ...item, id: saved[item.id] ? uid() : item.id }
    update(takes.map((t) => (t.id === item.id ? value : t)))
    focus(value.id)
    return value
  }
  function insert() {
    if (!usableSpan(current, duration)) return setMessage('請先調整目前選段，長度須在 1 至 30 秒內。')
    if (takes.some((t) => Math.abs(t.start - current.start) < 0.001 && Math.abs(t.end - current.end) < 0.001))
      return setMessage('清單已有相同的時間範圍。')
    const t: Take = { ...current, id: uid(), selected: true }
    const next = orderTakes([...takes, t])
    update(next)
    setVisible(Math.max(visible, next.indexOf(t) + 1))
    focus(t.id)
  }
  function split(t: Take) {
    try {
      const next = splitTake(takes, t.id, time)
      if (saved[t.id]) {
        const a = next.find((x) => x.id === t.id)!
        a.id = uid()
        focus(a.id)
      }
      update(next)
      setVisible(visible + 1)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  function merge() {
    try {
      const next = joinTake(takes, active)
      const a = next.find((t) => t.id === active)!
      if (saved[active]) {
        a.id = uid()
        focus(a.id)
      }
      update(next)
      onPreview(a, false)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  async function scan() {
    setMessage('')
    await onTask('掃描動作', async (v, signal, progress) => {
      const result = await scanActivity(v, bounds.start, bounds.end, area, signal, progress)
      signal.throwIfAborted()
      const next = orderTakes(
        result.segments
          .filter((s) => usableSpan(s, duration))
          .map((s) => ({ ...s, id: uid(), selected: false })),
      )
      update(next, false)
      focus('')
      setVisible(12)
      setSaved({})
      setStatus(
        next.length
          ? '找到 ' + next.length + ' 段 · ' + result.samples + ' 次取樣 · ' + result.cuts + ' 次疑似切鏡'
          : '未找到明顯動作，可調整框選範圍或手動加入片段。',
      )
    })
    visit()
  }
  async function batch() {
    setMessage('')
    const queue = selected.filter((t) => !saved[t.id])
    if (!queue.length) return
    await onTask('準備分析', async (v, signal, progress) => {
      const done = { ...saved }
      const total = takenDuration(queue)
      let completed = 0,
        length = 0
      try {
        for (const t of queue) {
          signal.throwIfAborted()
          const updateProgress = (p: number) =>
            progress(
              (length + (t.end - t.start) * p) / total,
              '分析 ' + (completed + 1) + '／' + queue.length,
            )
          updateProgress(0)
          const clip = await analyze(v, t, signal, updateProgress)
          completed++
          length += t.end - t.start
          done[t.id] = clip
          setSaved({ ...done })
          setTakes((list) => list.map((x) => (x.id === t.id ? { ...x, selected: false } : x)))
        }
      } finally {
        if (completed) {
          await refresh()
          edited(takes.some((t) => t.selected && !done[t.id]))
          const incomplete = queue.filter((t) => done[t.id]?.report.status === 'insufficient').length
          const text =
            '已儲存 ' +
            completed +
            ' 段至紀錄庫' +
            (incomplete ? '，其中 ' + incomplete + ' 段取樣不足。' : '。')
          setStatus(text)
          if (!signal.aborted) notify(text)
        }
      }
    })
    visit()
  }
  async function exportVideo(destination: Output = 'share') {
    setMessage('')
    await onTask('剪輯精華', async (v, signal, progress) => {
      const output = await renderHighlights(v, selected, signal, (p) => progress(p * 0.95))
      signal.throwIfAborted()
      progress(0.95, '準備匯出')
      await exportReel(
        output,
        signal,
        (p) => progress(0.95 + p * 0.05),
        () => progress(1, destination === 'save' ? '選擇位置' : '開啟分享', true),
        destination,
      )
      if (!signal.aborted)
        setStatus('已產生 ' + selected.length + ' 段精華 · ' + (output.size / 1048576).toFixed(1) + ' MiB')
    })
    visit()
  }
  const count = selected.filter((t) => !saved[t.id]).length
  const startScan = () => (takes.length ? ask('scan') : void scan())
  const choices: Record<Confirm, { title: string; message: string; label: string; action: () => unknown }> = {
    scan: {
      title: '重新掃描',
      message: '會以新結果取代目前的片段清單。已存的分析紀錄仍會保留。',
      label: '取代清單',
      action: scan,
    },
    clear: {
      title: '清空片段清單',
      message: '尚未分析的時段會移除，已儲存在紀錄庫的報告不受影響。',
      label: '清空清單',
      action: () => {
        update([])
        focus('')
        setStatus('')
        setSaved({})
      },
    },
    merge: {
      title: '合併兩段',
      message: '會包含兩段之間的所有畫面。合併後請重新核對分析項目並勾選。',
      label: '確定合併',
      action: merge,
    },
    analyze: {
      title: '分析並儲存 ' + count + ' 段',
      message:
        '請確認每段都拍到同一名球員，且持拍手、方向和球種正確。每段完成後立即儲存骨架、量測、筆記和範圍內的標記，不保留原片。取消時已完成的紀錄會保留。',
      label: '開始批次分析',
      action: batch,
    },
    export: {
      title: '匯出無聲精華',
      message:
        '將依時間順序串接 ' +
        selected.length +
        ' 段，共約 ' +
        selectedSeconds.toFixed(1) +
        ' 秒。影片包含完整畫面與所有入鏡者，框選不會遮蔽他人。請確認已取得使用與分享同意。輸出期間請保持此頁在前景。',
      label: supportsSaveAs ? '製作並另存檔案' : '製作精華影片',
      action: () => exportVideo(supportsSaveAs ? 'save' : 'share'),
    },
  }
  const dialog = confirm ? choices[confirm] : null
  return (
    <section className="panel stack sequence-panel" ref={container} aria-label="多段分析">
      <div className="between">
        <h2 className="row">
          <Film />
          多段分析
        </h2>
        <button className="icon" disabled={busy} onClick={close} aria-label="收合多段分析">
          <X />
        </button>
      </div>
      <fieldset className="stack" disabled={busy}>
        <div className="stack compact">
          <p>
            從{area ? '框選範圍' : '全畫面'}
            找出動作明顯的時段。請先預覽，再勾選要分析的片段。走動、撿球或鏡頭晃動也可能入選。
          </p>
          <div className="between wrap">
            <label className="check">
              <input type="checkbox" checked={limited} onChange={(e) => setLimited(e.target.checked)} />
              指定掃描範圍
            </label>
            <small>{limited ? '自訂秒數' : '全片 ' + timeLabel(duration)}</small>
          </div>
          {limited && (
            <div className="pair">
              {(['start', 'end'] as const).map((k, i) => (
                <label key={k}>
                  {i ? '掃描至（秒）' : '掃描從（秒）'}
                  <input
                    type="number"
                    step="0.001"
                    min={0}
                    max={duration}
                    value={Number.isFinite(scope[k]) ? scope[k] : ''}
                    onChange={(e) => setScope({ ...scope, [k]: e.target.valueAsNumber })}
                  />
                </label>
              ))}
            </div>
          )}
          {!rangeValid && <small className="warn">請指定至少一秒，且不超過影片長度。</small>}
          <div className="row wrap">
            <button className="btn primary" onClick={startScan} disabled={!rangeValid}>
              <ScanLine />
              {takes.length ? '重新掃描' : '掃描動作'}
            </button>
            <button className="btn" onClick={insert}>
              <Plus />
              加入目前選段
            </button>
          </div>
          <small>手動選段　{describe(current)}　·　暫存清單僅限本次編輯</small>
          {status && (
            <div className="seq-summary" role="status">
              {status}
            </div>
          )}
        </div>
        {!!takes.length && (
          <>
            <div className="stack compact">
              <div className="between wrap">
                <h3>
                  片段清單 <small>{takes.length}</small>
                </h3>
                <div className="row">
                  <button
                    className="link"
                    onClick={() =>
                      update(takes.map((t) => ({ ...t, selected: selected.length !== takes.length })))
                    }
                  >
                    {selected.length === takes.length ? '取消全選' : '全部勾選'}
                  </button>
                  <button className="link red" onClick={() => ask('clear')}>
                    清空
                  </button>
                </div>
              </div>
              <div className="seq-axis" aria-hidden="true">
                {takes.map((t) => (
                  <i
                    key={t.id}
                    data-chosen={t.selected}
                    style={{
                      left: (100 * t.start) / duration + '%',
                      width: (100 * (t.end - t.start)) / duration + '%',
                      height: t.strength == null ? '58%' : 30 + 70 * t.strength + '%',
                    }}
                  />
                ))}
                <b style={{ left: (100 * time) / duration + '%' }} />
              </div>
              <small className="between">
                <span>00:00</span>
                <span>柱高代表本次相對活動量</span>
                <span>{timeLabel(duration)}</span>
              </small>
              <div className="seq-list">
                {takes.slice(0, visible).map((t, i) => {
                  const s = saved[t.id],
                    activeRow = t.id === active
                  return (
                    <div key={t.id} className="seq-item" data-expanded={activeRow}>
                      <div className="seq-top">
                        <label>
                          <input
                            type="checkbox"
                            aria-label={'勾選片段 ' + (i + 1)}
                            checked={t.selected}
                            onChange={(e) =>
                              update(
                                takes.map((x) => (x.id === t.id ? { ...x, selected: e.target.checked } : x)),
                              )
                            }
                          />
                        </label>
                        <button
                          className="seq-range"
                          onClick={() => {
                            focus(t.id)
                            onPreview(t, false)
                          }}
                        >
                          <b>{describe(t)}</b>
                          <small>
                            {(t.end - t.start).toFixed(1)} 秒 ·{' '}
                            {s ? '已儲存' : t.strength == null ? '手動' : '候選'} ·{' '}
                            {strokeLabels[s?.options.stroke ?? t.stroke ?? opts.stroke]}
                          </small>
                        </button>
                        <button
                          className="icon"
                          aria-label={'預覽片段 ' + (i + 1)}
                          title="循環播放"
                          onClick={() => {
                            focus(t.id)
                            onPreview(t, true)
                          }}
                        >
                          <Play />
                        </button>
                        <button
                          className="icon"
                          aria-expanded={activeRow}
                          aria-label={'編輯片段 ' + (i + 1)}
                          onClick={() => {
                            focus(activeRow ? '' : t.id)
                            setMessage('')
                            if (!activeRow) onPreview(t, false)
                          }}
                        >
                          <ChevronDown />
                        </button>
                      </div>
                      {activeRow && (
                        <div className="seq-edit stack compact">
                          {s && (
                            <div className="seq-summary">
                              <div className="row">
                                <Check />
                                已存骨架 · 涵蓋率 {pct(s.report.coverage)}
                              </div>
                              <p>
                                {s.report.status === 'insufficient'
                                  ? '可用姿態不足，請重新選段。'
                                  : s.report.metrics.map((m) => m.label + ' ' + m.value + m.unit).join('　')}
                              </p>
                              <small>可到紀錄庫回放。修改範圍或球種會建立新片段。</small>
                            </div>
                          )}
                          <label>
                            片段分析項目
                            <select
                              value={s?.options.stroke ?? t.stroke ?? ''}
                              onChange={(e) =>
                                revise({ ...t, stroke: (e.target.value || undefined) as Stroke | undefined })
                              }
                            >
                              <option value="">沿用分析設定（{strokeLabels[opts.stroke]}）</option>
                              {Object.entries(strokeLabels).map(([v, n]) => (
                                <option value={v} key={v}>
                                  {n}
                                </option>
                              ))}
                            </select>
                          </label>
                          <small>
                            先調整播放器的起訖點，再套用新範圍。拆分取目前播放位置 {time.toFixed(2)} 秒。
                          </small>
                          <div className="row wrap">
                            <button
                              className="btn small"
                              disabled={!usableSpan(current, duration)}
                              onClick={() =>
                                revise({ ...t, ...current, peak: undefined, strength: undefined })
                              }
                            >
                              <PenLine />
                              套用目前範圍
                            </button>
                            <button className="btn small" onClick={() => split(t)}>
                              <Scissors />
                              拆分
                            </button>
                            <button
                              className="btn small"
                              disabled={i === takes.length - 1}
                              onClick={() => ask('merge')}
                            >
                              <Merge />
                              合併下一段
                            </button>
                            <button
                              className="link red"
                              onClick={() => {
                                update(takes.filter((x) => x.id !== t.id))
                                focus('')
                                setStatus('')
                              }}
                            >
                              <Trash2 />
                              移出清單
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              {takes.length > visible && (
                <button className="link" onClick={() => setVisible(visible + 12)}>
                  再顯示 {Math.min(12, takes.length - visible)} 段
                </button>
              )}
            </div>
            <div className="item stack compact">
              <div className="between">
                <b>已勾選 {selected.length} 段</b>
                <span className="mono">{selectedSeconds.toFixed(1)} 秒</span>
              </div>
              <small>
                {handLabels[opts.hand]} · {viewLabels[opts.view]} · {hz} Hz · {area ? '框選' : '全畫面'} ·{' '}
                {strokeLabels[opts.stroke]}（可逐段調整）
              </small>
              {issue && selected.length > 0 && <small className="warn">{issue}</small>}
              {selected.length > count && <small>已儲存的片段可匯出精華，批次分析會略過。</small>}
              <button className="btn primary" disabled={!!issue || !count} onClick={() => ask('analyze')}>
                <ScanLine />
                分析並儲存 {count} 段
              </button>
              {canExport ? (
                <button
                  className="btn"
                  disabled={!!issue || selectedSeconds > 90.000001}
                  onClick={() => ask('export')}
                >
                  <ArrowDownToLine />
                  匯出無聲精華
                </button>
              ) : (
                <small>此裝置不支援本機影片編碼。</small>
              )}
              {canExport && (
                <small className={selectedSeconds > 90 ? 'warn' : ''}>
                  精華依原片時間排列，合計最多 90 秒。畫面不含骨架及註記。
                </small>
              )}
            </div>
          </>
        )}
        {message && (
          <p role="alert" className="warn">
            {message}
          </p>
        )}
      </fieldset>
      {dialog && (
        <Modal title={dialog.title} close={() => ask(null)}>
          <p>{dialog.message}</p>
          <button
            className="btn primary"
            onClick={() => {
              ask(null)
              void dialog.action()
            }}
          >
            {dialog.label}
          </button>
          {confirm === 'export' && supportsSaveAs && (
            <button
              className="btn"
              onClick={() => {
                ask(null)
                void exportVideo('share')
              }}
            >
              製作並分享至其他 App
            </button>
          )}
          <button className="btn" onClick={() => ask(null)}>
            取消
          </button>
        </Modal>
      )}
    </section>
  )
}
