type Range = { start: number; end: number }
class HighlightError extends Error {}

const unsupported = '此裝置無法在本機輸出精華，請改用支援影片編碼的瀏覽器或 Windows 版。'
const unavailable = '無法讀取本機原片。請重新選取可播放的影片。'
const failed = '無法完成精華影片。請保持畫面開啟、縮短片段或改用較低解析度的原片。'
const cancelled = () => new DOMException('已取消精華輸出。', 'AbortError')

function supportedFormats() {
  if (
    typeof document === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function' ||
    typeof VideoFrame !== 'function'
  )
    return []
  const player = document.createElement('video')
  return ['video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp8', 'video/mp4'].filter(
    (type) => MediaRecorder.isTypeSupported(type) && player.canPlayType(type),
  )
}

export function supportsHighlights(): boolean {
  return supportedFormats().length > 0
}

/** Keeps the original player, its position and all UI layers out of the recording. */
export async function renderHighlights(
  video: HTMLVideoElement,
  ranges: readonly Range[],
  signal: AbortSignal,
  progress: (n: number) => void,
): Promise<Blob> {
  if (signal.aborted) throw cancelled()
  const formats = supportedFormats()
  if (!formats.length) throw Error(unsupported)
  const { currentSrc: src, duration, videoWidth, videoHeight } = video
  if (
    !/^(blob:|capacitor:\/\/localhost\/_capacitor_file_\/)/.test(src) ||
    !Number.isFinite(duration) ||
    !videoWidth ||
    !videoHeight
  )
    throw Error(unavailable)
  if (!ranges.length) throw Error('請先選取要輸出的片段。')
  const cuts = ranges.map(({ start, end }) => {
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end > duration + 0.001 ||
      end <= start
    )
      throw Error('精華片段的起點與終點必須在原片內，且終點須晚於起點。')
    if (Math.min(duration, end) - start < 0.25 - 1e-6) throw Error('每段精華至少需要 0.25 秒。')
    return { start, end: Math.min(duration, end) }
  })
  const length = cuts.reduce((sum, cut) => sum + cut.end - cut.start, 0)
  if (length > 90.000001) throw Error('精華總長不可超過 90 秒，請減少選取的片段。')

  const player = document.createElement('video')
  player.muted = true
  player.playsInline = true
  player.preload = 'auto'
  const canvas = document.createElement('canvas')
  const scale = Math.min(
    1,
    1280 / Math.max(videoWidth, videoHeight),
    Math.sqrt((1280 * 720) / (videoWidth * videoHeight)),
  )
  canvas.width = Math.max(2, 2 * Math.round((videoWidth * scale) / 2))
  canvas.height = Math.max(2, 2 * Math.round((videoHeight * scale) / 2))
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw Error(unsupported)

  const task = new AbortController()
  const stop = (message: string) => task.abort(Error(message))
  const cancel = () => task.abort(cancelled())
  const hidden = () => {
    if (document.hidden) stop('切換到背景已中止精華輸出，請回到前景重新輸出。')
  }
  const parts: Blob[] = []
  let stream: MediaStream | undefined
  let recorder: MediaRecorder | undefined
  let outputURL = ''
  let raf = 0
  let timeout = 0
  function watchdog() {
    clearTimeout(timeout)
    timeout = window.setTimeout(() => stop('影片讀取或編碼逾時，請縮短片段後重試。'), 12000)
  }
  // Each wait owns at most one abort listener, including during finalisation.
  function wait(start: (done: () => void) => void) {
    task.signal.throwIfAborted()
    watchdog()
    return new Promise<void>((resolve, reject) => {
      const abort = () => reject(task.signal.reason)
      task.signal.addEventListener('abort', abort, { once: true })
      start(() => {
        task.signal.removeEventListener('abort', abort)
        resolve()
      })
    })
  }

  signal.addEventListener('abort', cancel, { once: true })
  document.addEventListener('visibilitychange', hidden)
  player.onerror = () => stop(unavailable)
  try {
    hidden()
    progress(0)
    await wait((done) => {
      player.onloadedmetadata = done
      player.src = src
    })
    player.onloadedmetadata = null
    stream = canvas.captureStream(30)
    for (const mimeType of formats) {
      try {
        recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3500000 })
        break
      } catch {
        // A platform may advertise a container without an encoder for this resolution.
      }
    }
    if (!recorder) throw new HighlightError(unsupported)
    const writer = recorder
    writer.ondataavailable = ({ data }) => {
      if (data.size) parts.push(data)
    }
    writer.onerror = () => stop(failed)
    writer.onstop = () => stop(failed)
    let elapsed = 0
    for (const { start, end } of cuts) {
      await wait((done) => {
        player.onseeked = done
        player.currentTime = start
        if (!player.seeking && player.readyState >= 2 && player.currentTime === start) done()
      })
      player.onseeked = null
      await wait((done) => void player.play().then(done, () => stop(unavailable)))
      await wait((done) => {
        let started: number | undefined
        let last = -1
        const tick = () => {
          if (task.signal.aborted) return
          try {
            const t = player.currentTime
            if (player.ended || t >= end) {
              player.pause()
              if (started === undefined) return stop('片段內沒有可用畫格，請延長片段或更換原片。')
              // If seeking landed before the first eligible PTS, hold only the last
              // accepted picture for the missing fraction of a frame.
              if (performance.now() - started + 10 < (end - start) * 1000) {
                ctx.drawImage(canvas, 0, 0)
                raf = requestAnimationFrame(tick)
                return
              }
              writer.pause()
              done()
              return
            }
            if (!player.seeking && player.readyState >= 2 && t >= start) {
              // Seeking can leave an earlier frame on screen. Read and draw the same
              // immutable decoded frame, never a second live read from the video.
              const frame = new VideoFrame(player)
              try {
                const pts = frame.timestamp / 1e6
                if (pts >= start && pts < end) {
                  ctx.drawImage(frame, 0, 0, canvas.width, canvas.height)
                  if (started === undefined) {
                    started = performance.now()
                    if (writer.state === 'inactive') writer.start()
                    else writer.resume()
                  }
                }
              } finally {
                frame.close()
              }
              if (t > last + 0.08) {
                last = t
                watchdog()
                progress(Math.min(0.99, (elapsed + t - start) / length))
              }
            }
            if (!task.signal.aborted) raf = requestAnimationFrame(tick)
          } catch {
            stop(failed)
          }
        }
        tick()
      })
      elapsed += end - start
    }
    await wait((done) => {
      writer.onstop = done
      writer.stop()
    })
    const type = (parts[0]?.type || writer.mimeType).split(';')[0].toLowerCase()
    if (!parts.length || !['video/mp4', 'video/webm'].includes(type)) throw new HighlightError(failed)
    const blob = new Blob(parts, { type })
    outputURL = URL.createObjectURL(blob)
    await wait((done) => {
      player.onloadeddata = done
      player.src = outputURL
    })
    task.signal.throwIfAborted()
    if (
      !player.videoWidth ||
      !(player.duration > 0) ||
      !Number.isFinite(player.duration) ||
      Math.abs(player.duration - length) > Math.max(0.35, length * 0.04)
    )
      throw new HighlightError('精華影片的長度有誤，請關閉其他播放程式或減少片段後重試。')
    progress(1)
    task.signal.throwIfAborted()
    return blob
  } catch (error) {
    if (task.signal.aborted) throw task.signal.reason
    if (error instanceof HighlightError) throw error
    throw Error(failed)
  } finally {
    clearTimeout(timeout)
    cancelAnimationFrame(raf)
    signal.removeEventListener('abort', cancel)
    document.removeEventListener('visibilitychange', hidden)
    if (recorder) {
      recorder.onstop = recorder.onerror = recorder.ondataavailable = null
      if (recorder.state !== 'inactive') recorder.stop()
    }
    stream?.getTracks().forEach((track) => track.stop())
    player.onerror = player.onloadedmetadata = player.onloadeddata = player.onseeked = null
    player.pause()
    player.removeAttribute('src')
    player.load()
    if (outputURL) URL.revokeObjectURL(outputURL)
    canvas.width = canvas.height = 0
  }
}
