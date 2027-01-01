import type { MatchCheckpoint } from './matchDraft'
import type { MatchPause } from './matchPause'
import { seekFrame } from './inference'
import { withFrameReader } from './reader'
import { courtFit, findCourt } from './matchCourt'
import { matchTransform as courtTransform, croppedCourt, type Corners } from './court'
import { readMatch, workSurface } from './matchDecode'
import { courtAt, courtSections, ChangedView, zoomSamples, type CourtSample } from './matchViews'
import { createMatchPose } from './matchPose'
import { createPlayerTracker } from './matchPlayers'
import { createBallTracker } from './matchBall'
import { readImpactTimes, type Impact } from './matchAudio'
import { createServeCapture } from './serveCapture'
import { newGuide, type ServeGuide } from './serveGuide'
import type { MatchData, Lineup, MatchFormat, MatchConfig } from './matchTypes'

export type MatchOptions = {
  start: number
  end: number
  format: MatchFormat | 'auto'
  useAudio?: boolean
  followZoom?: boolean
  corners?: Corners
  speed: boolean
}
export type MatchProgress = {
  fraction: number
  phase: string
  time: number
  frames: number
  skipped: number
  format?: MatchFormat
  corners?: Corners
}
export type MatchResult = MatchData & {
  sourceDuration: number
  frames: number
  skipped: number
  mode: string
  speed: boolean
  autoCourt: boolean
  autoFormat: boolean
  impactCount?: number
  camera?: CourtSample[]
  audioStatus?: 'off' | 'long' | 'unavailable' | 'read'
}
type Progress = (value: MatchProgress) => void
export async function autoCorners(video: HTMLVideoElement, start: number, end: number, signal: AbortSignal) {
  return withFrameReader(video, signal, async (reader) => {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const candidates: { corners: Corners; score: number; time: number }[] = []
    const duration = end - start
    const sampled: number[] = []
    for (const relative of [
      0.34,
      2.15,
      7.62,
      ...[0.48, 0.85, 0.15, 0.26, 0.71, 0.56, 0.05, 0.93].map((p) => duration * p),
    ]) {
      const t = start + relative
      if (t >= end || sampled.some((u) => Math.abs(u - t) < 0.08)) continue
      sampled.push(t)
      await seekFrame(reader, t, signal)
      signal.throwIfAborted()
      ctx.drawImage(reader, 0, 0, canvas.width, canvas.height)
      const found = findCourt(ctx.getImageData(0, 0, canvas.width, canvas.height))
      if (found) candidates.push({ ...found, time: t })
      if (
        candidates.length >= 4 &&
        candidates.every((x) => distance(x.corners, candidates[0].corners) < 0.035)
      )
        break
    }
    // Compare visible lines. Small zooms have a much larger effect on
    // extrapolated near corners than on the actual kitchen marks.
    function distance(a: Corners, b: Corners) {
      // A side edge can slide out of view under a small zoom. Keep comparing
      // the same physical intersections even when only one view is cropped.
      const wide = (c: Corners) => c[2].x - c[3].x > 2.6 * (c[1].x - c[0].x)
      const useKitchen = croppedCourt(a) || croppedCourt(b) || (wide(a) && wide(b))
      const visible = (c: Corners) => {
        if (!useKitchen) return c
        const tr = courtTransform(c)!
        return [c[0], c[1], tr.image(20, 29), tr.image(0, 29)]
      }
      const other = visible(b)
      return Math.max(...visible(a).map((p, i) => Math.hypot(p.x - other[i].x, p.y - other[i].y)))
    }
    // Prefer a real sampled frame near the centre of its cluster. Never
    // average corners from different camera angles or lens settings.
    const rank = candidates.map((x) => {
      const nearby = candidates
        .map((v) => ({ time: v.time, d: distance(x.corners, v.corners) }))
        .filter((v) => v.d < 0.042)
      const scatter = nearby.reduce((sum, v) => sum + v.d * v.d, 0) / nearby.length
      const times = nearby.map((v) => v.time)
      const middle = (Math.min(...times) + Math.max(...times)) / 2
      const offCentre = Math.abs(x.time - middle) / duration
      return { ...x, count: nearby.length, quality: x.score - 4 * Math.sqrt(scatter) - 0.25 * offCentre }
    })
    const best = rank.sort((a, b) => b.count - a.count || b.quality - a.quality)[0]
    return best && (best.count >= 2 || (!croppedCourt(best.corners) && best.score > 0.76)) ? best : undefined
  })
}
export async function scanViews(video: HTMLVideoElement, start: number, end: number, signal: AbortSignal) {
  if (end - start < 4 || end - start > 120) return []
  return withFrameReader(video, signal, async (reader) => {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const rows: CourtSample[] = []
    async function frame(time: number) {
      await seekFrame(reader, time, signal)
      signal.throwIfAborted()
      ctx.drawImage(reader, 0, 0, canvas.width, canvas.height)
      const found = findCourt(ctx.getImageData(0, 0, canvas.width, canvas.height))
      if (found && courtTransform(found.corners)) rows.push({ time, corners: found.corners })
    }
    for (let time = start + 0.25; time < end; time += 1) await frame(time)
    const sections = courtSections(rows, start, end)
    // Narrow the boundary of a sustained camera change without assigning blurred
    // transition frames to either side. Never interpolate across a cut.
    if (sections.length > 1) {
      for (let i = 1; i < sections.length; i++) {
        const a = sections[i - 1].samples.at(-1)!.time,
          b = sections[i].samples[0].time
        if (b - a > 3.2) continue
        for (let j = 1; j < 8; j++) await frame(a + ((b - a) * j) / 8)
      }
      return courtSections(
        rows.sort((a, b) => a.time - b.time),
        start,
        end,
      )
    }
    return sections
  })
}
export async function runMatch(
  file: Blob,
  video: HTMLVideoElement,
  options: MatchOptions,
  signal: AbortSignal,
  progress: Progress,
  pause?: MatchPause,
  resume?: MatchCheckpoint,
  ready?: (capture: () => MatchCheckpoint | undefined) => void,
  serveReady?: (guide: ServeGuide) => void,
): Promise<MatchResult> {
  const { start, end } = options
  const duration = video.duration
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !Number.isFinite(duration) ||
    start < 0 ||
    end > duration + 0.001 ||
    end - start < 1 ||
    end - start > 5400
  )
    throw Error('請選擇 1 秒至 90 分鐘的比賽片段。')
  const phase = (label: string, fraction: number) =>
    progress({ time: start, frames: 0, skipped: 0, fraction, phase: label })
  phase('辨識場地與底線', 0.005)
  const views = options.followZoom && !options.corners ? await scanViews(video, start, end, signal) : []
  if (views.length > 1 && !resume) throw new ChangedView(views)
  const camera = views.length === 1 ? zoomSamples(views[0].samples) : undefined
  const found = resume || options.corners ? undefined : await autoCorners(video, start, end, signal)
  const corners =
    resume?.corners ?? options.corners ?? found?.corners ?? camera?.[Math.floor(camera.length / 2)].corners
  const tr = corners && courtTransform(corners)
  if (!corners || !tr) throw Error('找不到穩定的球場四角。請確認四個外角都入鏡，或按「手動定位」後再分析。')
  const config: MatchConfig = {
    width: video.videoWidth,
    height: video.videoHeight,
    format: resume?.format ?? (options.format === 'auto' ? 'doubles' : options.format),
    corners,
  }
  phase('載入球員與姿態模型', 0.018)
  const pose = await createMatchPose(config, signal)
  try {
    signal.throwIfAborted()
    if (!resume && options.format === 'auto') {
      const surface = workSurface(config.width, config.height)
      let repeatedSide = 0,
        pairs = 0,
        checks = 0
      try {
        await withFrameReader(video, signal, async (reader) => {
          for (const u of [
            0.12,
            0.36,
            0.62,
            0.81,
            0.21,
            0.52,
            ...(croppedCourt(corners) ? [0.08, 0.18, 0.29, 0.43, 0.55, 0.74, 0.88] : []),
          ]) {
            const t = start + u * (end - start)
            await seekFrame(reader, t, signal)
            signal.throwIfAborted()
            const pixels = surface.draw(reader)
            const current = courtAt(camera, t, corners)
            const map = courtTransform(current) ?? tr
            if (!options.corners && courtFit(pixels, current) < 0.34) continue
            const sides = [0, 0]
            for (const b of pose.detect(surface.canvas, false, current).boxes) {
              if (b.score < 0.25) continue
              const p = map.project({ x: b.x + b.w * 0.5, y: b.y + b.h })
              if (p && Math.abs(p.y - 22) > 1) sides[+(p.y > 22)]++
            }
            if (sides[0] >= 2) repeatedSide++
            if (sides.some((x) => x >= 2) && Math.min(...sides) > 0) pairs++
            checks++
            if (pairs >= 2) break
          }
        })
      } finally {
        surface.close()
      }
      config.format =
        pairs >= 2 || (croppedCourt(corners) && repeatedSide >= 3) || (checks === 1 && pairs === 1)
          ? 'doubles'
          : 'singles'
    }
    const players = createPlayerTracker(config, resume ? structuredClone(resume.players) : undefined)
    const ball = createBallTracker(config, resume?.points)
    const serves =
      serveReady && !resume && !camera && !croppedCourt(corners)
        ? createServeCapture(corners, config.format)
        : undefined
    const lineups: Lineup[] = resume ? resume.lineups.slice() : []
    const resumedAt = resume ? [...resume.previousBreaks, resume.time] : []
    const scanStart = resume ? resume.time + 0.96 / 30 : start
    let nextPose = resume?.nextPose ?? start,
      frames = resume?.frames ?? 0,
      skipped = resume?.skipped ?? 0,
      latest = -1,
      active = true,
      nextTest = start,
      lastReport = 0
    ready?.(() =>
      latest >= start && latest < end - 0.04 && resumedAt.length < 512
        ? {
            options,
            corners,
            width: config.width,
            height: config.height,
            duration,
            format: config.format,
            frames,
            skipped,
            time: latest,
            nextPose,
            lineups: lineups.slice(),
            points: ball.checkpoint(),
            players: players.checkpoint(),
            previousBreaks: resumedAt,
          }
        : undefined,
    )
    const scan = await readMatch(
      file,
      video,
      scanStart,
      end,
      30,
      signal,
      (time, pixels, canvas) => {
        if (resume && time <= resume.time + 0.03199) return
        latest = time
        frames++
        if (time >= nextTest - 1e-6) {
          nextTest = time + 0.1
          active = !!options.corners || courtFit(pixels, courtAt(camera, time, corners)) > 0.295
        }
        if (!active) skipped++
        else ball.push(time, pixels)
        if (time >= nextPose - 0.0005) {
          nextPose = time + 1 / 6
          serves?.sample(time, pixels)
          if (active) {
            const current = courtAt(camera, time, corners)
            const { people, boxes } = pose.detect(canvas, true, current)
            lineups.push(players.push(time, pixels, people, boxes, current))
          } else lineups.push({ time, players: [] })
        }
        const at = performance.now()
        if (at - lastReport > 170) {
          lastReport = at
          progress({
            fraction: 0.04 + (0.94 * (time - start)) / (end - start),
            time,
            frames,
            skipped,
            phase: '追蹤球員、球拍與球路',
            format: config.format,
            corners,
          })
        }
      },
      pause,
    )
    if (pause?.paused) await pause.wait(signal)
    signal.throwIfAborted()
    if (frames - skipped < 3) throw Error('可讀取的畫面不足，請更換影片。')
    progress({
      fraction: 0.99,
      time: end,
      frames,
      skipped,
      phase: '整理回合與戰術',
      format: config.format,
      corners,
    })
    let peaks: Impact[] | undefined
    const listen = options.useAudio !== false && end - start <= 120
    if (listen) {
      progress({
        fraction: 0.99,
        time: end,
        frames,
        skipped,
        phase: '比對擊球聲與球路',
        format: config.format,
        corners,
      })
      try {
        peaks = await readImpactTimes(file, start, end, signal, duration)
      } catch {
        signal.throwIfAborted()
      }
    }
    if (pause?.paused) await pause.wait(signal)
    signal.throwIfAborted()
    const result = ball.finish(lineups, peaks)
    if (serves && serveReady) {
      const scan = serves.finish()
      if (scan.observations.length) serveReady(newGuide(scan.observations, config.format))
    }
    if (!options.speed || camera || croppedCourt(corners))
      for (const s of result.speeds) {
        delete s.kmh
        delete s.method
      }
    return {
      ...config,
      start,
      end,
      sourceDuration: duration,
      frames,
      skipped,
      mode: scan.mode,
      autoCourt: !options.corners,
      autoFormat: options.format === 'auto',
      audioStatus: options.useAudio === false ? 'off' : !listen ? 'long' : peaks ? 'read' : 'unavailable',
      impactCount: peaks?.length,
      speed: options.speed && !camera && !croppedCourt(corners),
      ...(camera ? { camera } : {}),
      ...(!options.speed ? { retimed: true } : {}),
      ...(resumedAt.length ? { resumedAt } : {}),
      ...result,
      lineups,
    }
  } finally {
    pose.close()
  }
}
