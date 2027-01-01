import { useEffect, useRef, useState, type RefObject } from 'react'
import { ScanSearch } from 'lucide-react'
import { displayedBall, findBall, stillPixels } from './ballAssist'
import type { BallPoint, Pixels } from './matchTypes'
import type { ReviewStill } from './MatchStill'

type Hint = {
  time: number
  file: File
  point?: { x: number; y: number }
  unavailable?: boolean
  first?: boolean
}

export function useBallHint(
  video: RefObject<HTMLVideoElement | null>,
  file: File | undefined,
  time: number,
  playing: boolean,
  active: boolean,
  visible: boolean,
  still: ReviewStill | null | undefined,
  points?: BallPoint[],
) {
  const [enabled, setEnabled] = useState(false)
  const [hint, setHint] = useState<Hint>()
  const initial = useRef<{ file: File; pixels: Pixels; time: number } | undefined>(undefined)
  const tracked = points && displayedBall(points, time)
  useEffect(() => {
    const v = video.current
    initial.current = undefined
    setEnabled(false)
    setHint(undefined)
    if (!v || !file) return
    const capture = () => {
      if (initial.current) return
      try {
        const pixels = stillPixels(v)
        if (pixels) initial.current = { file, pixels, time: v.currentTime }
      } catch {
        /* Report a decode problem only if the user requests a hint. */
      }
    }
    v.addEventListener('loadeddata', capture)
    v.addEventListener('seeked', capture)
    capture()
    return () => {
      v.removeEventListener('loadeddata', capture)
      v.removeEventListener('seeked', capture)
      initial.current = undefined
    }
  }, [file, video])
  const scan = enabled && active && !playing && visible && !tracked
  useEffect(() => {
    const v = video.current
    if (!scan || !v || !file || still === null) return
    let job = 0
    const update = () => {
      cancelAnimationFrame(job)
      job = requestAnimationFrame(() => {
        if (!v.paused || (!still && (v.seeking || Math.abs(v.currentTime - time) > 0.09))) return
        const ref = initial.current
        try {
          const pixels = still ? still.pixels : stillPixels(v)
          if (pixels && ref?.file === file) {
            if (Math.abs(ref.time - time) < 0.001) setHint({ file, time, first: true })
            else setHint({ file, time, point: findBall(pixels, ref.pixels) })
            return
          }
        } catch {
          /* The video remains usable even if pixels cannot be read. */
        }
        setHint({ file, time, unavailable: true })
      })
    }
    v.addEventListener('seeked', update)
    v.addEventListener('loadeddata', update)
    update()
    return () => {
      cancelAnimationFrame(job)
      v.removeEventListener('seeked', update)
      v.removeEventListener('loadeddata', update)
    }
  }, [file, time, scan, video, still])
  const result = scan && hint && hint.file === file && hint.time === time ? hint : undefined
  const point = result?.point
  const message = !enabled
    ? '單打試用。暫停時補找黃綠球，僅供回看。'
    : !visible
      ? '開啟球路圖層即可查看提示。'
      : playing
        ? '暫停後自動找球。'
        : tracked
          ? '已有球路標記，保留原位置。'
          : result?.first
            ? '這一格用來比對背景，請前進幾格。'
            : result?.unavailable
              ? '無法讀取這一格，請移動時間軸。'
              : point
                ? '青色虛線圈是推測球位，不影響計分。'
                : result
                  ? '未找到可信球點，試著前後移動幾格。'
                  : '正在比對畫面…'
  return {
    marker: point && (
      <span
        className="mx-ball-hint"
        aria-hidden="true"
        style={{ left: point.x * 100 + '%', top: point.y * 100 + '%' }}
      />
    ),
    controls: (
      <div className="mx-ball-tools">
        <button
          type="button"
          aria-pressed={enabled}
          onClick={() => {
            setHint(undefined)
            setEnabled(!enabled)
          }}
        >
          <ScanSearch size={17} />
          AI 找球
        </button>
        <small role="status">{message}</small>
      </div>
    ),
  }
}
