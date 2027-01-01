import type { PoseFrame } from './motion'
import type { Area } from './data'
import { stableTracks } from './tracking'
import { usesAndroidReader, withFrameReader } from './reader'
import { poseFiles } from './practiceFiles'
import { practiceColors, practiceRows, type PracticeObservation, type PracticePick } from './practiceTarget'

export function seekFrame(video: HTMLVideoElement, t: number, signal: AbortSignal) {
  signal.throwIfAborted()
  if (video.readyState >= 2 && !video.seeking && Math.abs(video.currentTime - t) < 0.0001)
    return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => finish(Error('影片解碼逾時，請縮短片段或轉成 H.264 MP4。')), 12000)
    const ready = () => {
      if (!video.seeking && video.readyState >= 2) finish()
    }
    const error = () => finish(Error('影片無法解碼，請改用 H.264 MP4。'))
    const cancel = () => finish(signal.reason)
    function finish(e?: unknown) {
      clearTimeout(timeout)
      video.removeEventListener('seeked', ready)
      video.removeEventListener('loadeddata', ready)
      video.removeEventListener('error', error)
      signal.removeEventListener('abort', cancel)
      if (e) reject(e)
      else resolve()
    }
    video.addEventListener('seeked', ready)
    video.addEventListener('loadeddata', ready)
    video.addEventListener('error', error)
    signal.addEventListener('abort', cancel, { once: true })
    video.currentTime = t
  })
}

export async function estimate(
  video: HTMLVideoElement,
  start: number,
  end: number,
  rate: number,
  area: Area | undefined,
  signal: AbortSignal,
  progress: (fraction: number) => void,
) {
  const rows = await withFrameReader(video, signal, (reader) =>
    infer(reader, start, end, rate, area, signal, progress, 2),
  )
  const frames: PoseFrame[] = rows.map(({ time, people }) => ({
    time,
    landmarks: people.length === 1 ? people[0] : null,
  }))
  return {
    frames: stableTracks(frames, video.videoWidth, video.videoHeight),
    ambiguous: rows.filter((r) => r.people.length > 1).length,
  }
}

export async function observePeople(
  video: HTMLVideoElement,
  start: number,
  end: number,
  rate: number,
  area: Area | undefined,
  signal: AbortSignal,
  progress: (fraction: number) => void,
) {
  return withFrameReader(video, signal, (reader) =>
    infer(reader, start, end, rate, area, signal, progress, 4),
  )
}

export async function observePractice(
  video: HTMLVideoElement,
  start: number,
  end: number,
  flipped: boolean,
  signal: AbortSignal,
  progress: (fraction: number) => void,
  stills?: Map<number, string>,
  target?: PracticePick,
) {
  return withFrameReader(video, signal, (reader) =>
    infer(
      reader,
      start,
      end,
      15,
      undefined,
      signal,
      progress,
      target ? 4 : 2,
      { limit: 640, flipped, practice: true },
      stills,
      target,
    ),
  )
}

async function infer(
  video: HTMLVideoElement,
  start: number,
  end: number,
  rate: number,
  area: Area | undefined,
  signal: AbortSignal,
  progress: (fraction: number) => void,
  numPoses: 2 | 4,
  options = { limit: 960, flipped: false, practice: false },
  stills?: Map<number, string>,
  target?: PracticePick,
) {
  signal.throwIfAborted()
  const { PoseLandmarker } = await import('@mediapipe/tasks-vision')
  const { wasm, model } = await poseFiles()
  signal.throwIfAborted()
  const pose = await PoseLandmarker.createFromOptions(wasm, {
    baseOptions: { ...model, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numPoses,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.55,
  })
  const a = area ?? { x: 0, y: 0, w: 1, h: 1 }
  const sw = video.videoWidth * a.w,
    sh = video.videoHeight * a.h,
    scale = Math.min(1, options.limit / Math.max(sw, sh))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(sw * scale))
  canvas.height = Math.max(1, Math.round(sh * scale))
  const cpu = usesAndroidReader()
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: cpu })!
  const rows: PracticeObservation[] = []
  try {
    if (options.flipped) ctx.setTransform(-1, 0, 0, 1, canvas.width, 0)
    const count = Math.ceil((end - start) * rate - 1e-6)
    for (let i = 0; i < count; i++) {
      const time = start + i / rate
      await seekFrame(video, time, signal)
      signal.throwIfAborted()
      ctx.drawImage(
        video,
        video.videoWidth * a.x,
        video.videoHeight * a.y,
        sw,
        sh,
        0,
        0,
        canvas.width,
        canvas.height,
      )
      const input = cpu ? ctx.getImageData(0, 0, canvas.width, canvas.height) : canvas
      // Keep only practice stills on Android. Use the exact (already flipped)
      // input, never a second video seek. Max 450 previews, 96 KiB each.
      if (options.practice && stills && stills.size < 450) {
        for (const quality of [0.82, 0.55, 0.3]) {
          const jpeg = canvas.toDataURL('image/jpeg', quality)
          if (jpeg.startsWith('data:image/jpeg;base64,')) {
            if (jpeg.length > 96 * 1024) continue
            stills.set(time, jpeg)
          }
          break
        }
      }
      const result = pose.detectForVideo(input, Math.round(1000 * time))
      try {
        const people = result.landmarks.slice(0, numPoses).map((points) =>
          points.map((p) => ({
            x: a.x + p.x * a.w,
            y: a.y + p.y * a.h,
            // Practice uses an uncropped front view. These depth values are
            // transient and never included in general video analysis or exports.
            ...(options.practice ? { z: p.z * a.w } : {}),
            visibility: p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1 ? 0 : p.visibility,
          })),
        )
        rows.push({ time, people, ...(target ? { colors: practiceColors(people, ctx) } : {}) })
      } finally {
        result.close()
      }
      progress((i + 1) / count)
      if (i % 3 === 2) await new Promise((r) => setTimeout(r, 0))
    }
    return options.practice ? practiceRows(rows, canvas.width, canvas.height, target) : rows
  } finally {
    pose.close()
    canvas.width = canvas.height = 0
  }
}
