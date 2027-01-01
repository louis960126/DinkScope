import { tenBallTests, type TestId } from './grading'
import { chronological, isError, type RallyTag } from './rally.ts'

/** Only exact, explicitly attributed groups. Never pick the best ten from a game. */
export function countPractice(tags: readonly RallyTag[]) {
  const own = chronological(tags.filter((t) => t.actor === 'self'))
  const count = (id: TestId) => {
    const group = own.filter((tag) => {
      if (id === 'serve') return tag.stroke === 'serve'
      return (
        tag.stroke === (id.startsWith('return') ? 'return' : 'volley') &&
        tag.wing === (id.endsWith('Forehand') ? 'forehand' : 'backhand')
      )
    })
    return group.length === 10 ? group.filter((t) => !isError(t.result)).length : undefined
  }
  return tenBallTests.flatMap((t) => {
    const hits = count(t.id)
    return hits === undefined ? [] : [{ ...t, hits }]
  })
}
