import { useState, useRef, useEffect, type PointerEvent } from 'react'
import {
  ArrowLeft,
  Scan,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Activity,
  Save,
  Plus,
  Repeat2,
  Crop,
  MapPin,
  ChevronRight,
  Check,
  LoaderCircle,
  X,
  RotateCcw,
  Film,
  UsersRound,
} from 'lucide-react'
import {
  analyzeMotion,
  strokeLabels,
  viewLabels,
  handLabels,
  type PoseFrame,
  type MotionOptions,
} from './motion'
import {
  saveAnalysis,
  storageError,
  now,
  uid,
  timeLabel,
  pct,
  clipText,
  type Pending,
  type Analysis,
  type Area,
  type Clip,
} from './data'
import { Choice, Export, type Actions } from './ui'
import { estimate, observePeople } from './inference'
import { linkPeople } from './people'
import { listTracks, projectPerson, type Scene } from './selection'
import { PeopleReview, SelectionNote } from './PeopleReview'
import { FrameStep } from './FrameStep'
import { Court } from './Court.tsx'
import { Rally } from './Rally.tsx'
import { VoiceNotes } from './VoiceNotes'
import type { VoiceNote } from './voice'
import { Ink } from './Ink.tsx'
import type { InkMark } from './ink.ts'
import { armCoverage } from './tracking'
import { AndroidPicture } from './AndroidPicture'
import { attachMedia } from './media'
import { SequencePanel, type SequenceTask } from './SequencePanel'
import { groupForMovie, inside, takeTitle, type Take } from './sequence'

const bound = (n: number, max = 1) => Math.max(0, Math.min(n, max))
const edges = [
  [11, 12],
  [11, 23],
  [12, 24],
  [23, 24],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
  [27, 31],
  [28, 32],
]
const nodes = [...new Set(edges.flat())]
function Skeleton({ frame, w, h }: { frame?: PoseFrame; w: number; h: number }) {
  const points = frame?.landmarks
  if (!points) return null
  const show = (i: number) => (points[i]?.visibility ?? 0) >= 0.6
  const size = Math.max(w, h) / 200
  return (
    <svg className="skeleton" aria-label="人體姿態" viewBox={'0 0 ' + w + ' ' + h}>
      {edges.map(
        ([a, b]) =>
          show(a) &&
          show(b) && (
            <line
              key={a + '-' + b}
              x1={points[a].x * w}
              y1={points[a].y * h}
              x2={points[b].x * w}
              y2={points[b].y * h}
              stroke={a % 2 ? '#c0f65a' : '#55e6ff'}
              strokeWidth={size * 0.72}
            />
          ),
      )}
      {nodes.map(
        (i) =>
          show(i) && (
            <circle
              key={i}
              cx={points[i].x * w}
              cy={points[i].y * h}
              r={size}
              stroke="#122122"
              strokeWidth={size * 0.3}
              fill="white"
            />
          ),
      )}
    </svg>
  )
}
function CropArea({ onChange }: { onChange: (v: Area) => void }) {
  const [box, setBox] = useState<Area>()
  const from = useRef<number[]>([])
  function point(e: PointerEvent) {
    const r = e.currentTarget.getBoundingClientRect()
    return [bound((e.clientX - r.x) / r.width), bound((e.clientY - r.y) / r.height)]
  }
  function move(e: PointerEvent) {
    if (!from.current.length) return
    const [x, y] = point(e),
      [u, v] = from.current
    const a = { x: Math.min(x, u), y: Math.min(y, v), w: Math.abs(x - u), h: Math.abs(y - v) }
    setBox(a)
    return a
  }
  return (
    <div
      className="crop"
      onPointerDown={(e) => {
        from.current = point(e)
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={move}
      onPointerCancel={() => {
        from.current = []
        setBox(undefined)
      }}
      onPointerUp={(e) => {
        const a = move(e)
        from.current = []
        if (a && a.w > 0.08 && a.h > 0.1) onChange(a)
        else setBox(undefined)
      }}
    >
      {box && <Box area={box} />}
    </div>
  )
}
function Box({ area: a }: { area: Area }) {
  return (
    <div
      className="box"
      style={{ left: a.x * 100 + '%', top: a.y * 100 + '%', width: a.w * 100 + '%', height: a.h * 100 + '%' }}
    />
  )
}

type Input = Pending | Analysis
export function Studio({
  input,
  actions,
  dirty,
}: {
  input: Input
  actions: Actions
  dirty: (v: boolean) => void
}) {
  const { data, notify, refresh, go, evaluate, add } = actions
  const { file } = input
  const source = 'clip' in input ? input.clip : undefined
  const pending = 'stroke' in input ? input : undefined
  const pair = pending?.framing === 'pair'
  const partner = !!pending?.partner
  const movieId = useRef<Promise<string> | undefined>(undefined)
  function identity() {
    if (!movieId.current)
      movieId.current = source?.sourceId
        ? Promise.resolve(source.sourceId)
        : groupForMovie(file!, data.player.id)
    return movieId.current
  }
  const [multiple, setMultiple] = useState(false)
  const [job, setJob] = useState('')
  const seqArea = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const [voices, setVoices] = useState<VoiceNote[]>(source?.voices ?? [])
  const [ink, setInk] = useState<InkMark[]>(source?.ink ?? [])
  const controller = useRef<AbortController | null>(null)
  const sharing = useRef(false)
  const [duration, setDuration] = useState(source?.duration ?? 0)
  const [opts, setOpts] = useState<MotionOptions>(
    source?.options ?? {
      stroke: 'stroke' in input ? input.stroke : 'drive',
      hand: data.player.hand,
      view: pending?.view ?? (pair ? 'back' : 'side'),
      width: 0,
      height: 0,
    },
  )
  const [start, setStart] = useState(source?.start ?? pending?.start ?? 0),
    [end, setEnd] = useState(source?.end ?? pending?.end ?? 0)
  const [area, setArea] = useState(source?.area),
    [crop, setCrop] = useState(partner)
  const [hz, setHz] = useState(source?.rate ?? 12)
  const [time, setTime] = useState(start),
    [speed, setSpeed] = useState(1),
    [playing, setPlaying] = useState(false)
  const [bones, setBones] = useState(true),
    [loop, setLoop] = useState(false)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState<number | null>(null)
  const [result, setResult] = useState<Analysis | undefined>('clip' in input ? input : undefined)
  const [saved, setSaved] = useState(!!source),
    [saving, setSaving] = useState(false)
  const [name, setName] = useState(
    source?.name ??
      (pair
        ? partner
          ? '半場練習 · 搭檔 2'
          : '半場練習 · 搭檔 1'
        : (pending?.file.name.replace(/\.[^.]+$/, '').slice(0, 60) ?? '')),
  )
  const [keep, setKeep] = useState(!!source?.hasVideo)
  const [hits, setHits] = useState(source?.hits ?? []),
    [tags, setTags] = useState(source?.tags ?? []),
    [notes, setNotes] = useState(source?.notes ?? '')
  const [editing, setEditing] = useState(!source)
  const [court, setCourt] = useState(source?.court)
  const [review, setReview] = useState<Scene>()
  const previousReview = useRef<Scene | undefined>(undefined)
  const beforeReview = useRef({ time: 0, loop: false })
  const revision = useRef(0)
  const dirtyForm = useRef(false),
    dirtySequence = useRef(false)
  function sequenceChanged(changed: boolean) {
    dirtySequence.current = changed
    dirty(changed || dirtyForm.current)
  }
  const mark = () => {
    revision.current++
    dirtyForm.current = true
    dirty(true)
    setSaved(false)
  }
  const report = result?.clip.report
  const running = busy !== null
  const interval = end - start
  const stepLabel = '每步約 ' + Math.round(1000 / hz) + ' 毫秒'
  const valid = interval >= 1 && interval <= 30.001 && end <= duration + 0.001 && start >= 0 && !!opts.width
  const aspect = opts.width / opts.height || 16 / 9
  const frame = result?.frames[Math.round((time - (result?.clip.start ?? 0)) * (result?.clip.rate ?? hz))]
  const current = frame && Math.abs(time - frame.time) < 0.1 ? frame : undefined
  useEffect(() => {
    if (running) screen.current?.scrollIntoView({ block: 'start' })
  }, [running])

  useEffect(() => {
    const el = video.current
    if (!file || !el) return
    const release = attachMedia(el, file, setError)
    return () => {
      controller.current?.abort()
      release()
    }
  }, [file])
  useEffect(() => {
    function hidden() {
      if (!document.hidden) return
      pause()
      if (controller.current && !sharing.current) {
        controller.current.abort()
        setError('已停止背景作業，片段設定仍在。回到前景後可繼續操作。')
      }
    }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [])
  function pause() {
    video.current?.pause()
    setPlaying(false)
  }
  function jump(n: number, stop = true) {
    if (stop) pause()
    const t = review ? Math.max(start, Math.min(n, review.rows.at(-1)!.time)) : bound(n, duration)
    if (video.current) video.current.currentTime = t
    setTime(t)
  }
  function play() {
    if (playing) {
      pause()
      return
    }
    if ((loop || !file || review) && (time < start || time >= end - 0.01)) jump(start)
    else if (time >= duration - 0.02) jump(0)
    if (video.current) {
      video.current.playbackRate = speed
      video.current.play().catch(() => setError('無法播放，請確認影片格式。'))
    } else setPlaying(true)
  }
  useEffect(() => {
    if (!playing) return
    let raf = 0,
      t0 = performance.now(),
      prev = time
    const tick = (n: number) => {
      const next = video.current?.currentTime ?? prev + ((n - t0) * speed) / 1000
      t0 = n
      prev = next
      if ((loop || !file || review) && next >= end) {
        if (loop) {
          jump(start, false)
          prev = start
        } else {
          if (review) jump(review.rows.at(-1)!.time)
          else {
            setTime(end)
            pause()
          }
          return
        }
      } else setTime(next)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, loop, speed, end, start, review])
  function patch(change: Partial<MotionOptions>) {
    setOpts({ ...opts, ...change })
  }
  async function work(label: string, task: SequenceTask) {
    const el = video.current
    if (!el || controller.current || crop) return
    pause()
    setError('')
    setJob(label)
    setBusy(0)
    const previous = time
    const c = new AbortController()
    controller.current = c
    try {
      await task(el, c.signal, (p, title, chooser) => {
        sharing.current = !!chooser
        setBusy(Math.max(0, Math.min(1, p)))
        if (title) setJob(title)
      })
    } catch (e) {
      if (!c.signal.aborted)
        setError(
          e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
            ? e.message
            : '作業未完成，請縮短範圍或更換影片格式。',
        )
      else if (document.visibilityState === 'visible') notify('已取消。已儲存的分析仍在紀錄庫。')
    } finally {
      sharing.current = false
      controller.current = null
      setBusy(null)
      setJob('')
      if (el.isConnected && el.readyState >= 1) jump(previous)
    }
  }
  function preview(t: Take, playNow: boolean) {
    if (running) return
    pause()
    setStart(t.start)
    setEnd(t.end)
    setLoop(playNow)
    jump(playNow ? t.start : (t.peak ?? t.start))
    if (playNow && video.current) {
      video.current.playbackRate = speed
      video.current.play().catch(() => setError('無法預覽，請再按一次播放。'))
      screen.current?.scrollIntoView({ block: 'nearest' })
    }
  }
  async function analyzeTake(
    v: HTMLVideoElement,
    t: Take,
    signal: AbortSignal,
    progress: (p: number) => void,
  ) {
    const options = { ...opts, stroke: t.stroke ?? opts.stroke }
    const sourceId = await identity()
    signal.throwIfAborted()
    const { frames, ambiguous } = await estimate(v, t.start, t.end, hz, area, signal, progress)
    signal.throwIfAborted()
    const report = analyzeMotion(frames, options)
    if (ambiguous)
      report.warnings.unshift(
        '有 ' + ambiguous + ' 個取樣畫面偵測到多人，已略過。可縮小範圍再分析，或使用「多人追蹤」確認人選。',
      )
    const includes = (p: { time: number }) => inside(p.time, t, duration)
    const clip: Clip = {
      sourceId,
      id: uid(),
      player: data.player.id,
      date: now(),
      options,
      duration,
      start: t.start,
      end: t.end,
      area,
      ambiguous,
      rate: hz,
      name: takeTitle(name, t, strokeLabels[options.stroke]),
      notes,
      hits: hits.filter((x) => inside(x, t, duration)),
      tags: tags.filter(includes).map((x) => ({ ...x, id: uid() })),
      ink: ink.filter(includes),
      hasVideo: false,
      report,
    }
    try {
      await saveAnalysis({ clip, frames })
    } catch {
      throw Error(storageError)
    }
    return clip
  }
  function showPeople(scene: Scene) {
    pause()
    const first = listTracks(scene.rows)[0]?.first ?? scene.rows.findIndex((r) => r.people.length)
    if (first < 0) {
      setError('這段沒有辨識到球員。請重新選段，或調整框選範圍。')
      screen.current?.scrollIntoView({ block: 'center' })
      return
    }
    beforeReview.current = { time, loop }
    setLoop(true)
    setReview(scene)
    jump(scene.rows[first].time)
    requestAnimationFrame(() => screen.current?.scrollIntoView({ block: 'start' }))
  }
  async function findPeople() {
    if (!valid || crop || running || saving || !file) return
    if (!editing && previousReview.current) return showPeople(previousReview.current)
    let seen: Scene | undefined
    await work('追蹤同場球員', async (v, signal, progress) => {
      const sourceId = await identity()
      signal.throwIfAborted()
      const scene = await observePeople(v, start, end, hz, area, signal, progress)
      signal.throwIfAborted()
      const rows = linkPeople(scene, opts.width, opts.height)
      seen = { sourceId, rows, choices: rows.map(() => 0) }
    })
    if (seen && screen.current?.isConnected) showPeople(seen)
  }
  function leaveReview() {
    pause()
    setReview(undefined)
    setLoop(beforeReview.current.loop)
    const at = bound(beforeReview.current.time, duration)
    if (video.current) video.current.currentTime = at
    setTime(at)
    dirty(dirtyForm.current || dirtySequence.current)
  }
  function applyPerson(choices: number[]) {
    if (!review) return
    const { frames, track } = projectPerson(review.rows, choices, opts.width, opts.height)
    const report = analyzeMotion(frames, opts)
    const correction = !editing && !!result
    const copied = correction ? tags : tags.map((t) => ({ ...t, id: uid() }))
    const clip: Clip = {
      id: correction ? result.clip.id : uid(),
      sourceId: review.sourceId,
      player: data.player.id,
      date: correction ? result.clip.date : now(),
      options: opts,
      duration,
      start,
      end,
      area,
      rate: hz,
      ambiguous: 0,
      track,
      name,
      notes,
      hits,
      tags: copied,
      ink,
      hasVideo: keep,
      report,
      court,
    }
    setTags(copied)
    previousReview.current = { ...review, choices }
    setResult({ clip, frames, file })
    setReview(undefined)
    setEditing(false)
    setBones(true)
    setLoop(beforeReview.current.loop)
    mark()
    jump(report.markers[0]?.time ?? frames.find((f) => f.landmarks)?.time ?? start)
    requestAnimationFrame(() => screen.current?.scrollIntoView({ block: 'start' }))
  }
  async function run() {
    const v = video.current
    if (!v || !valid || running || controller.current) return
    pause()
    setError('')
    setBusy(0)
    setCrop(false)
    const c = new AbortController()
    controller.current = c
    try {
      const sourceId = await identity()
      c.signal.throwIfAborted()
      const { frames, ambiguous } = await estimate(v, start, end, hz, area, c.signal, setBusy)
      c.signal.throwIfAborted()
      const r = analyzeMotion(frames, opts)
      if (ambiguous)
        r.warnings.unshift(
          '有 ' + ambiguous + ' 個取樣畫面偵測到多人，已略過。可縮小範圍再分析，或使用「多人追蹤」確認人選。',
        )
      // Every inference pass starts a new clip. Never overwrite a prior assessment's evidence.
      const copied = tags.map((t) => ({ ...t, id: uid() }))
      setTags(copied)
      const clip: Clip = {
        sourceId,
        id: uid(),
        player: data.player.id,
        date: now(),
        options: opts,
        duration,
        start,
        end,
        area,
        ambiguous,
        rate: hz,
        name,
        notes,
        hits,
        tags: copied,
        hasVideo: keep,
        report: r,
      }
      previousReview.current = undefined
      setResult({ clip, frames, file })
      setEditing(false)
      setBones(true)
      mark()
      jump(r.markers[0]?.time ?? frames.find((f) => f.landmarks)?.time ?? start)
    } catch (e) {
      if (!c.signal.aborted) {
        console.error(e)
        setError(
          e instanceof Error && e.message.startsWith('影片')
            ? e.message
            : '無法執行姿態分析。請確認裝置支援 WebGL 2，並使用較短的 H.264 MP4 影片。',
        )
      }
      jump(start)
    } finally {
      controller.current = null
      setBusy(null)
    }
  }
  const draft = result && {
    ...result.clip,
    voices,
    court,
    hits,
    tags,
    ink,
    name: name.trim() || strokeLabels[opts.stroke] + '練習',
    notes,
    hasVideo: keep,
  }
  async function save() {
    if (!result || !draft || saving) return
    const snapshot = revision.current
    setSaving(true)
    try {
      await saveAnalysis({ ...result, clip: draft })
      await refresh()
      if (revision.current === snapshot) {
        dirtyForm.current = false
        dirty(dirtySequence.current)
        setSaved(true)
        notify('已儲存至本機紀錄庫')
      } else notify('已儲存前一版，新的變更仍需儲存。')
    } catch (error) {
      notify(error instanceof RangeError && error.message.startsWith('此裝置') ? error.message : storageError)
    } finally {
      setSaving(false)
    }
  }
  function markHit() {
    pause()
    if (hits.some((x) => Math.abs(x - time) < 0.03)) return
    setHits([...hits, time].sort((a, b) => a - b))
    mark()
  }
  function loaded(v: HTMLVideoElement) {
    if (!Number.isFinite(v.duration) || v.duration <= 0 || !v.videoWidth) {
      setError('無法取得片長，請轉為有完整時間資訊的 MP4。')
      return
    }
    setError('')
    setDuration(v.duration)
    setEnd(source?.end ?? Math.min(pending?.end ?? 8, v.duration))
    patch({ width: v.videoWidth, height: v.videoHeight })
    if (source) v.currentTime = source.start
    else if (pending?.start) v.currentTime = pending.start
    if (v.duration < 1) setError('影片過短，請選擇至少 1 秒的影片。')
  }
  return (
    <section className="stack">
      <div className="between wrap">
        <div className="row">
          <button className="icon" aria-label="返回" onClick={() => go(source ? 'history' : 'home')}>
            <ArrowLeft />
          </button>
          <h1>{review ? '多人追蹤' : editing ? '設定分析片段' : '動作分析報告'}</h1>
        </div>
        {editing && !review && file && (
          <button
            className="btn small"
            aria-expanded={multiple}
            aria-controls="sequence-panel"
            disabled={!duration || running || duration < 1 || crop}
            onClick={() => {
              setMultiple(!multiple)
              if (!multiple)
                requestAnimationFrame(() => seqArea.current?.scrollIntoView({ block: 'nearest' }))
            }}
          >
            <Film />
            多段分析
          </button>
        )}
        {draft && !editing && !review && !running && (
          <div className="row">
            <Export data={data} notify={notify} body={clipText(draft, result?.frames)} />
            <button className="btn primary" disabled={saving || saved} onClick={save}>
              {saved ? <Check /> : <Save />}
              {saved ? '已儲存' : '儲存紀錄'}
            </button>
          </div>
        )}
      </div>
      {pending?.framing && !review && editing && (
        <section className="view-route" aria-label="拍攝角度提示">
          <b>{pair ? (partner ? '半場雙人 · 第 2 位' : '半場雙人 · 第 1 位') : '側拍動作 · 選一位球員'}</b>
          <small>
            {pair
              ? '已預選背面步法。請確認方向，框住一位球員的全身與移動範圍。兩人交錯時，改用多人追蹤確認人選。'
              : '選擇分析項目與持拍手。從持拍側看揮拍和屈膝，多人同框時先選人。正側拍不適合估整場球路。'}
          </small>
          {pair && (
            <small>每人一份報告，都存入「{data.player.name}」的紀錄庫。可修改紀錄名稱區分搭檔。</small>
          )}
        </section>
      )}
      {pending && pair && !partner && !editing && !review && !running && result && (
        <section className="view-route">
          <b>接著看另一位搭檔</b>
          <small>
            {saved
              ? '沿用同一段影片與時段，重新框選。筆記、標記和評估結果分開保存。'
              : '先儲存這份報告，就可以沿用同一時段重新框選另一人。'}
          </small>
          <div>
            <button
              disabled={!saved || saving}
              onClick={() => {
                pause()
                const c = result.clip
                actions.study({
                  file: pending.file,
                  framing: 'pair',
                  partner: true,
                  start: c.start,
                  end: c.end,
                  stroke: c.options.stroke,
                  view: c.options.view,
                })
              }}
            >
              分析另一位搭檔
            </button>
          </div>
        </section>
      )}
      <div className={review ? 'split who-active' : 'split'}>
        <div className="stack">
          <section className="player panel">
            <div className="stage">
              <div
                ref={screen}
                className="screen"
                style={{ aspectRatio: aspect, width: 'min(100%, ' + aspect * (review ? 45 : 55) + 'vh)' }}
              >
                {file ? (
                  <video
                    playsInline
                    muted
                    preload="auto"
                    ref={video}
                    onLoadedMetadata={(e) => loaded(e.currentTarget)}
                    onTimeUpdate={(e) => {
                      if (!playing && !running && !e.currentTarget.seeking)
                        setTime(e.currentTarget.currentTime)
                    }}
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onClick={() => {
                      if (!running) play()
                    }}
                  />
                ) : (
                  <div className="ghost">{current?.landmarks ? '' : '此時間沒有姿態資料'}</div>
                )}
                {file && <AndroidPicture video={video} />}
                {bones && !editing && !review && <Skeleton frame={current} w={opts.width} h={opts.height} />}
                {area && editing && !crop && !review && <Box area={area} />}
                {crop && (
                  <CropArea
                    onChange={(a) => {
                      setArea(a)
                      setCrop(false)
                    }}
                  />
                )}
              </div>
              {!file && <small className="badge">骨架回放 · 未保存原片</small>}
            </div>
            <div className="controls stack">
              {running ? (
                <>
                  <div className="between">
                    <span className="row">
                      <LoaderCircle className="spin" />
                      {job ? job + ' ' + pct(busy) : busy === 0 ? '載入本機模型' : '分析動作 ' + pct(busy)}
                    </span>
                    <button
                      className="btn"
                      disabled={sharing.current}
                      onClick={() => controller.current?.abort()}
                    >
                      取消
                    </button>
                  </div>
                  <progress max="1" value={busy} />
                </>
              ) : (
                <>
                  <div className="rail">
                    <div
                      className="selection"
                      style={{
                        left: pct(start / (duration || 1)),
                        width: (Math.max(0, interval) / (duration || 1)) * 100 + '%',
                      }}
                    />
                    {hits.map((t) => (
                      <i key={t} style={{ left: (t / (duration || 1)) * 100 + '%' }} />
                    ))}
                    <input
                      type="range"
                      min="0"
                      max={duration}
                      step=".001"
                      value={time}
                      aria-label="影片時間"
                      onChange={(e) => jump(+e.target.value)}
                    />
                  </div>
                  <div className="between wrap">
                    <div className="row tight">
                      <button
                        className="icon"
                        aria-label="前一取樣"
                        title={'前一取樣，' + stepLabel}
                        onClick={() => jump(time - 1 / hz)}
                      >
                        <SkipBack />
                      </button>
                      <button
                        className="icon primary round"
                        aria-label={playing ? '暫停' : '播放'}
                        onClick={play}
                      >
                        {playing ? <Pause /> : <Play />}
                      </button>
                      <button
                        className="icon"
                        aria-label="後一取樣"
                        title={'後一取樣，' + stepLabel}
                        onClick={() => jump(time + 1 / hz)}
                      >
                        <SkipForward />
                      </button>
                      <span className="mono counter">
                        <span>
                          {timeLabel(time)}
                          {(Math.floor(time * 1000) % 100).toString().padStart(2, '0')}{' '}
                          <small>/ {timeLabel(duration)}</small>
                        </span>
                        <small>{stepLabel}</small>
                      </span>
                    </div>
                    <div className="row tight">
                      <select
                        className="speed"
                        aria-label="播放速度"
                        value={speed}
                        onChange={(e) => {
                          const n = +e.target.value
                          setSpeed(n)
                          if (video.current) video.current.playbackRate = n
                        }}
                      >
                        {[0.25, 0.5, 0.75, 1, 1.5, 2].map((n) => (
                          <option key={n} value={n}>
                            {n}×
                          </option>
                        ))}
                      </select>
                      <button
                        className="icon"
                        title="循環所選片段"
                        aria-label="循環所選片段"
                        aria-pressed={loop}
                        onClick={() => setLoop(!loop)}
                      >
                        <Repeat2 />
                      </button>
                      {!editing && !review && file && (
                        <button className="btn small" aria-pressed={bones} onClick={() => setBones(!bones)}>
                          <Activity />
                          骨架
                        </button>
                      )}
                    </div>
                  </div>
                  {review ? (
                    <small>點選畫面中的編號。若框線重疊，可用下方「人選」按鈕。</small>
                  ) : editing ? (
                    <div className="row wrap">
                      <button
                        className="btn small"
                        disabled={!duration}
                        onClick={() => setStart(+time.toFixed(3))}
                      >
                        設為起點
                      </button>
                      <button className="btn small" disabled={!duration} onClick={() => setEnd(time)}>
                        設為終點
                      </button>
                      <button
                        className="btn small"
                        aria-pressed={crop}
                        onClick={() => {
                          pause()
                          setCrop(!crop)
                        }}
                      >
                        <Crop />
                        {crop ? '取消框選' : '框選球員'}
                      </button>
                      {area && (
                        <button className="link" onClick={() => setArea(undefined)}>
                          全畫面
                        </button>
                      )}
                      <button className="btn small" disabled={!valid || crop || running} onClick={findPeople}>
                        <UsersRound /> 多人追蹤
                      </button>
                    </div>
                  ) : (
                    <div className="row wrap">
                      <button className="btn small" disabled={!file} onClick={markHit}>
                        <MapPin />
                        標記擊球
                      </button>
                      {hits.map((t) => (
                        <div className="tag" key={t}>
                          <button onClick={() => jump(t)}>{timeLabel(t)}</button>
                          <button
                            aria-label="移除擊球標記"
                            onClick={() => {
                              setHits(hits.filter((h) => h !== t))
                              mark()
                            }}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {crop && <p>拖曳框住分析範圍。單人模式請包含一位球員的全身，多人追蹤可包含最多四人。</p>}
                  {!review && file && (
                    <FrameStep
                      file={file}
                      video={video.current}
                      time={time}
                      duration={duration}
                      jump={jump}
                      pause={pause}
                      disabled={running || crop}
                    />
                  )}
                  {!review && !editing && report && (
                    <div className="row wrap">
                      {report.markers.map((m, i) => (
                        <button key={i} className="tag" onClick={() => jump(m.time)}>
                          {m.label}　{timeLabel(m.time)}
                        </button>
                      ))}
                    </div>
                  )}
                  {!review && !editing && (
                    <Ink
                      screen={screen}
                      value={ink}
                      onChange={(v) => {
                        setInk(v)
                        mark()
                      }}
                      time={time}
                      playing={playing}
                      pause={pause}
                      seek={jump}
                      width={opts.width}
                      height={opts.height}
                    />
                  )}
                </>
              )}
              {error && (
                <p role="alert" className="warn">
                  {error}
                </p>
              )}
            </div>
          </section>
          {file && duration >= 1 && (
            <div id="sequence-panel" hidden={!!review || !editing || !multiple} ref={seqArea}>
              <SequencePanel
                duration={duration}
                area={area}
                time={time}
                current={{ start, end }}
                opts={opts}
                hz={hz}
                busy={running || crop}
                onPreview={preview}
                onTask={work}
                analyze={analyzeTake}
                actions={actions}
                edited={sequenceChanged}
                close={() => setMultiple(false)}
              />
            </div>
          )}
          {!review && !editing && result && (
            <Court
              value={court}
              onChange={(value) => {
                setCourt(value)
                mark()
              }}
              video={video.current}
              frames={result.frames}
              width={opts.width}
              height={opts.height}
              time={time}
              duration={duration}
              start={start}
              end={end}
              jump={jump}
              pause={pause}
              disabled={running || saving}
            />
          )}
          {!review && !editing && report && (
            <div className="panel stack" inert={running}>
              <h2>教練回饋</h2>
              <p>{report.summary}</p>
              {report.warnings.map((w) => (
                <div className="warn" key={w}>
                  {w}
                </div>
              ))}
              {report.cues.map((q, i) => (
                <article key={i} className="item stack">
                  <div className="between">
                    <h3>{q.title}</h3>
                    <button className="link mono" onClick={() => jump(q.time)}>
                      {timeLabel(q.time)} <ChevronRight />
                    </button>
                  </div>
                  <p>{q.detail}</p>
                  <p className="drill">{q.drill}</p>
                  <button className="link" onClick={() => add(q.title, q.drill)}>
                    <Plus />
                    加入訓練計畫
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>
        {review ? (
          <PeopleReview
            screen={screen.current}
            name={data.player.name}
            time={time}
            rate={hz}
            jump={jump}
            pause={pause}
            scene={review}
            cancel={leaveReview}
            apply={applyPerson}
            dirty={(v) => dirty(v || dirtyForm.current || dirtySequence.current)}
          />
        ) : (
          <aside
            inert={!editing && running}
            className={editing && multiple ? 'panel stack sticky' : 'panel stack'}
          >
            <label>
              紀錄名稱
              <input
                value={name}
                disabled={running}
                maxLength={60}
                placeholder="例如　週末底線練習"
                onChange={(e) => {
                  setName(e.target.value)
                  mark()
                }}
              />
            </label>
            {editing ? (
              <fieldset disabled={running} className="stack">
                <Choice
                  label="分析項目"
                  options={strokeLabels}
                  value={opts.stroke}
                  onChange={(stroke) => patch({ stroke })}
                />
                <div className="pair">
                  <Choice
                    label="持拍手"
                    options={handLabels}
                    value={opts.hand}
                    onChange={(hand) => patch({ hand })}
                  />
                  <Choice
                    label="拍攝方向"
                    options={viewLabels}
                    value={opts.view}
                    onChange={(view) => patch({ view })}
                  />
                </div>
                <div className="pair">
                  <label>
                    起點（秒）
                    <input
                      type="number"
                      step=".1"
                      min="0"
                      max={duration}
                      value={+start.toFixed(3)}
                      onChange={(e) => setStart(+e.target.value)}
                    />
                  </label>
                  <label>
                    終點（秒）
                    <input
                      type="number"
                      step=".1"
                      min="0"
                      max={duration}
                      value={+end.toFixed(3)}
                      onChange={(e) => setEnd(+e.target.value)}
                    />
                  </label>
                </div>
                <p className={valid ? '' : 'warn'}>
                  每段 1–30 秒，建議保留單一動作前後共 2–8 秒。
                  {opts.view === 'side' ? '持拍側請靠近鏡頭。' : '請讓雙肩、髖部與雙腳入鏡。'}
                </p>
                <label>
                  每秒取樣
                  <select value={hz} onChange={(e) => setHz(+e.target.value)}>
                    {[8, 12, 20, 30].map((n) => (
                      <option key={n} value={n}>
                        {n} 張{n === 12 ? ' · 標準' : n === 30 ? ' · 高速動作' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {result && (
                  <small>再次分析會建立新紀錄，沿用這支影片的手動標記和筆記。先前儲存的報告會保留。</small>
                )}
                <button
                  className="btn primary"
                  disabled={!valid || crop || running}
                  onClick={pair && !area ? findPeople : run}
                >
                  <Scan />
                  {pair ? (area ? '分析框選球員' : '追蹤並選擇一位球員') : '開始分析'}
                </button>
                <small>
                  {pair
                    ? '半場只看個人動作。未拍到對手與完整場地時，無法判定整場球路與雙打隊形。'
                    : '一般分析會略過同框多人。需從多位球員中挑選時，可用播放器下的「多人追蹤」，逐段確認人選。'}
                </small>
                {result && (
                  <button
                    className="link"
                    onClick={() => {
                      const c = result.clip
                      setStart(c.start)
                      setEnd(c.end)
                      setOpts(c.options)
                      setArea(c.area)
                      setHz(c.rate)
                      setCrop(false)
                      setEditing(false)
                    }}
                  >
                    返回原報告
                  </button>
                )}
              </fieldset>
            ) : (
              report && (
                <>
                  <div className="between">
                    <h2>{strokeLabels[opts.stroke]}分析</h2>
                    {file && (
                      <button
                        className="link"
                        disabled={running || saving}
                        onClick={() => {
                          pause()
                          setEditing(true)
                        }}
                      >
                        <RotateCcw />
                        重新設定
                      </button>
                    )}
                  </div>
                  <p>
                    {handLabels[opts.hand]} · {viewLabels[opts.view]} · {timeLabel(start)} – {timeLabel(end)}{' '}
                    · {hz} Hz
                  </p>
                  {draft?.track && <SelectionNote track={draft.track} rate={hz} start={start} jump={jump} />}
                  {file && (
                    <button className="btn small" onClick={findPeople} disabled={running || saving || !valid}>
                      <UsersRound />
                      {draft?.track ? '更正人選' : '從多人畫面選人'}
                    </button>
                  )}
                  <div className="quality">
                    <div className="between">
                      <span>姿態取樣涵蓋率</span>
                      <strong>{pct(report.coverage)}</strong>
                    </div>
                    <progress max="1" value={report.coverage} />
                    <small>
                      {report.usableFrames} / {report.totalFrames} 張有可用姿態。
                      {result &&
                        opts.stroke !== 'footwork' &&
                        '全段持拍手連續可見 ' + armCoverage(result.frames, opts.hand) + ' 張。'}
                      這是取樣比例，無法代表辨識準確度。
                    </small>
                  </div>
                  {report.metrics.map((m) => (
                    <div className="item" key={m.id}>
                      <button className="between metric" onClick={() => jump(m.time)}>
                        <span>{m.label}</span>
                        <b>
                          {m.value} {m.unit} <ChevronRight />
                        </b>
                      </button>
                      <small>
                        {m.detail} · 取樣 {Math.round(m.coverage * report.totalFrames)} / {report.totalFrames}{' '}
                        張
                      </small>
                    </div>
                  ))}
                  <small>
                    點指標可跳至對應畫面。角度是二維投影，伸直時肘夾角約 180°、屈膝量約
                    0°。動作峰值需配合原片確認。
                  </small>
                  <label>
                    教練筆記
                    <textarea
                      maxLength={3000}
                      value={notes}
                      onChange={(e) => {
                        setNotes(e.target.value)
                        mark()
                      }}
                      placeholder="寫下這次想調整的動作"
                    />
                  </label>
                  <VoiceNotes
                    time={time}
                    jump={jump}
                    value={voices}
                    change={(v) => {
                      setVoices(v)
                      mark()
                    }}
                  />
                  {file && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={keep}
                        onChange={(e) => {
                          setKeep(e.target.checked)
                          mark()
                        }}
                      />
                      在裝置保留整支原片（{(file.size / 1048576).toFixed(1)} MB）
                    </label>
                  )}
                  <small>不保留原片時，之後僅能重播取樣骨架與查看紀錄。</small>
                  <button className="btn primary" onClick={save} disabled={saved || saving || running}>
                    <Save />
                    {saved ? '已儲存' : '儲存紀錄'}
                  </button>
                  {saved && draft && (
                    <button className="btn" onClick={() => evaluate(draft.id)}>
                      連結球員分級 <ChevronRight />
                    </button>
                  )}
                </>
              )
            )}
          </aside>
        )}
      </div>
      {!running && !review && (
        <Rally
          key={source?.id ?? 'new'}
          initialStroke={opts.stroke}
          tags={tags}
          onChange={(a) => {
            setTags(a)
            mark()
          }}
          time={time}
          seek={jump}
        />
      )}
    </section>
  )
}
