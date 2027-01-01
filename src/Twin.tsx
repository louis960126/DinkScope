import { useEffect, useMemo, useRef, useState } from 'react'
import { Columns2, Crosshair, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react'
import { getAnalysis, type Clip } from './data'
import './twin.css'
import { attachMedia } from './media'

type Pair = [number, number]
type Inputs = { a: Clip; b: Clip }
const ms = (s: number) => Math.round(s * 1000)
const signed = (n: number) => (n > 0 ? '+' : '') + (n / 1000).toFixed(3) + ' 秒'
function stamp(n: number) {
  const minutes = String(Math.floor(n / 60000)).padStart(2, '0')
  return minutes + ':' + ((n % 60000) / 1000).toFixed(3).padStart(6, '0')
}
function marks(clip: Clip) {
  return [...new Set(clip.hits.filter((t) => t >= clip.start && t <= clip.end).map(ms))].sort((x, y) => x - y)
}

export function Twin({ a, b }: Inputs) {
  const [open, setOpen] = useState(false)
  if (!a.hasVideo || !b.hasVideo) {
    return <small>同步回放需要兩份原片。請在上方選擇兩筆「含原片」的紀錄。</small>
  }
  if (!open) {
    return (
      <button className="btn" onClick={() => setOpen(true)}>
        <Columns2 />
        開啟雙片同步回放
      </button>
    )
  }
  return <TwinPlayer key={a.id + '/' + b.id} a={a} b={b} close={() => setOpen(false)} />
}

function TwinPlayer({ a, b, close }: Inputs & { close: () => void }) {
  const left = useRef<HTMLVideoElement>(null)
  const right = useRef<HTMLVideoElement>(null)
  const players = () => [left.current!, right.current!] as const
  const starts: Pair = [ms(a.start), ms(b.start)]
  const ends: Pair = [ms(a.end), ms(b.end)]
  const hits = useMemo(() => [marks(a), marks(b)], [a, b])
  const [points, setPoints] = useState<Pair>(() =>
    hits[0].length && hits[1].length ? [hits[0][0], hits[1][0]] : starts,
  )
  // Integer milliseconds relative to the selected pair of events. Only play their intersection.
  const from = Math.max(starts[0] - points[0], starts[1] - points[1])
  const to = Math.min(ends[0] - points[0], ends[1] - points[1])
  const [position, setPosition] = useState(0)
  const [loaded, setLoaded] = useState(0)
  const [error, setError] = useState('')
  const [playError, setPlayError] = useState('')
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(0.5)
  const frame = useRef(0)
  const epoch = useRef(0)
  const ready = loaded === 3 && !error
  const canPlay = ready && to > from

  useEffect(() => {
    const videos = players()
    const release: (() => void)[] = []
    let active = true
    const timeout = setTimeout(() => {
      if (videos.some((video) => video.readyState < 1)) {
        setError('讀取兩支影片逾時。請關閉回放後重試，或選擇較短的原片。')
      }
    }, 20000)
    Promise.all([getAnalysis(a), getAnalysis(b)])
      .then((results) => {
        if (!active) return
        if (results.some((item) => !item.file?.size)) throw new Error('Missing media')
        for (const [i, item] of results.entries()) {
          release.push(attachMedia(videos[i], item.file!, failed))
        }
      })
      .catch(() => {
        clearTimeout(timeout)
        if (active) setError('找不到兩份完整原片，請改選其他紀錄。')
      })
    return () => {
      active = false
      clearTimeout(timeout)
      epoch.current++
      cancelAnimationFrame(frame.current)
      release.forEach((fn) => fn())
    }
  }, [a.id, b.id])

  function stop() {
    epoch.current++
    cancelAnimationFrame(frame.current)
    players().forEach((video) => video.pause())
    setPlaying(false)
  }
  function seek(relative: number, anchors = points) {
    stop()
    const delta = Math.max(from, Math.min(to, relative))
    players().forEach((video, i) => {
      video.currentTime = (anchors[i] + delta) / 1000
    })
    setPosition(delta)
  }
  function align(index: number, time: number) {
    const next: Pair = [...points]
    next[index] = Math.min(ends[index], Math.max(starts[index], time))
    setPoints(next)
    seek(0, next)
  }
  function failed() {
    stop()
    setError('裝置無法解碼其中一支原片，請選擇可在本機播放的影片。')
  }
  function toggle() {
    const [primary, other] = players()
    if (playing) {
      seek(ms(primary.currentTime) - points[0])
      return
    }
    if (position >= to) seek(from)
    setPlayError('')
    setPlaying(true)
    const id = ++epoch.current
    function tick() {
      if (epoch.current !== id) return
      const delta = ms(primary.currentTime) - points[0]
      if (delta >= to || primary.ended || other.ended) {
        seek(to)
        return
      }
      if (primary.paused || other.paused || document.hidden) {
        seek(delta)
        if (!document.hidden) setPlayError('播放已中斷。可按播放重試，或拖曳共同時間軸。')
        return
      }
      const target = points[1] + delta
      if (!other.seeking && Math.abs(ms(other.currentTime) - target) > 50) {
        other.currentTime = target / 1000
      }
      setPosition(delta)
      frame.current = requestAnimationFrame(tick)
    }
    // Both play requests must originate inside the user's click on mobile.
    Promise.all(
      players().map(async (video) => {
        video.playbackRate = speed
        await video.play()
      }),
    )
      .then(() => {
        if (epoch.current === id) frame.current = requestAnimationFrame(tick)
      })
      .catch(() => {
        if (epoch.current !== id) return
        seek(position)
        setPlayError('無法同時播放兩支影片。可拖曳共同時間軸逐步比較。')
      })
  }
  useEffect(() => {
    if (!playing) return
    const hidden = () => {
      if (document.hidden && left.current) seek(ms(left.current.currentTime) - points[0])
    }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [playing])

  const names = ['本次', '對照']
  return (
    <section className="twin" aria-label="雙片同步回放">
      <div className="between">
        <h3 className="row">
          <Columns2 />
          同步回放
        </h3>
        <button className="icon" aria-label="關閉同步回放" onClick={close}>
          <X />
        </button>
      </div>
      <div className="twin-films">
        {[a, b].map((clip, i) => (
          <div className="twin-track" key={clip.id}>
            <div className="twin-caption">
              <b>{names[i]}</b>
              <span>{stamp(points[i] + position)}</span>
            </div>
            <video
              playsInline
              muted
              preload="auto"
              disablePictureInPicture
              ref={i ? right : left}
              aria-label={names[i] + '影片 ' + clip.name}
              onLoadedMetadata={(e) => {
                const video = e.currentTarget
                if (
                  !video.videoWidth ||
                  !Number.isFinite(video.duration) ||
                  ms(video.duration) + 50 < ends[i]
                ) {
                  failed()
                  return
                }
                video.currentTime = points[i] / 1000
                setLoaded((value) => value | (1 << i))
              }}
            />
          </div>
        ))}
      </div>
      {error ? (
        <p className="warn" role="alert">
          {error}
        </p>
      ) : !ready ? (
        <small role="status">正在讀取本機影片…</small>
      ) : (
        <>
          <div className="twin-time">
            <small>{signed(from)}</small>
            <strong>{signed(position)}</strong>
            <small>{signed(to)}</small>
          </div>
          <div className="twin-slider">
            {canPlay && <i style={{ left: (-from / (to - from)) * 100 + '%' }} />}
            <input
              type="range"
              aria-label="共同時間軸"
              min={from}
              max={to}
              step="1"
              value={position}
              aria-valuetext={signed(position)}
              disabled={!canPlay}
              onChange={(e) => seek(+e.target.value)}
            />
          </div>
          <div className="twin-play">
            <div className="row tight">
              <button
                className="icon"
                disabled={position <= from}
                aria-label="同步後退 40 毫秒"
                onClick={() => seek(position - 40)}
              >
                <SkipBack />
              </button>
              <button
                className="icon primary round"
                disabled={!canPlay}
                aria-label={playing ? '同步暫停' : '同步播放'}
                onClick={toggle}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <button
                className="icon"
                disabled={position >= to}
                aria-label="同步前進 40 毫秒"
                onClick={() => seek(position + 40)}
              >
                <SkipForward />
              </button>
            </div>
            <select
              aria-label="同步播放速度"
              value={speed}
              onChange={(event) => {
                const rate = +event.target.value
                setSpeed(rate)
                players().forEach((v) => {
                  v.playbackRate = rate
                })
              }}
            >
              {[0.25, 0.5, 0.75, 1].map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </select>
            <button className="btn small" onClick={() => seek(0)}>
              <Crosshair />
              回同步點
            </button>
          </div>
          {!canPlay && <p className="warn">兩段影片沒有共同時長。請調整同步點或重設為片段起點。</p>}
          {playError && (
            <p className="warn" role="alert">
              {playError}
            </p>
          )}
          <details className="twin-align">
            <summary>
              調整同步點 <span>對照偏移 {signed(points[1] - points[0])}</span>
            </summary>
            <p>把兩支影片各自調到同一動作，例如觸球瞬間。每次調整會暫停並回到兩個同步點，原紀錄不變。</p>
            <div className="twin-settings">
              {names.map((name, i) => (
                <div key={name} className="twin-point">
                  <div className="between">
                    <b>{name}</b>
                    <span>{stamp(points[i])}</span>
                  </div>
                  <select
                    aria-label={name + '同步點'}
                    value={points[i]}
                    onChange={(e) => align(i, +e.target.value)}
                  >
                    <option value={starts[i]}>片段起點{hits[i][0] === starts[i] && ' · 擊球 1'}</option>
                    {hits[i].map(
                      (t, j) =>
                        t !== starts[i] && (
                          <option key={t} value={t}>
                            擊球 {j + 1} · {stamp(t)}
                          </option>
                        ),
                    )}
                    {points[i] !== starts[i] && !hits[i].includes(points[i]) && (
                      <option value={points[i]}>自訂時間</option>
                    )}
                  </select>
                  <input
                    type="range"
                    min={starts[i]}
                    max={ends[i]}
                    step="1"
                    aria-label={name + '同步點時間'}
                    aria-valuetext={stamp(points[i])}
                    value={points[i]}
                    onChange={(e) => align(i, +e.target.value)}
                  />
                  <div className="twin-fine">
                    <button
                      className="btn small"
                      disabled={points[i] <= starts[i]}
                      aria-label={name + '同步點提早 20 毫秒'}
                      onClick={() => align(i, points[i] - 20)}
                    >
                      −20 ms
                    </button>
                    <button
                      className="btn small"
                      disabled={points[i] >= ends[i]}
                      aria-label={name + '同步點延後 20 毫秒'}
                      onClick={() => align(i, points[i] + 20)}
                    >
                      +20 ms
                    </button>
                  </div>
                  <button
                    className="link"
                    aria-label={'使用' + name + '目前畫面'}
                    onClick={() => align(i, ms(players()[i].currentTime))}
                  >
                    設目前畫面為同步點
                  </button>
                </div>
              ))}
            </div>
            <button
              className="link"
              onClick={() => {
                setPoints(starts)
                seek(0, starts)
              }}
            >
              <RotateCcw />
              兩片都回到片段起點
            </button>
          </details>
        </>
      )}
    </section>
  )
}
