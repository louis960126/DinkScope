import type { Clip } from './data'
import type { SkillId } from './grading'
import { isError, rallyStats, type RallyTag } from './rally.ts'

export type Moment = { clip: Clip; tag: RallyTag; sequence?: number }
type Event = { moment: Moment; clips: Set<string> }

/** Older clips have no reliable source identity. They require an explicit opt-in. */
export function evidenceClips(clips: readonly Clip[], player: string) {
  const tagged = clips.filter((clip) => clip.player === player && clip.tags.length)
  const defaults = new Set(tagged.filter((clip) => clip.sourceId).map((clip) => clip.id))
  return { tagged, defaults }
}

function sameMark(a: RallyTag, b: RallyTag) {
  return (
    a.actor === b.actor &&
    a.stroke === b.stroke &&
    a.result === b.result &&
    a.wing === b.wing &&
    a.rally === b.rally &&
    a.zone === b.zone
  )
}

// Match the annotation editor's 80 ms separation. Allow for floating-point subtraction.
const tooClose = (a: Moment, b: Moment) => b.tag.time - a.tag.time < 0.08 - 1e-9

function continues(previous: Event, current: Event) {
  const a = previous.moment.tag
  const b = current.moment.tag
  if (!a.actor || !b.actor || !a.rally || a.rally !== b.rally || a.result !== 'kept') return false
  if (b.stroke === 'serve' || b.stroke === 'return') return false
  // Rally numbers can restart between analyses. Require both marks together in a saved clip.
  for (const id of previous.clips) if (current.clips.has(id)) return true
  return false
}

function summarize(moments: Moment[]) {
  const counts = rallyStats(moments.map((m) => m.tag)).all
  const sequences = new Set<number>()
  const clips = new Set<string>()
  const wings = {
    forehand: { success: 0, errors: 0 },
    backhand: { success: 0, errors: 0 },
    unknown: { success: 0, errors: 0 },
  }
  for (const { tag, clip, sequence } of moments) {
    if (sequence !== undefined) sequences.add(sequence)
    clips.add(clip.id)
    wings[tag.wing ?? 'unknown'][isError(tag.result) ? 'errors' : 'success']++
  }
  // Show a range of outcomes, preferring a replayable example for each.
  const examples = new Map<'kept' | 'winner' | 'error', Moment>()
  for (const m of moments) {
    const { result } = m.tag
    const key = result === 'kept' || result === 'winner' ? result : 'error'
    const prior = examples.get(key)
    if (!prior || (!prior.clip.hasVideo && m.clip.hasVideo)) examples.set(key, m)
  }
  return {
    ...counts,
    success: counts.kept + counts.winner,
    wings,
    clips: clips.size,
    sequences: sequences.size,
    examples: Array.from(examples.values()),
  }
}

/** A read-only view of hand annotations. It never assigns a rating, a test score or a game count. */
export function collectEvidence(clips: readonly Clip[], player: string, selected?: ReadonlySet<string>) {
  const sources = new Map<string, Moment[]>()
  const { tagged, defaults } = evidenceClips(clips, player)
  const included = tagged.filter((clip) => (selected ?? defaults).has(clip.id))
  for (const clip of included) {
    const key = clip.sourceId ? 'source:' + clip.sourceId : 'legacy:' + clip.id
    const list = sources.get(key) ?? []
    for (const tag of clip.tags) list.push({ clip, tag })
    sources.set(key, list)
  }
  const own: Moment[] = []
  const third: Moment[] = []
  const strategy = new Set<Moment>()
  const conflicts: Moment[][] = []
  let duplicates = 0,
    partners = 0,
    unknown = 0,
    sequence = 0
  for (const list of sources.values()) {
    list.sort((a, b) => a.tag.time - b.tag.time)
    let previous: Event | undefined
    for (let i = 0; i < list.length;) {
      const first = list[i++]
      const group = [first]
      while (i < list.length && tooClose(list[i - 1], list[i])) group.push(list[i++])
      // A chain spanning multiple distinct times is ambiguous, even with matching labels.
      if (!tooClose(first, group[group.length - 1]) || group.some((m) => !sameMark(m.tag, first.tag))) {
        conflicts.push(group)
        previous = undefined
        continue
      }
      duplicates += group.length - 1
      const moment = group.find((m) => m.clip.hasVideo) ?? first
      const current = { moment, clips: new Set(group.map((m) => m.clip.id)) }
      const { tag } = moment
      if (tag.actor === 'self') own.push(moment)
      else if (tag.actor === 'partner') partners++
      else unknown++
      if (previous && continues(previous, current)) {
        const before = previous.moment
        moment.sequence = before.sequence
        if (before.tag.actor === 'self') strategy.add(before)
        if (tag.actor === 'self') {
          strategy.add(moment)
          if (before.tag.stroke === 'serve' && (tag.stroke === 'drive' || tag.stroke === 'drop'))
            third.push(moment)
        }
      } else if (tag.rally) moment.sequence = ++sequence
      previous = current
    }
  }
  const stroke = (name: RallyTag['stroke']) => own.filter((m) => m.tag.stroke === name)
  const drives = stroke('drive')
  const skills = {
    forehand: summarize(drives.filter((m) => m.tag.wing === 'forehand')),
    backhand: summarize(drives.filter((m) => m.tag.wing === 'backhand')),
    serve: summarize(stroke('serve')),
    return: summarize(stroke('return')),
    dink: summarize(stroke('dink')),
    third: summarize(third),
    volley: summarize(stroke('volley')),
    strategy: summarize([...strategy]),
  } satisfies Record<SkillId, ReturnType<typeof summarize>>
  return {
    included: included.length,
    total: own.length,
    missingWing: drives.filter((m) => !m.tag.wing).length,
    missingRally: own.filter((m) => !m.tag.rally).length,
    partners,
    unknown,
    duplicates,
    conflicts,
    skills,
  }
}
