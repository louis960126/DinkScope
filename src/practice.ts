import type { Practice } from './data'

type Completed = Practice & { done: string }
type Measured = Completed & { score: number }
export type PracticeSeries = {
  key: string
  task: string
  conditions: string
  entries: Completed[]
  measured: Measured[]
  change?: number
}

// A label alone cannot identify a drill. A video cue can share its name with another task.
export function practiceKey(p: Practice) {
  return JSON.stringify([p.player, p.title, p.detail])
}

function hasScore(p: Completed): p is Measured {
  return p.score !== undefined && Number.isInteger(p.score) && p.score >= 0 && p.score <= 10
}

export function practiceSeries(items: readonly Practice[], player: string): PracticeSeries[] {
  const groups = new Map<string, PracticeSeries>()
  const completed = items
    .filter((p): p is Completed => p.player === player && !!p.done)
    .sort((a, b) => Date.parse(b.done) - Date.parse(a.done) || a.id.localeCompare(b.id))
  for (const p of completed) {
    const task = practiceKey(p)
    const conditions = p.conditions?.trim() ?? ''
    const key = JSON.stringify([task, conditions])
    let group = groups.get(key)
    if (!group) {
      group = { key, task, conditions, entries: [], measured: [] }
      groups.set(key, group)
    }
    group.entries.push(p)
    if (hasScore(p)) group.measured.push(p)
  }
  for (const group of groups.values()) {
    // Never treat an untested session as zero or bridge a missing test with an implied gain.
    const [latest, previous] = group.entries
    if (group.conditions && previous && hasScore(latest) && hasScore(previous)) {
      group.change = latest.score - previous.score
    }
  }
  return Array.from(groups.values())
}

export function planRetest(p: Practice, id: string, date: string): Practice {
  const { player, title, detail, conditions } = p
  return { id, date, player, title, detail, conditions: conditions?.trim() || undefined }
}
