import { useMemo, useState } from 'react'
import { matchTransform as courtTransform, courtLines, type Point } from './court'
import { timeLabel } from './data'
import { closest, code, landing, lowerTime, speedLabel } from './matchReview'
import type { MatchResult } from './matchRun'
import type { BallEvent } from './matchTypes'
import { playerFrame } from './playerTracks'
import { courtAt } from './matchViews'

export const colors = ['', '#c0f65a', '#56e2c7', '#7fcaff', '#ffb28c']
type ViewProps = { data: MatchResult; time: number; selected: number }
export function Overlay({
  data,
  time,
  selected,
  corners,
  annotate,
  onPlayer,
  solo,
  flags,
}: {
  data?: MatchResult
  time: number
  selected: number
  corners: Point[]
  annotate?: (p: Point) => void
  onPlayer?: (id: number) => void
  solo?: boolean
  flags: boolean[]
}) {
  const court = useMemo(
    () => courtTransform(data?.camera && data.corners ? courtAt(data.camera, time, data.corners) : corners),
    [corners, data, time],
  )
  const h = (data ? data.height / data.width : 9 / 16) * 1000
  const players = data && (flags[2] || flags[3]) ? playerFrame(data, time, flags[4]) : []
  const path =
    data && flags[1]
      ? data.points.slice(lowerTime(data.points, time - 0.46), lowerTime(data.points, time + 0.028))
      : []
  const ball = path.at(-1)
  const event = data && closest(data.events, time, 0.09)
  return (
    <svg
      className="mx-overlay"
      style={{ pointerEvents: annotate ? 'auto' : 'none', cursor: annotate ? 'crosshair' : 'default' }}
      viewBox={'0 0 1000 ' + h}
      preserveAspectRatio="none"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        annotate?.({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height })
      }}
    >
      {flags[0] &&
        court &&
        courtLines.map(([x, y, u, v], i) => {
          const a = court.image(x, y),
            b = court.image(u, v)
          return (
            <line
              key={i}
              x1={a.x * 1000}
              y1={a.y * h}
              x2={b.x * 1000}
              y2={b.y * h}
              stroke="#58e7e3"
              strokeOpacity=".72"
              strokeWidth={2.2}
              strokeDasharray={i === 8 ? '5 7' : undefined}
            />
          )
        })}
      {!data &&
        corners.map(({ x, y }, i) => (
          <circle key={i} cx={x * 1000} cy={y * h} r="9" fill="#bfff60" stroke="#152a20" strokeWidth="3" />
        ))}
      {players
        .filter((p) => !solo || selected === p.id)
        .map((p) => {
          const pick = onPlayer && !annotate && !p.interpolated && flags[2] ? () => onPlayer(p.id) : undefined
          const c = colors[p.id],
            b = p.box,
            x = b.x * 1000,
            y = b.y * h
          return (
            <g key={p.id} stroke={c} opacity={p.opacity} data-player={p.id}>
              {flags[2] && (
                <>
                  <rect
                    x={x}
                    y={y}
                    width={b.w * 1000}
                    height={b.h * h}
                    rx={5}
                    fill={selected === p.id ? c : 'none'}
                    fillOpacity=".09"
                    strokeDasharray={p.interpolated || p.score < 0.6 ? '6 3' : undefined}
                    strokeWidth={selected === p.id ? 3 : 1.6}
                  />
                  <rect x={x} y={Math.max(0, y - 27)} height="26" width="43" fill={c} rx={4} />
                  <text
                    x={x + 21}
                    y={Math.max(0, y - 27) + 20}
                    fontWeight="700"
                    textAnchor="middle"
                    fill="#0b1215"
                    stroke="none"
                    fontSize="21"
                  >
                    {code(p.id)}
                  </text>
                </>
              )}
              {flags[3] && p.paddle && (
                <g>
                  <circle
                    cx={p.paddle.x * 1000}
                    cy={p.paddle.y * h}
                    r={Math.max(9, b.h * h * 0.094)}
                    fill="none"
                    strokeWidth="3"
                  />
                  <circle cx={p.paddle.x * 1000} cy={p.paddle.y * h} r="2.8" fill={c} />
                </g>
              )}
              {pick && (
                <rect
                  role="button"
                  aria-label={'鎖定球員 ' + code(p.id)}
                  aria-pressed={solo && selected === p.id}
                  tabIndex={0}
                  x={x - 7}
                  y={Math.max(0, y - 27)}
                  width={Math.max(52, b.w * 1000 + 14)}
                  height={b.h * h + 27}
                  style={{ pointerEvents: 'all', cursor: 'pointer' }}
                  fill="transparent"
                  stroke="none"
                  onClick={(e) => {
                    e.stopPropagation()
                    pick()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation()
                      e.preventDefault()
                      pick()
                    }
                  }}
                />
              )}
            </g>
          )
        })}
      {ball && time - ball.time < 0.095 && (
        <g fill="#ffdf61">
          {path.map(
            (p, i) =>
              i > 0 &&
              p.segment === ball.segment &&
              p.segment === path[i - 1].segment &&
              p.time - path[i - 1].time < 0.12 && (
                <line
                  key={i}
                  x1={path[i - 1].x * 1000}
                  y1={path[i - 1].y * h}
                  x2={p.x * 1000}
                  y2={p.y * h}
                  stroke="#ffdf61"
                  opacity={(i + 1) / path.length}
                  strokeWidth={4}
                />
              ),
          )}
          <circle cx={ball.x * 1000} cy={ball.y * h} r="9" stroke="#111914" strokeWidth="5" fill="none" />
          <circle cx={ball.x * 1000} cy={ball.y * h} r="9" stroke="#fff479" strokeWidth="3" fill="none" />
        </g>
      )}
      {flags[1] && event && (
        <circle
          cx={event.x * 1000}
          cy={event.y * h}
          r="16"
          stroke={event.kind === 'bounce' ? '#ff9266' : 'white'}
          fill="none"
          strokeWidth="3"
        />
      )}
    </svg>
  )
}
export function Pitch({
  data,
  time,
  selected,
  seek,
  stable,
}: { seek: (t: number) => void; stable?: boolean } & ViewProps) {
  const [side, setSide] = useState('all')
  const dots = useMemo(
    () =>
      data.events.filter(
        (e) => e.kind === 'bounce' && e.court && (side === 'all' || (side === 'far') === e.court.y <= 22),
      ),
    [data.events, side],
  )
  const players = playerFrame(data, time, stable)
  const e = closest(dots, time, 0.25)
  const recent = useMemo(() => data.speeds.map((s) => ({ ...s, time: s.start })), [data.speeds])
  const k = lowerTime(recent, time + 0.00001)
  const speed = recent[k - 1] && recent[k - 1].end >= time ? recent[k - 1] : undefined
  // Clockwise court in a landscape panel. A starts on the left.
  const plot = (p: Point) => ({ cx: 52 - p.y, cy: p.x + 5 })
  const dot = (v: BallEvent, i: number) => (
    <circle
      {...plot(v.court!)}
      r={v === e ? 1.12 : 0.62}
      key={i}
      stroke="#382504"
      strokeWidth=".12"
      fill={v === e ? 'white' : v.manual ? '#ffad8c' : '#ffdf61'}
      opacity={v === e ? 1 : 0.78}
      onClick={() => seek(v.time)}
      style={{ cursor: 'pointer' }}
    >
      <title>{timeLabel(v.time) + ' · ' + landing(v.court)}</title>
    </circle>
  )
  const layer = useMemo(() => <g>{dots.map(dot)}</g>, [dots, e, seek])
  return (
    <div className="mx-pitch stack compact">
      <div className="between wrap">
        <b>落點與站位</b>
        <select aria-label="落點區域" value={side} onChange={(ev) => setSide(ev.target.value)}>
          <option value="all">全部落點</option>
          <option value="near">近端落點</option>
          <option value="far">遠端落點</option>
        </select>
      </div>
      <svg viewBox="0 0 60 30" role="img" aria-label="左近右遠，黃點表示彈跳候選">
        <rect x="8" y="5" width="44" height="20" rx=".2" fill="#1f4d4c" />
        <rect x="23" y="5" width="14" height="20" fill="#27625e" />
        {courtLines.map(([x, y, u, v], i) => (
          <line
            key={i}
            x1={52 - y}
            y1={5 + x}
            x2={52 - v}
            y2={5 + u}
            stroke="#bbdad5"
            strokeOpacity=".85"
            strokeWidth={i === 8 ? 0.35 : 0.16}
          />
        ))}
        <g fill="#a1afb9" fontSize="1.55" textAnchor="middle">
          <text x="3.5" y="15">
            近
          </text>
          <text x="56.5" y="15">
            遠
          </text>
        </g>
        {layer}
        {players.map(
          (p) =>
            p.court && (
              <g key={p.id} opacity={p.opacity}>
                <circle
                  {...plot(p.court)}
                  r={1.24}
                  strokeWidth=".26"
                  fill={colors[p.id]}
                  stroke={p.id === selected ? 'white' : '#101819'}
                />
                <text
                  x={52 - p.court.y}
                  y={5.48 + p.court.x}
                  fontSize="1.28"
                  fontWeight="700"
                  textAnchor="middle"
                  fill="#111"
                >
                  {code(p.id)}
                </text>
              </g>
            ),
        )}
      </svg>
      <div className="between wrap">
        <small>● {dots.length} 個落點候選 · 點選回看</small>
        <b>{speed ? speedLabel(speed) : '段速 —'}</b>
      </div>
      {e && <small>{landing(e.court)}</small>}
    </div>
  )
}
