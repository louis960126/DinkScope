import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { frameAt, readFrameIndex, type FrameIndex } from './frameIndex'
import './frameStep.css'

type Props = {
  file: Blob
  video: HTMLVideoElement | null
  time: number
  duration: number
  jump: (t: number) => void
  pause: () => void
  disabled: boolean
}

function Navigator({
  video,
  time,
  jump,
  disabled,
  index,
}: Pick<Props, 'video' | 'time' | 'jump' | 'disabled'> & {
  index: FrameIndex
}) {
  const [proof, setProof] = useState<{ video: HTMLVideoElement; position: number; pts: number }>()
  const frames = index.seconds
  const position = frameAt(index, time)
  const expected = frames[position]
  const confirmed =
    proof &&
    proof.video === video &&
    proof.position === time &&
    Math.abs(proof.pts - expected) <= 0.000002 &&
    !disabled

  useEffect(() => {
    if (!video || disabled || typeof VideoFrame !== 'function') {
      setProof(undefined)
      return
    }
    let raf = 0
    const clear = () => {
      cancelAnimationFrame(raf)
      setProof(undefined)
    }
    const verify = () => {
      clear()
      raf = requestAnimationFrame(() => {
        if (
          !video.paused ||
          video.seeking ||
          video.readyState < 2 ||
          Math.abs(video.currentTime - time) > 0.000002
        )
          return
        try {
          const frame = new VideoFrame(video)
          const pts = frame.timestamp / 1e6
          frame.close()
          setProof({ video, position: time, pts })
        } catch {
          // Leave the position unverified when the WebView cannot expose the current picture.
        }
      })
    }
    const resetEvents = ['play', 'seeking', 'emptied', 'error']
    const verifyEvents = ['pause', 'seeked', 'loadeddata']
    for (const name of resetEvents) video.addEventListener(name, clear)
    for (const name of verifyEvents) video.addEventListener(name, verify)
    if (video.paused) verify()
    return () => {
      cancelAnimationFrame(raf)
      for (const name of resetEvents) video.removeEventListener(name, clear)
      for (const name of verifyEvents) video.removeEventListener(name, verify)
    }
  }, [video, time, disabled, index])

  function step(direction: number) {
    if (!video || disabled) return
    const target = frames[position + direction]
    // Round into the requested frame, never into its predecessor. Studio owns the only seek.
    if (target !== undefined) jump(Math.ceil(target * 1e6) / 1e6)
  }

  return (
    <div className="frame-step-body">
      <div className="frame-step-position">
        <span>
          第 {position + 1}／{frames.length} 格
        </span>
        <span className="mono">{expected.toFixed(6)} 秒</span>
      </div>
      <div className="frame-step-keys">
        <button
          type="button"
          className="btn"
          disabled={disabled || !video || position === 0}
          onClick={() => step(-1)}
        >
          <ChevronLeft aria-hidden="true" />
          上一影格
        </button>
        <button
          type="button"
          className="btn"
          disabled={disabled || !video || position === frames.length - 1}
          onClick={() => step(1)}
        >
          下一影格
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      <small role="status">
        {index.variable ? '不等間隔' : '等間隔'} ·{' '}
        {confirmed ? (
          <strong>已定位第 {position + 1} 格</strong>
        ) : proof?.video === video && proof?.position === time ? (
          '解碼時間與時間表不同，無法確認影格。'
        ) : (
          '僅顯示時間表位置，尚未核對畫格。'
        )}
      </small>
    </div>
  )
}

export function FrameStep({ file, video, time, duration, jump, pause, disabled }: Props) {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState<{ file: Blob; duration: number; index?: FrameIndex; error?: string }>()
  const current = source?.file === file && source.duration === duration ? source : undefined
  useEffect(() => {
    if (source && !current) setSource(undefined)
  }, [source, current])
  useEffect(() => {
    if (!open || current || !duration || disabled) return
    const controller = new AbortController()
    readFrameIndex(file, duration, controller.signal).then(
      (index) => {
        if (!controller.signal.aborted) setSource({ file, duration, index })
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          const msg =
            error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
              ? error.message
              : '無法讀取原片時間表。'
          setSource({ file, duration, error: msg })
        }
      },
    )
    return () => controller.abort()
  }, [file, duration, open, current, disabled])
  return (
    <details
      className="frame-step"
      onToggle={(event) => {
        const next = event.currentTarget.open
        setOpen(next)
        if (next && !disabled) pause()
      }}
    >
      <summary>原片逐格</summary>
      {open &&
        (current?.index ? (
          <Navigator video={video} time={time} disabled={disabled} jump={jump} index={current.index} />
        ) : (
          <small role="status">
            {current?.error
              ? current.error + '仍可使用前一取樣、後一取樣。'
              : disabled || !duration
                ? '請等影片準備完成。'
                : '正在讀取原片時間表…'}
          </small>
        ))}
    </details>
  )
}
