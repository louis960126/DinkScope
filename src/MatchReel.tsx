import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { timeLabel } from './data'
import { supportsSaveAs, type Output } from './delivery'
import { renderHighlights, supportsHighlights } from './highlights'
import { matchCuts, planCuts, type MatchCut } from './matchCuts'
import { code } from './matchReview'
import type { MatchResult } from './matchRun'
import type { MatchReport } from './matchSkill'
import { exportReel } from './reelFile'
import { Modal } from './ui'

type Props = {
  report: MatchReport
  data: MatchResult
  video: RefObject<HTMLVideoElement | null>
  seek: (t: number) => void
}

export function MatchReel(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <details className="panel mx-reel" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>交換精華</summary>
      {open && <Editor {...props} />}
    </details>
  )
}

// The surrounding player refreshes at playback rate. Only rebuild the list
// when its report, filter or selected exchanges change.
const Editor = memo(function Editor({ report, data, video, seek }: Props) {
  const [player, filter] = useState(0)
  const [limit, show] = useState(12)
  const [choice, choose] = useState<Set<number>>()
  const [confirm, ask] = useState(false)
  const [progress, update] = useState<number>()
  const [message, notify] = useState('')
  const task = useRef<AbortController | null>(null)
  const stopPreview = useRef<() => void>(() => {})
  const supported = useMemo(supportsHighlights, [])
  const cuts = useMemo(() => matchCuts(report, data, player), [report, data, player])
  const plan = useMemo(() => planCuts(cuts, choice), [cuts, choice])
  const { ranges, selected, length, tooLong } = plan
  const total = selected.size + ' 段交換，合併後 ' + ranges.length + ' 段，約 ' + length.toFixed(1) + ' 秒'
  function reset(id: number) {
    stopPreview.current()
    filter(id)
    show(12)
    choose(undefined)
    notify('')
  }
  useEffect(() => {
    reset(0)
    ask(false)
    update(undefined)
    return () => {
      stopPreview.current()
      task.current?.abort()
      task.current = null
    }
  }, [report, data])

  function preview({ start, end }: MatchCut) {
    const v = video.current
    if (!v) return
    stopPreview.current()
    seek(start)
    notify('')
    let frame = 0
    const stop = () => {
      cancelAnimationFrame(frame)
      stopPreview.current = () => {}
      v.pause()
    }
    stopPreview.current = stop
    function tick() {
      if (!v || v.paused || (!v.seeking && (v.currentTime >= end || v.currentTime < start - 0.05))) stop()
      else frame = requestAnimationFrame(tick)
    }
    void v.play().then(
      () => {
        if (stopPreview.current === stop) tick()
      },
      () => {
        if (stopPreview.current === stop) {
          stop()
          notify('預覽中斷，請在播放器確認原片。')
        }
      },
    )
  }

  async function output(destination: Output) {
    const v = video.current
    if (!v || task.current || tooLong || !ranges.length) return
    const job = new AbortController()
    task.current = job
    const { signal } = job
    const advance = (p: number) => {
      if (task.current === job) update(p)
    }
    update(0)
    try {
      const blob = await renderHighlights(v, ranges, signal, (p) => advance(p * 0.95))
      signal.throwIfAborted()
      await exportReel(
        blob,
        signal,
        (p) => advance(0.95 + p * 0.04),
        () => advance(1),
        destination,
      )
      if (task.current === job) notify('已產生交換精華 · ' + (blob.size / 1048576).toFixed(1) + ' MiB')
    } catch (e) {
      if (task.current === job)
        notify(
          signal.aborted
            ? '已取消精華輸出。'
            : e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
              ? e.message
              : '無法輸出，請確認裝置空間與影片格式。',
        )
    } finally {
      if (task.current === job) {
        task.current = null
        update(undefined)
        ask(false)
      }
    }
  }
  function close() {
    if (!task.current) ask(false)
    else if (progress !== 1) task.current.abort()
  }
  return (
    <div className="stack" style={{ marginTop: 14 }}>
      <p>
        依時間自動選取雙方有回擊的交換，前後各留 0.5 秒，限分析範圍內。重疊處只播放一次，最多 90
        秒。請先預覽確認球員與內容。
      </p>
      <label>
        精華球員
        <select value={player} onChange={(e) => reset(+e.target.value)}>
          <option value={0}>所有球員</option>
          {report.players.map((p) => (
            <option key={p.id} value={p.id}>
              {code(p.id)} 有擊球的交換
            </option>
          ))}
        </select>
      </label>
      {!cuts.length ? (
        <p>尚無符合的交換，請核對擊球歸屬或改選其他球員。</p>
      ) : (
        <>
          <div className="row">
            <button className="btn small" onClick={() => choose(undefined)}>
              自動選取
            </button>
            <button className="btn small" onClick={() => choose(new Set())}>
              取消全選
            </button>
          </div>
          {cuts.slice(0, limit).map((c) => (
            <div className="between" key={c.rally}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={selected.has(c.rally)}
                  onChange={(e) => {
                    const next = new Set(selected)
                    if (e.target.checked) next.add(c.rally)
                    else next.delete(c.rally)
                    choose(next)
                    notify('')
                  }}
                />
                <span>
                  第 {c.rally} 段 · {c.hits} 拍 · {c.label}
                  <br />
                  <small>
                    {timeLabel(c.start)} – {timeLabel(c.end)}
                  </small>
                </span>
              </label>
              <button
                className="btn small"
                style={{ flexShrink: 0 }}
                aria-label={'預覽交換 ' + c.rally}
                onClick={() => preview(c)}
              >
                預覽
              </button>
            </div>
          ))}
          {limit < cuts.length && (
            <button className="btn small" onClick={() => show(limit + 12)}>
              顯示更多交換（共 {cuts.length} 段）
            </button>
          )}
          <b aria-live="polite">{total}</b>
          {tooLong && <p role="alert">超過 90 秒，請減少勾選或改用自動選取。</p>}
          {!supported && <p>此裝置不支援本機影片編碼，可在支援的瀏覽器或 Windows 版輸出。</p>}
          <button
            className="btn primary"
            disabled={!supported || !selected.size || tooLong}
            onClick={() => {
              stopPreview.current()
              video.current?.pause()
              notify('')
              ask(true)
            }}
          >
            匯出交換精華
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {confirm && (
        <Modal title="確認匯出交換精華" close={close}>
          <b>{total}</b>
          <p>
            本機產生無聲原片剪輯，不含分析標記。球員、旁人與場地仍可能被辨識，請先取得入鏡者同意，再儲存或分享。
          </p>
          {progress === undefined ? (
            <>
              <button className="btn primary" onClick={() => void output('share')}>
                確認匯出精華
              </button>
              {supportsSaveAs && (
                <button className="btn" onClick={() => void output('save')}>
                  另存精華到裝置
                </button>
              )}
              <button className="btn" onClick={close}>
                取消
              </button>
            </>
          ) : (
            <>
              <progress max={1} value={progress} aria-label="精華輸出進度" />
              <p>{progress === 1 ? '請在系統視窗完成操作。' : '正在輸出，請保持畫面開啟。'}</p>
              {progress !== 1 && (
                <button className="btn" onClick={close}>
                  取消精華輸出
                </button>
              )}
            </>
          )}
        </Modal>
      )}
    </div>
  )
})
