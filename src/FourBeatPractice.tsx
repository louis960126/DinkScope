import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { cueVolume, watchCueVolume } from './cueVolume'
import type { ForehandStance } from './forehandStance'
import type { FormStroke } from './strokeReference'
import { actionKeys, beatWords, rhythmAt, type RhythmMode } from './swingRhythm'
import { rhythmTrack } from './rhythmTrack'
import './fourBeatPractice.css'

const choices = { words: '中文', numbers: '數字', off: '關閉' } as const

export function RhythmChoice({ mode, onMode }: { mode: RhythmMode; onMode: (v: RhythmMode) => void }) {
  return (
    <div className="rhythm-choice" role="group" aria-label="四拍口令">
      <span>四拍口令</span>
      {(['words', 'numbers', 'off'] as const).map((key) => (
        <button key={key} type="button" aria-pressed={mode === key} onClick={() => onMode(key)}>
          {choices[key]}
        </button>
      ))}
    </div>
  )
}

export function BeatLine({ stroke, step }: { stroke: FormStroke; step: number }) {
  return (
    <div className="beat-line" aria-label="揮拍節奏" role="list">
      {actionKeys(stroke).map((key, i) => (
        <span key={key} role="listitem" aria-current={step === i + 1 ? 'step' : undefined}>
          <b>{i + 1}</b>
          {beatWords[key]}
        </span>
      ))}
    </div>
  )
}

type Props = {
  stroke: FormStroke
  hand: 'left' | 'right'
  forehandStance: ForehandStance
  mode: RhythmMode
  onStage: (stage: number) => void
  onStart: () => void
  onEnd: () => void
}

export const FourBeatPractice = forwardRef<{ stop: () => void }, Props>(function FourBeatPractice(
  { stroke, hand, forehandStance, mode, onStart, onStage, onEnd },
  ref,
) {
  const player = useRef<HTMLAudioElement>(null)
  const track = useRef<string | null>(null)
  const raf = useRef(0)
  const [position, setPosition] = useState(rhythmAt(-1))
  const [failed, setFailed] = useState(false)
  const running = position.swing > 0
  const stop = useCallback(() => {
    if (!track.current) return
    const url = track.current
    track.current = null
    cancelAnimationFrame(raf.current)
    const el = player.current
    if (el) {
      el.onended = el.onerror = el.onpause = null
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
    URL.revokeObjectURL(url)
    setPosition(rhythmAt(-1))
    onEnd()
  }, [onEnd])
  useImperativeHandle(ref, () => ({ stop }), [stop])
  useEffect(() => stop, [stop, stroke, hand, forehandStance, mode])
  useEffect(() => {
    const el = player.current!
    const update = () => {
      el.volume = cueVolume() / 100
    }
    update()
    const unwatch = watchCueVolume(update)
    function close(event: KeyboardEvent) {
      if (event.key === 'Escape') stop()
    }
    window.addEventListener('keydown', close)
    return () => {
      unwatch()
      window.removeEventListener('keydown', close)
    }
  }, [stop])
  function play() {
    if (track.current) return stop()
    onStart()
    setFailed(false)
    const el = player.current!
    let url: string
    try {
      url = rhythmTrack(stroke, mode)
    } catch {
      setFailed(true)
      onEnd()
      return
    }
    track.current = url
    let last = rhythmAt(0)
    setPosition(last)
    const fail = () => {
      if (track.current !== url) return
      setFailed(true)
      stop()
    }
    function sync() {
      if (track.current !== url) return
      const next = rhythmAt(el.currentTime)
      if (next.swing && (next.step !== last.step || next.swing !== last.swing)) {
        last = next
        onStage(next.frame)
        setPosition(next)
      }
      raf.current = requestAnimationFrame(sync)
    }
    el.onended = () => {
      if (track.current === url) {
        onStage(0)
        stop()
      }
    }
    el.onerror = fail
    el.onpause = () => {
      if (el.paused && !el.ended && track.current === url) stop()
    }
    el.src = url
    void el.play().catch(fail)
    sync()
  }
  const label = running ? '停止四拍跟練' : '四拍跟練'
  return (
    <div className="rhythm-player" data-step={position.step}>
      <audio ref={player} className="rhythm-track" hidden />
      <BeatLine stroke={stroke} step={position.step} />
      <div className="rhythm-command">
        <button type="button" aria-pressed={running} onClick={play}>
          <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
            <path d={running ? 'M3 3H13V13H3Z' : 'M3 1L15 8L3 15Z'} />
          </svg>
          {label}
        </button>
        <span>
          {running
            ? `第 ${position.swing} / 5 次 · ${position.step ? '第 ' + position.step + ' 拍' : '預備'}`
            : '空揮 5 次 · 30 秒'}
        </span>
      </div>
      {failed && <p role="alert">口令無法播放，請再試一次。</p>}
    </div>
  )
})
