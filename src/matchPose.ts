import type { Landmark } from './motion'
import type { MatchConfig } from './matchTypes'
import { matchTransform as courtTransform } from './court'
import { inMatchArea, localFoot, obliqueCourt } from './matchArea'

export type PersonBox = { x: number; y: number; w: number; h: number; score: number }
export async function createMatchPose(config: MatchConfig, signal: AbortSignal) {
  const { FilesetResolver, PoseLandmarker, ObjectDetector } = await import('@mediapipe/tasks-vision')
  const base = new URL('./engine/', document.baseURI).href
  const wasm = await FilesetResolver.forVisionTasks(base.slice(0, -1))
  signal.throwIfAborted()
  const pose = await PoseLandmarker.createFromOptions(wasm, {
    baseOptions: { modelAssetPath: base + 'pose.task', delegate: 'CPU' },
    runningMode: 'IMAGE',
    numPoses: 1,
    minPoseDetectionConfidence: 0.28,
    minPosePresenceConfidence: 0.38,
  })
  const detector = await ObjectDetector.createFromOptions(wasm, {
    baseOptions: { modelAssetPath: base + 'person.task', delegate: 'CPU' },
    runningMode: 'IMAGE',
    categoryAllowlist: ['person'],
    maxResults: 20,
    scoreThreshold: 0.19,
  }).catch((err) => {
    pose.close()
    throw err
  })
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })!
  function detect(src: HTMLCanvasElement, withPose = true, c = config.corners) {
    const tr = c && courtTransform(c)
    const oblique = tr && obliqueCourt(tr)
    const people: Landmark[][] = []
    const w = src.width,
      h = src.height
    const boxes: PersonBox[] = []
    function crop(x: number, y: number, sw: number, sh: number, side: number) {
      if (canvas.width !== side || canvas.height !== side) canvas.width = canvas.height = side
      ctx.fillStyle = '#262626'
      ctx.fillRect(0, 0, side, side)
      ctx.drawImage(src, x * w, y * h, sw * w, sh * h, 0, 0, side, side)
      return ctx.getImageData(0, 0, side, side)
    }
    function scan(x: number, y: number, sw: number, sh: number, side: number) {
      const result = detector.detect(crop(x, y, sw, sh, 320))
      for (const obj of result.detections) {
        const box = obj.boundingBox
        if (!box) continue
        const X = x + (box.originX * sw) / 320,
          Y = y + (box.originY * sh) / 320,
          W = (box.width * sw) / 320,
          H = (box.height * sh) / 320
        const fx = X + W * 0.5,
          fy = Y + H
        if (fx < 0 || fx > 1 || fy < 0 || fy > 1.04 || H < 0.05 || W * w > 1.75 * H * h) continue
        const p = tr?.project({ x: fx, y: Math.min(1, fy) })
        if (tr) {
          if (!p || (side === -1 && p.y > 22.5) || (side === 1 && p.y < 21.5)) continue
          if (!inMatchArea(p, { x: fx, y: fy }, false, tr)) continue
          const fh = oblique
            ? (localFoot(tr, p, w, h) * 5.4) / h
            : ((Math.abs(tr.image(20, p.y).x - tr.image(0, p.y).x) * w) / h) * 0.27
          if (H < fh * (oblique ? 0.43 : 0.35) || H > fh * 1.65) continue
        }
        const bx = Math.max(X, 0),
          by = Math.max(Y, 0)
        const b = {
          x: bx,
          y: by,
          w: Math.min(1, X + W) - bx,
          h: Math.min(1, fy) - by,
          score: obj.categories[0].score,
        }
        if (
          !boxes.some(
            (v) =>
              Math.abs(v.x + v.w * 0.5 - fx) < 0.42 * Math.max(v.w, W) &&
              Math.abs(v.y + v.h * 0.5 - (Y + H * 0.5)) < 0.35 * Math.max(v.h, H),
          )
        )
          boxes.push(b)
      }
    }
    if (tr && c) {
      const l = tr.image(-4, 22),
        r = tr.image(24, 22)
      scan(
        Math.max(0, l.x),
        0,
        Math.min(1, r.x) - Math.max(0, l.x),
        Math.min(1, Math.max(l.y, r.y) + 0.1),
        -1,
      )
      // A wide lens can reduce the far-side player to barely a few dozen pixels.
      // Retry a tighter court crop only if the far scan came up short.
      if (boxes.filter((b) => b.score >= 0.25).length < (config.format === 'singles' ? 1 : 2)) {
        const a = tr.image(-2, 22),
          b = tr.image(22, 22)
        const left = Math.max(0, a.x),
          right = Math.min(1, b.x)
        const y = Math.max(0, Math.min(c[0].y, c[1].y) - Math.max(0.15, (((c[1].x - c[0].x) * w) / h) * 0.48))
        const bottom = Math.min(1, Math.max(a.y, b.y) + 0.035)
        if (right > left && bottom > y) scan(left, y, right - left, bottom - y, -1)
      }
      const top = Math.max(0, Math.min(l.y, r.y) - 0.34)
      scan(0, top, 1, 1 - top, 1)
    } else scan(0, 0, 1, 1, 0)
    if (!withPose) return { people, boxes }
    for (const b of boxes.slice(0, 6)) {
      const size = Math.max(b.w * w, b.h * h) * 1.4
      const sw = size / w,
        sh = size / h
      const x = b.x + (b.w - sw) * 0.5,
        y = b.y + (b.h - sh) * 0.5
      const result = pose.detect(crop(x, y, sw, sh, 256))
      try {
        for (const row of result.landmarks) {
          const pts = row.map((p) => ({
            x: x + sw * p.x,
            y: y + sh * p.y,
            visibility: p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1 ? 0 : p.visibility,
          }))
          const cx = (pts[23].x + pts[24].x) * 0.5,
            cy = (pts[23].y + pts[24].y) * 0.5
          if (Math.abs(cx - b.x - b.w / 2) < b.w * 0.72 && Math.abs(cy - b.y - b.h * 0.55) < b.h * 0.33)
            people.push(pts)
        }
      } finally {
        result.close()
      }
    }
    return { people, boxes }
  }
  return {
    detect,
    close: () => {
      pose.close()
      detector.close()
      canvas.width = canvas.height = 0
    },
  }
}
