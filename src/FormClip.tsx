import { useCallback, useEffect, useRef, useState } from 'react'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { ChevronLeft, Film, LockKeyhole, Pause, Play, Replace, ScanLine, Square, Upload } from 'lucide-react'
import { FormBook } from './FormBook'
import { AndroidPicture } from './AndroidPicture'
import { Columns2 } from 'lucide-react'
import { Illustration } from './StrokeGuide'
import { ForehandChoice } from './ForehandChoice'
import type { ForehandStance } from './forehandStance'
import { guideFrame, demonstrationPose } from './clipGuide'
import type { ComparisonProps } from './formComparison'
import { Tracking, FormCriteria, FormStatsPanel, formSetup, fullSetup, StanceChoice } from './FormReview'
import {
  clipLimit,
  nearestFrame,
  reviewClip,
  validBounds,
  type ClipReport,
  type WindowBounds,
} from './clipCoach'
import {
  formNames,
  strokes,
  isDink,
  type FormProfile,
  type FormStroke,
  type SwingReport,
} from './strokeReference'
import { observePractice } from './inference'
import { attachMedia } from './media'
import { PracticePicker } from './PracticePicker'
import type { PracticePick } from './practiceTarget'
import type { Actions } from './ui'
import './formClip.css'

type Props = FormProfile &
  ComparisonProps & {
    initialFile?: File
    forehandStance: ForehandStance
    onForehandStanceChange: (value: ForehandStance) => void
    back: (s: FormStroke, h: FormProfile['hand'], stance: boolean) => void
    blocked: boolean
    plan: Pick<Actions, 'data' | 'add'>
  }
function stamp(time: number) {
  const t = Math.max(0, Math.round(time * 100))
  return (
    Math.floor(t / 6000) +
    ':' +
    String(Math.floor((t % 6000) / 100)).padStart(2, '0') +
    '.' +
    String(t % 100).padStart(2, '0')
  )
}
export function FormClip({
  stroke: initial,
  hand: first,
  stance: initialStance,
  forehandStance,
  onForehandStanceChange,
  back,
  blocked,
  plan,
  comparison,
  onCompare,
  initialFile,
}: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const pick = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const inFlight = useRef<AbortController | null>(null)
  const until = useRef<number | undefined>(undefined)
  const endPicked = useRef(false)
  const [file, setFile] = useState<File | undefined>(initialFile)
  const [stroke, choose] = useState(initial)
  const [hand, hold] = useState(first)
  const [stance, setStance] = useState(!!initialStance)
  const [flipped, flip] = useState(false)
  const [target, setTarget] = useState<PracticePick>()
  const [duration, length] = useState(0)
  const [time, view] = useState(0)
  const [playing, watch] = useState(false)
  const [seeking, markSeek] = useState(false)
  const android = Capacitor.getPlatform() === 'android'
  const [shownAt, confirmStill] = useState<number>()
  const [speed, pace] = useState(1)
  const [bounds, trim] = useState<WindowBounds>({ start: 0, end: 0 })
  const [progress, step] = useState<number>()
  const [analysis, show] = useState<ClipReport & { stills?: Map<number, string> }>()
  const [note, message] = useState('')
  const [draw, overlay] = useState(true)
  const [sideBySide, pair] = useState(false)
  const guide = analysis && guideFrame(analysis.stats.recent, analysis.stats.attempts, time)
  const paired = !!guide && sideBySide
  const busy = progress !== undefined
  const { start, end } = bounds
  const sample = analysis && time >= start && time <= end ? nearestFrame(analysis.frames, time) : undefined
  const picture = !playing && sample ? analysis?.stills?.get(sample.time) : undefined
  const aligned = !android || playing || (!!picture && shownAt === sample?.time)
  const allowed = validBounds(bounds, duration)
  const stanceChoice = stroke === 'forehand' && !busy && (
    <ForehandChoice value={forehandStance} onChange={onForehandStanceChange} />
  )

  const stop = useCallback(() => {
    video.current?.pause()
    until.current = undefined
    watch(false)
  }, [])
  const cancel = useCallback(
    (msg: string) => {
      stop()
      if (!inFlight.current) return
      inFlight.current.abort()
      inFlight.current = null
      step(undefined)
      message(msg)
    },
    [stop],
  )
  const seek = useCallback(
    (t: number) => {
      const el = video.current
      if (!el || inFlight.current || !Number.isFinite(el.duration)) return
      stop()
      el.currentTime = Math.max(0, Math.min(t, el.duration))
      markSeek(el.seeking)
      view(el.currentTime)
    },
    [stop],
  )
  useEffect(() => {
    const el = video.current
    if (!el || !file) return
    function failed(msg: string) {
      cancel(msg)
      message(msg)
      length(0)
      show(undefined)
    }
    return attachMedia(el, file, failed)
  }, [file, cancel])
  useEffect(() => {
    const pause = () => cancel('已暫停播放並取消比對。回來後可重新開始。')
    const hide = () => {
      if (document.hidden) pause()
    }
    window.addEventListener('pagehide', pause)
    document.addEventListener('visibilitychange', hide)
    const listener = Capacitor.isNativePlatform()
      ? App.addListener('appStateChange', ({ isActive }) => {
          if (!isActive) pause()
        })
      : undefined
    return () => {
      window.removeEventListener('pagehide', pause)
      document.removeEventListener('visibilitychange', hide)
      void listener?.then((l) => l.remove()).catch(() => {})
      inFlight.current?.abort()
      inFlight.current = null
    }
  }, [cancel])
  useEffect(() => {
    if (blocked) cancel('已取消比對，請重新開始。')
  }, [blocked, cancel])
  useEffect(() => {
    const el = video.current
    if (!playing || !el) return
    let job = 0
    function refresh() {
      if (!el || el.paused) return
      if (until.current !== undefined && el.currentTime >= until.current) {
        seek(until.current)
        return
      }
      view(el.currentTime)
      job = requestAnimationFrame(refresh)
    }
    job = requestAnimationFrame(refresh)
    return () => cancelAnimationFrame(job)
  }, [playing, seek])
  function load(input: File) {
    if (busy) return
    if (
      input.size === 0 ||
      (!input.type.startsWith('video/') && !/\.(mov|mp4|m4v|webm)$/i.test(input.name))
    ) {
      message('請選可播放的影片，例如 H.264 MP4。')
      return
    }
    stop()
    show(undefined)
    setTarget(undefined)
    flip(false)
    length(0)
    view(0)
    trim({ start: 0, end: 0 })
    message('')
    markSeek(false)
    setFile(input)
  }
  function ready(el: HTMLVideoElement) {
    if (!Number.isFinite(el.duration) || el.duration < 1 || !el.videoWidth) {
      message('請選用至少一秒、長度可讀取的影片。')
      return
    }
    length(el.duration)
    endPicked.current = false
    trim({ start: 0, end: Math.min(el.duration, clipLimit) })
    el.playbackRate = speed
    message('')
  }
  function play(report?: SwingReport) {
    const el = video.current
    if (!el || busy || !duration || blocked) return
    if (!report && playing) {
      stop()
      return
    }
    if (report) {
      seek(Math.max(start, report.start - 0.35))
      el.playbackRate = 0.5
      pace(0.5)
      until.current = Math.min(end, report.at + 0.35)
    } else {
      if (el.ended || el.currentTime >= duration - 0.02) seek(0)
      until.current = undefined
    }
    void el.play().catch((e) => {
      if (e?.name !== 'AbortError') message('影片無法播放，請重新選檔。')
    })
  }
  function changeBounds(side: 'start' | 'end') {
    let a = start,
      b = end
    if (side === 'start') {
      a = Math.min(time, duration - 1)
      if (!endPicked.current || b - a < 1 || b - a > clipLimit) {
        b = Math.min(duration, a + clipLimit)
        endPicked.current = false
      }
    } else {
      b = Math.max(1, time)
      endPicked.current = true
      if (b - a < 1 || b - a > clipLimit) a = Math.max(0, b - clipLimit)
    }
    stop()
    if (target && (target.time < a || target.time >= b)) setTarget(undefined)
    trim({ start: a, end: b })
    message('')
  }
  async function analyze() {
    const el = video.current
    if (!el || inFlight.current || !allowed || blocked || document.hidden) return
    stop()
    const controller = new AbortController()
    inFlight.current = controller
    const { signal } = controller
    step(0)
    confirmStill(undefined)
    message('')
    try {
      const stills = android ? new Map<number, string>() : undefined
      const rows = await observePractice(
        el,
        start,
        end,
        flipped,
        signal,
        (n) => {
          if (!signal.aborted) step(n)
        },
        stills,
        target,
      )
      signal.throwIfAborted()
      const result = reviewClip({ stroke, hand, stance }, rows, el.videoWidth, el.videoHeight)
      inFlight.current = null
      show({ ...result, stills })
      pair(false)
      overlay(true)
      const last = result.stats.latest
      seek(last ? last.path[last.split].t : (result.stats.preparation?.t ?? start))
      window.scrollTo(0, 0)
    } catch (e) {
      if (!signal.aborted)
        message(
          e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
            ? e.message
            : '本機比對未完成，請換較短的 H.264 MP4 片段重試。',
        )
    } finally {
      if (inFlight.current === controller) inFlight.current = null
      if (!signal.aborted) step(undefined)
    }
  }
  function selectFile() {
    stop()
    pick.current?.click()
  }
  return (
    <section className={'lc lc-standard fc' + (analysis ? ' fc-results' : '')}>
      <div className="lc-head">
        <button
          className="link"
          onClick={() => {
            cancel('')
            back(stroke, hand, stance)
          }}
        >
          <ChevronLeft />
          回動作練習
        </button>
        <h1>練習影片比對</h1>
      </div>
      <input
        hidden
        ref={pick}
        type="file"
        accept="video/*,.mov,.m4v"
        aria-label="練習影片"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) load(f)
        }}
      />
      {note && (
        <p role="alert" className="lc-notice">
          {note}
        </p>
      )}
      <div className="lc-columns">
        <div className="lc-panel" ref={panel}>
          <div className="lc-heading">
            <span>
              {formNames[stroke]} · {hand === 'right' ? '右手' : '左手'}
            </span>
            {analysis ? (
              <button className="link" aria-pressed={draw} onClick={() => overlay(!draw)}>
                <ScanLine />
                動作標記{draw ? '開' : '關'}
              </button>
            ) : file ? (
              <button className="link" disabled={busy} onClick={selectFile}>
                <Replace />
                換影片
              </button>
            ) : (
              <Film size={18} />
            )}
          </div>
          <div className={'lc-image' + (paired ? ' fc-paired' : '')}>
            <div className="fc-video" hidden={!file || !duration}>
              <video
                muted
                playsInline
                ref={video}
                className={flipped ? 'fc-reversed' : ''}
                style={picture ? { visibility: 'hidden' } : undefined}
                preload="auto"
                onLoadedMetadata={(e) => ready(e.currentTarget)}
                onPlay={() => {
                  confirmStill(undefined)
                  watch(true)
                }}
                onPause={() => watch(false)}
                onSeeking={() => {
                  if (!inFlight.current) markSeek(true)
                }}
                onSeeked={(e) => {
                  if (!inFlight.current) {
                    markSeek(e.currentTarget.seeking)
                    view(e.currentTarget.currentTime)
                  }
                }}
                onEnded={(e) => {
                  view(e.currentTarget.currentTime)
                  stop()
                }}
              />
              {picture && sample ? (
                <img
                  key={sample.time}
                  className="fc-still"
                  src={picture}
                  alt=""
                  onLoad={() => confirmStill(sample.time)}
                />
              ) : (
                file && !busy && <AndroidPicture video={video} />
              )}
              {analysis && draw && !seeking && aligned && sample && (
                <Tracking
                  frame={{
                    width: analysis.width,
                    height: analysis.height,
                    reading: sample.reading,
                    guidance: sample.guidance,
                    form: sample.guidance.form,
                  }}
                />
              )}
              {!!duration && !analysis && !busy && (
                <PracticePicker
                  video={video}
                  mark={target && !playing && Math.abs(target.time - time) < 0.08 ? target : undefined}
                  onPick={(point) => {
                    const el = video.current
                    if (!el || el.seeking) return
                    stop()
                    const t = el.currentTime
                    if (t < start || t >= end) {
                      message('請先移到選段內，再點自己的胸口。')
                      return
                    }
                    message('')
                    view(t)
                    setTarget({ ...point, time: t })
                  }}
                />
              )}
            </div>
            {paired && guide && (
              <div className="fc-guide">
                {guide.inside ? (
                  <Illustration
                    stroke={stroke}
                    forehandStance={forehandStance}
                    hand={hand}
                    stage={demonstrationPose(guide)}
                  />
                ) : (
                  <span>等待揮拍片段</span>
                )}
                <small>示意 · {guide.inside ? guide.phase : '未同步'}</small>
              </div>
            )}
            {(!file || !duration) && (
              <div className="fc-empty">
                <Film />
                <h2>看看每一拍，哪裡能再調整</h2>
                <p>
                  {stance && isDink(stroke) ? fullSetup : formSetup}
                  <br />
                  先在身前停一秒，再慢慢揮拍和回位。
                </p>
                <button className="btn primary big" onClick={selectFile}>
                  <Upload />
                  {file ? '重新選片' : '選擇練習影片'}
                </button>
              </div>
            )}
            {busy && <span className="lc-loading">正在比對 {Math.floor(progress * 100)}%</span>}
          </div>
          {!!duration && (
            <div className="fc-time">
              <div>
                <button aria-label={playing ? '暫停影片' : '播放影片'} disabled={busy} onClick={() => play()}>
                  {playing ? <Pause /> : <Play />}
                </button>
                <span>
                  {stamp(time)} / {stamp(duration)}
                </span>
                <select
                  aria-label="影片速度"
                  disabled={busy}
                  value={speed}
                  onChange={(e) => {
                    pace(+e.target.value)
                    if (video.current) video.current.playbackRate = +e.target.value
                  }}
                >
                  {[0.25, 0.5, 1].map((n) => (
                    <option value={n} key={n}>
                      {n}×
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="range"
                aria-label="影片時間"
                aria-valuetext={stamp(time)}
                disabled={busy}
                value={time}
                min={0}
                max={duration}
                step="any"
                onChange={(e) => seek(+e.target.value)}
              />
              {guide && (
                <div className="fc-guide-bar">
                  <button
                    className="link"
                    aria-label="並排看示範"
                    aria-pressed={paired}
                    onClick={() => {
                      pair(!paired)
                      if (!paired && !guide.inside) seek(guide.turn)
                    }}
                  >
                    <Columns2 />
                    {paired ? '收起示範' : '並排看示範'}
                  </button>
                  {paired ? (
                    <button className="link" onClick={() => play(guide.report)}>
                      慢放第 {guide.number} 拍
                    </button>
                  ) : (
                    <small>依拉拍、送拍同步</small>
                  )}
                </div>
              )}
              {guide && paired && (
                <>
                  <div className="fc-phases">
                    {(['拉拍起點', '轉折', '送拍結束'] as const).map((label, i) => (
                      <button
                        key={label}
                        className="btn"
                        aria-pressed={i === guide.activeStep}
                        onClick={() => seek([guide.report.start, guide.turn, guide.report.at][i])}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <small className="fc-explain">
                    右圖按兩段時間示意。轉折取自手腕軌跡，無法判斷觸球時刻。
                  </small>
                </>
              )}
              {!analysis && (
                <div className="practice-choice">
                  {target ? (
                    <>
                      <button className="link" disabled={busy} onClick={() => seek(target.time)}>
                        查看選人位置 {stamp(target.time)}
                      </button>
                      <button className="link" disabled={busy} onClick={() => setTarget(undefined)}>
                        取消選人
                      </button>
                    </>
                  ) : (
                    <small>單人自動比對。多人同框時，點畫面中自己的胸口。</small>
                  )}
                </div>
              )}
              {!analysis && (
                <div className="fc-cuts">
                  <button className="btn" disabled={busy} onClick={() => changeBounds('start')}>
                    設為開始
                  </button>
                  <button className="btn" disabled={busy} onClick={() => changeBounds('end')}>
                    設為結束
                  </button>
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() => {
                      seek(0)
                      setTarget(undefined)
                      endPicked.current = false
                      trim({ start: 0, end: Math.min(duration, clipLimit) })
                    }}
                  >
                    重設
                  </button>
                </div>
              )}
            </div>
          )}
          {paired && stanceChoice}
        </div>
        <div
          className="lc-setup"
          onFocusCapture={(event) => {
            if (!analysis) return
            const focus = event.target
            // Native Tab scrolling doesn't account for the pinned player.
            // WebKit may not perform its own scroll until after the first frame.
            function revealField() {
              const player = panel.current
              if (
                !player ||
                document.activeElement !== focus ||
                !focus.matches(':focus-visible') ||
                getComputedStyle(player).position !== 'sticky'
              )
                return
              const box = player.getBoundingClientRect()
              const field = focus.getBoundingClientRect()
              if (field.left < box.right && field.right > box.left && field.top < box.bottom + 8)
                window.scrollBy(0, field.top - box.bottom - 12)
            }
            requestAnimationFrame(() => requestAnimationFrame(revealField))
          }}
        >
          {analysis ? (
            <>
              <FormStatsPanel data={analysis.stats} done />
              <div className="fc-visibility">
                <small>
                  {stamp(start)} – {stamp(end)} · 可追蹤 {analysis.visible} / {analysis.frames.length} 格
                </small>
                {analysis.note && <p>{analysis.note}</p>}
              </div>
              <button
                className="btn"
                onClick={() => {
                  stop()
                  show(undefined)
                  message('')
                  window.scrollTo(0, 0)
                }}
              >
                調整球種或選段
              </button>
              <FormBook
                comparison={comparison}
                onCompare={onCompare}
                blocked={blocked}
                at={sample?.time}
                stats={analysis.stats}
                stroke={stroke}
                hand={hand}
                plan={plan}
                onTime={seek}
                onTurn={(time) => {
                  seek(time)
                  overlay(true)
                  const el = video.current
                  const rect = el?.getBoundingClientRect()
                  if (el && rect && (rect.top < 0 || rect.bottom > window.innerHeight))
                    el.scrollIntoView({ block: 'center' })
                }}
                play={play}
              />
            </>
          ) : (
            <>
              <div className="lc-choices">
                <label>
                  練習球種
                  <select
                    aria-label="練習球種"
                    value={stroke}
                    disabled={busy}
                    onChange={(e) => choose(e.target.value as FormStroke)}
                  >
                    {strokes.map((s) => (
                      <option key={s} value={s}>
                        {formNames[s]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  持拍手
                  <select
                    aria-label="持拍手"
                    value={hand}
                    disabled={busy}
                    onChange={(e) => hold(e.target.value === 'left' ? 'left' : 'right')}
                  >
                    <option value="right">右手</option>
                    <option value="left">左手</option>
                  </select>
                </label>
              </div>
              <small>請選擇影片中的球種和持拍手，系統不會自動辨識。</small>
              {stanceChoice}
              {isDink(stroke) && <StanceChoice value={stance} onChange={setStance} disabled={busy} />}
              <div>
                <label className="fc-flip">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={flipped}
                    onChange={(e) => {
                      flip(e.target.checked)
                      setTarget((p) => p && { ...p, x: 1 - p.x })
                    }}
                  />
                  還原自拍鏡像
                </label>
                <small>面對鏡頭時，右手應在畫面左邊，左手應在右邊。若相反，請勾選。</small>
              </div>
              <div className="fc-window">
                <strong>{duration ? stamp(start) + ' – ' + stamp(end) : '選一段完整的練習'}</strong>
                <p>一次比對 1 至 {clipLimit} 秒。拖曳影片時間，設定開始和結束。超長時會自動調整另一端。</p>
              </div>
              {busy ? (
                <>
                  <progress aria-label="比對進度" max={1} value={progress} />
                  <button className="btn" onClick={() => cancel('已取消比對，可調整選段後再試。')}>
                    <Square />
                    取消比對
                  </button>
                </>
              ) : (
                <button className="btn primary big" disabled={!allowed} onClick={analyze}>
                  <ScanLine />
                  開始影片比對
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <FormCriteria stroke={stroke} />
      <div className="lc-bottom">
        <span>
          <LockKeyhole size={16} />
          在本機分析，不上傳影片、不開相機
        </span>
        <span>影片播放時靜音，可點提示聽語音。選一拍和另一段影片對照，離開動作練習時即清除。</span>
      </div>
    </section>
  )
}
