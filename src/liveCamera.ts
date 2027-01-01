import { Capacitor } from '@capacitor/core'
import { poseFiles } from './practiceFiles'
import { cameraError } from './cameraChecks'
import { createCoach, observe, type Setup, type Guidance, type Reading } from './liveCoach'
import type { BeatKey, RhythmMode } from './swingRhythm'
import type { CueId } from './coachCues'
import { guidedClosing } from './guidedSet'
import { armPosition, isDink, type FormStroke } from './strokeReference'
import { createStrokeCoach, type FormStats } from './strokeCoach'
import {
  cornerPose,
  practiceColors,
  practiceTracker,
  type PracticePoint,
  type TrackStatus,
} from './practiceTarget'

export type Session = Setup & {
  front: boolean
  seconds: number
  interval: number
  stroke?: FormStroke
  five?: boolean
  guided?: boolean
  rhythm?: RhythmMode
  stance?: boolean
}
export const fiveLimit = 180
export type LiveFrame = {
  reading: Reading
  width: number
  height: number
  guidance: Guidance
  form?: FormStats
  remaining: number
  corrections: number
  targetStatus?: TrackStatus
  excluded?: boolean
  elapsed: number
}
export type LiveEvents = {
  open: () => void
  frame: (frame: LiveFrame) => void
  cue: (cue: CueId) => void
  beat?: (key: BeatKey) => void
  speaking?: () => boolean
  target?: () => PracticePoint | undefined
  stop: (error?: string, goalReached?: boolean, closing?: CueId[]) => void
}
async function createPose(signal: AbortSignal) {
  const { PoseLandmarker } = await import('@mediapipe/tasks-vision')
  signal.throwIfAborted()
  const { wasm, model } = await poseFiles()
  signal.throwIfAborted()
  return PoseLandmarker.createFromOptions(wasm, {
    baseOptions: { ...model, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numPoses: 2,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.55,
  })
}

// Own the camera, inference loop and wake lock together. Every asynchronous
// boundary checks the session's signal, including a late permission grant.
export async function runCamera(
  video: HTMLVideoElement,
  options: Session,
  events: LiveEvents,
  signal: AbortSignal,
) {
  let stream: MediaStream | undefined, pose: Awaited<ReturnType<typeof createPose>> | undefined
  let timer: number | undefined, watchdog: number | undefined, lock: WakeLockSentinel | undefined
  let failure = 'camera'
  function stop(note?: string) {
    if (!signal.aborted) events.stop(note)
  }
  function release() {
    clearTimeout(timer)
    clearTimeout(watchdog)
    for (const track of stream?.getTracks() ?? []) track.stop()
    if (video.srcObject === stream) {
      video.pause()
      video.srcObject = null
    }
    pose?.close()
    void lock?.release().catch(() => {})
  }
  signal.addEventListener('abort', release, { once: true })
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: options.front ? 'user' : 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    })
    if (signal.aborted) {
      release()
      return
    }
    if (document.hidden) return stop('已切到背景，相機已關閉。')
    const track = stream.getVideoTracks()[0]
    if (!track || track.readyState !== 'live') return stop('相機未啟動，請確認鏡頭可用。')
    const ended = () => stop('相機已中斷，請重新開始。')
    track.addEventListener('ended', ended, { signal })
    video.addEventListener('error', ended, { signal })
    watchdog = window.setTimeout(() => stop('相機或動作模型啟動逾時，請重新開始。'), 24000)
    video.muted = true
    video.srcObject = stream
    await video.play()
    if (signal.aborted) return
    failure = 'pose'
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    if (!ctx) throw Error('canvas')
    pose = await createPose(signal)
    if (signal.aborted) {
      pose.close()
      return
    }
    clearTimeout(watchdog)
    if (document.hidden) return stop('已切到背景，相機已關閉。')
    void navigator.wakeLock
      ?.request('screen')
      .then((l) => {
        if (signal.aborted) return l.release()
        lock = l
      })
      .catch(() => {})
    const cpu = Capacitor.getPlatform() === 'android'
    const step = createCoach(options.drill, options.interval)
    const five = !!(options.stroke && options.five)
    const guided = five && !!options.guided
    let strokeStep = options.stroke
      ? createStrokeCoach(options.stroke, options.interval, 'live', guided, options.rhythm)
      : undefined
    const stance = !!options.stance && isDink(options.stroke)
    const limit = five ? fiveLimit : options.seconds
    let opened = performance.now() / 1000
    let activeTarget: PracticePoint | undefined
    let follow: ReturnType<typeof practiceTracker> | undefined
    let started: number | undefined,
      lastFrame = opened,
      lastMedia = -1,
      lastMs = -1,
      corrections = 0
    const firstRatio = video.videoWidth / video.videoHeight
    events.open()
    const openingCue = guided
      ? stance
        ? 'guidedFull'
        : 'guidedStart'
      : stance
        ? five
          ? 'stanceFive'
          : 'stanceStart'
        : five
          ? 'fiveStart'
          : strokeStep
            ? 'startForm'
            : 'ready'
    events.cue(openingCue)
    function sample() {
      if (signal.aborted) return
      if (document.hidden) return stop('已切到背景，相機已關閉。')
      const ms = performance.now(),
        now = ms / 1000
      if (started !== undefined && now - started >= limit) return stop()
      if (started === undefined && now - opened >= 90)
        return stop('尚未取得穩定的預備姿勢。請確認取景，再開始一組。')
      const w = video.videoWidth,
        h = video.videoHeight
      try {
        if (w && h && video.readyState >= 2 && video.currentTime !== lastMedia) {
          if (Math.abs(w / h - firstRatio) > 0.05) return stop('鏡頭方向已改變。請固定手機後重新開始。')
          lastMedia = video.currentTime
          lastFrame = now
          const scale = Math.min(1, 640 / Math.max(w, h))
          const width = Math.round(w * scale),
            height = Math.round(h * scale)
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width
            canvas.height = height
          }
          ctx!.drawImage(video, 0, 0, width, height)
          lastMs = Math.max(Math.floor(ms), lastMs + 1)
          const result = pose!.detectForVideo(cpu ? ctx!.getImageData(0, 0, width, height) : canvas, lastMs)
          let reading: Reading
          let guidance: Guidance
          let form: FormStats | undefined
          let targetStatus: TrackStatus | undefined
          let excluded = false
          try {
            const people = result.landmarks.filter((p) => !cornerPose(p))
            excluded = people.length < result.landmarks.length
            if (strokeStep && options.stroke) {
              const point = events.target?.()
              if (point !== activeTarget) {
                activeTarget = point
                follow = point ? practiceTracker(point, width, height) : undefined
                // A new subject must not inherit a neutral pose, a pending
                // verdict or any completed attempts from their predecessor.
                strokeStep = createStrokeCoach(
                  options.stroke,
                  options.interval,
                  'live',
                  guided,
                  options.rhythm,
                )
                started = undefined
                opened = now
                events.cue(openingCue)
              }
              const selected = follow?.(people, now, practiceColors(people, ctx!))
              targetStatus = selected?.status
              const poses = selected ? (selected.index === undefined ? [] : [people[selected.index]]) : people
              const arm = armPosition(options.hand, poses, width, height, stance)
              const review = strokeStep(arm, now, !!events.speaking?.())
              if (review.beat) events.beat?.(review.beat)
              reading = arm
              guidance = review
              form = review.form
            } else {
              reading = observe(options, people, width, height)
              guidance = step(reading, now)
            }
          } finally {
            result.close()
          }
          if (guidance.status === 'ready') started = now
          if (guidance.cue) {
            if (!form && guidance.status === 'correct') corrections++
            events.cue(guidance.cue)
          }
          const elapsed = started === undefined ? 0 : Math.floor(now - started)
          events.frame({
            reading,
            width,
            height,
            guidance,
            form,
            targetStatus,
            excluded,
            elapsed,
            remaining: Math.max(0, limit - elapsed),
            corrections: form ? form.attempts - form.clean : corrections,
          })
          if (five && form && form.attempts >= 5 && !signal.aborted)
            return events.stop(
              undefined,
              true,
              form.rhythm
                ? [form.clean === 5 ? 'fiveClean' : 'fiveDone']
                : guided
                  ? guidedClosing(form, guidance.cue)
                  : undefined,
            )
        } else if (now - lastFrame > 4.5) {
          return stop('相機沒有更新畫面，請重新開始。')
        }
        timer = window.setTimeout(sample, Math.max(12, (strokeStep ? 66 : 104) - (performance.now() - ms)))
      } catch {
        stop('無法持續分析相機畫面，請重新開始。')
      }
    }
    sample()
  } catch (error) {
    stop(failure === 'camera' ? cameraError(error) : '本機動作模型無法啟動。請關閉其他分析視窗後重試。')
  }
}
