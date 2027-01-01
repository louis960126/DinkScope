import { useSyncExternalStore } from 'react'
import { cueVolume, setCueVolume, watchCueVolume } from './cueVolume'
import './coachVolume.css'

export function CoachVolume() {
  const value = useSyncExternalStore(watchCueVolume, cueVolume, cueVolume)
  return (
    <label className="cue-volume">
      <span>教練音量</span>
      <input
        type="range"
        min={10}
        max={100}
        step={5}
        aria-label="教練音量"
        aria-valuetext={value + '%'}
        value={value}
        onChange={(event) => setCueVolume(event.currentTarget.valueAsNumber)}
      />
      <span>{value}%</span>
    </label>
  )
}
