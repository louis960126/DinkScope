import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  PencilRuler,
  Redo2,
  Slash,
  Trash2,
  Triangle,
  Type,
  Undo2,
  X,
} from 'lucide-react'
import {
  crossedInkTime,
  inkAngle,
  inkColors,
  inkLabel,
  inkText,
  inkTime,
  inkTools,
  MAX_INK,
  MAX_INK_TEXT,
  type InkColor,
  type InkMark,
  type InkPoint,
  type InkTool,
} from './ink.ts'
import './ink.css'

type Props = {
  screen: RefObject<HTMLDivElement | null>
  value: InkMark[]
  onChange: (v: InkMark[]) => void
  time: number
  playing: boolean
  pause: () => void
  seek: (t: number) => void
  width: number
  height: number
}
type Size = { w: number; h: number }
const tools = { line: Slash, arrow: ArrowUpRight, angle: Triangle, text: Type }
const colors = { lime: '黃綠', blue: '水藍', orange: '橙' }
const clamp = (n: number) => Math.max(0, Math.min(n, 1))
const pixel = (p: InkPoint, size: Size) => ({ x: p.x * size.w, y: p.y * size.h })
const near = (a: number, b: number) => Math.abs(a - b) < 0.004

function Geometry({
  points,
  color,
  size,
  tool,
}: {
  points: InkPoint[]
  color: InkColor
  size: Size
  tool: InkTool
}) {
  const nodes = points.map((p) => pixel(p, size))
  const [a, b, c] = nodes
  let path = ''
  if (tool === 'arrow' && b) {
    const direction = Math.atan2(b.y - a.y, b.x - a.x)
    const length = Math.min(14, Math.hypot(b.x - a.x, b.y - a.y) * 0.55)
    const tip = (delta: number) =>
      [b.x - length * Math.cos(direction + delta), b.y - length * Math.sin(direction + delta)].join(',')
    path = 'M' + tip(-0.5) + 'L' + b.x + ',' + b.y + 'L' + tip(0.5)
  } else if (tool === 'angle' && c) {
    const ax = a.x - b.x,
      ay = a.y - b.y,
      cx = c.x - b.x,
      cy = c.y - b.y
    const la = Math.hypot(ax, ay),
      lc = Math.hypot(cx, cy)
    const r = Math.min(21, 0.54 * la, 0.54 * lc)
    if (r > 0) {
      path =
        'M' +
        (b.x + (ax * r) / la) +
        ',' +
        (b.y + (ay * r) / la) +
        'A' +
        r +
        ',' +
        r +
        ' 0 0,' +
        (ax * cy > ay * cx ? 1 : 0) +
        ' ' +
        (b.x + (cx * r) / lc) +
        ',' +
        (b.y + (cy * r) / lc)
    }
  }
  const shape = nodes.map((p) => p.x + ',' + p.y).join(' ')
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {[5, 2.5].map((width) => (
        <g key={width} strokeWidth={width} stroke={width === 5 ? '#05151bd0' : inkColors[color]}>
          {nodes.length > 1 && <polyline points={shape} />}
          {path && <path d={path} />}
        </g>
      ))}
      {nodes.map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={tool === 'arrow' && i === 1 ? 1.8 : 3.7}
          fill={inkColors[color]}
          stroke="#0b1014"
          strokeWidth="1.1"
        />
      ))}
    </g>
  )
}

function Caption({ mark, width, height }: { mark: InkMark; width: number; height: number }) {
  if (mark.kind !== 'text' && mark.kind !== 'angle') return null
  const p = mark.kind === 'angle' ? mark.points[1] : mark.points[0]
  const text = mark.kind === 'angle' ? Math.round(inkAngle(mark.points, width, height)) + '°' : mark.text
  // Tie the box to the point while leaving room for its entire width on either side.
  const shift = p.y < 0.5 ? '9px' : 'calc(-100% - 9px)'
  return (
    <span
      style={{
        color: inkColors[mark.color],
        left: p.x * 100 + '%',
        top: p.y * 100 + '%',
        transform: 'translate(' + -p.x * 100 + '%, ' + shift + ')',
      }}
    >
      {text}
    </span>
  )
}

function position(e: PointerEvent<HTMLDivElement>): InkPoint {
  const box = e.currentTarget.getBoundingClientRect()
  return { x: clamp((e.clientX - box.x) / box.width), y: clamp((e.clientY - box.y) / box.height) }
}

export function Ink({ screen, value, onChange, time, playing, pause, seek, width, height }: Props) {
  const [mount, setMount] = useState<HTMLDivElement | null>(null)
  const [size, setSize] = useState<Size>({ w: 1, h: 1 })
  const [open, setOpen] = useState(false)
  const [tool, setTool] = useState<InkTool>()
  const [color, setColor] = useState<InkColor>('orange')
  const [label, setLabel] = useState('')
  const [shown, setShown] = useState(true)
  const [freeze, setFreeze] = useState(false)
  const [hint, setHint] = useState('')
  const [points, setPoints] = useState<InkPoint[]>([])
  const [cursor, setCursor] = useState<InkPoint>()
  const [past, setPast] = useState<InkMark[][]>([])
  const [future, setFuture] = useState<InkMark[][]>([])
  const layer = useRef<HTMLDivElement>(null)
  const note = useRef<HTMLInputElement>(null)
  const drag = useRef<{ id: number; origin: InkPoint } | null>(null)
  const prev = useRef(time)

  useLayoutEffect(() => {
    const box = screen.current
    if (!box) return
    setMount(box)
    const measure = () => {
      const rect = box.getBoundingClientRect()
      setSize({ w: Math.max(1, rect.width), h: Math.max(1, rect.height) })
    }
    measure()
    const obs = new ResizeObserver(measure)
    obs.observe(box)
    return () => obs.disconnect()
  }, [screen])

  function reset() {
    setPoints([])
    setCursor(undefined)
    drag.current = null
    setHint('')
  }
  function closeTool() {
    reset()
    setTool(undefined)
  }
  useEffect(() => {
    const last = prev.current
    prev.current = time
    if (playing) {
      if (tool) closeTool()
      if (freeze && shown && time > last) {
        // A decoded video frame seldom lands exactly on a manually entered time.
        const target = crossedInkTime(value, last, time)
        if (target !== undefined) {
          prev.current = target
          seek(target)
        }
      }
    } else if (!near(time, last)) {
      reset()
    }
  }, [time, playing, freeze, shown, value, tool, seek])

  function choose(next: InkTool) {
    if (next === tool) {
      closeTool()
      return
    }
    pause()
    reset()
    setShown(true)
    setTool(next)
    const active = document.activeElement
    requestAnimationFrame(() => {
      if (next === 'text') note.current?.focus({ preventScroll: true })
      else if (active?.matches(':focus-visible')) layer.current?.focus({ preventScroll: true })
      layer.current?.scrollIntoView({ block: 'nearest' })
    })
  }
  function apply(next: InkMark[]) {
    setPast([...past.slice(-39), value])
    setFuture([])
    closeTool()
    onChange(next)
  }
  function undo() {
    if (points.length) {
      setPoints(points.slice(0, -1))
      setCursor(undefined)
      return
    }
    if (!past.length) return
    closeTool()
    setPast(past.slice(0, -1))
    setFuture([value, ...future])
    onChange(past[past.length - 1])
  }
  function redo() {
    if (!future.length) return
    closeTool()
    setPast([...past, value])
    setFuture(future.slice(1))
    onChange(future[0])
  }
  function commit(seq: InkPoint[]) {
    if (playing || !tool) return
    if (value.length >= MAX_INK) {
      setHint('註記已達上限，請先移除較早的註記。')
      return
    }
    const [a, b, c] = seq
    if (tool === 'text') {
      try {
        const text = inkText(label)
        apply([...value, { kind: tool, points: [a], color, time, text }])
        setLabel('')
        note.current?.blur()
      } catch (e) {
        setHint((e as Error).message)
        note.current?.focus({ preventScroll: true })
      }
      return
    }
    const last = seq[seq.length - 1],
      before = seq[seq.length - 2]
    if (before && Math.hypot((last.x - before.x) * size.w, (last.y - before.y) * size.h) < 5) {
      setHint('兩個點太接近，請拉開一點距離。')
      return
    }
    setHint('')
    if (tool === 'angle' && c) apply([...value, { kind: tool, points: [a, b, c], color, time }])
    else if (tool !== 'angle' && b) apply([...value, { kind: tool, points: [a, b], color, time }])
    else setPoints(seq)
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (!tool || playing || !e.isPrimary || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const origin = position(e)
    drag.current = { id: e.pointerId, origin }
    setCursor(origin)
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (start?.id !== e.pointerId) return
    drag.current = null
    setCursor(undefined)
    const p = position(e)
    const length = Math.hypot((p.x - start.origin.x) * size.w, (p.y - start.origin.y) * size.h)
    const dragged = !points.length && tool !== 'text' && length >= 8
    commit(dragged ? [start.origin, p] : [...points, p])
  }
  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    if (!tool) return
    const p = cursor ?? { x: 0.5, y: 0.5 }
    const d = e.shiftKey ? 12 : 2
    switch (e.key) {
      case 'ArrowRight':
        setCursor({ ...p, x: clamp(p.x + d / size.w) })
        break
      case 'ArrowLeft':
        setCursor({ ...p, x: clamp(p.x - d / size.w) })
        break
      case 'ArrowUp':
        setCursor({ ...p, y: clamp(p.y - d / size.h) })
        break
      case 'ArrowDown':
        setCursor({ ...p, y: clamp(p.y + d / size.h) })
        break
      case ' ':
      case 'Enter':
        if (!e.repeat) commit([...points, p])
        break
      case 'Escape':
        closeTool()
        break
      case 'Backspace':
        if (points.length) undo()
        break
      default:
        return
    }
    e.preventDefault()
  }
  const current = (m: InkMark) => near(m.time, time)
  const visible = shown && !playing ? value.filter(current) : []
  const sorted = value.map((m, i) => ({ m, i })).sort((a, b) => a.m.time - b.m.time)
  const draft = !points.length && drag.current && tool !== 'text' ? [drag.current.origin] : points
  const active = !!tool && !playing
  const assist =
    tool === 'text'
      ? '輸入文字後，點選畫面上的位置。'
      : tool === 'angle'
        ? ['點選第一個端點。', '點選夾角的頂點。', '點選另一端點，完成量角。'][points.length]
        : points.length
          ? '點選終點。'
          : '在畫面上拖曳，或依序點選起點和終點。'
  return (
    <section className="ink-panel" aria-label="畫面註記">
      {mount &&
        (visible.length > 0 || active) &&
        createPortal(
          <div
            className="ink-layer"
            data-active={active}
            ref={layer}
            aria-label={active ? '畫面繪圖區，方向鍵移動，Enter 標點，Escape 取消' : '手動註記圖層'}
            role={active ? 'application' : 'img'}
            tabIndex={active ? 0 : undefined}
            onPointerDown={down}
            onPointerMove={(e) => {
              if (drag.current?.id === e.pointerId) setCursor(position(e))
            }}
            onPointerUp={up}
            onPointerCancel={() => {
              drag.current = null
              setCursor(undefined)
            }}
            onKeyDown={keyboard}
            onFocus={(e) => {
              if (e.currentTarget.matches(':focus-visible')) setCursor({ x: 0.5, y: 0.5 })
            }}
          >
            <svg width="100%" height="100%" aria-hidden="true">
              {visible.map((m, i) => (
                <Geometry key={i} tool={m.kind} points={m.points} size={size} color={m.color} />
              ))}
              {active && (
                <Geometry
                  tool={tool}
                  points={cursor ? [...draft, cursor] : draft}
                  size={size}
                  color={color}
                />
              )}
              {active && cursor && (
                <circle
                  cx={cursor.x * size.w}
                  cy={cursor.y * size.h}
                  r="10"
                  stroke="white"
                  strokeWidth="1.7"
                  fill="none"
                />
              )}
            </svg>
            {visible.map((m, i) => (
              <Caption key={i} mark={m} width={width} height={height} />
            ))}
          </div>,
          mount,
        )}
      <div className="ink-head">
        <button
          aria-expanded={open}
          onClick={() => {
            closeTool()
            setOpen(!open)
          }}
        >
          <PencilRuler size={17} />
          畫面註記{value.length ? ' · ' + value.length : ''}
          <ChevronDown size={16} />
        </button>
        {value.length > 0 && (
          <button
            aria-label={shown ? '隱藏畫面註記' : '顯示畫面註記'}
            onClick={() => {
              closeTool()
              setShown(!shown)
            }}
          >
            {shown ? <Eye size={18} /> : <EyeOff size={18} />}
          </button>
        )}
      </div>
      {open && (
        <div className="ink-body">
          <div className="ink-tools">
            {(Object.keys(tools) as InkTool[]).map((k) => {
              const Icon = tools[k]
              return (
                <button key={k} aria-pressed={tool === k} onClick={() => choose(k)}>
                  <Icon size={17} />
                  {inkTools[k]}
                </button>
              )
            })}
          </div>
          {active && (
            <>
              <div className="ink-line">
                {(Object.keys(colors) as InkColor[]).map((k) => (
                  <button
                    key={k}
                    aria-pressed={color === k}
                    aria-label={colors[k] + '色'}
                    onClick={() => setColor(k)}
                  >
                    <i style={{ background: inkColors[k] }}>{color === k && <Check size={15} />}</i>
                  </button>
                ))}
                <button onClick={closeTool}>
                  <X size={16} />
                  取消
                </button>
              </div>
              {tool === 'text' && (
                <input
                  aria-label="註記文字"
                  ref={note}
                  value={label}
                  maxLength={MAX_INK_TEXT}
                  placeholder="例如　擊球後回到預備姿勢"
                  onChange={(e) => {
                    setLabel(e.target.value)
                    setHint('')
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') closeTool()
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) layer.current?.focus()
                  }}
                />
              )}
            </>
          )}
          <small role="status" className={hint ? 'warn' : ''}>
            {hint || (active ? assist : '選工具即暫停。註記固定在原畫面，手動量角僅表示二維夾角。')}
          </small>
          <div className="ink-line">
            <button onClick={undo} disabled={!past.length && !points.length} aria-label="復原上一步">
              <Undo2 size={17} />
              復原
            </button>
            <button onClick={redo} disabled={!future.length || !!points.length} aria-label="重做上一步">
              <Redo2 size={17} />
              重做
            </button>
            <button onClick={() => apply(value.filter((m) => !current(m)))} disabled={!visible.length}>
              <Trash2 size={16} />
              清除此刻
            </button>
          </div>
          {value.length > 0 && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={freeze && shown}
                  disabled={!shown}
                  onChange={(e) => setFreeze(e.target.checked)}
                />
                播放至註記時自動暫停
              </label>
              <div className="ink-list">
                {sorted.map(({ m, i }) => (
                  <div key={i} data-current={!playing && current(m)}>
                    <button
                      onClick={() => {
                        closeTool()
                        setShown(true)
                        seek(m.time)
                        mount?.scrollIntoView({ block: 'nearest' })
                      }}
                    >
                      <span>{inkTime(m.time)}</span>
                      <b style={{ color: inkColors[m.color] }}>{inkLabel(m, width, height)}</b>
                    </button>
                    <button
                      aria-label={'刪除註記 ' + inkTime(m.time) + ' ' + inkLabel(m, width, height)}
                      onClick={() => apply(value.filter((_, j) => j !== i))}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}
