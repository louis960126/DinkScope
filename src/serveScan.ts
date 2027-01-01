import { croppedCourt, type Corners } from './court'
import { agreeServeCourt, serveCourtCandidate } from './serveCourt'
import { readMatch, workSurface } from './matchDecode'
import { seekFrame } from './inference'
import { withFrameReader } from './reader'
import { autoCorners, type MatchOptions, type MatchProgress, type MatchResult } from './matchRun'
import type { MatchPause } from './matchPause'
import { createServeCapture } from './serveCapture'
import { newGuide } from './serveGuide'

// Transitions and title cards commonly occupy the first few seconds of a
// broadcast. If the standard locator fails, sample later shots for consensus.
async function locate(v: HTMLVideoElement, start: number, end: number, signal: AbortSignal) {
  const usual = await autoCorners(v, start, end, signal)
  if (usual && usual.count >= 2 && !croppedCourt(usual.corners)) return usual.corners
  const surface = workSurface(v.videoWidth, v.videoHeight)
  const candidates: Corners[] = []
  try {
    return await withFrameReader(v, signal, async (reader) => {
      // Start with the centre of each interval. Long broadcasts can have
      // very few wide shots, so revisit the intervals at their quarter points.
      const offsets = [0.5, 0.25, 0.75]
      const attempts = 18 + Math.min(36, Math.floor((end - start) / 30))
      for (let i = 0; i < attempts; i++) {
        const offset = offsets[Math.floor(i / 18)]
        const time = start + ((end - start) * (((i * 7) % 18) + offset)) / 18
        await seekFrame(reader, time, signal)
        signal.throwIfAborted()
        const r = serveCourtCandidate(surface.draw(reader))
        if (!r) continue
        if (agreeServeCourt(candidates, r.corners)) return r.corners
        candidates.push(r.corners)
      }
      return usual && usual.count >= 2 ? usual.corners : undefined
    })
  } finally {
    surface.close()
  }
}

export async function runServeScan(
  file: Blob,
  video: HTMLVideoElement,
  options: MatchOptions,
  signal: AbortSignal,
  progress: (p: MatchProgress) => void,
  pause?: MatchPause,
  capture: typeof createServeCapture = createServeCapture,
) {
  const { start, end, format } = options
  if (format === 'auto') throw Error('請先在賽制選擇單打或雙打。')
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end > video.duration + 0.001 ||
    end - start < 1 ||
    end - start > 5400
  )
    throw Error('請選擇 1 秒至 90 分鐘的比賽。')
  progress({ phase: '比對球場底線', fraction: 0.01, time: start, frames: 0, skipped: 0 })
  const corners = options.corners ?? (await locate(video, start, end, signal))
  if (!corners) throw Error('找不到穩定的球場，請在全場主鏡手動標出四角。')
  signal.throwIfAborted()
  const scanner = capture(corners, format)
  let last = 0,
    frames = 0
  const scan = await readMatch(
    file,
    video,
    start,
    end,
    6,
    signal,
    (time, img) => {
      scanner.sample(time, img)
      frames++
      const now = performance.now()
      if (now - last > 175) {
        progress({
          phase: '尋找發球與重播',
          time,
          frames,
          skipped: frames - scanner.visible,
          format,
          corners,
          fraction: 0.04 + (0.93 * (time - start)) / (end - start),
        })
        last = now
      }
    },
    pause,
  )
  signal.throwIfAborted()
  const raw = scanner.finish()
  if (raw.frames < 3 || raw.visible < 8) throw Error('底線主鏡太少，請先核對場地四角和影片範圍。')
  const result: MatchResult = {
    format,
    corners,
    start,
    end,
    sourceDuration: video.duration,
    width: video.videoWidth,
    height: video.videoHeight,
    mode: '發球掃描 · ' + scan.mode,
    frames: raw.frames,
    skipped: raw.frames - raw.visible,
    autoCourt: !options.corners,
    autoFormat: false,
    speed: false,
    points: [],
    events: [],
    speeds: [],
    lineups: [],
    ...(!options.speed ? { retimed: true } : {}),
  }
  const guide = newGuide(raw.observations, format)
  return { result, guide }
}
