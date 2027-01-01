import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { revealFirstPicture } from './media'
import { Crosshair, MapPin, Pencil, Trash2, Undo2 } from 'lucide-react'
import {
  bounceResults,
  cornerLabels,
  courtLines,
  courtTrack,
  courtTransform,
  maxBounces,
  parseCourt,
  positionLabel,
  zoneLabels,
  type Bounce,
  type CourtData,
  type Point,
  type Zone,
} from './court.ts'
import type { PoseFrame } from './motion'
import { rallyTime } from './rally.ts'
import { Modal } from './ui'
import './court.css'

type Props = {
  value?: CourtData
  onChange: (value: CourtData | undefined) => void
  video: HTMLVideoElement | null
  frames: PoseFrame[]
  width: number
  height: number
  time: number
  duration: number
  start: number
  end: number
  jump: (time: number) => void
  pause: () => void
  disabled: boolean
}
type Action = 'calibrate' | 'bounce' | 'clear' | Bounce
const clamp = (n: number, max = 1) => Math.min(max, Math.max(0, n))
const resultKeys = Object.keys(bounceResults) as Bounce['result'][]
const decimalTime = (n: number) => n.toFixed(3)

/** Use a separate decoder while editing. Only the main player's owner can revoke its URL. */
function Editor({
  props,
  action,
  src,
  close,
}: {
  props: Props
  action: Exclude<Action, 'clear'>
  src: string
  close: () => void
}) {
  const { value, duration, disabled, onChange, jump } = props
  const calibrating = action === 'calibrate'
  const old = typeof action === 'object' ? action : undefined
  const video = useRef<HTMLVideoElement>(null)
  const lens = useRef<HTMLCanvasElement>(null)
  const initial = clamp(old?.time ?? props.time, duration)
  const target = useRef(initial)
  const [time, setTime] = useState(initial)
  const [seconds, setSeconds] = useState(decimalTime(initial))
  const [loaded, setLoaded] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [points, setPoints] = useState<Point[]>(old ? [{ x: old.x, y: old.y }] : [])
  const [result, setResult] = useState<Bounce['result']>(old?.result ?? 'unknown')
  const [note, setNote] = useState(old?.note ?? '')
  const [index, choose] = useState(0)
  const active = points[index]
  const transform = courtTransform(calibrating ? points : (value?.corners ?? []))
  const location = active && !calibrating ? transform?.project(active) : undefined
  const [ratio, setRatio] = useState(props.width / props.height || 16 / 9)
  const [issue, setIssue] = useState('')
  const dragging = useRef<number | undefined>(undefined)
  useEffect(() => {
    const el = video.current!
    const removePosterHandler = revealFirstPicture(el)
    el.src = src
    el.load()
    return () => {
      removePosterHandler()
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
  }, [src])
  useEffect(() => {
    if (!active || !ready || !lens.current || !video.current) return
    const v = video.current
    const ctx = lens.current.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, 100, 100)
    ctx.drawImage(v, v.videoWidth * active.x - 20, v.videoHeight * active.y - 20, 40, 40, 0, 0, 100, 100)
  }, [active, ready, time])
  function decoded() {
    const el = video.current
    if (!el || el.seeking || el.readyState < 2 || Math.abs(el.currentTime - target.current) > 0.005) return
    setReady(true)
  }
  function seek(n: number) {
    const el = video.current
    if (!el || !Number.isFinite(n) || el.readyState < 1) return
    const t = clamp(n, duration)
    setSeconds(decimalTime(t))
    if (!calibrating && Math.abs(target.current - t) > 0.000001) setPoints([])
    target.current = t
    setTime(t)
    setIssue('')
    if (Math.abs(el.currentTime - t) < 0.000001) return decoded()
    setReady(false)
    el.currentTime = t
  }
  function mark(point: Point) {
    if (!ready || disabled || video.current?.seeking) return
    const next = [...points]
    next[index] = { x: clamp(point.x), y: clamp(point.y) }
    setPoints(next)
    setIssue('')
  }
  function place(e: PointerEvent<HTMLButtonElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    mark({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height })
  }
  function nudge(x: number, y: number) {
    const el = video.current
    if (active && el) mark({ x: active.x + x / el.videoWidth, y: active.y + y / el.videoHeight })
  }
  const invalid = calibrating
    ? points.length === 4 && !transform
      ? '角點順序、形狀或大小不合。請依序重點四個外角。'
      : ''
    : active && !location
      ? '超出可用投影範圍，請核對角點及球落地的位置。'
      : ''
  function apply() {
    if (!ready || disabled || video.current?.seeking || !transform) return
    let bounces = value?.bounces ?? []
    if (!calibrating) {
      if (!active || !location) return
      bounces = bounces.filter((b) => b !== old)
      if (bounces.some((b) => Math.abs(b.time - time) < 0.001 - 1e-9))
        return setIssue('這個時間已有落點，請編輯原紀錄。')
      bounces = [...bounces, { ...active, result, time, note }].sort((a, b) => a.time - b.time)
    } else if (bounces.some((b) => !transform.project(b))) {
      return setIssue('現有落點超出新校正範圍。請核對角點或先移除不適用的落點。')
    }
    try {
      const next = parseCourt({ corners: calibrating ? points : value?.corners, bounces }, duration)
      onChange(next)
      close()
      jump(time)
    } catch {
      setIssue('無法套用，請核對角點、時間、落點與備註。')
    }
  }
  const arrows = [
    ['←', -1, 0],
    ['↑', 0, -1],
    ['↓', 0, 1],
    ['→', 1, 0],
  ] as const
  const title = calibrating ? '定位球場四角' : old ? '修改彈跳落點' : '標記彈跳落點'
  return (
    <Modal title={title} close={close}>
      <fieldset className="court-edit stack compact" disabled={disabled}>
        <small>
          {calibrating
            ? '從近端底線面向球網，依序點遠左、遠右、近右、近左的白線外角。固定鏡頭才適用。'
            : '移到球碰地的時刻，再點球與地面接觸的位置。請勿點空中的球。'}
        </small>
        {calibrating && (
          <div className="court-corners">
            {cornerLabels.map((label, i) => (
              <button
                key={label}
                aria-pressed={i === index}
                disabled={i > points.length}
                onClick={() => choose(i)}
              >
                {i + 1} {label}
                {points[i] ? ' ✓' : ''}
              </button>
            ))}
          </div>
        )}
        <div
          className="court-photo"
          style={{ aspectRatio: ratio, width: 'min(100%, ' + ratio * 49 + 'dvh)' }}
        >
          <video
            ref={video}
            muted
            playsInline
            preload="auto"
            aria-label="定位用原片"
            onLoadedMetadata={(e) => {
              const el = e.currentTarget
              setLoaded(true)
              if (el.videoWidth && el.videoHeight) setRatio(el.videoWidth / el.videoHeight)
              seek(target.current)
            }}
            onLoadedData={decoded}
            onCanPlay={decoded}
            onSeeked={decoded}
            onError={() => setError('無法開啟定位用原片，請重新選取可播放的影片。')}
          />
          <button
            className="court-target"
            disabled={!ready || !!error}
            aria-label={calibrating ? '點選' + cornerLabels[index] : '點選地面彈跳位置'}
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0) return
              dragging.current = e.pointerId
              e.currentTarget.setPointerCapture(e.pointerId)
              place(e)
            }}
            onPointerMove={(e) => {
              if (dragging.current === e.pointerId) place(e)
            }}
            onPointerUp={(e) => {
              if (dragging.current !== e.pointerId) return
              dragging.current = undefined
              place(e)
              if (calibrating && index < 3) choose(index + 1)
            }}
            onPointerCancel={() => {
              dragging.current = undefined
            }}
            onKeyDown={(e) => {
              const i = ['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight'].indexOf(e.key)
              if (i < 0) return
              e.preventDefault()
              if (!active) mark({ x: 0.5, y: 0.5 })
              else nudge(arrows[i][1], arrows[i][2])
            }}
            onClick={(e) => {
              if (e.detail !== 0) return
              if (!active) mark({ x: 0.5, y: 0.5 })
              else if (calibrating && index < 3) choose(index + 1)
            }}
          >
            {transform && (
              <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
                {courtLines.map(([x1, y1, x2, y2], i) => {
                  const a = transform.image(x1, y1),
                    b = transform.image(x2, y2)
                  return (
                    <line
                      key={i}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={y1 === 22 ? '#75e7ff' : '#c0f65a'}
                      strokeWidth={1.8}
                      vectorEffect="non-scaling-stroke"
                    />
                  )
                })}
              </svg>
            )}
            {points.map((p, i) => (
              <span key={i} data-active={i === index} style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }}>
                {calibrating ? i + 1 : '+'}
              </span>
            ))}
          </button>
          {!ready && !error && <small role="status">定位畫面中…</small>}
        </div>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <>
            <input
              aria-label="定位影片時間"
              disabled={!loaded}
              type="range"
              min="0"
              max={duration}
              step="0.001"
              value={time}
              onChange={(e) => seek(+e.target.value)}
            />
            <div className="court-seek">
              <button onClick={() => seek(time - 0.02)} disabled={!ready}>
                −0.02 秒
              </button>
              <input
                aria-label="定位秒數"
                disabled={!loaded}
                type="number"
                inputMode="decimal"
                min={0}
                max={duration}
                step=".001"
                value={seconds}
                onChange={(e) => setSeconds(e.target.value)}
                onBlur={() => seek(seconds === '' ? time : Number(seconds))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
              <button onClick={() => seek(time + 0.02)} disabled={!ready}>
                ＋0.02 秒
              </button>
            </div>
            <div className="court-adjust">
              {active && (
                <span>
                  <canvas width={100} height={100} ref={lens} />
                </span>
              )}
              <div>
                <small>
                  {active
                    ? (calibrating ? cornerLabels[index] : '落點') + ' · 微調 1 像素'
                    : calibrating
                      ? '請點選' + cornerLabels[index]
                      : '選好時間後點選落點'}
                </small>
                {active && (
                  <div>
                    {arrows.map(([label, x, y]) => (
                      <button key={label} disabled={!ready} onClick={() => nudge(x, y)}>
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {calibrating && points.length > 0 && (
                <button
                  className="link"
                  onClick={() => {
                    setPoints([])
                    choose(0)
                    setIssue('')
                  }}
                >
                  <Undo2 size={15} />
                  重選四角
                </button>
              )}
            </div>
            {calibrating ? (
              transform && (
                <small>
                  請核對兩側底線、中線及非截擊區線。藍線是球網正下方的地面。點角點編號可重新微調。
                  {value?.bounces.length ? '現有落點會依新四角重新投影。' : ''}
                </small>
              )
            ) : (
              <>
                <div className="court-results">
                  {resultKeys.map((key) => (
                    <button key={key} aria-pressed={result === key} onClick={() => setResult(key)}>
                      {bounceResults[key]}
                    </button>
                  ))}
                </div>
                <input
                  aria-label="彈跳落點備註"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={64}
                  placeholder="備註（選填，最多 64 字）"
                />
                {location && <small>估計位置 · {positionLabel(location)}。結果由你指定。</small>}
              </>
            )}
            {(invalid || issue) && (
              <small className="warn" role="alert">
                {invalid || issue}
              </small>
            )}
            <button
              className="btn primary"
              disabled={!ready || !transform || (!calibrating && !location)}
              onClick={apply}
            >
              {calibrating ? '套用球場定位' : old ? '更新落點' : '加入落點'}
            </button>
          </>
        )}
      </fieldset>
    </Modal>
  )
}

function Board({
  props,
  open,
  src,
}: {
  props: Props & { value: CourtData }
  open: (a: Action) => void
  src: string
}) {
  const { value, width, height, frames, time, start, end, disabled, jump, onChange, pause } = props
  const { bounces } = value
  const [remove, setRemove] = useState<Bounce>()
  const track = useMemo(() => courtTrack(value, frames, width, height), [value, frames, width, height])
  const { paths, points, zones, range, total, bothSides } = track
  const marks = useMemo(() => {
    const transform = courtTransform(value.corners)!
    return value.bounces.map((b) => ({ ...transform.project(b)!, time: b.time, result: b.result }))
  }, [value])
  const current = points.find(
    (p) => Math.abs(p.time - time) <= (frames.length > 1 ? (frames[1].time - frames[0].time) / 2 : 0.01),
  )
  function seek(t: number) {
    if (disabled || (!src && (t < start || t > end))) return
    pause()
    jump(t)
  }
  return (
    <>
      <div className="court-layout">
        <svg
          className="court-map"
          viewBox="-6 -10 32 64"
          aria-label="場地站位與落點圖"
          role="img"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const x = (32 * (e.clientX - rect.left)) / rect.width - 6
            const y = (64 * (e.clientY - rect.top)) / rect.height - 10
            let closest = 2.5,
              target: number | undefined
            for (const p of [...points, ...marks]) {
              const d = Math.hypot(p.x - x, p.y - y)
              if (d <= closest) {
                closest = d
                target = p.time
              }
            }
            if (target !== undefined) seek(target)
          }}
        >
          <rect x="0" y="0" width="20" height="44" rx=".1" fill="#215755" />
          <rect x="0" y="15" width="20" height="14" fill="#1d354d" />
          {courtLines.map(([x1, y1, x2, y2], i) => (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={y1 === 22 ? '#8fdaff' : '#b3d2cf'}
              strokeWidth={y1 === 22 ? 0.42 : 0.17}
            />
          ))}
          <text x="10" y="-5.2">
            遠端
          </text>
          <text x="10" y="51">
            近端
          </text>
          {paths.map((path, i) => (
            <polyline
              key={i}
              points={path.map((p) => p.x + ',' + p.y).join(' ')}
              fill="none"
              stroke="#c0f65a"
              strokeWidth=".44"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {marks.map((p) => (
            <circle
              key={p.time}
              cx={p.x}
              cy={p.y}
              r=".74"
              data-result={p.result}
              stroke="#071a22"
              strokeWidth=".2"
            />
          ))}
          {current && (
            <circle cx={current.x} cy={current.y} r=".78" fill="#c0f65a" stroke="#071a22" strokeWidth=".24" />
          )}
          {marks.map(
            (p) =>
              Math.abs(p.time - time) < 0.001 && (
                <circle key={p.time} cx={p.x} cy={p.y} r="1.2" fill="none" stroke="white" strokeWidth=".2" />
              ),
          )}
        </svg>
        <div className="stack compact">
          <b>
            站位取樣　{points.length} / {total} 張
          </b>
          {range ? (
            <>
              {(Object.keys(zoneLabels) as Zone[]).map((z) => (
                <div key={z} className="court-zone">
                  <span>{zoneLabels[z]}</span>
                  <progress value={zones[z]} max={points.length} />
                  <b>{Math.round((100 * zones[z]) / points.length)}%</b>
                </div>
              ))}
              <small>
                以可用張數為分母。中間八成站位的橫向範圍約占場寬 {range.across}%，縱向約占場長 {range.along}
                %。
              </small>
            </>
          ) : bothSides ? (
            <small className="warn">
              站位分布在球網兩側，暫不列比例與範圍。請核對球員與四角，換邊時分段分析。
            </small>
          ) : (
            <small>可用站位不足，暫不列比例與範圍。請確認兩腳入鏡、沒有遮擋，並檢查四角。</small>
          )}
          <small>
            綠線為雙腳中點估計，缺測處斷開。離地、遮擋或鏡頭移動會造成偏差。不能判線、判定踩線或量出實際跑動距離。
          </small>
          <b>手動落點　{marks.length} 筆</b>
          <div className="court-legend">
            {resultKeys.map((key) => (
              <span key={key} data-result={key}>
                ● {bounceResults[key]} {marks.filter((m) => m.result === key).length}
              </span>
            ))}
          </div>
        </div>
      </div>
      <label>
        {rallyTime(time)} · {current ? positionLabel(current) : '此刻無可用站位'}
        <input
          aria-label="回看球場時間"
          type="range"
          min={start}
          max={end}
          step={0.001}
          value={Math.max(start, Math.min(end, time))}
          onChange={(e) => seek(+e.target.value)}
        />
      </label>
      <small>點戰術板的線或落點可定位。重疊時請拖曳時間軸或從下方清單回看。</small>
      <div className="row wrap">
        {!!src && (
          <button
            className="btn small"
            disabled={bounces.length >= maxBounces}
            onClick={() => open('bounce')}
          >
            <MapPin />
            標記彈跳落點
          </button>
        )}
        <button className="link red" onClick={() => open('clear')}>
          清除球場定位
        </button>
      </div>
      {bounces.length >= maxBounces && <small>已達 {maxBounces} 筆上限，請先移除舊落點。</small>}
      {!!bounces.length && (
        <div className="court-log">
          {bounces.map((b, i) => {
            const outside = !src && (b.time < start || b.time > end)
            return (
              <div className="row tight" key={b.time}>
                <button className="left grow" disabled={outside} onClick={() => seek(b.time)}>
                  <b data-result={b.result}>
                    {decimalTime(b.time)} 秒 · {bounceResults[b.result]}
                  </b>
                  <small>
                    {positionLabel(marks[i])}
                    {outside ? ' · 片段外無畫面' : ''}
                    {b.note ? ' · ' + b.note : ''}
                  </small>
                </button>
                {!!src && (
                  <button className="icon" aria-label={'編輯落點 ' + (i + 1)} onClick={() => open(b)}>
                    <Pencil />
                  </button>
                )}
                {remove === b ? (
                  <div className="stack compact">
                    <button
                      className="link red"
                      onClick={() => {
                        onChange({ ...value, bounces: bounces.filter((m) => m !== b) })
                        setRemove(undefined)
                      }}
                    >
                      確認移除
                    </button>
                    <button className="link" onClick={() => setRemove(undefined)}>
                      取消
                    </button>
                  </div>
                ) : (
                  <button className="icon" aria-label={'移除落點 ' + (i + 1)} onClick={() => setRemove(b)}>
                    <Trash2 />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

export function Court(props: Props) {
  const { value, disabled, video, pause, onChange } = props
  const [expanded, setExpanded] = useState(false)
  const [action, setAction] = useState<Action>()
  const src = video?.currentSrc || video?.getAttribute('src') || ''
  function open(a: Action) {
    if (disabled) return
    pause()
    setAction(a)
  }
  const close = () => setAction(undefined)
  return (
    <details className="panel court-panel" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>
        球場定位 <small>{value ? '已校正 · ' + value.bounces.length + ' 個落點' : '四角校正與站位'}</small>
      </summary>
      {expanded && (
        <fieldset disabled={disabled} className="stack compact">
          {src ? (
            <div className="stack compact">
              <small>限固定鏡頭且四角完整入鏡的影片。換鏡或變焦後請分段重新校正。</small>
              <button className="btn" onClick={() => open('calibrate')}>
                <Crosshair />
                {value ? '重新定位四角' : '定位球場四角'}
              </button>
            </div>
          ) : (
            <small>
              {value
                ? '未保留原片，仍可查看已存戰術板和站位。'
                : '此紀錄沒有原片。請匯入固定鏡頭的全場影片，分析後定位四角。'}
            </small>
          )}
          {value && <Board props={{ ...props, value }} open={open} src={src} />}
          <small>變更後請按「儲存紀錄」。手動落點獨立於逐球標記，不計入技能分級。</small>
        </fieldset>
      )}
      {action === 'clear' ? (
        <Modal title="清除球場定位" close={close}>
          <p>將移除本筆四角及全部手動彈跳落點，保留動作量測與逐球標記。</p>
          <button
            className="btn danger"
            disabled={disabled}
            onClick={() => {
              onChange(undefined)
              close()
            }}
          >
            確認清除定位
          </button>
          <button className="btn" onClick={close}>
            取消
          </button>
        </Modal>
      ) : (
        action && src && <Editor props={props} action={action} src={src} close={close} />
      )}
    </details>
  )
}
