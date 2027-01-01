import { useState, useEffect, type RefObject } from 'react'
import { Illustration } from '@app/StrokeGuide'
import type { ForehandStance } from '@app/forehandStance'
import { isDink, type FormStroke } from '@app/strokeReference'
import { coachCues, type CueId } from '@app/coachCues'
import { cueStage, followIntro } from '@app/formPlaylist'
import { countCue } from '@app/guidedSet'
import { BeatLine } from '@app/FourBeatPractice'
import { rhythmTrack } from '@app/rhythmTrack'
import { rhythmAt, actionKeys, beatWords, type RhythmMode } from '@app/swingRhythm'
import embedded from 'virtual:guide'

function schedule(stroke: FormStroke) {
  const [a, b] = followIntro[stroke]
  const rows: [number, CueId, (1 | 2)?][] = [
    [0, ...a],
    [3, ...b],
    [6, 'guidedStart'],
  ]
  for (let i = 0; i < 5; i++) rows.push([9 + i * 6, countCue(stroke, i)!])
  rows.push([39, 'fiveDone'])
  return rows
}
// Place each repetition cue ahead of four steps on the very same clock.
export function timedTrack(stroke: FormStroke, mode: RhythmMode) {
  const voice = schedule(stroke).map(([at, key]) => ({ at, url: embedded.sounds[key] }))
  return rhythmTrack(stroke, mode, voice, 9, 3)
}
type Props = {
  mode: RhythmMode
  player: RefObject<HTMLAudioElement | null>
  stroke: FormStroke
  hand: 'left' | 'right'
  forehandStance: ForehandStance
}
export function Follow({ player, stroke, hand, forehandStance, mode }: Props) {
  const [t, time] = useState(0)
  useEffect(() => {
    let id = 0,
      last = -1
    function next() {
      const now = player.current?.currentTime ?? 0
      if (Math.abs(now - last) >= 1 / 30) {
        time(now)
        last = now
      }
      id = requestAnimationFrame(next)
    }
    next()
    return () => {
      cancelAnimationFrame(id)
    }
  }, [player])
  const { swing, step, frame } = rhythmAt(t - 9)
  const [, key, introPose] = schedule(stroke)
    .filter(([start]) => t >= start)
    .at(-1)!
  const stage = introPose === undefined ? frame : cueStage(introPose)
  const draw = stroke === 'serve' ? '手放低' : isDink(stroke) ? '小幅拉拍' : '拉拍'
  const phase = step
    ? beatWords[actionKeys(stroke)[step - 1]]
    : t >= 39
      ? '休息'
      : ['預備', draw, '擊球', '送拍'][stage]
  const label = introPose ? '動作重點' : swing ? '第 ' + swing + ' / 5 次' : t < 9 ? '預備' : '五拍結束'
  const prompt = step ? (mode === 'numbers' ? step + ' · ' : '') + phase : coachCues[key]
  return (
    <div className="stroke-guide timed" data-phase={phase} data-step={step}>
      <div className="sg-canvas">
        <Illustration stroke={stroke} hand={hand} stage={stage} forehandStance={forehandStance} />
      </div>
      <div className="sg-orientation">
        <span style={{ color: '#77f5e6' }}>肩線</span>
        <span style={{ color: '#ffc16b' }}>髖線</span>
        <strong>{phase}</strong>
      </div>
      <div className="rhythm-readout">
        <BeatLine stroke={stroke} step={step} />
        <div className="clock-line">
          <b>{label}</b>
          <span>{prompt}</span>
        </div>
      </div>
      <progress value={t} max={42} aria-label="跟練進度" />
    </div>
  )
}
