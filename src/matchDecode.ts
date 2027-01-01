import type { MatchPause } from './matchPause'
import { readFrameIndex, type AvcSamples } from './frameIndex'
import { seekFrame } from './inference'
import { withFrameReader } from './reader'
import type { Pixels } from './matchTypes'

export function workSurface(width: number, height: number) {
  const ratio = Math.min(1, 1280 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * ratio))
  canvas.height = Math.max(1, Math.round(height * ratio))
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
  const draw = (source: CanvasImageSource) => {
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    return ctx.getImageData(0, 0, canvas.width, canvas.height)
  }
  return {
    canvas,
    draw,
    close: () => {
      canvas.width = canvas.height = 0
    },
  }
}

type Sample = (time: number, image: Pixels, canvas: HTMLCanvasElement) => void
// Feed in decode order. Decoded pictures are delivered in presentation order;
// no queue of raw 1080p frames is kept while CPU inference is in progress.
async function decodeAvc(
  file: Blob,
  avc: AvcSamples,
  start: number,
  end: number,
  signal: AbortSignal,
  draw: (t: number, p: VideoFrame) => void,
  pause?: MatchPause,
) {
  const { codec, description, sizes, offsets, timestamps, sync } = avc
  const config = { codec, description }
  if (!(await VideoDecoder.isConfigSupported(config)).supported) throw Error('Codec')
  let error: unknown
  let outputTime = -1
  const decoder = new VideoDecoder({
    output: (frame) => {
      try {
        const t = frame.timestamp / 1e6
        if (t < outputTime) throw Error('Reordered output')
        outputTime = t
        if (!error && !signal.aborted && t >= start - 1e-7 && t < end) draw(t, frame)
      } catch (e) {
        error = e
      } finally {
        frame.close()
      }
    },
    error: (e) => {
      error = e
    },
  })
  try {
    decoder.configure(config)
    let buf = new Uint8Array(0),
      base = 0,
      first = 0,
      last = 0
    for (let i = 0; i < timestamps.length; i++) {
      if (timestamps[i] < end * 1e6) last = i
      if (sync[i] && timestamps[i] <= start * 1e6) first = i
    }
    for (let i = first; i <= last; i++) {
      if (pause?.paused) await pause.wait(signal)
      signal.throwIfAborted()
      if (error) throw error
      const pos = offsets[i]
      if (pos < base || pos + sizes[i] > base + buf.length) {
        base = pos
        buf = new Uint8Array(await file.slice(pos, pos + Math.max(1024 * 1024, sizes[i])).arrayBuffer())
      }
      const data = buf.subarray(pos - base, pos - base + sizes[i])
      if (data.length !== sizes[i]) throw Error('Sample size')
      const mark = performance.now()
      while (decoder.decodeQueueSize > 5) {
        if (error) throw error
        signal.throwIfAborted()
        if (performance.now() - mark > 15000) throw Error('Slow decoder')
        await new Promise((r) => setTimeout(r, 2))
      }
      decoder.decode(
        new EncodedVideoChunk({ type: sync[i] ? 'key' : 'delta', data, timestamp: timestamps[i] }),
      )
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0))
    }
    await decoder.flush()
    if (error) throw error
  } finally {
    if (decoder.state !== 'closed') decoder.close()
  }
}

export async function readMatch(
  file: Blob,
  video: HTMLVideoElement,
  start: number,
  end: number,
  rate: number,
  signal: AbortSignal,
  sample: Sample,
  pause?: MatchPause,
) {
  const surface = workSurface(video.videoWidth, video.videoHeight)
  let last = -Infinity,
    frames = 0,
    callbackFailed = false
  const accept = (time: number, source: CanvasImageSource) => {
    if (time < start - 1e-7 || time >= end || time - last < 0.96 / rate) return
    try {
      const pixels = surface.draw(source)
      sample(time, pixels, surface.canvas)
      last = time
      frames++
    } catch (e) {
      callbackFailed = true
      throw e
    }
  }
  try {
    let index = await readFrameIndex(file, video.duration, signal, typeof VideoDecoder !== 'undefined').catch(
      () => undefined,
    )
    if (index?.avc) {
      try {
        await decodeAvc(file, index.avc, start, end, signal, accept, pause)
        if (frames && last >= end - Math.max(0.2, 2 / rate)) return { frames, mode: 'WebCodecs' }
      } catch (e) {
        signal.throwIfAborted()
        if (callbackFailed) throw e
      }
    }
    index ??= await readFrameIndex(file, video.duration, signal).catch(() => undefined)
    await withFrameReader(video, signal, async (reader) => {
      const count = index?.seconds.length ?? Math.ceil((end - start) * rate)
      for (let i = 0; i < count; i++) {
        if (pause?.paused) await pause.wait(signal)
        const t = index ? index.seconds[i] : start + i / rate
        if (t >= end) break
        if (t < start - 1e-7 || t - last < 0.96 / rate) continue
        signal.throwIfAborted()
        await seekFrame(reader, t + 1e-6, signal)
        signal.throwIfAborted()
        let actual = t
        if (!index && typeof VideoFrame === 'function') {
          try {
            const frame = new VideoFrame(reader)
            const ts = frame.timestamp / 1e6
            frame.close()
            if (Number.isFinite(ts) && Math.abs(ts - t) < 0.12) actual = ts
          } catch {
            /* a player with no readable timestamp uses its sampling clock */
          }
        }
        accept(actual, reader)
        if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0))
      }
    })
    return { frames, mode: index ? '原片時間表' : '播放器取樣' }
  } finally {
    surface.close()
  }
}
