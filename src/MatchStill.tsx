import { Capacitor } from '@capacitor/core'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { withFrameReader } from './reader'
import { seekFrame } from './inference'
import { stillPixels } from './ballAssist'
import type { Pixels } from './matchTypes'

export type ReviewStill = { file: File; time: number; pixels?: Pixels }

// Some WebViews report a completed seek on the display surface while drawImage
// still returns the last texture. Read the paused picture from a detached player,
// just as for match analysis. Dispose the decoder before the next seek or playback.
export function useMatchStill(
  video: RefObject<HTMLVideoElement | null>,
  file: File | undefined,
  time: number,
) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [shot, setShot] = useState<ReviewStill>()
  const needed = Capacitor.getPlatform() === 'android' && !!file
  useEffect(() => {
    const v = video.current,
      c = canvas.current
    setShot(undefined)
    if (!needed || !file || !v || !c) return
    const op = new AbortController()
    const { signal } = op
    const handle = window.setTimeout(() => {
      if (!v.paused || signal.aborted) return
      void withFrameReader(v, signal, async (reader) => {
        if (reader === v) throw Error('No independent reader')
        await seekFrame(reader, Math.min(time, Math.max(0, reader.duration - 0.001)), signal)
        if (signal.aborted || !v.paused) return
        const s = Math.min(1, 1280 / Math.max(reader.videoWidth, reader.videoHeight))
        c.width = Math.max(1, Math.round(reader.videoWidth * s))
        c.height = Math.max(1, Math.round(reader.videoHeight * s))
        const context = c.getContext('2d', { alpha: false })
        if (!context) throw Error('Canvas unavailable')
        context.drawImage(reader, 0, 0, c.width, c.height)
        setShot({ file, time, pixels: stillPixels(reader) })
      }).catch(() => {
        if (!signal.aborted) setShot({ file, time })
      })
    }, 125)
    return () => {
      clearTimeout(handle)
      op.abort()
    }
  }, [needed, file, time, video])
  const current = needed && shot?.file === file && shot?.time === time ? shot : undefined
  return {
    still: needed ? (current ?? null) : undefined,
    layer: needed && (
      <canvas
        aria-hidden
        ref={canvas}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          visibility: current?.pixels ? 'visible' : 'hidden',
        }}
      />
    ),
  }
}
