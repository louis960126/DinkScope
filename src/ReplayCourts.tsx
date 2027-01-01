import { memo, useId } from 'react'
import { courtLines, type Point } from './court'
import { code, lowerTime } from './matchReview'
import { playerFrame, playerTrail } from './playerTracks'
import type { MatchResult } from './matchRun'
import { colors } from './MatchView'

type View = 'perspective' | 'top'
type Props = { data: MatchResult; time: number; selected: number; view: View; stable?: boolean }
const history = 1.3

// The calibrated court is 20 × 44 ft, with y=0 at the far baseline.
// Both views project measured ground positions. No airborne samples are projected.
function project(view: View, x: number, y: number): Point {
  const along = 22 - y,
    across = x - 10
  if (view === 'top') return { x: 225 + 6.62 * along, y: 100 + 6.62 * across }
  const depth = -0.47 * along + 0.883 * across
  const scale = 1 / (1 - 0.003 * depth)
  return {
    x: 225 + 6.5 * (0.883 * along + 0.47 * across) * scale,
    y: 105 + 3 * depth * scale,
  }
}

const Surface = memo(function Surface({ view }: { view: View }) {
  const id = useId(),
    angled = view === 'perspective'
  const at = (x: number, y: number) => {
    const p = project(view, x, y)
    return p.x + ',' + p.y
  }
  const area = (x: number, y: number) =>
    [at(x, y), at(x, 44 - y), at(20 - x, 44 - y), at(20 - x, y)].join(' ')
  const a = project(view, 0, 22),
    b = project(view, 20, 22)
  const net = 'M' + a.x + ' ' + (a.y - 18) + ' Q225 90 ' + b.x + ' ' + (b.y - 18)
  return (
    <g>
      <defs>
        <linearGradient id={id + 'field'} x1="0" y1="1" x2="0.84" y2="0">
          <stop stopColor="#15555b" />
          <stop offset="1" stopColor="#147065" />
        </linearGradient>
        <pattern id={id + 'mesh'} width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M0 5V0H5" stroke="#89cdd2" strokeWidth="1.2" fill="none" />
        </pattern>
      </defs>
      <polygon points={area(-3.2, -4.4)} fill="#10343c" stroke="#21505a" strokeWidth="1.5" />
      <polygon points={area(0, 0)} fill={'url(#' + id + 'field)'} />
      <polygon points={area(0, 15)} fill="#319889" opacity=".66" />
      {courtLines.map(([x, y, u, v], i) => (
        <path
          key={i}
          d={'M' + at(x, y) + 'L' + at(u, v)}
          stroke="#c5f2e9"
          strokeWidth={i === 8 ? 2.7 : 1.55}
          strokeOpacity={i === 8 ? 1 : 0.83}
        />
      ))}
      {angled && (
        <g strokeLinejoin="round" strokeLinecap="round">
          <path d={net + ' L' + at(20, 22) + ' ' + at(0, 22) + 'Z'} fill="#081c29" fillOpacity=".76" />
          <path d={net + ' L' + at(20, 22) + ' ' + at(0, 22) + 'Z'} fill={'url(#' + id + 'mesh)'} />
          <path d={net} fill="none" stroke="#eefffa" strokeWidth="2.5" />
          {[a, b].map(({ x, y }, i) => (
            <g key={i}>
              <ellipse cx={x} cy={y} rx="4" ry="1.9" fill="#0b2535" />
              <path d={`M${x} ${y}v-20`} stroke="#071523" strokeWidth="4.8" />
              <path d={`M${x} ${y - 1}v-19`} stroke="#d4efed" strokeWidth="2.5" />
            </g>
          ))}
        </g>
      )}
      <g fill="#b0cacd" textAnchor="middle" fontSize="15" fontWeight="600">
        <text x={angled ? 37 : 16} y={angled ? 166 : 105}>
          近
        </text>
        <text x={angled ? 413 : 434} y={angled ? 50 : 105}>
          遠
        </text>
      </g>
    </g>
  )
})

function trail(data: MatchResult, time: number, id: number, since: number, stable: boolean) {
  const path = playerTrail(data, time, id, since, stable)
  if (path.length < 2) return
  return path
    .map((p) => {
      const { x, y } = project('top', p.x, p.y)
      return x + ',' + y
    })
    .join(' ')
}

// Push only the badges apart by the amount they overlap. Changing selection
// or a landing marker must never move the players.
function spreadBadges(markers: { id: number; label: Point; opacity: number }[], angled: boolean) {
  const inset = angled ? 17 : 40
  function fit(p: Point) {
    p.x = Math.max(inset, Math.min(450 - inset, p.x))
    p.y = Math.max(17, Math.min(183, p.y))
  }
  for (const m of markers) fit(m.label)
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < markers.length; i++) {
      const a = markers[i]
      for (let j = i + 1; j < markers.length; j++) {
        const b = markers[j]
        const dx = a.label.x - b.label.x
        const dy = a.label.y - b.label.y
        const d = Math.hypot(dx, dy)
        if (d >= 32) continue
        // A small, deterministic bias avoids dividing by zero at a crossing.
        const ux = dx + (a.id < b.id ? -1 : 1) * Math.max(0, 5 - d)
        const step = ((32 - d) * 0.5) / Math.max(5, Math.hypot(ux, dy))
        a.label.x += ux * step * b.opacity
        a.label.y += dy * step * b.opacity
        b.label.x -= ux * step * a.opacity
        b.label.y -= dy * step * a.opacity
        fit(a.label)
        fit(b.label)
      }
    }
  }
}

export function ReplayCourt({ data, time, selected, view, stable = true }: Props) {
  const angled = view === 'perspective'
  const inRange = time >= data.start && time <= data.end
  let since = time - history
  for (const t of data.resumedAt ?? []) {
    if (t >= time) break
    since = Math.max(since, t + 1e-7)
  }
  const markers = playerFrame(data, time, stable).flatMap(({ id, court, opacity }) => {
    if (!court || opacity <= 0) return []
    const feet = project(view, court.x, court.y)
    return [
      {
        id,
        color: colors[id],
        opacity,
        feet,
        label: { x: feet.x, y: feet.y - (angled ? 29 : 0) },
        path: angled ? undefined : trail(data, time, id, since, stable),
      },
    ]
  })
  spreadBadges(markers, angled)
  markers.sort((a, b) => Number(a.id === selected) - Number(b.id === selected))
  let bounce: Point | undefined
  if (inRange) {
    for (let i = lowerTime(data.events, time + 1e-7) - 1; i >= 0; i--) {
      const e = data.events[i]
      if (e.time < since) break
      if (e.kind === 'bounce' && e.court) {
        bounce = project(view, e.court.x, e.court.y)
        break
      }
    }
  }
  return (
    <svg
      width="100%"
      viewBox="0 0 450 200"
      style={{ display: 'block' }}
      role="img"
      aria-label={`${angled ? '斜視' : '俯視'}球場，左近右遠。${markers.map((p) => code(p.id)).join('、') || '本格沒有可定位的球員'}${bounce ? '，橘圈為最近落點候選' : ''}`}
    >
      <Surface view={view} />
      {markers.map(({ id, color, path, feet, label, opacity }) => (
        <g key={id} opacity={opacity}>
          {path && (
            <polyline
              points={path}
              stroke={color}
              strokeOpacity=".78"
              strokeWidth="4"
              strokeLinejoin="round"
              strokeLinecap="round"
              fill="none"
            />
          )}
          {(angled || feet.x !== label.x || feet.y !== label.y) && (
            <g>
              <ellipse cx={feet.x + 2} cy={feet.y + 2} rx="11" ry="4.3" fill="#05161e" opacity=".46" />
              <ellipse
                cx={feet.x}
                cy={feet.y}
                rx="7.4"
                ry={angled ? 3.8 : 6}
                fill="#081b22"
                stroke={color}
                strokeWidth="2"
              />
              <line
                x1={feet.x}
                y1={feet.y}
                x2={label.x}
                y2={label.y}
                stroke={color}
                strokeWidth="3"
                strokeLinecap="round"
              />
            </g>
          )}
        </g>
      ))}
      {bounce && (
        <g transform={`translate(${bounce.x} ${bounce.y}) scale(1 ${angled ? 0.54 : 1})`}>
          <circle r="19" stroke="#ff9266" fill="none" strokeWidth="2.5" strokeOpacity=".84" />
          <circle r="9" stroke="#ff9266" fill="#481806" fillOpacity=".5" strokeWidth="3" />
          <circle r="4.5" fill="#ffe299" />
        </g>
      )}
      {markers.map(({ id, color, label, opacity }) => (
        <g key={id} opacity={opacity} transform={`translate(${label.x} ${label.y})`}>
          {id === selected && <circle r="15.5" fill="#0a1b22" stroke="#fcffff" strokeWidth="2" />}
          <circle r="13" fill={color} stroke="#0c1c28" strokeWidth="1.7" />
          <text y="4.5" fontSize="13.5" fontWeight="800" textAnchor="middle" fill="#071520">
            {code(id)}
          </text>
        </g>
      ))}
    </svg>
  )
}
