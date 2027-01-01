import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, CheckCircle2, Focus, ScanLine, Square, TriangleAlert } from 'lucide-react'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Modal } from './ui'
import { cameraError, createGuide, type Check, type GuideReading } from './cameraChecks'
import type { createMatchPose } from './matchPose'
import './cameraGuide.css'

type Pose = Awaited<ReturnType<typeof createMatchPose>>
type Run = {
  controller: AbortController
  stream?: MediaStream
  pose?: Pose | null
  timer?: number
  idleTimer?: number
}
function Reading({ v }: { v: Check }) {
  const Icon = v.status === 'good' ? CheckCircle2 : v.status === 'adjust' ? TriangleAlert : Focus
  return (
    <div className={'guide-reading guide-' + v.status}>
      <Icon size={19} aria-hidden />
      <div>
        <strong>{v.title}</strong>
        <small>{v.detail}</small>
      </div>
    </div>
  )
}
const help = '請用系統相機錄影，再回到 App 匯入影片。'
export function CameraGuide({ close, notify }: { close: () => void; notify: (s: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const current = useRef<Run | null>(null)
  const [facing, setFacing] = useState<'environment' | 'user'>('environment')
  const [phase, setPhase] = useState<'idle' | 'opening' | 'streaming'>('idle')
  const [message, setMessage] = useState('')
  const [reading, setReading] = useState<GuideReading>()
  const [size, setSize] = useState({ width: 16, height: 9 })
  const ready = !!navigator.mediaDevices?.getUserMedia
  const stop = useCallback((note?: string) => {
    const run = current.current
    current.current = null
    if (run) {
      run.controller.abort()
      clearTimeout(run.timer)
      clearTimeout(run.idleTimer)
      for (const track of run.stream?.getTracks() ?? []) track.stop()
      if (video.current) {
        video.current.pause()
        video.current.srcObject = null
      }
      run.pose?.close()
    }
    if (note !== undefined) {
      setPhase('idle')
      setReading(undefined)
      setMessage(note)
    }
  }, [])
  useEffect(() => {
    function suspend() {
      if (current.current) stop('已停止預覽。回到此畫面後請重新啟用。')
    }
    const hidden = () => {
      if (document.hidden) suspend()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', suspend)
    const listener = Capacitor.isNativePlatform()
      ? App.addListener('appStateChange', ({ isActive }) => {
          if (!isActive) suspend()
        })
      : undefined
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', suspend)
      void listener?.then((l) => l.remove()).catch(() => {})
      stop()
    }
  }, [stop])

  async function start() {
    if (current.current || !ready || document.hidden || !video.current) return
    const el = video.current
    const run: Run = { controller: new AbortController() }
    current.current = run
    const { signal } = run.controller
    setPhase('opening')
    setMessage('')
    setReading(undefined)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      // Permission dialogs can outlive the component, a backgrounding event,
      // or a newer attempt. A late stream belongs exclusively to this request.
      if (signal.aborted || document.hidden) {
        for (const track of stream.getTracks()) track.stop()
        if (!signal.aborted) stop('已停止預覽。')
        return
      }
      run.stream = stream
      if (!stream.getVideoTracks().some((t) => t.readyState === 'live')) {
        stop('找不到可用的相機。' + help)
        return
      }
      const ended = () => {
        if (!signal.aborted) stop('相機已中斷，請重新啟用。')
      }
      for (const track of stream.getVideoTracks()) track.addEventListener('ended', ended, { signal })
      el.addEventListener('error', ended, { signal })
      run.idleTimer = window.setTimeout(() => {
        if (!signal.aborted) stop('相機沒有傳回畫面。' + help)
      }, 12000)
      el.muted = true
      el.srcObject = stream
      await el.play()
      if (signal.aborted) return
      clearTimeout(run.idleTimer)
      setPhase('streaming')
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
      if (!ctx) throw Error('Canvas')
      const inspect = createGuide()
      async function loadPose() {
        try {
          const { createMatchPose } = await import('./matchPose')
          if (signal.aborted) return
          const pose = await createMatchPose(
            { width: el.videoWidth, height: el.videoHeight, format: 'doubles' },
            signal,
          )
          if (signal.aborted) pose.close()
          else run.pose = pose
        } catch {
          if (!signal.aborted) run.pose = null
        }
      }
      void loadPose()
      let lastFrame = performance.now()
      let lastTime = -1
      function sample() {
        if (signal.aborted) return
        if (document.hidden) {
          stop('已停止預覽。')
          return
        }
        try {
          const w = el.videoWidth,
            h = el.videoHeight
          const now = performance.now()
          if (w && h && el.readyState >= 2 && el.currentTime !== lastTime) {
            lastFrame = now
            lastTime = el.currentTime
            const scale = Math.min(1, 640 / Math.max(w, h))
            const width = Math.round(w * scale),
              height = Math.round(h * scale)
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width
              canvas.height = height
              setSize({ width: w, height: h })
            }
            ctx!.drawImage(el, 0, 0, width, height)
            const img = ctx!.getImageData(0, 0, width, height)
            let bodies: ReturnType<Pose['detect']> | null | undefined
            try {
              bodies = run.pose === null ? null : run.pose?.detect(canvas)
            } catch {
              run.pose?.close()
              run.pose = null
              bodies = null
            }
            setReading(inspect(img, now / 1000, bodies))
          } else if (now - lastFrame > 7000) {
            stop('相機畫面暫停。請重新啟用。')
            return
          }
          run.timer = window.setTimeout(sample, 420)
        } catch (error) {
          if (!signal.aborted) stop(cameraError(error))
        }
      }
      sample()
    } catch (error) {
      if (!signal.aborted) stop(cameraError(error))
    }
  }

  const live = phase === 'streaming'
  const busy = phase !== 'idle'
  function dismiss() {
    stop()
    close()
  }
  return (
    <Modal title="拍攝構圖檢查" close={dismiss}>
      <div className="camera-guide">
        <p>此功能只在本機預覽，不錄影、不收音。關閉或切到背景就會停止相機。</p>
        <div
          className="guide-stage"
          style={
            live
              ? {
                  aspectRatio: size.width + '/' + size.height,
                  maxWidth: 'min(100%, ' + (size.width / size.height) * 34 + 'dvh)',
                }
              : undefined
          }
        >
          <video ref={video} playsInline muted aria-label="相機即時預覽" hidden={!live} />
          {live && reading && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {reading.corners && (
                <polygon points={reading.corners.map((c) => c.x * 100 + ',' + c.y * 100).join(' ')} />
              )}
              {reading.corners?.map((p, i) => (
                <ellipse
                  key={i}
                  cx={p.x * 100}
                  cy={p.y * 100}
                  rx="1.05"
                  ry={(1.05 * size.width) / size.height}
                />
              ))}
              {reading.boxes.map((b, i) => (
                <rect key={i} x={b.x * 100} y={b.y * 100} width={b.w * 100} height={b.h * 100} />
              ))}
            </svg>
          )}
          {!live && (
            <div className="guide-off">
              {ready ? <ScanLine size={36} aria-hidden /> : <CameraOff size={36} aria-hidden />}
              <strong>{!ready ? '此環境無法預覽相機' : busy ? '等待相機啟用' : '相機已關閉'}</strong>
            </div>
          )}
        </div>
        <div role="status">
          {message && <p className="guide-notice">{message}</p>}
          {live && !reading && <p>正在讀取第一張畫面…</p>}
        </div>
        {ready && !busy && (
          <label className="guide-select">
            偏好鏡頭
            <select
              value={facing}
              onChange={(e) => setFacing(e.target.value === 'user' ? 'user' : 'environment')}
            >
              <option value="environment">後置鏡頭</option>
              <option value="user">前置鏡頭</option>
            </select>
          </label>
        )}
        {ready &&
          (busy ? (
            <button type="button" className="btn" onClick={() => stop('已停止預覽。')}>
              <Square size={16} aria-hidden />
              {live ? '停止相機' : '取消啟用'}
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={() => void start()}>
              <Camera size={17} aria-hidden />
              啟用相機檢查
            </button>
          ))}
        {live && reading && (
          <div className="guide-readings">
            <Reading v={reading.steady} />
            <Reading v={reading.court} />
            <Reading v={reading.body} />
          </div>
        )}
        <small>單人動作只要確認全身入鏡和畫面穩定。整場比賽另需看清球場四角。{help}</small>
        <button
          type="button"
          className="link"
          onClick={() => {
            dismiss()
            notify('已關閉構圖檢查。可使用原有的影片匯入或錄影功能。')
          }}
        >
          關閉檢查，回到原畫面
        </button>
      </div>
    </Modal>
  )
}
