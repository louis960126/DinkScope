// Offline only. Track the exact prompt/audio pair, not timestamps or file size.
// A changed pair must be listened to before updating its individual entry.
import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { coachCues } from '../src/coachCues.ts'

const baseline = JSON.parse(readFileSync(new URL('./coach-audio.json', import.meta.url), 'utf8'))
export function currentPairs() {
  return Object.fromEntries(
    Object.entries(coachCues).map(([id, text]) => {
      if (!/^[a-z][A-Za-z0-9]*$/.test(id)) throw Error('Unexpected cue name')
      const file = new URL('../public/coach/' + id + '.wav', import.meta.url)
      const hash = existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : null
      return [id, { text, hash }]
    }),
  )
}
export function changes(now, saved = baseline) {
  const result = { keep: [], record: [], restore: [], review: [], retired: [] }
  const available = new Map(Object.entries(now).flatMap(([id, { hash }]) => (hash ? [[hash, id]] : [])))
  const original = new Map(Object.values(saved).map(({ text, hash }) => [text, hash]))
  const used = new Set(original.values())
  for (const [id, { text, hash }] of Object.entries(now)) {
    const expected = original.get(text)
    if (hash && saved[id]?.text === text && saved[id]?.hash === hash) result.keep.push(id)
    else if (expected && available.has(expected) && expected !== hash)
      result.restore.push({ id, text, from: available.get(expected) })
    else if (hash && (!used.has(hash) || expected === hash)) result.review.push({ id, text, hash })
    else if (expected) result.restore.push({ id, text, from: '備份' })
    else result.record.push({ id, text })
  }
  result.retired = Object.keys(saved).filter((id) => !Object.hasOwn(now, id))
  return result
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const result = changes(currentPairs())
  const { keep, ...todo } = result
  console.log('可沿用 ' + keep.length + ' 句。此檢查不會連線或產生語音。')
  const labels = { record: '需要配音', restore: '復原既有音檔', review: '先試聽再確認', retired: '已移除' }
  for (const [kind, items] of Object.entries(todo)) {
    console.log(labels[kind] + ' ' + items.length + ' 句')
    for (const item of items) console.log(JSON.stringify(item))
    if (items.length) process.exitCode = 1
  }
}
