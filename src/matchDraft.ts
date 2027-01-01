import type { MatchOptions } from './matchRun'
import type { PlayerState } from './matchPlayers'
import type { Corners } from './court'
import type { BallPoint, Lineup, MatchFormat } from './matchTypes'

// This state stays on the same device. No file, thumbnail or camera frame.
export type MatchCheckpoint = {
  options: MatchOptions
  corners: Corners
  width: number
  height: number
  duration: number
  format: MatchFormat
  frames: number
  skipped: number
  time: number
  lineups: Lineup[]
  points: BallPoint[]
  players: PlayerState
  nextPose: number
  previousBreaks: number[]
}
export type MatchDraft = {
  version: 1
  id: string
  source: string
  player: string
  saved: string
  scan: MatchCheckpoint
}
export function canContinue(
  d: MatchDraft,
  player: string,
  source: string,
  video?: { width: number; height: number; duration: number },
) {
  const s = d.scan
  return (
    d.version === 1 &&
    d.player === player &&
    d.source === source &&
    !!video &&
    s.width === video.width &&
    s.height === video.height &&
    Math.abs(s.duration - video.duration) < 0.015 &&
    Number.isFinite(s.time) &&
    s.time >= s.options.start &&
    s.time < s.options.end - 0.04 &&
    s.frames > 0 &&
    s.skipped <= s.frames &&
    s.previousBreaks.length < 512
  )
}
