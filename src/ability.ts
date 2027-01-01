import {
  formatOf,
  formatFocus,
  levels,
  skills,
  tenBallTests,
  minimumHits,
  type Assessment,
  type SkillId,
} from './grading'

type RecordForPlayer = Assessment & { player: string }

/** The comparison is with the previous observation, not the best result or an
 * average across pairings. Never select a future record when reopening history. */
export function previousAbility(current: RecordForPlayer, records: readonly RecordForPlayer[]) {
  const date = Date.parse(current.date)
  let best: RecordForPlayer | undefined
  for (const item of records) {
    if (
      item.player !== current.player ||
      item.id === current.id ||
      item.observer !== current.observer ||
      formatOf(item) !== formatOf(current)
    )
      continue
    const when = Date.parse(item.date)
    if (when < date && (!best || when > Date.parse(best.date))) best = item
  }
  return best
}

function levelIndex(a: Assessment | undefined, id: SkillId) {
  return levels.findIndex((level) => level === a?.ratings[id])
}

export function skillProfile(a: Assessment, previous?: Assessment) {
  const focus = formatFocus[formatOf(a)]
  return skills.map((s) => {
    const index = levelIndex(a, s.id)
    const prior = levelIndex(previous, s.id)
    const level = index < 0 ? null : levels[index]
    const next = index >= 0 && index + 1 < levels.length ? levels[index + 1] : null
    const change = index >= 0 && prior >= 0 ? levels[index] - levels[prior] : null
    const tests = tenBallTests
      .filter((t) => t.skill === s.id)
      .map((t) => {
        const hits = a.tests?.[t.id]
        const valid = hits !== undefined && Number.isInteger(hits) && hits >= 0 && hits <= 10
        return {
          label: t.label,
          hits: valid ? hits : null,
          below: valid && level !== null && hits < minimumHits[level],
        }
      })
    return {
      id: s.id,
      label: s.label,
      level,
      next,
      change,
      tests,
      drill: s.id === 'strategy' && focus.drill ? focus.drill : s.drill,
      basis: index >= 0 ? s.anchors[index] : s.id === 'strategy' ? focus.task : s.task,
      target: next ? s.anchors[index + 1] : null,
    }
  })
}

export function profileText(a: Assessment) {
  return [
    '綜合能力分項評分（觀察等級 2.0 至 5.0）',
    ...skillProfile(a).flatMap((s) => [
      s.label + '　' + (s.level?.toFixed(1) ?? '待觀察') + '　' + s.basis,
      ...(s.next ? ['下次目標 ' + s.next.toFixed(1) + '　' + s.target] : []),
      ...(s.tests.some((t) => t.below) ? ['十球測試低於該項觀察等級門檻，請複測。'] : []),
      '練習　' + s.drill,
    ]),
  ]
}
