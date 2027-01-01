import type { Point, Corners } from './court'

// Image positions and boxes use normalized [0,1] coordinates relative to the full image.
// court positions use feet per courtTransform. Scores are tracking quality in [0,1].
// Time is in seconds on the source file. ids 1,2 (team A) and 3,4 (team B); singles 1 vs 3.
export type MatchFormat = 'singles' | 'doubles'
export type MatchConfig = { width: number; height: number; format: MatchFormat; corners?: Corners }
export type Pixels = { width: number; height: number; data: Uint8ClampedArray }
export type Athlete = {
  id: number
  score: number
  feet: Point
  court?: Point
  box: { x: number; y: number; w: number; h: number }
  paddle?: Point & { score: number }
  wrists?: Point[]
}
export type Lineup = { time: number; players: Athlete[] }
export type BallPoint = Point & { time: number; score: number; segment: number }
export type BallEvent = Point & {
  time: number
  score: number
  kind: 'hit' | 'bounce'
  id?: number
  manual?: boolean
  court?: Point
}
export type BallSpeed = {
  start: number
  end: number
  pixelsPerSecond: number
  kmh?: number
  method?: string
  score: number
}
export type BallData = { points: BallPoint[]; events: BallEvent[]; speeds: BallSpeed[] }
export type MatchData = MatchConfig &
  BallData & {
    lineups: Lineup[]
    start: number
    end: number
    suppressedHits?: number[]
    /** Edited timing, slow motion or replay. Never infer a player's real pace or skill from it. */
    retimed?: boolean
    /** Source times of the last frames completed before each restart. */
    resumedAt?: number[]
  }
