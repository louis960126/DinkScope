import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  Upload,
  ChevronLeft,
  Play,
  Pause,
  Save,
  ScanLine,
  Undo2,
  StepBack,
  StepForward,
  Film,
  PanelsTopLeft,
  ChevronRight,
} from 'lucide-react'
import { Export, Modal, type Actions } from './ui'
import { groupForMovie } from './sequence'
import { saveMatch, now, uid, timeLabel, storageError, loadDraft, storeDraft, discardDraft } from './data'
import { canContinue, type MatchDraft, type MatchCheckpoint } from './matchDraft'
import { fromKitchen } from './matchCourt'
import { ChangedView, type CourtSection } from './matchViews'
import { cornerLabels, courtTransform, croppedCourt, type Point, type Corners } from './court'
import { AndroidPicture } from './AndroidPicture'
import { attachMedia } from './media'
import type { BallEvent } from './matchTypes'
import type { MatchRecord, MatchIndex } from './matchArchive'
import { runMatch, type MatchResult, type MatchProgress, type MatchOptions } from './matchRun'
import { ids, code, closest, nameFor, reportText, revise, swapPartners } from './matchReview'
import { analyzeMatch } from './matchSkill'
import { MatchPause } from './matchPause'
import { CoachReview } from './CoachExchange'
import type { Review } from './coach'
import { Pitch, Overlay } from './MatchView'
import { MatchReplay } from './MatchReplay'
import { useBallHint } from './BallHint'
import { useMatchStill } from './MatchStill'
import { Summary, Ledger } from './MatchSummary'
import { MatchReel } from './MatchReel'
import { MatchBoard } from './MatchBoard'
import { runServeScan } from './serveScan'
import type { ServeGuide } from './serveGuide'
import { ServePanel } from './ServePanel'
import './match.css'

const names = { auto: '自動判斷', singles: '單打', doubles: '雙打' }
const empty: Point[] = []
type Props = { actions: Actions; initial?: MatchRecord; dirty: (b: boolean) => void }
export function MatchLab({ actions, initial, dirty }: Props) {
  const { notify, data, refresh } = actions
  const [file, setFile] = useState<File>(),
    [source, setSource] = useState('')
  const [record, setRecord] = useState(initial),
    [prev, setPrev] = useState<MatchResult>()
  const [message, setMessage] = useState(''),
    [loading, setLoading] = useState(false),
    [saving, setSaving] = useState(false)
  const [meta, setMeta] = useState<{ width: number; height: number; duration: number }>()
  const [time, setTime] = useState(initial?.result.start ?? 0),
    [playing, setPlaying] = useState(false),
    [rate, setRate] = useState(1)
  const [start, setStart] = useState('0'),
    [end, setEnd] = useState(''),
    [speed, setSpeed] = useState(true)
  const [format, setFormat] = useState<MatchOptions['format']>('auto')
  const [solo, setSolo] = useState(false)
  const [useAudio, setUseAudio] = useState(true)
  const [followZoom, setFollowZoom] = useState(true)
  const [sections, setSections] = useState<CourtSection[]>([])
  const [paused, setPaused] = useState(false)
  const [scanning, setScanning] = useState(false)
  const gate = useRef(new MatchPause())
  const [draft, setDraft] = useState<MatchDraft>()
  const [removing, setRemoving] = useState(false)
  const capture = useRef<(() => MatchCheckpoint | undefined) | undefined>(undefined)
  const activeDraft = useRef<string | undefined>(undefined)
  const pausing = useRef(false)
  const owned = !draft || draft.id === activeDraft.current
  const canResume = draft && canContinue(draft, data.player.id, source, meta)
  useEffect(() => {
    let mounted = true
    if (!initial)
      loadDraft(data.player.id)
        .then((d) => {
          if (mounted) setDraft(d)
        })
        .catch(() => {
          if (mounted) setMessage('無法讀取上次的續算進度。')
        })
    return () => {
      mounted = false
    }
  }, [data.player.id, initial])
  const [progress, setProgress] = useState<MatchProgress>()
  const [cropped, setCropped] = useState(false)
  const [manual, setManual] = useState(false),
    [marked, setMarked] = useState<Point[]>([])
  const manualCorners = useMemo(
    () => (cropped ? fromKitchen(marked) : courtTransform(marked) ? (marked as Corners) : undefined),
    [marked, cropped],
  )
  const [selected, choose] = useState(1),
    [flags, setFlags] = useState([true, true, true, true, true])
  const [replay, setReplay] = useState(false)
  const [muted, setMuted] = useState(true)
  const [adjust, setAdjust] = useState<'bounce' | 'hit'>(),
    [confirm, setConfirm] = useState<'remove' | 'swap'>()
  const [unsaved, setUnsaved] = useState(false)
  const input = useRef<HTMLInputElement>(null),
    video = useRef<HTMLVideoElement>(null),
    stage = useRef<HTMLDivElement>(null)
  const abort = useRef<AbortController | null>(null),
    tick = useRef(0),
    alive = useRef(true)
  const result = record?.result,
    idx = record?.index
  const scanOnly = !!result?.mode.startsWith('發球掃描')
  const hintActive = !!(file && meta && !progress && !loading && (result?.format ?? format) === 'singles')
  const pausedFrame = useMatchStill(video, meta && !playing && !progress && !loading ? file : undefined, time)
  const hint = useBallHint(
    video,
    file,
    time,
    playing,
    hintActive,
    flags[1],
    pausedFrame.still,
    result?.points,
  )
  const report = useMemo(() => result && analyzeMatch(result), [result])
  const body = useMemo(
    () => (idx && result && report ? reportText(idx, result, report) : undefined),
    [idx, result, report],
  )
  const first = result?.start ?? 0,
    last = result?.end ?? meta?.duration ?? 0
  const focused = result && closest(result.events, time, 0.072)
  const speedCount = useMemo(() => result?.speeds.filter((s) => s.kmh).length ?? 0, [result])
  const medianSpeed = useMemo(() => {
    const v = result?.speeds.flatMap((s) => (s.kmh ? [s.kmh] : [])).sort((a, b) => a - b) ?? []
    return v.length ? ((v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2).toFixed(1) : '—'
  }, [result])
  const jump = useCallback(
    (t: number) => {
      const v = video.current
      const next = Math.min(last, Math.max(first, t))
      if (v && v.readyState) {
        v.pause()
        v.currentTime = next
      }
      setTime(next)
      setAdjust(undefined)
    },
    [first, last],
  )
  const seek = useCallback(
    (t: number) => {
      jump(t)
      if (
        stage.current &&
        (stage.current.getBoundingClientRect().top < 0 ||
          stage.current.getBoundingClientRect().bottom > window.innerHeight)
      )
        stage.current.scrollIntoView({ block: 'start' })
    },
    [jump],
  )
  const switchReplay = useCallback((open: boolean) => {
    video.current?.pause()
    setAdjust(undefined)
    setReplay(open)
    setMuted(true)
    requestAnimationFrame(() => {
      const panel = stage.current
      if (!panel) return
      panel.querySelector<HTMLButtonElement>(open ? '.rp-back' : '.rp-open')?.focus({ preventScroll: true })
      if (open) window.scrollTo(0, 0)
      else panel.scrollIntoView({ block: 'start' })
    })
  }, [])
  useEffect(() => {
    if (!replay) return
    const close = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !document.querySelector('dialog[open]')) switchReplay(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [replay, switchReplay])
  const revision = useRef(0)
  const markDirty = useCallback(() => {
    revision.current++
    dirty(true)
    setUnsaved(true)
  }, [dirty])
  const rename = useCallback(
    (label: string) => {
      markDirty()
      setRecord(
        (r) =>
          r && {
            ...r,
            index: { ...r.index, labels: r.index.labels.map((v, i) => (i + 1 === selected ? label : v)) },
          },
      )
    },
    [selected, markDirty],
  )
  useEffect(() => {
    alive.current = true
    const hide = () => {
      if (document.hidden && abort.current) {
        gate.current.pause()
        setPaused(true)
      }
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      alive.current = false
      abort.current?.abort()
      cancelAnimationFrame(tick.current)
    }
  }, [])
  useEffect(() => {
    const v = video.current
    if (!file || !v) return
    return attachMedia(v, file, (msg) => {
      setMessage(msg)
      setLoading(false)
      setFile(undefined)
    })
  }, [file])
  useEffect(() => {
    if (!playing || !video.current) return
    const v = video.current
    let lastUpdate = 0
    const watch = (now: number) => {
      if (v.paused) return
      if (v.currentTime >= last) {
        jump(last)
        return
      }
      if (now - lastUpdate > 32) {
        lastUpdate = now
        setTime(v.currentTime)
      }
      tick.current = requestAnimationFrame(watch)
    }
    tick.current = requestAnimationFrame(watch)
    return () => cancelAnimationFrame(tick.current)
  }, [playing, jump, last])
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f || progress || loading) return
    if (!f.size || (!f.type.startsWith('video/') && !/\.(mp4|mov|m4v|webm)$/i.test(f.name))) {
      setMessage('請選擇可播放的影片。')
      return
    }
    setLoading(true)
    setMessage('')
    const id = await groupForMovie(f, 'match')
    if (!alive.current) return
    if (idx && id !== idx.source) {
      setMessage('這支影片和報告的來源不同，請重新選擇當時的原片。')
      setLoading(false)
      return
    }
    setMeta(undefined)
    setFile(f)
    setSections([])
    setSolo(false)
    setSource(id)
    setMarked([])
    setManual(false)
    setCropped(false)
    setPlaying(false)
    setRate(1)
  }
  function ready() {
    const v = video.current!
    const { duration, videoWidth: width, videoHeight: height } = v
    if (
      !Number.isFinite(duration) ||
      duration < 1 ||
      !width ||
      !height ||
      (result &&
        (result.width !== width ||
          result.height !== height ||
          Math.abs(result.sourceDuration - duration) > 0.15))
    ) {
      setMessage('影片尺寸、時長不符或短於 1 秒。請選擇完整原片。')
      setFile(undefined)
      setLoading(false)
      return
    }
    setMeta({ width, height, duration })
    setLoading(false)
    if (!result) {
      setStart('0')
      setEnd(String(Math.floor(Math.min(duration, 5400) * 1000) / 1000))
      setTime(0)
    } else v.currentTime = time
  }
  async function keepProgress() {
    if (pausing.current || !gate.current.paused || !owned || !abort.current) return
    const op = abort.current
    pausing.current = true
    setSaving(true)
    try {
      const scan = capture.current?.()
      if (!scan) return notify('請待追蹤開始後再暫存，接近結尾時請直接完成分析。')
      const d: MatchDraft = { version: 1, id: uid(), player: data.player.id, source, scan, saved: now() }
      await storeDraft(d, activeDraft.current)
      if (!alive.current) return
      setDraft(d)
      activeDraft.current = d.id
      if (abort.current === op && !op.signal.aborted) {
        op.abort('stored')
      } else notify('已保留暫存進度。')
    } catch (e) {
      notify(e instanceof Error && e.message.startsWith('續算') ? e.message : storageError)
    } finally {
      pausing.current = false
      if (alive.current) setSaving(false)
    }
  }
  async function removeProgress() {
    if (!draft || progress || saving) return
    setSaving(true)
    try {
      await discardDraft(data.player.id, draft.id)
      setDraft(undefined)
      setRemoving(false)
      activeDraft.current = undefined
      notify('已清除暫存進度')
    } catch {
      notify(storageError)
    } finally {
      setSaving(false)
    }
  }
  async function run(continued = false, quick = false) {
    const v = video.current
    if (!file || !meta || !v || abort.current || loading) return
    const resume = continued && canResume ? draft?.scan : undefined
    if (continued && !resume) return
    if (!resume && manual && !manualCorners) {
      setMessage('請按照順序標示四個外角，確認包含整座球場。')
      return
    }
    if (!resume && (!start.trim() || !end.trim())) {
      setMessage('請填入起點與終點。')
      return
    }
    activeDraft.current = resume ? draft?.id : undefined
    const op = new AbortController()
    abort.current = op
    dirty(true)
    setScanning(quick)
    setMessage('')
    v.pause()
    setProgress({
      fraction: 0,
      phase: '準備影片',
      time: resume?.time ?? Number(start),
      frames: 0,
      skipped: 0,
    })
    let lock: WakeLockSentinel | undefined
    try {
      try {
        lock = await navigator.wakeLock?.request('screen')
      } catch {
        /* optional */
      }
      op.signal.throwIfAborted()
      const options = resume?.options ?? {
        format,
        speed,
        useAudio,
        followZoom: !manual && followZoom,
        start: Number(start),
        end: Number(end),
        corners: manual ? manualCorners : undefined,
      }
      let guide: ServeGuide | undefined
      let r: MatchResult
      if (quick) {
        const scan = await runServeScan(file, v, options, op.signal, setProgress, gate.current)
        guide = scan.guide
        r = scan.result
      } else
        r = await runMatch(
          file,
          v,
          options,
          op.signal,
          setProgress,
          gate.current,
          resume,
          (fn) => {
            capture.current = fn
          },
          (found) => {
            guide = found
          },
        )
      op.signal.throwIfAborted()
      const index: MatchIndex = {
        id: uid(),
        date: now(),
        player: data.player.id,
        source,
        start: r.start,
        end: r.end,
        format: r.format,
        edits: 0,
        ...(guide ? { guide } : {}),
        labels: ['', '', '', ''],
        name:
          file.name
            .replace(/\.[^.]+$/, '')
            .trim()
            .slice(0, 80) || '比賽回顧',
      }
      setSolo(false)
      choose(1)
      setRecord({ result: r, index })
      markDirty()
      const t =
        (quick ? guide?.marks[0]?.time : undefined) ??
        r.events.find((e) => e.kind === 'hit')?.time ??
        r.lineups.find((f) => f.players.length)?.time ??
        r.start
      jump(t)
      stage.current?.scrollIntoView({ block: 'start' })
    } catch (e) {
      if (alive.current) {
        dirty(false)
        if (e instanceof ChangedView) setSections(e.sections)
        if (op.signal.aborted && op.signal.reason === 'stored') {
          notify('已儲存進度，可稍後續算。')
          setFile(undefined)
          setMeta(undefined)
          setSource('')
          setManual(false)
          setMarked([])
        } else if (op.signal.aborted) notify('已取消整場分析')
        else
          setMessage(
            e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
              ? e.message
              : '無法完成此影片的分析。請嘗試較短的 H.264 MP4，並保持 App 在前景。',
          )
        jump(Number(start) || 0)
      }
    } finally {
      void lock?.release().catch(() => {})
      abort.current = null
      capture.current = undefined
      gate.current.play()
      if (alive.current) {
        setPaused(false)
        setScanning(false)
        setProgress(undefined)
      }
    }
  }
  async function save() {
    if (!record || saving) return
    if (!record.index.name.trim()) return notify('請為比賽命名。')
    const rev = revision.current
    const copy = { ...record, index: { ...record.index, name: record.index.name.trim() } }
    setSaving(true)
    try {
      await saveMatch(copy, activeDraft.current)
      if (activeDraft.current) {
        activeDraft.current = undefined
        setDraft(undefined)
      }
      if (!alive.current) return
      if (rev !== revision.current) {
        await refresh()
        notify('已儲存上一版，請再次儲存新的修改。')
        return
      }
      setRecord(copy)
      dirty(false)
      setUnsaved(false)
      await refresh()
      notify('已儲存整場分析，原片不另存。')
    } catch (e) {
      notify(e instanceof Error && e.message.startsWith('整場') ? e.message : storageError)
    } finally {
      setSaving(false)
    }
  }
  async function saveReview(review?: Review) {
    if (!record || saving || unsaved) throw Error('請先儲存最新的比賽判讀。')
    const next = { ...record, index: { ...record.index, review } }
    setSaving(true)
    try {
      await saveMatch(next)
      if (!alive.current) return
      setRecord((r) => r && { ...r, index: { ...r.index, review } })
      await refresh()
    } finally {
      setSaving(false)
    }
  }
  function apply(fn: () => MatchResult, undo = false) {
    if (!record || saving) return
    try {
      const result = fn()
      setPrev(undo ? undefined : record.result)
      setRecord({ index: { ...record.index, edits: record.index.edits + (undo ? -1 : 1) }, result })
      markDirty()
      setAdjust(undefined)
      notify(undo ? '已復原上次修訂' : '已更新比賽判讀，請重新儲存。')
    } catch (e) {
      notify(e instanceof Error ? e.message : '無法修正')
    }
  }
  function toggle() {
    const v = video.current
    if (!v || !meta) return
    setAdjust(undefined)
    if (!v.paused) v.pause()
    else {
      if (v.currentTime >= last - 0.01 || v.currentTime < first) v.currentTime = first
      v.playbackRate = rate
      void v.play().catch(() => notify('影片無法播放。'))
    }
  }
  function selectPoint(p: Point) {
    if (adjust && result) {
      const e: BallEvent = {
        ...p,
        time,
        kind: adjust,
        id: adjust === 'hit' ? selected : undefined,
        score: 1,
        manual: true,
      }
      apply(() => revise(result, focused && Math.abs(focused.time - time) < 0.015 ? focused : undefined, e))
    } else if (manual && !result && marked.length < 4) {
      video.current?.pause()
      setMarked([...marked, p])
    }
  }
  const adjustTitle = adjust === 'hit' ? code(selected) + ' 擊球' : '彈跳'
  const rangeOK =
    meta &&
    Number(end) <= meta.duration + 0.001 &&
    Number(start) >= 0 &&
    Number(end) - Number(start) >= 1 &&
    Number(end) - Number(start) <= 5400
  return (
    <div className={'stack mx' + (replay ? ' mx-immersive' : '')}>
      <input
        type="file"
        accept="video/*,.mp4,.mov,.m4v,.webm"
        hidden
        ref={input}
        onChange={pick}
        aria-label={idx ? '重新連結比賽原片' : '選擇比賽影片'}
      />
      <div className="between wrap" hidden={replay}>
        <div className="row">
          <button className="icon" aria-label="返回分析室" onClick={() => actions.go('home')}>
            <ChevronLeft />
          </button>
          <h1>整場比賽分析</h1>
        </div>
        {idx && (
          <div className="row wrap">
            <button className="btn small" onClick={() => actions.match()}>
              分析另一場
            </button>
            <button className="btn primary" disabled={saving || !unsaved} onClick={save}>
              <Save />
              {saving ? '儲存中…' : unsaved ? '儲存整場分析' : '已儲存'}
            </button>
          </div>
        )}
      </div>
      {message && (
        <p className="warn" role="alert">
          {message}
          {file && !progress && !result && /四角|定位|底線/.test(message) && (
            <button
              type="button"
              className="link"
              style={{ minHeight: 48 }}
              onClick={() => {
                const dest = document.getElementById('other-views')
                dest?.focus({ preventScroll: true })
                dest?.scrollIntoView({ block: 'center' })
              }}
            >
              沒有完整場地？查看其他分析方式
            </button>
          )}
        </p>
      )}
      {loading && <p role="status">正在讀取影片…</p>}
      {draft && !result && !progress && (
        <section className="panel stack compact">
          <h3>上次的分析進度</h3>
          <p>
            {names[draft.scan.format]} · 已處理到 {timeLabel(draft.scan.time)} ／{' '}
            {timeLabel(draft.scan.options.end)} · {draft.scan.frames} 格
          </p>
          <small>
            {new Date(draft.saved).toLocaleString('zh-TW')} ·{' '}
            {draft.scan.options.speed ? '原速' : '未確認原速'} ·{' '}
            {draft.scan.options.corners ? '手動定位' : '自動定位'}
          </small>
          {canResume ? (
            <>
              <button className="btn primary" disabled={loading || saving} onClick={() => run(true)}>
                從暫存進度繼續
              </button>
              <small>
                沿用上次的起訖時間、場地與賽制。下方的分析設定只適用於重新開始。儲存完成的報告後會清除此進度。
              </small>
            </>
          ) : (
            <>
              <small>
                {file && meta
                  ? '影片不符，請選擇上次的原片。'
                  : '請重新匯入原片，核對後就能繼續。暫存不含影片，也不會加入備份。'}
              </small>
              {file && meta && (
                <button className="btn" onClick={() => input.current?.click()}>
                  重新選取原片
                </button>
              )}
            </>
          )}
          {removing ? (
            <div className="row wrap">
              <button className="btn danger" disabled={saving} onClick={removeProgress}>
                確認清除進度
              </button>
              <button className="btn" disabled={saving} onClick={() => setRemoving(false)}>
                保留
              </button>
            </div>
          ) : (
            <button className="link" disabled={saving} onClick={() => setRemoving(true)}>
              清除暫存進度
            </button>
          )}
        </section>
      )}
      {!file && !result ? (
        <div className="mx-import panel">
          <div className="stack">
            <small className="eyebrow">
              <ScanLine size={17} /> 單打 / 雙打
            </small>
            <h2>從一場比賽，看懂每個人的打法</h2>
            <p>從底線後方架高橫拍，保留雙方球員與四個外角。側面對打或只拍到一側的影片，建議改看個人動作。</p>
            <button className="btn primary big" disabled={loading} onClick={() => input.current?.click()}>
              <Upload />
              匯入比賽影片
            </button>
            <small>僅選用獲授權的影片，全程在本機處理。建議 H.264 MP4。</small>
          </div>
          <div className="mx-guide stack compact">
            <svg viewBox="0 0 360 193" aria-hidden="true">
              <path d="M110 24H250L332 169H28Z" fill="#18534c" />
              <path d="M91 58H269L291 96H69Z" fill="#26776b" />
              <path
                d="M110 24H250L332 169H28Z M91 58H269 M69 96H291 M180 24V58 M180 96V169"
                fill="none"
                stroke="#b7d7cc"
                strokeWidth="1.7"
              />
              <path d="M65 76H295" stroke="#e1e9e9" strokeWidth="3" />
              <path
                d="M106 124Q147 18 217 43"
                stroke="#ffe46c"
                strokeWidth="2"
                strokeDasharray="6 5"
                fill="none"
              />
              {[
                [106, 124],
                [226, 105],
                [135, 47],
                [217, 43],
              ].map(([x, y], i) => (
                <g key={i} fill={i < 2 ? '#c0f65a' : '#7fcaff'}>
                  <circle cx={x} cy={y} r={i < 2 ? 8 : 6} />
                  <path d={'M' + (x - 11) + ' ' + (y + 13) + 'h22'} stroke="currentColor" opacity=".6" />
                </g>
              ))}
              <circle cx="161" cy="51" r="4" fill="#ffdf61" />
              <g fill="#c0f65a">
                {[
                  [110, 24],
                  [250, 24],
                  [332, 169],
                  [28, 169],
                ].map(([x, y], i) => (
                  <circle key={i} cx={x} cy={y} r="4.5" />
                ))}
              </g>
            </svg>
            <b>底線後方架高，拍到四個外角</b>
            <small>
              固定橫拍，保留原速與完整回合。避免變焦與剪輯，換邊前後建議分開分析。單次可選 1 秒至 90 分鐘。
            </small>
          </div>
        </div>
      ) : null}
      {!file && !result && !!data.matches?.length && (
        <div className="panel stack">
          <h3>最近的比賽</h3>
          {data.matches.slice(0, 3).map((m) => (
            <button className="item match-open" key={m.id} onClick={() => actions.match(m)}>
              <Film />
              <span>
                {m.name}
                <small>
                  {names[m.format]} · {timeLabel(m.end - m.start)}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
      {(file || result) && (
        <div className="mx-grid">
          <div className="stack">
            <section ref={stage} className={'stack compact mx-stage' + (replay ? ' rp-mode' : '')}>
              {!!idx && !replay && (
                <div className="between wrap">
                  <div>
                    <b>
                      {names[idx.format]} · {result!.autoCourt ? '自動' : '手動'}定位
                    </b>
                    <small className="rp-report-time">
                      {timeLabel(first)} – {timeLabel(last)} · {result!.mode}
                    </small>
                  </div>
                  {!scanOnly && (
                    <button className="rp-open" disabled={loading} onClick={() => switchReplay(true)}>
                      <PanelsTopLeft size={18} />
                      多視角回放
                    </button>
                  )}
                </div>
              )}
              {replay && result && (
                <MatchReplay
                  data={result}
                  file={file}
                  time={time}
                  rate={rate}
                  onRate={(n) => {
                    setRate(n)
                    if (video.current) video.current.playbackRate = n
                  }}
                  playing={playing}
                  toggle={toggle}
                  jump={jump}
                  muted={muted}
                  onMute={setMuted}
                  flags={flags}
                  setFlags={setFlags}
                  selected={selected}
                  choose={choose}
                  exit={() => switchReplay(false)}
                  link={() => input.current?.click()}
                />
              )}
              {file && (
                <div
                  className="mx-film"
                  style={{
                    aspectRatio: meta ? meta.width + '/' + meta.height : '16/9',
                    maxWidth: replay && meta ? `min(100%, ${(62 * meta.width) / meta.height}vh)` : undefined,
                  }}
                >
                  <video
                    ref={video}
                    muted={!replay || muted}
                    playsInline
                    preload="auto"
                    onLoadedMetadata={ready}
                    onPlay={() => setPlaying(true)}
                    onPause={() => {
                      setPlaying(false)
                      if (video.current && !progress && meta)
                        setTime(Math.min(last, Math.max(first, video.current.currentTime)))
                    }}
                  />
                  <AndroidPicture video={video} />
                  {pausedFrame.layer}
                  {hint.marker}
                  {meta && (
                    <Overlay
                      data={result}
                      time={time}
                      selected={selected}
                      corners={
                        result?.corners ?? progress?.corners ?? (manual ? (manualCorners ?? marked) : empty)
                      }
                      flags={flags}
                      solo={solo && !adjust}
                      onPlayer={
                        result && !scanOnly && !adjust && !replay
                          ? (id) => {
                              setSolo(!solo || selected !== id)
                              choose(id)
                            }
                          : undefined
                      }
                      annotate={
                        !progress && ((manual && !result && marked.length < 4) || adjust)
                          ? selectPoint
                          : undefined
                      }
                    />
                  )}
                </div>
              )}
              {!replay && !file && result && (
                <>
                  {!scanOnly && (
                    <Pitch data={result} selected={selected} time={time} seek={seek} stable={flags[4]} />
                  )}
                  <button className="btn" disabled={loading} onClick={() => input.current?.click()}>
                    <Film />
                    連結原片回看
                  </button>
                  <small>此報告未保留原片。選取同一支影片即可疊圖播放。</small>
                </>
              )}
              {!replay && !progress && !!(meta || result) && (
                <>
                  <input
                    type="range"
                    aria-label="比賽時間"
                    min={first}
                    max={last}
                    value={time}
                    step="0.001"
                    onChange={(e) => jump(Number(e.target.value))}
                  />
                  <div className="between wrap">
                    <div className="row">
                      <button
                        className="icon"
                        disabled={time <= first}
                        aria-label="退回 1/30 秒"
                        onClick={() => jump(time - 1 / 30)}
                      >
                        <StepBack />
                      </button>
                      {meta && (
                        <button
                          className="icon primary"
                          aria-label={playing ? '暫停比賽' : '播放比賽'}
                          onClick={toggle}
                        >
                          {playing ? <Pause /> : <Play />}
                        </button>
                      )}
                      <button
                        className="icon"
                        disabled={time >= last}
                        aria-label="前進 1/30 秒"
                        onClick={() => jump(time + 1 / 30)}
                      >
                        <StepForward />
                      </button>
                    </div>
                    <small className="mono">
                      {timeLabel(time)} / {timeLabel(last)}
                    </small>
                    {meta && (
                      <select
                        aria-label="比賽播放速度"
                        value={rate}
                        onChange={(e) => {
                          setRate(+e.target.value)
                          video.current!.playbackRate = +e.target.value
                        }}
                      >
                        {[0.25, 0.5, 1, 1.5, 2].map((r) => (
                          <option key={r} value={r}>
                            {r}×
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </>
              )}
              {!replay && hintActive && hint.controls}
              {manual && !idx && !progress && (
                <div className="mx-tip">
                  {marked.length < 4
                    ? '依序點選畫面，下一點為' +
                      (cropped && marked.length > 1
                        ? marked.length === 2
                          ? '近端非截擊區線右端'
                          : '近端非截擊區線左端'
                        : cornerLabels[marked.length])
                    : manualCorners
                      ? '請核對場線是否對齊。'
                      : '角落順序或範圍不正確。'}
                  <div className="row">
                    <button
                      className="link"
                      disabled={!marked.length}
                      onClick={() => setMarked(marked.slice(0, -1))}
                    >
                      退一步
                    </button>
                    <button className="link" onClick={() => setMarked([])}>
                      重選四角
                    </button>
                  </div>
                </div>
              )}
              {!replay && result && file && !scanOnly && (
                <>
                  <div className="wrap mx-toggles">
                    {['場線', '球路', '球員', '球拍', '穩定追蹤'].map((s, i) => (
                      <button
                        key={s}
                        aria-pressed={flags[i]}
                        onClick={() => setFlags(flags.map((v, j) => (j === i ? !v : v)))}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <div className="between wrap mx-focus">
                    <span role="status">
                      {solo ? '已鎖定 ' + nameFor(idx!, selected) : '點球員框，只追蹤這位球員'}
                    </span>
                    <button
                      className="link"
                      aria-pressed={solo}
                      onClick={() => {
                        if (!solo) setFlags(flags.map((v, i) => i === 2 || v))
                        setSolo(!solo)
                      }}
                    >
                      {solo ? '顯示全部球員' : '只看 ' + code(selected)}
                    </button>
                  </div>
                  <small>
                    {result.camera && '場線會隨變焦調整，已停用球速估算。'}
                    {result.audioStatus === 'read'
                      ? '已比對 ' + result.impactCount + ' 個聲音峰值，只有畫面也支持才算擊球。'
                      : result.audioStatus === 'long'
                        ? '本段超過 2 分鐘，只分析影像。'
                        : result.audioStatus === 'unavailable'
                          ? '無法取得對齊的音軌，只分析影像。'
                          : result.audioStatus === 'off'
                            ? '聲音輔助已關閉。'
                            : ''}
                  </small>
                  <small>
                    穩定追蹤可減少球員框晃動。虛線框表示辨識較弱，或由前後畫面估算位置。黃線為球路，彩色小圈為拍面候選。
                  </small>
                  {adjust && (
                    <div className="mx-tip">
                      點選畫面中的球，標記{adjustTitle}。
                      <button className="link" onClick={() => setAdjust(undefined)}>
                        取消
                      </button>
                    </div>
                  )}
                </>
              )}
              {!replay && result && idx && !scanOnly && (
                <details
                  className="mx-edit"
                  onToggle={(e) => {
                    if (!e.currentTarget.open) setAdjust(undefined)
                  }}
                >
                  <summary>修正人員與事件 · {idx.edits} 次</summary>
                  <div className="stack compact">
                    <label>
                      正在核對
                      <select value={selected} onChange={(e) => choose(Number(e.target.value))}>
                        {ids(result.format).map((id) => (
                          <option key={id} value={id}>
                            {nameFor(idx, id)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="row wrap">
                      {result.format === 'doubles' && (
                        <button
                          className="btn small"
                          onClick={() => {
                            jump(time)
                            setConfirm('swap')
                          }}
                        >
                          從此處對調同隊編號
                        </button>
                      )}
                      {prev && (
                        <button className="btn small" onClick={() => apply(() => prev, true)}>
                          <Undo2 />
                          復原上次
                        </button>
                      )}
                    </div>
                    {focused && (
                      <>
                        <small>
                          {timeLabel(focused.time)} ·{' '}
                          {focused.kind === 'hit'
                            ? '擊球 ' + (focused.id ? code(focused.id) : '待確認')
                            : '彈跳'}{' '}
                          · {focused.manual ? '手動' : '自動'}
                        </small>
                        <div className="row wrap">
                          {focused.kind === 'hit' && focused.id !== selected && (
                            <button
                              className="btn small"
                              onClick={() =>
                                apply(() => revise(result, focused, { ...focused, id: selected }))
                              }
                            >
                              改為 {code(selected)} 擊球
                            </button>
                          )}
                          <button
                            className="btn small"
                            onClick={() => {
                              jump(focused.time)
                              setConfirm('remove')
                            }}
                          >
                            移除此事件
                          </button>
                        </div>
                      </>
                    )}
                    {meta && (
                      <div className="row wrap">
                        <button
                          className="btn small"
                          onClick={() => {
                            jump(time)
                            setAdjust('hit')
                          }}
                        >
                          標記 {code(selected)} 擊球
                        </button>
                        <button
                          className="btn small"
                          onClick={() => {
                            jump(time)
                            setAdjust('bounce')
                          }}
                        >
                          標記彈跳
                        </button>
                      </div>
                    )}
                    <small>
                      手動標記會替換同一格的事件。估級仍需連續球路及可核對的球員位置，最後一次修訂可復原。
                    </small>
                  </div>
                </details>
              )}
            </section>
            {result && idx && report && (
              <>
                {!scanOnly && (
                  <div className="panel stack">
                    <h2>比賽摘要</h2>
                    {result.retimed && <p className="warn">未確認原速，這段影片不估級或換算公里時速。</p>}
                    {!!result.resumedAt?.length && (
                      <div className="stack compact">
                        <small>球路在續算處分段，請檢查銜接前後的球員與擊球。</small>
                        <div className="row wrap">
                          {result.resumedAt.map((t) => (
                            <button key={t} className="btn small" onClick={() => seek(t)}>
                              續算點 {timeLabel(t)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {result.corners && croppedCourt(result.corners) && (
                      <p className="warn">
                        近端底線在畫面外，場地由非截擊區線推算。場外有漏測風險，已停用公里時速。
                      </p>
                    )}
                    <p>{report.summary}</p>
                    <small>
                      有 {speedCount} 段可推算平均球速。估級區間供訓練參考，請核對追蹤編號與代表畫面。
                    </small>
                    <div className="mx-stats">
                      {[
                        [result.points.length, '球路取樣'],
                        [medianSpeed, '段速中位數 km/h'],
                        [result.skipped, '略過畫格'],
                      ].map(([n, s]) => (
                        <div key={s}>
                          <b>{n}</b>
                          <small>{s}</small>
                        </div>
                      ))}
                    </div>
                    {report.warnings.map((w, i) => (
                      <small key={i}>{w}</small>
                    ))}
                    {file && (
                      <Pitch data={result} selected={selected} time={time} seek={seek} stable={flags[4]} />
                    )}
                  </div>
                )}
                {!scanOnly && (
                  <Ledger
                    data={result}
                    idx={idx}
                    report={report}
                    seek={seek}
                    notify={notify}
                    dismiss={
                      saving
                        ? undefined
                        : (t) =>
                            apply(() => ({
                              ...result,
                              suppressedHits: [...(result.suppressedHits ?? []), t].sort((a, b) => a - b),
                            }))
                    }
                  />
                )}
                {idx.guide && (
                  <ServePanel
                    key={idx.id}
                    guide={idx.guide}
                    quick={scanOnly}
                    linked={!!file && !!meta && !loading}
                    hasSettings={!!idx.scoreboard}
                    time={time}
                    start={first}
                    end={last}
                    seek={seek}
                    locked={!!idx.scoreboard?.rallies.length}
                    update={(guide) => {
                      markDirty()
                      setRecord((r) => r && { ...r, index: { ...r.index, guide } })
                    }}
                    useBoard={(scoreboard) => {
                      markDirty()
                      setRecord((r) =>
                        r && !r.index.scoreboard?.rallies.length
                          ? { ...r, index: { ...r.index, scoreboard } }
                          : r,
                      )
                      requestAnimationFrame(() => {
                        const board =
                          stage.current?.parentElement?.querySelector<HTMLDetailsElement>('.mx-board')
                        if (board) {
                          board.open = true
                          board.scrollIntoView({ block: 'start' })
                        }
                      })
                    }}
                  />
                )}
                <MatchBoard
                  data={result}
                  report={report}
                  reviewStage={stage}
                  reviewSeek={(t) => {
                    seek(t)
                    if (file && meta) void video.current?.play().catch(() => notify('請按播放比賽回看。'))
                  }}
                  time={time}
                  seek={seek}
                  value={idx.scoreboard}
                  onChange={(scoreboard) => {
                    markDirty()
                    setRecord((r) => r && { ...r, index: { ...r.index, scoreboard } })
                  }}
                />
                {meta && file && !scanOnly && (
                  <MatchReel report={report} data={result} video={video} seek={seek} />
                )}
              </>
            )}
          </div>
          {!result ? (
            <section className="panel stack">
              <div className="between wrap">
                <h2>{progress ? '分析中' : '分析設定'}</h2>
                {meta && (
                  <small>
                    {meta.width} × {meta.height}
                  </small>
                )}
              </div>
              <b>{file?.name}</b>
              {progress ? (
                <>
                  <div className="between">
                    <span role="status">{paused ? '已暫停' : progress.phase}</span>
                    <b>{Math.floor(progress.fraction * 100)}%</b>
                  </div>
                  <progress value={progress.fraction} max={1} />
                  <small>
                    {timeLabel(progress.time)} · {progress.frames} 格 · 略過 {progress.skipped} 格{' '}
                    {progress.format && names[progress.format]}
                  </small>
                  <p>
                    {scanning
                      ? '發球掃描只保留本次進度，請保持 App 在前景。'
                      : paused
                        ? '如需關閉 App，請先儲存進度。僅暫停時，進度保留在本次工作中。'
                        : '請保持 App 在前景。運算時間取決於片長與裝置效能。'}
                  </p>
                  {paused &&
                    !scanning &&
                    (owned ? (
                      <>
                        <button
                          className="btn"
                          disabled={saving || progress.frames < 1}
                          onClick={keepProgress}
                        >
                          {saving ? '正在暫存…' : '儲存進度並離開'}
                        </button>
                        <small>
                          追蹤開始後可在裝置上保留一份進度。包含球衣顏色數值和追蹤位置，不含原片。重開時請選同一檔案。
                        </small>
                      </>
                    ) : (
                      <small>另有一份暫存進度。請先完成目前分析或回到整場分析首頁清除舊進度。</small>
                    ))}
                  <button
                    className="btn"
                    disabled={saving}
                    onClick={() => {
                      if (paused) gate.current.play()
                      else gate.current.pause()
                      setPaused(!paused)
                    }}
                  >
                    {paused ? '繼續分析' : '暫停分析'}
                  </button>
                  <button className="btn" disabled={saving} onClick={() => abort.current?.abort()}>
                    取消分析
                  </button>
                </>
              ) : (
                <>
                  <div className="view-route" id="other-views" tabIndex={-1}>
                    <b>只拍到半場或側面？</b>
                    <small>可直接沿用影片與起點，先看最多 8 秒的個人動作。</small>
                    <div>
                      <button
                        disabled={!rangeOK || loading || saving || !file}
                        onClick={() =>
                          file &&
                          actions.study({
                            file,
                            framing: 'pair',
                            stroke: 'footwork',
                            start: Number(start),
                            end: Math.min(Number(end), Number(start) + 8),
                          })
                        }
                      >
                        改用半場雙人
                      </button>
                      <button
                        disabled={!rangeOK || loading || saving || !file}
                        onClick={() =>
                          file &&
                          actions.study({
                            file,
                            framing: 'side',
                            stroke: 'drive',
                            start: Number(start),
                            end: Math.min(Number(end), Number(start) + 8),
                          })
                        }
                      >
                        改用側拍動作
                      </button>
                    </div>
                  </div>
                  <div className="pair">
                    <label>
                      起點（秒）
                      <input
                        type="number"
                        min={0}
                        max={meta?.duration}
                        step=".01"
                        value={start}
                        onChange={(e) => setStart(e.target.value)}
                      />
                      <button className="link" onClick={() => setStart(time.toFixed(3))}>
                        設為目前時間
                      </button>
                    </label>
                    <label>
                      終點（秒）
                      <input
                        type="number"
                        min={0}
                        max={meta?.duration}
                        step=".01"
                        value={end}
                        onChange={(e) => setEnd(e.target.value)}
                      />
                      <button className="link" onClick={() => setEnd(time.toFixed(3))}>
                        設為目前時間
                      </button>
                    </label>
                  </div>
                  {meta && (
                    <small>
                      {rangeOK ? '分析長度 ' + timeLabel(+end - +start) : '選取 1 秒至 90 分鐘的範圍。'}
                      {meta.duration > 5400 ? ' 影片超過 90 分鐘，請分段處理。' : ''}
                    </small>
                  )}
                  {sections.length > 1 && !manual && followZoom && (
                    <div className="stack compact mx-sections">
                      <b>分鏡分析</b>
                      <small>選一段帶入起訖時間，再開始分析。不同鏡位會分開保存。</small>
                      {sections.map((section, i) => (
                        <button
                          className="btn small"
                          key={i}
                          aria-pressed={+start === section.start && +end === section.end}
                          onClick={() => {
                            setStart(String(section.start))
                            setEnd(String(section.end))
                            setMessage('')
                            jump(section.start)
                          }}
                        >
                          鏡位 {i + 1}　{section.start.toFixed(2)} – {section.end.toFixed(2)} 秒
                        </button>
                      ))}
                    </div>
                  )}
                  <label>
                    賽制
                    <select
                      value={format}
                      onChange={(e) => setFormat(e.target.value as MatchOptions['format'])}
                    >
                      {Object.entries(names).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                    {format === 'auto' && <small>選「單打」可在暫停時試用 AI 找球。</small>}
                  </label>
                  <label className="row">
                    <input type="checkbox" checked={useAudio} onChange={() => setUseAudio(!useAudio)} />
                    用原片的擊球聲輔助判斷
                  </label>
                  {!manual && (
                    <label className="row">
                      <input
                        type="checkbox"
                        checked={followZoom}
                        onChange={() => setFollowZoom(!followZoom)}
                      />
                      跟隨變焦，遇到切鏡分段分析
                    </label>
                  )}
                  <small>
                    {+end - +start > 120
                      ? '選取 2 分鐘以內的片段，可使用聲音輔助與變焦追蹤。較長片段以固定鏡位和影像分析。'
                      : '音訊只在裝置上處理，無法解碼時自動改用影像。變焦追蹤適用 4 秒至 2 分鐘的片段。'}
                  </small>
                  <label className="row">
                    <input type="checkbox" checked={speed} onChange={() => setSpeed(!speed)} />
                    原速影片，可估算球速（km/h）
                  </label>
                  <small>
                    若含慢動作、加速或重播，請取消勾選，停用估級和公里時速。未通過飛行檢查的球路只顯示畫面速度。
                  </small>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={manual}
                      onChange={() => {
                        setMarked([])
                        setManual(!manual)
                        setCropped(false)
                        video.current?.pause()
                      }}
                    />
                    手動定位
                  </label>
                  <small>
                    {manual
                      ? '手動定位不會自動排除切鏡。請選取定鏡區間，按照畫面指示依序標記。'
                      : '預設辨識球場四角，略過場線不明的畫面。若找不到球場，可改手動定位。'}
                  </small>
                  {manual && (
                    <label className="row">
                      <input
                        type="checkbox"
                        checked={cropped}
                        onChange={() => {
                          setMarked([])
                          setCropped(!cropped)
                        }}
                      />
                      近端底線在畫面外，改標近端非截擊區線（不估公里時速）
                    </label>
                  )}
                  <button
                    className="btn primary"
                    disabled={!rangeOK || loading || saving || (manual && !manualCorners)}
                    onClick={() => run()}
                  >
                    <ScanLine />
                    開始整場分析
                  </button>
                  <button
                    className="btn"
                    disabled={!rangeOK || loading || saving || (manual && (!manualCorners || cropped))}
                    onClick={() => void run(false, true)}
                  >
                    快速找發球
                  </button>
                  <small>
                    快速模式請先選單打或雙打，兩條底線都要入鏡。只建立可核對的發球清單，不估級或測速。整場分析也會在完整場地上尋找發球，續算時除外。
                  </small>
                  <button className="link" disabled={loading} onClick={() => input.current?.click()}>
                    換一支影片
                  </button>
                </>
              )}
            </section>
          ) : (
            idx &&
            report && (
              <div className="stack">
                {sections.length > 1 && !scanOnly && file && (
                  <button
                    className="btn"
                    disabled={unsaved || saving}
                    onClick={() => {
                      video.current?.pause()
                      setRecord(undefined)
                      setPrev(undefined)
                      setAdjust(undefined)
                      setSolo(false)
                      setMessage('')
                      setConfirm(undefined)
                      setManual(false)
                      setMarked([])
                      activeDraft.current = undefined
                    }}
                  >
                    {unsaved ? '請先儲存，再換鏡位' : '選擇其他鏡位'}
                  </button>
                )}
                {!scanOnly && (
                  <Summary
                    idx={idx}
                    data={result}
                    report={report}
                    selected={selected}
                    choose={choose}
                    actions={actions}
                    seek={seek}
                    rename={rename}
                  />
                )}
                <div className="panel stack">
                  <label>
                    比賽名稱
                    <input
                      maxLength={80}
                      disabled={saving}
                      value={idx.name}
                      onChange={(e) => {
                        markDirty()
                        setRecord({ index: { ...idx, name: e.target.value }, result })
                      }}
                    />
                  </label>
                  <small>
                    {scanOnly
                      ? '快速模式會保留發球時間、場端、換發線索和計分，不含影片或球衣特徵。'
                      : '儲存會保留追蹤與修訂記錄。文字報告含球員暱稱及比賽結果，備份另含追蹤座標，兩者都不含影片。'}
                  </small>
                  <button className="btn primary" onClick={save} disabled={!unsaved || saving}>
                    <Save />
                    {unsaved ? '儲存至紀錄庫' : '已儲存至紀錄庫'}
                  </button>
                  <Export data={data} body={body} notify={notify} />
                  {!unsaved && (
                    <Export
                      data={{ ...data, clips: [], grades: [], practice: [], matches: [idx] }}
                      notify={notify}
                      label="匯出單場備份"
                    />
                  )}
                  <small>
                    單場備份含已儲存的教練問答，可從球員管理還原為獨立球員。檔案未加密，請妥善保管。
                  </small>
                  {!unsaved && !scanOnly && (
                    <CoachReview
                      idx={idx}
                      selected={selected}
                      report={report}
                      actions={actions}
                      save={saveReview}
                      seek={seek}
                    />
                  )}
                  {unsaved && !scanOnly && <small>先儲存整場分析，即可邀請教練回覆。</small>}
                </div>
              </div>
            )
          )}
        </div>
      )}
      {confirm && result && (
        <Modal title={confirm === 'swap' ? '對調隊友編號' : '移除此事件'} close={() => setConfirm(undefined)}>
          <p>
            {confirm === 'swap'
              ? '從 ' +
                timeLabel(time) +
                ' 起，互換 ' +
                code(selected) +
                ' 和同隊球員的追蹤位置及擊球歸屬，直到片尾。'
              : '移除 ' + timeLabel(time) + ' 附近的事件並重算球速與戰術。'}
          </p>
          <button
            className="btn primary"
            onClick={() => {
              if (confirm === 'swap') apply(() => swapPartners(result, selected, time))
              else if (focused) apply(() => revise(result, focused))
              setConfirm(undefined)
            }}
          >
            確認修訂
          </button>
          <button className="btn" onClick={() => setConfirm(undefined)}>
            取消
          </button>
        </Modal>
      )}
    </div>
  )
}
