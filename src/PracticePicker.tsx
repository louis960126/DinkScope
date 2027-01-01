import { useState, type RefObject } from 'react'
import { practicePoint, type PracticePoint } from './practiceTarget'

// The display and inference frames already share their presentation direction,
// including the clip's optional mirror correction.
export function PracticePicker({
  video,
  mark,
  onPick,
  mirrored = false,
}: {
  video: RefObject<HTMLVideoElement | null>
  mirrored?: boolean
  mark?: PracticePoint
  onPick: (point: PracticePoint) => void
}) {
  const [cursor, move] = useState<PracticePoint>()
  const indicator = cursor ?? mark
  const el = video.current
  return (
    <button
      type="button"
      className="practice-pick"
      aria-label="點選本人胸口，或用方向鍵移動後按 Enter"
      onBlur={() => move(undefined)}
      onKeyDown={(e) => {
        const x = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
        const y = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
        if (!x && !y) return
        e.preventDefault()
        const from = indicator ?? { x: 0.5, y: 0.5 }
        const clamp = (v: number) => Math.max(0, Math.min(1, v))
        move({ x: clamp(from.x + (mirrored ? -x : x) * 0.035), y: clamp(from.y + y * 0.035) })
      }}
      onClick={(e) => {
        if (!el) return
        const point =
          e.detail === 0
            ? (indicator ?? { x: 0.5, y: 0.5 })
            : practicePoint(el.getBoundingClientRect(), el.videoWidth, el.videoHeight, e.clientX, e.clientY)
        if (point) onPick(mirrored && e.detail !== 0 ? { ...point, x: 1 - point.x } : point)
        move(undefined)
      }}
    >
      {indicator && el && (
        <svg aria-hidden="true" viewBox={'0 0 ' + el.videoWidth + ' ' + el.videoHeight}>
          <circle
            cx={indicator.x * el.videoWidth}
            cy={indicator.y * el.videoHeight}
            r={0.04 * Math.min(el.videoHeight, el.videoWidth)}
            fill="#172e2b55"
            stroke="var(--lime)"
            vectorEffect="non-scaling-stroke"
            strokeWidth={3}
          />
        </svg>
      )}
    </button>
  )
}
