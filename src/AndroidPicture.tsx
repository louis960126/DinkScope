import { useEffect, useRef, type RefObject } from 'react'
import { Capacitor } from '@capacitor/core'

// A WebView surface can keep the initial hardware image after a seek, even
// though the player has already decoded a new picture. Paint that same
// decoded picture into the overlay's compositing layer. No second decoder.
export function AndroidPicture({ video }: { video: RefObject<HTMLVideoElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const enabled = Capacitor.getPlatform() === 'android'
  useEffect(() => {
    const v = video.current,
      c = canvas.current
    if (!enabled || !v || !c) return
    const ctx = c.getContext('2d', { alpha: false, willReadFrequently: true })
    if (!ctx) return
    let raf = 0,
      previous = -1
    function draw() {
      if (!v || !c || !ctx || v.readyState < 2 || v.seeking || !v.videoWidth) return
      const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight))
      const w = Math.max(1, Math.round(v.videoWidth * scale)),
        h = Math.max(1, Math.round(v.videoHeight * scale))
      if (c.width !== w || c.height !== h) {
        c.width = w
        c.height = h
      }
      try {
        ctx.drawImage(v, 0, 0, w, h)
        c.style.visibility = 'visible'
        previous = v.currentTime
      } catch {
        c.style.visibility = 'hidden'
      }
    }
    function update() {
      if (!v || v.paused || v.ended) return
      if (Math.abs(previous - v.currentTime) >= 0.025) draw()
      raf = requestAnimationFrame(update)
    }
    function play() {
      cancelAnimationFrame(raf)
      update()
    }
    function clear() {
      if (c) c.style.visibility = 'hidden'
    }
    const events = ['seeked', 'loadeddata', 'pause', 'ended', 'canplay']
    for (const k of events) v.addEventListener(k, draw)
    v.addEventListener('playing', play)
    v.addEventListener('emptied', clear)
    draw()
    play()
    return () => {
      cancelAnimationFrame(raf)
      for (const k of events) v.removeEventListener(k, draw)
      v.removeEventListener('playing', play)
      v.removeEventListener('emptied', clear)
      c.width = c.height = 0
    }
  }, [enabled, video])
  return enabled ? (
    <canvas
      ref={canvas}
      aria-hidden
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        visibility: 'hidden',
      }}
    />
  ) : null
}
