import { useMemo, useState } from 'react'
import { compareAt, referenceFor, wristGaps, type Comparison, type WristRange } from './formComparison'
import {
  formNames,
  formRules,
  isDink,
  pct,
  type FormStroke,
  type Sample,
  type SwingReport,
} from './strokeReference'
import './wristPath.css'

type Props = {
  stroke: FormStroke
  hand: 'left' | 'right'
  report: SwingReport
  comparison?: Comparison
  onTime?: (time: number) => void
  at?: number
}

const left = 31,
  right = 329,
  mid = 180,
  top = 27,
  bottom = 198
const draw = '#7bf1db',
  send = '#ffc26f',
  contrast = '#e6baff'

function rangeText({ low, high }: WristRange) {
  return low === high ? low + '%' : low + '%～' + high + '%'
}

function project(stroke: FormStroke, hand: Props['hand'], path: Sample[], reference: Sample[] = []) {
  const skipped = wristGaps(path)
  const gaps = wristGaps(reference)
  const normal = path.filter((_, i) => !skipped[i])
  normal.push(...reference.filter((_, i) => !gaps[i]))
  const range = Math.max(1.46, ...normal.map((p) => Math.abs(p.x) + 0.13))
  const high = Math.max(1.56, ...normal.map((p) => p.y + 0.15))
  const low = Math.min(-0.47, ...normal.map((p) => p.y - 0.15))
  // One scale on both axes. Positive x in a report is always the paddle side.
  const sign = hand === 'right' ? -1 : 1
  const scale = Math.min((mid - left) / range, (bottom - top) / (high - low))
  const x = (v: number) => mid + sign * v * scale
  const y = (v: number) => (top + bottom) / 2 + ((high + low) / 2 - v) * scale
  const points = path.map((p, i) => ({ x: x(p.x), y: y(p.y), skip: skipped[i] }))
  const trace = reference
    .map((p, i) => (gaps[i] ? '' : (!i || gaps[i - 1] ? 'M' : 'L') + x(p.x) + ' ' + y(p.y)))
    .join('')
  const chart = { points, scale, x, y, trace, missing: gaps.some(Boolean) }
  const { serve, drive, dink } = formRules
  if (isDink(stroke)) {
    const width = dink.width * scale
    return {
      ...chart,
      a: mid - width,
      b: mid + width,
      edge: top,
      legend: '拉拍寬度',
      guide: `離身體中線 ≤ ${pct(dink.width)}，收拍高度 ≤ ${pct(dink.finish)}`,
      lift: dink.lift,
    }
  }
  if (stroke === 'serve') {
    return {
      ...chart,
      a: left,
      b: right,
      edge: y(serve.maxStart),
      legend: '起手參考',
      guide: `起手高度 ≤ ${pct(serve.maxStart)}`,
      lift: serve.lift,
    }
  }
  const fore = stroke === 'forehand'
  const boundary = x(fore ? drive.side : -drive.side)
  return {
    ...chart,
    a: boundary < mid ? left : boundary,
    b: boundary < mid ? boundary : right,
    edge: y(drive.maxStart),
    legend: '拉拍參考',
    guide: `往${fore ? '持拍側' : '另一側'} ≥ ${pct(drive.side)}，低點 ≤ ${pct(drive.maxStart)}`,
    lift: drive.lift,
  }
}

function Plot({ stroke, hand, report, onTime, at, comparison }: Props) {
  const { path, split } = report
  const [cursorIndex, select] = useState(split)
  const sync =
    at !== undefined && at >= report.start && at <= report.at ? path.findIndex((p) => p.t === at) : -1
  const index = sync < 0 ? cursorIndex : sync
  const reference = useMemo(() => referenceFor(stroke, report, comparison), [stroke, report, comparison])
  const { points, scale, x, y, trace, missing, a, b, edge, legend, guide, lift } = useMemo(
    () => project(stroke, hand, path, reference?.path),
    [stroke, hand, path, reference],
  )
  const other = useMemo(() => reference && compareAt(report, index, reference), [report, index, reference])
  const p = path[index],
    dot = points[index],
    phase = index <= split ? '拉拍' : '送拍'
  const tone = index <= split ? draw : send
  const shoulder = y(1),
    hip = y(0)
  const side = Math.abs(p.x) < 0.005 ? '中線' : (p.x > 0 ? '持拍側 ' : '另一側 ') + pct(Math.abs(p.x))
  const pos = dot.skip ? '疑似跳點，請核對畫面' : side + ' ・ 高度 ' + pct(p.y)
  const elapsed = (p.t - path[0].t).toFixed(2)
  const timing = other?.timing
  const observation = !other
    ? '疑似跳點，這一格不比較腕高。'
    : !timing
      ? '相鄰格疑似跳點，暫不比較高低。'
      : timing.sensitive
        ? '腕高範圍重疊，差距可能受取樣時機影響。'
        : other.difference === 0
          ? '本拍與對照腕高相同'
          : `本拍腕高比對照${other.difference > 0 ? '高' : '低'} ${Math.abs(other.difference)} 個百分點`
  const ranges = timing
    ? `含前後各一格 · 本拍 ${rangeText(timing.current)} · 對照 ${rangeText(timing.reference)}`
    : ''
  const comparisonText = reference
    ? (other ? `，對照腕高 ${pct(other.y)}` : '') + '，' + observation + (ranges ? '，' + ranges : '')
    : ''
  const cursor = `${phase}，第 ${index + 1} 點，共 ${path.length} 點，本拍第 ${elapsed} 秒，${pos}${comparisonText}`
  const paths = ['', '']
  points.forEach((pt, i) => {
    if (!i || pt.skip || points[i - 1].skip) return
    const prev = points[i - 1]
    paths[i <= split ? 0 : 1] += `M${prev.x} ${prev.y}L${pt.x} ${pt.y}`
  })
  function move(next: number) {
    if (next === index || !path[next]) return
    select(next)
    onTime?.(path[next].t)
  }
  return (
    <div className="wrist-path" role="group" aria-label="本拍手腕路徑">
      <div className="wp-legend">
        <span>
          <i className="wp-draw" />
          拉拍
        </span>
        <span>
          <i className="wp-send" />
          送拍
        </span>
        <span>
          <i className="wp-band" />
          {legend}
        </span>
        {reference && (
          <span>
            <i className="wp-dashed" />
            對照
          </span>
        )}
      </div>
      <svg
        viewBox="0 0 360 210"
        role="img"
        aria-label={`${formNames[stroke]}，正面視角，持拍側在畫面${hand === 'right' ? '左' : '右'}邊。${cursor}`}
      >
        <rect width="360" height="210" rx="12" fill="#0b1921" />
        <g stroke="#213640" fill="none">
          {[-1, -0.5, 0.5, 1].map((v) => (
            <path key={v} d={`M${mid + v * scale} ${top}V${bottom}`} />
          ))}
          <path d={`M${left} ${y(0.5)}H${right}`} />
        </g>
        <rect
          x={a}
          y={edge}
          width={b - a}
          height={bottom - edge}
          fill="#568fce"
          fillOpacity=".27"
          stroke="#84bcf6"
          strokeWidth="1.35"
          strokeDasharray="5 4"
          rx="3"
        />
        <g
          transform={`translate(${mid} ${hip}) scale(${scale / 100})`}
          fill="#41616c"
          fillOpacity=".34"
          stroke="#59818a"
          strokeWidth="1.4"
        >
          <ellipse cy="-126" rx="15" ry="18" />
          <path d="M-10-109 Q0-103 10-109 L39-100 Q47-96 42-81 L30-39 L32 0 Q0 8-32 0 L-30-39 L-42-81 Q-47-96-39-100Z" />
        </g>
        <g stroke="#78949b" fill="none" strokeDasharray="4 4">
          <path d={`M${left} ${shoulder}H${right} M${left} ${hip}H${right}`} />
          <path d={`M${mid} ${top}V${bottom}`} stroke="#a0b5b9" />
        </g>
        <g fontSize="15" fill="#abc5ce" textAnchor="middle">
          <text x={mid} y="19">
            中線
          </text>
          <text x="16" y={shoulder + 5}>
            肩
          </text>
          <text x="16" y={hip + 5}>
            髖
          </text>
          <text x={hand === 'right' ? 66 : 294} y="19" fill="#e3f1f2">
            {hand === 'right' ? '右' : '左'}手持拍
          </text>
          <text x={hand === 'right' ? 294 : 66} y="19">
            正面視角
          </text>
        </g>
        <g fill="none" strokeLinecap="round">
          <path d={paths.join('')} stroke="#081419" strokeWidth="6" />
          <path d={paths[0]} stroke={draw} strokeWidth="3.2" />
          <path d={paths[1]} stroke={send} strokeWidth="3.2" />
        </g>
        {points.map((pt, i) =>
          pt.skip ? null : i <= split ? (
            <circle key={i} cx={pt.x} cy={pt.y} r="2.8" fill={draw} stroke="#0b342e" strokeWidth=".8" />
          ) : (
            <rect
              key={i}
              x={pt.x - 2.6}
              y={pt.y - 2.6}
              width="5.2"
              height="5.2"
              rx=".85"
              fill={send}
              stroke="#59391e"
              strokeWidth=".8"
            />
          ),
        )}
        {reference && (
          <g className="wp-reference" stroke={contrast} fill="none">
            <path d={trace} strokeDasharray="6 5" strokeWidth="2.6" strokeLinecap="round" />
            {other && (
              <g transform={`translate(${x(other.x)} ${y(other.y)})`}>
                <path d="M0 -13L13 0L0 13L-13 0Z" stroke="#100e1a" strokeWidth="4.8" />
                <path d="M0 -13L13 0L0 13L-13 0Z" strokeWidth="2.7" />
              </g>
            )}
          </g>
        )}
        {!dot.skip && (
          <g transform={`translate(${dot.x} ${dot.y})`}>
            <circle r="11.5" fill={tone} opacity=".21" />
            <circle r="7.6" stroke="white" strokeWidth="2" fill="#0a1c22" />
            <circle r="4.1" fill={tone} />
          </g>
        )}
      </svg>
      <div className="wp-note">
        {guide}，上提 ≥ {pct(lift)}。
      </div>
      <div className="wp-reading" role="status" aria-label={cursor}>
        <b style={{ color: tone }}>
          {phase} +{elapsed} 秒
        </b>
        <span>{pos}</span>
      </div>
      {reference && (
        <div className="wp-difference">
          {other && (
            <span>
              對照腕高 {pct(other.y)} · {phase}進度 {pct(other.fraction)}
            </span>
          )}
          <span className={timing && !timing.sensitive ? 'wp-value' : 'wp-caution'}>{observation}</span>
          {ranges && <small>{ranges}</small>}
        </div>
      )}
      <div className="wp-control">
        <button type="button" aria-label="上一個手腕位置" disabled={!index} onClick={() => move(index - 1)}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M13 4L7 10L13 16" />
          </svg>
        </button>
        <input
          type="range"
          min={0}
          max={path.length - 1}
          step={1}
          value={index}
          aria-label="逐點查看手腕位置"
          aria-valuetext={cursor}
          onChange={(e) => move(e.currentTarget.valueAsNumber)}
        />
        <button
          type="button"
          aria-label="下一個手腕位置"
          disabled={index === path.length - 1}
          onClick={() => move(index + 1)}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M7 4L13 10L7 16" />
          </svg>
        </button>
      </div>
      {(missing || points.some((pt) => pt.skip)) && (
        <div className="wp-note">圖中略過疑似跳點，仍可用滑桿選取。</div>
      )}
    </div>
  )
}

export function WristPath(props: Props) {
  const {
    stroke,
    hand,
    report: { path, split, start, at },
  } = props
  if (
    !path ||
    path.length < 2 ||
    !Number.isInteger(split) ||
    split < 0 ||
    split >= path.length - 1 ||
    path.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.t))
  )
    return null
  return <Plot key={[stroke, hand, start, at, split, path.length].join('/')} {...props} />
}
