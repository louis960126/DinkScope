import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newReview, askCoach, openRequest, replyTo, acceptReply, parseReview } from '../src/coach'
import { analyzeMatch } from '../src/matchSkill'
import { MatchPause } from '../src/matchPause'
const ref = {
  start: 2,
  end: 9,
  format: 'singles' as const,
  edits: 0,
  name: '私密球員名稱',
  source: 'secret-video-key',
}
const report = analyzeMatch({
  ...ref,
  width: 600,
  height: 400,
  events: [],
  points: [],
  speeds: [],
  lineups: [],
})
test('limited invitations transfer only a selected summary and bind a response to one invitation', () => {
  const r = newReview(ref, 3, '何時上網？')
  const serialized = JSON.stringify(askCoach(ref, r, report))
  assert.doesNotMatch(serialized, /私密球員名稱|secret-video-key|lineups|wrists|pcm/)
  const req = openRequest(JSON.parse(serialized))
  const packet = replyTo(req, { from: '教練', comment: '等落地再上網', exercise: '移動時分腿墊步', time: 7 })
  assert.throws(() => acceptReply(packet, newReview(ref, 3, '另一筆'), ref))
  const accepted = acceptReply(packet, r, ref)
  assert.deepEqual(parseReview(accepted, ref), accepted)
  assert.throws(() => acceptReply(packet, accepted, ref))
  assert.throws(() => acceptReply(packet, { ...r, due: 0 }, ref))
  assert.throws(() => openRequest({ ...req, summary: 'x'.repeat(16001) }))
  assert.throws(() => replyTo(req, { ...packet.reply, time: 100 }))
  assert.throws(() => askCoach({ ...ref, edits: 1 }, r, report))
  assert.throws(() => newReview(ref, 4, '雙打球員不適用'))
})
test('coach can receive a question, blind observations or the explicit level, never stale replies', () => {
  const p = {
    ...report.players[0],
    level: 4.5,
    reasons: ['評分依據'],
    metrics: [{ label: '觀察項目', value: '7', detail: '' }],
  }
  const data = { ...report, players: [p] }
  const question = newReview(ref, 1, '如何移動？', 'question')
  assert.doesNotMatch(askCoach(ref, question, data).summary, /觀察項目|評分依據|4\.5/)
  const blind = newReview(ref, 1, '如何移動？')
  assert.match(askCoach(ref, blind, data).summary, /觀察項目/)
  assert.doesNotMatch(askCoach(ref, blind, data).summary, /評分依據|4\.5/)
  const all = askCoach(ref, newReview(ref, 1, '如何移動？', 'analysis'), data)
  assert.match(all.summary, /評分依據/)
  assert.match(all.summary, /4\.5/)
  assert.throws(() => parseReview({ ...question, scope: 'foo' }, ref))
  const reply = replyTo(all, { from: '教練', comment: '後退', exercise: '' })
  assert.throws(() => acceptReply(reply, all.review, { ...ref, edits: 1 }), /修訂/)
})
test('paused decoding waits, resumes once and is abortable without another frame', async () => {
  const gate = new MatchPause(),
    c = new AbortController()
  gate.pause()
  gate.pause()
  let n = 0
  const j = gate.wait(c.signal).then(() => n++)
  await Promise.resolve()
  assert.equal(n, 0)
  gate.play()
  await j
  assert.equal(n, 1)
  gate.pause()
  const k = gate.wait(c.signal)
  c.abort()
  await assert.rejects(k, { name: 'AbortError' })
  assert.equal(gate.paused, false)
})
