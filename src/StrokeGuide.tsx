import { useEffect, useId, useState } from 'react'
import { formNames, isDink, type FormStroke as Stroke } from './strokeReference'
import { portrait } from './coachPortrait'
import { stanceNames, type ForehandStance } from './forehandStance'
import './strokeGuide.css'

type Point = [number, number]
type Pose = { turn: number; pelvis: number }
type Axis = [Point, Point]
// The net is below the player in the overhead view. A positive turn brings
// the paddle side closer. The front view shows the same depth, foreshortened.
function axis(x: number, y: number, radius: number, turn: number, depth: number): Axis {
  const dx = radius * Math.cos(turn)
  const dy = depth * Math.sin(turn)
  return [
    [x - dx, y + dy],
    [x + dx, y - dy],
  ]
}
const shoulderColor = '#77f5e6',
  hipColor = '#ffc27d'

// Keep the actual joint centres fixed when the arm crosses the torso.
// The wrist halo and an outlined joint occupy 8.2 + 4.5 SVG units.
function markerScale([x, y]: Point, [wx, wy]: Point) {
  return Math.min(1, Math.hypot(x - wx, y - wy) / (8.2 + 4.5 + 1))
}

function JointLine({
  line,
  color,
  name,
  turn = 0,
  top = false,
  wrist,
}: {
  line: Axis
  color: string
  name: string
  turn?: number
  top?: boolean
  wrist?: Point
}) {
  const d = `M${line[0]}L${line[1]}`
  const [x, y] = line[turn > 0 ? 0 : 1]
  const emphasis = Math.min(1, (Math.abs(turn) - 0.4) * 3)
  return (
    <g className={name} fill={color} stroke="#0a2831" strokeLinecap="round">
      <path d={d} strokeWidth={top ? 7 : 5.4} opacity=".82" />
      <path d={d} stroke={color} strokeWidth={top ? 3.8 : 2.6} />
      {line.map((point, i) => {
        const size = wrist ? markerScale(point, wrist) : 1
        return (
          <circle key={i} cx={point[0]} cy={point[1]} r={top ? 4.4 : 3.7 * size} strokeWidth={1.6 * size} />
        )
      })}
      {emphasis > 0 && (
        <g className="sg-leading-shoulder" opacity={emphasis}>
          <circle cx={x} cy={y} r="9.4" fill={color} fillOpacity=".3" stroke="none" />
          <circle cx={x} cy={y} r="6.3" stroke="#f5fffe" fill="none" strokeWidth="2.1" />
        </g>
      )}
    </g>
  )
}

// Match the front-view left/right orientation, including for left-handers.
// Keep lettering outside the mirror transform.
export function TurnPlane({ turn, pelvis, left }: { turn: number; pelvis: number; left: boolean }) {
  const shoulders = axis(0, 0, 28, turn, 28)
  const hips = axis(0, 0, 16, pelvis, 16)
  return (
    <>
      <circle r="34" fill="#091d24" stroke="#426565" strokeWidth="1.4" />
      <path d="M-32 0H32M0-32V32" stroke="#49716f" strokeDasharray="3 4" />
      <g transform={left ? 'scale(-1 1)' : undefined}>
        <JointLine line={shoulders} color={shoulderColor} turn={turn} name="sg-overhead-shoulders" top />
        <JointLine line={hips} color={hipColor} name="sg-overhead-hips" top />
        <g transform={`rotate(${(-turn * 180) / Math.PI})`}>
          <path d="M-5 9L0 16L5 9" fill="#e2f9f3" stroke="#091d24" strokeWidth="1.5" />
          <circle r="8.8" fill="#29454c" stroke="#d8e9ec" strokeWidth="1.6" />
        </g>
      </g>
    </>
  )
}
function Overhead({ pose, left }: { pose: Pose; left: boolean }) {
  return (
    <g
      className="sg-overhead"
      transform={`translate(${left ? 48 : 302} 220)`}
      textAnchor="middle"
      fontWeight="600"
    >
      <text y="-39" fill="#c0d8d6" fontSize="17">
        俯視示意
      </text>
      <TurnPlane turn={pose.turn} pelvis={pose.pelvis} left={left} />
      <path d="M-39 43H-20M20 43H39M-39 39V47M39 39V47" stroke="#83b4af" strokeWidth="2" />
      <text y="49" fill="#d2eeea" fontSize="18">
        球網
      </text>
    </g>
  )
}

function direction(stroke: Stroke, hand: Props['hand'], stage: number, stance: ForehandStance) {
  if (stage === 0) return stroke === 'serve' ? '持拍手靠近身體中線' : '手腕抬到腰和胸之間'
  if (stage === 2) {
    if (stroke === 'forehand')
      return stance === 'step'
        ? (hand === 'right' ? '左腳' : '右腳') + '往前，身前擊球'
        : '雙腳分開，身前擊球'
    if (stroke === 'serve') return '低於腰部，往上帶'
    if (isDink(stroke)) return '在身前接球，手腕穩住'
    return stroke === 'backhand' ? '跨步，在身前擊球' : '看球，在身前擊球'
  }
  if (isDink(stroke)) return stage === 1 ? '朝前，小幅拉拍' : '在身前輕推'
  if (stroke === 'serve') return stage === 1 ? '手放低，重心穩住' : '髖部帶動送拍'
  if (stage === 3) return '送拍後順勢轉回'
  const leftNear = (stroke === 'forehand') === (hand === 'right')
  return (leftNear ? '左肩' : '右肩') + '朝向來球'
}

export function Illustration({
  stroke,
  hand,
  stage,
  forehandStance = 'open',
  progress = 0,
}: Omit<Props, 'onStage'> & { progress?: number }) {
  // Snap all cues together. A blended limb position between two drawings
  // would suggest a precise tracked movement that we have not measured.
  const frame = Math.min(3, stage + Number(progress >= 0.5))
  const pose = portrait(stroke, frame, forehandStance)
  const variant = stroke === 'forehand' ? stanceNames[forehandStance] : ''
  const matte = stroke === 'forehand' && forehandStance === 'open'
  const wristScale = Math.min(...[...pose.shoulders, ...pose.hips].map((p) => markerScale(p, pose.wrist)))
  const clip = useId()
  const left = hand === 'left'
  const leading = Math.abs(pose.turn) > 0.4 ? '白圈標出靠前的肩膀。' : ''
  return (
    <svg
      className="sg-player"
      viewBox="0 0 350 278"
      role="img"
      data-stage={stage}
      data-stroke={stroke}
      data-stance={stroke === 'forehand' ? forehandStance : undefined}
      data-pose={frame}
      aria-label={`${left ? '左手' : '右手'}${formNames[stroke]}${variant}，AI 正面分解圖及俯視示意。水綠色是肩線，橘色是髖線，黃綠圈是手腕。${leading}${direction(stroke, hand, frame, forehandStance)}`}
    >
      <defs>
        {matte && (
          <filter id={clip + '-matte'} colorInterpolationFilters="sRGB">
            <feComponentTransfer>
              <feFuncA type="linear" slope="1.55" intercept="-0.55" />
            </feComponentTransfer>
          </filter>
        )}
        <clipPath id={clip}>
          {pose.windows.map(([x, y, width, height]) => (
            <rect key={y} x={x} y={y} width={width} height={height} />
          ))}
        </clipPath>
      </defs>
      <g className="sg-athlete" transform={left ? 'translate(350 0) scale(-1 1)' : undefined}>
        <ellipse cx="164" cy="259" rx="88" ry="8" fill="#021113" opacity=".59" />
        <g transform={pose.transform} clipPath={`url(#${clip})`}>
          <image
            className="sg-portrait"
            filter={matte ? `url(#${clip}-matte)` : undefined}
            href={pose.sheet.image}
            width={pose.sheet.width}
            height={pose.sheet.height}
          />
        </g>
        <JointLine
          name="sg-shoulders"
          color={shoulderColor}
          line={pose.shoulders}
          turn={pose.turn}
          wrist={pose.wrist}
        />
        <JointLine name="sg-hips" color={hipColor} line={pose.hips} wrist={pose.wrist} />
        <g className="sg-wrist" transform={`translate(${pose.wrist}) scale(${wristScale})`}>
          <circle r="8.2" fill="#132b23" opacity=".62" />
          <circle r="6.2" fill="none" stroke="#ceff6d" strokeWidth="2.4" />
          <circle r="2.5" fill="#ceff6d" />
        </g>
      </g>
      <Overhead pose={pose} left={left} />
    </svg>
  )
}

type Props = {
  stroke: Stroke
  hand: 'left' | 'right'
  stage: number
  forehandStance?: ForehandStance
  onStage: (i: number) => void
  onInteract?: () => void
}
export function StrokeGuide({ stroke, hand, stage, onStage, onInteract, forehandStance = 'open' }: Props) {
  const [playing, setPlaying] = useState(false)
  const short = isDink(stroke)
  const keyRight = (stroke === 'backhand' || stroke === 'backDink') === (hand === 'right')
  const labels = ['預備', short ? '小幅拉拍' : stroke === 'serve' ? '手放低' : '拉拍', '擊球', '送拍']
  useEffect(() => setPlaying(false), [hand, stroke, forehandStance])
  useEffect(() => {
    if (!playing || stage === 3) return
    const timer = window.setTimeout(
      () => {
        if (stage === 2) setPlaying(false)
        onStage(stage + 1)
      },
      stage === 2 ? 900 : 1250,
    )
    return () => clearTimeout(timer)
  }, [playing, stage, onStage])
  function select(i: number) {
    setPlaying(false)
    onStage(i)
  }
  const label = playing ? '停止示範' : '播放示範'
  return (
    <div className="stroke-guide">
      <div className="sg-canvas">
        <div className="sg-keys" data-right={keyRight}>
          <span className="sg-key">{hand === 'right' ? '右' : '左'}手腕</span>
          <span className="sg-credit">AI 分解圖</span>
        </div>
        <Illustration stroke={stroke} hand={hand} stage={stage} forehandStance={forehandStance} />
      </div>
      <div className="sg-orientation">
        <span style={{ color: shoulderColor }}>肩線</span>
        <span style={{ color: hipColor }}>髖線</span>
        <strong>{direction(stroke, hand, stage, forehandStance)}</strong>
      </div>
      <div className="sg-controls" role="group" aria-label="示範動作拆解">
        <button
          type="button"
          className="sg-play"
          aria-label={label}
          title={label}
          onClick={() => {
            onInteract?.()
            if (playing) select(stage)
            else {
              if (stage === 3) onStage(0)
              setPlaying(true)
            }
          }}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            {playing ? (
              <rect x="4" y="4" width="12" height="12" rx="2" />
            ) : (
              <path d="M5 3Q5 1 7 2L18 9Q19 10 18 11L7 18Q5 19 5 17Z" />
            )}
          </svg>
        </button>
        {labels.map((text, i) => (
          <button
            key={i}
            type="button"
            className="sg-step"
            aria-pressed={stage === i}
            onClick={() => {
              onInteract?.()
              select(i)
            }}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}
