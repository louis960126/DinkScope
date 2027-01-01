import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  StepBack,
  StepForward,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Film,
  Scan,
  AudioLines,
  Layers,
  Expand,
  Shrink,
} from 'lucide-react'
import { ReplayCourt } from './ReplayCourts'
import { colors } from './MatchView'
import { code, ids, speedLabel } from './matchReview'
import { playerFrame } from './playerTracks'
import { courtZone, zoneLabels, croppedCourt } from './court'
import { readMatchWave, type MatchWave } from './matchAudio'
import type { MatchResult } from './matchRun'
import { replayClock, replayIndex, replayMoment, replayTracks, snapReplay } from './replayTimeline'
import './matchReplay.css'

type Props = {
  data: MatchResult
  file?: File
  playing: boolean
  time: number
  rate: number
  onRate: (n: number) => void
  selected: number
  choose: (id: number) => void
  jump: (time: number) => void
  toggle: () => void
  muted: boolean
  onMute: (v: boolean) => void
  exit?: () => void
  link?: () => void
  flags: boolean[]
  setFlags: (v: boolean[]) => void
}

const TrackArt = memo(function TrackArt({ data, wave }: { data: MatchResult; wave?: MatchWave }) {
  const lines = useMemo(() => replayTracks(data, wave), [data, wave])
  return (
    <svg viewBox="0 0 1200 62" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 31H1200" stroke="#315262" />
      <path
        d={lines.peaks}
        stroke="#66939f"
        strokeWidth={Math.max(1.25, 830 / (wave?.peaks.length || 830))}
      />
      <path d={lines.accents} stroke="#60e4db" strokeWidth="3.5" />
      <path d={lines.hits} stroke="#ffdf61" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
      <path d={lines.bounces} stroke="#ff9973" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
})

function Timeline({
  data,
  file,
  time,
  seek,
}: {
  data: MatchResult
  file?: File
  time: number
  seek: (t: number) => void
}) {
  const [wave, setWave] = useState<MatchWave>()
  const [reason, setReason] = useState('')
  const pointer = useRef<number | undefined>(undefined)
  const { start, end, sourceDuration } = data
  useEffect(() => {
    setWave(undefined)
    setReason('')
    if (!file) return
    const ctl = new AbortController()
    readMatchWave(file, start, end, ctl.signal, sourceDuration)
      .then((w) => {
        if (!ctl.signal.aborted) setWave(w)
      })
      .catch((e) => {
        if (!ctl.signal.aborted) setReason(e instanceof Error ? e.message : '無法讀取原音。')
      })
    return () => ctl.abort()
  }, [file, start, end, sourceDuration])
  const sounds = useMemo(() => wave?.transients.map((time) => ({ time })) ?? [], [wave])
  const pct = ((time - start) / (end - start)) * 100
  const counts = useMemo(
    () =>
      data.events.reduce(
        (a, e) => {
          a[e.kind]++
          return a
        },
        { hit: 0, bounce: 0 },
      ),
    [data.events],
  )
  return (
    <div className="rp-track">
      <div className="rp-legend">
        <b>
          <AudioLines size={17} />
          {wave ? '原聲波形' : '事件時間軸'}
        </b>
        <span className="rp-hit">擊球 {counts.hit}</span>
        <span className="rp-bounce">彈跳 {counts.bounce}</span>
        {wave && <span className="rp-peak">聲峰 {sounds.length}</span>}
      </div>
      <div className="rp-wave">
        <TrackArt data={data} wave={wave} />
        <div className="rp-played" style={{ width: pct + '%' }} />
        <div className="rp-cursor" style={{ left: pct + '%' }} />
        <input
          type="range"
          aria-label="多視角回放時間"
          min={start}
          max={end}
          step="0.001"
          value={time}
          aria-valuetext={replayClock(time)}
          onPointerDown={(e) => {
            pointer.current = e.clientX
          }}
          onPointerCancel={() => {
            pointer.current = undefined
          }}
          onPointerUp={(e) => {
            const left = pointer.current
            pointer.current = undefined
            if (left == null || Math.abs(left - e.clientX) > 5) return
            const box = e.currentTarget.getBoundingClientRect()
            const t = start + (end - start) * Math.max(0, Math.min(1, (e.clientX - box.left) / box.width))
            seek(snapReplay(data.events, sounds, t, end - start, box.width))
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              seek(time + (e.key === 'ArrowLeft' ? -1 : 1) / 30)
            }
          }}
          onChange={(e) => seek(+e.target.value)}
        />
      </div>
      <div className="rp-scale">
        {[0, 0.25, 0.5, 0.75, 1].map((k) => (
          <span key={k}>{replayClock(start + (end - start) * k)}</span>
        ))}
      </div>
      {file && !wave && <small role="status">{reason || '正在本機讀取原音…'}</small>}
    </div>
  )
}

type View = 'perspective' | 'top'
function ViewPanel({
  data,
  time,
  selected,
  view,
  large,
  change,
  stable,
}: {
  data: MatchResult
  time: number
  selected: number
  view: View
  large: boolean
  change?: () => void
  stable: boolean
}) {
  const name = view === 'top' ? '俯視站位' : '斜視站位'
  return (
    <div className={'rp-court ' + (large ? 'rp-large' : '')}>
      <button
        className="rp-court-label"
        aria-label={(large ? '縮小' : '放大') + name}
        onClick={change}
        disabled={!change}
        aria-pressed={large}
      >
        <span>
          <i />
          {name}
        </span>
        {change && (large ? <Shrink size={16} /> : <Expand size={16} />)}
      </button>
      <ReplayCourt data={data} time={time} selected={selected} view={view} stable={stable} />
    </div>
  )
}

// The original video remains mounted as a sibling in the same grid throughout.
// A saved analysis can replay its measured positions even without the original.
export function MatchReplay({
  data,
  file,
  time,
  rate,
  onRate,
  playing,
  selected,
  choose,
  jump,
  toggle,
  exit,
  link,
  flags,
  setFlags,
  muted,
  onMute,
}: Props) {
  const [zoom, setZoom] = useState<View>()
  const [virtual, setVirtual] = useState(false)
  const [layers, setLayers] = useState(false)
  const anchor = useRef({ t: time, at: 0 })
  const index = useMemo(() => replayIndex(data), [data])
  const now = replayMoment(index, time)
  const active = file ? playing : virtual
  const hit = now.hit
  const landing = now.bounce?.court
  const stable = flags[4] !== false
  const tracked = playerFrame(data, time, stable).filter((p) => !!p.court).length
  const total = ids(data.format).length
  const rawSpeed = data.retimed || !!(data.corners && croppedCourt(data.corners))
  const speed = now.speed
  const speedText = !speed
    ? '—'
    : rawSpeed || !speed.kmh
      ? Math.round(speed.pixelsPerSecond) + ' px/s'
      : speedLabel(speed)
  function move(t: number) {
    setVirtual(false)
    jump(Math.max(data.start, Math.min(t, data.end)))
  }
  function play() {
    if (file) {
      toggle()
      return
    }
    anchor.current = { at: performance.now(), t: time >= data.end - 0.01 ? data.start : time }
    setVirtual(!virtual)
  }
  useEffect(() => {
    if (!virtual || file) return
    let raf = 0,
      last = -1
    const update = (at: number) => {
      if (at - last > 31) {
        last = at
        const next = anchor.current.t + (Math.max(0, at - anchor.current.at) * rate) / 1000
        jump(Math.min(data.end, next))
        if (next >= data.end) {
          setVirtual(false)
          return
        }
      }
      raf = requestAnimationFrame(update)
    }
    raf = requestAnimationFrame(update)
    return () => cancelAnimationFrame(raf)
  }, [data.end, virtual, file, jump, rate])
  const court = (view: View) => (
    <ViewPanel
      view={view}
      stable={stable}
      data={data}
      selected={selected}
      time={time}
      large={zoom === view}
      change={() => setZoom(zoom === view ? undefined : view)}
    />
  )
  const actors = (
    <div className="rp-actors" aria-label="追蹤球員">
      {ids(data.format).map((id) => (
        <button
          key={id}
          aria-pressed={selected === id}
          aria-label={'追蹤 ' + code(id)}
          onClick={() => choose(id)}
        >
          <i style={{ background: colors[id] }} />
          {code(id)}
        </button>
      ))}
    </div>
  )
  return (
    <>
      <div className="rp-title">
        <div className="rp-name">
          {exit ? (
            <button onClick={exit} className="rp-back" aria-label="返回比賽報告">
              <ChevronLeft size={22} />
            </button>
          ) : (
            <Scan size={25} />
          )}
          <h2>多視角回放</h2>
          <span>
            {data.format === 'doubles' ? '雙打' : '單打'}　/　{data.autoCourt ? '自動' : '手動'}定位
          </span>
        </div>
        {actors}
        <button
          className="rp-stable"
          aria-label="穩定追蹤"
          aria-pressed={stable}
          title={stable ? '關閉穩定追蹤，對照原始定位' : '開啟穩定追蹤，減少球員框晃動'}
          onClick={() => setFlags([...flags.slice(0, 4), !stable])}
        >
          <i aria-hidden="true" />
          <span>穩定</span>追蹤
        </button>
        <time>{replayClock(time)}</time>
      </div>
      {!file && (
        <div className="rp-virtual">
          <ReplayCourt data={data} time={time} selected={selected} view="perspective" stable={stable} />
          {link && (
            <button
              className="btn small"
              onClick={() => {
                setVirtual(false)
                link()
              }}
            >
              <Film size={17} />
              連結原片回看
            </button>
          )}
        </div>
      )}
      <div className={'rp-views' + (zoom ? ' rp-max' : '') + (!file ? ' rp-no-file' : '')}>
        {file && (!zoom || zoom === 'perspective') && court('perspective')}
        {(!zoom || zoom === 'top') &&
          (file ? (
            court('top')
          ) : (
            <ViewPanel view="top" data={data} time={time} selected={selected} large={false} stable={stable} />
          ))}
        {!file && <div className="rp-only-note">正在回放已存的站位。連結同一支影片即可對照球路與原音。</div>}
      </div>
      <div className="rp-under">
        <div className="rp-values">
          <div>
            <span>擊球進度</span>
            <b>
              {now.count}
              <em> / {index.hits.length} 拍</em>
            </b>
          </div>
          <div>
            <span>最近擊球</span>
            <b>
              {!hit ? '—' : hit.id ? code(hit.id) : '待確認'}
              {hit && <em>　{replayClock(hit.time)}</em>}
            </b>
          </div>
          <div>
            <span>{rawSpeed || (speed && !speed.kmh) ? '畫面速度' : '段速估計'}</span>
            <b>{speedText}</b>
          </div>
          <div>
            <span>最近彈跳</span>
            <b>
              {landing
                ? (landing.y > 22 ? '近端' : '遠端') + ' · ' + zoneLabels[courtZone(landing)]
                : now.bounce
                  ? '位置不明'
                  : '—'}
            </b>
          </div>
          <div>
            <span>已定位球員</span>
            <b>
              {tracked}
              <em> / {total} 人</em>
            </b>
          </div>
        </div>
        <div className="rp-transport">
          <div className="rp-actions">
            <button
              title="上一拍"
              aria-label="上一拍"
              disabled={now.previous == null}
              onClick={() => move(now.previous!)}
            >
              <SkipBack size={19} />
            </button>
            <button
              aria-label="往前 1/30 秒"
              title="退回 1/30 秒"
              disabled={time <= data.start}
              onClick={() => move(time - 1 / 30)}
            >
              <StepBack size={18} />
            </button>
            <button className="rp-play" aria-label={active ? '暫停回放' : '播放回放'} onClick={play}>
              {active ? <Pause size={21} /> : <Play size={21} fill="currentColor" />}
            </button>
            <button
              title="前進 1/30 秒"
              aria-label="往後 1/30 秒"
              disabled={time >= data.end}
              onClick={() => move(time + 1 / 30)}
            >
              <StepForward size={18} />
            </button>
            <button
              title="下一拍"
              aria-label="下一拍"
              disabled={now.next == null}
              onClick={() => move(now.next!)}
            >
              <SkipForward size={19} />
            </button>
          </div>
          <select
            aria-label="回放速度"
            value={rate}
            onChange={(e) => {
              anchor.current = { t: time, at: performance.now() }
              onRate(+e.target.value)
            }}
          >
            {[0.25, 0.5, 1, 1.5, 2].map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
          {file && (
            <button
              className="rp-mute"
              aria-label={muted ? '開啟原聲' : '關閉原聲'}
              onClick={() => onMute(!muted)}
            >
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              <span>原聲</span>
            </button>
          )}
          {file && (
            <button className="rp-switch" aria-expanded={layers} onClick={() => setLayers(!layers)}>
              <Layers size={17} />
              疊圖
            </button>
          )}
          {actors}
        </div>
        {file && layers && (
          <div className="mx-toggles">
            {['場線', '球路', '球員', '球拍'].map((s, i) => (
              <button
                key={s}
                aria-pressed={flags[i]}
                onClick={() => setFlags(flags.map((v, j) => (i === j ? !v : v)))}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <Timeline file={file} data={data} time={time} seek={move} />
        <div className="rp-foot">
          <span>點時間軸回看，拖曳可微調。{file ? '聲峰只供對照，未必是擊球。' : ''}</span>
          <span>
            {stable ? '已開啟穩定追蹤。虛線框表示辨識較弱，或由前後畫面估算位置。' : '顯示原始定位。'}
            擊球與彈跳為候選。
          </span>
        </div>
      </div>
    </>
  )
}
