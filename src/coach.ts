import type { MatchReport } from './matchSkill'
import { uid } from './uid'
export type CoachReply = { from: string; comment: string; exercise: string; time?: number }
export type ShareScope = 'question' | 'observations' | 'analysis'
export type Review = {
  scope?: ShareScope
  key: string
  due: number
  subject: number
  edits: number
  question: string
  reply?: CoachReply
}
type MatchRef = { format: 'singles' | 'doubles'; start: number; end: number; edits: number }
type Request = {
  type: 'DinkScope/review/1'
  review: Review
  start: number
  end: number
  summary: string
  format: MatchRef['format']
}
const days14 = 14 * 86400000
const fail = (): never => {
  throw Error('教練交流檔案格式不正確。')
}
function obj(v: unknown) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail()
  return v as Record<string, unknown>
}
function text(v: unknown, n: number, optional = false) {
  if (
    typeof v !== 'string' ||
    v.length > n ||
    (!optional && !v.trim()) ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v)
  )
    return fail()
  return v
}
function integer(v: unknown, max: number) {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > max) return fail()
  return v
}
function readReply(raw: unknown, ref: Pick<MatchRef, 'start' | 'end'>): CoachReply {
  const v = obj(raw)
  const r: CoachReply = {
    from: text(v.from, 24),
    comment: text(v.comment, 1800),
    exercise: text(v.exercise, 400, true),
  }
  if (v.time !== undefined) {
    if (typeof v.time !== 'number' || !(v.time >= ref.start && v.time <= ref.end)) return fail()
    r.time = v.time
  }
  return r
}
export function parseReview(raw: unknown, ref: MatchRef): Review {
  const v = obj(raw)
  const key = text(v.key, 36)
  if (!/^[0-9a-f-]{32,36}$/.test(key)) return fail()
  const subject = integer(v.subject, 4)
  if (!subject || (ref.format === 'singles' && !(subject % 2))) return fail()
  const result: Review = {
    key,
    subject,
    question: text(v.question, 500),
    due: integer(v.due, 8640000000000000),
    edits: integer(v.edits, 1_000_000),
  }
  if (v.scope !== undefined) {
    if (v.scope !== 'question' && v.scope !== 'observations' && v.scope !== 'analysis') return fail()
    result.scope = v.scope
  }
  if (v.reply !== undefined) result.reply = readReply(v.reply, ref)
  return result
}
export function newReview(
  ref: MatchRef,
  subject: number,
  question: string,
  scope: ShareScope = 'observations',
): Review {
  return parseReview(
    { key: uid(), subject, scope, question: question.trim(), due: Date.now() + days14, edits: ref.edits },
    ref,
  )
}
function valid(review: Review) {
  if (Date.now() > review.due || review.due > Date.now() + days14 + 86400000)
    throw Error('邀請已到期或裝置時間不符，請確認日期並建立新邀請。')
  if (review.reply) throw Error('已收過回覆，請建立新邀請。')
}
export function askCoach(ref: MatchRef, review: Review, report: MatchReport): Request {
  valid(review)
  if (review.edits !== ref.edits) throw Error('球路已修訂，請重新建立邀請。')
  const player = report.players.find((p) => p.id === review.subject)
  if (!player) return fail()
  const summary =
    review.scope === 'question'
      ? '球員僅分享問題，未附比賽判讀。'
      : [
          report.summary,
          ...(review.scope === 'analysis'
            ? [
                ...report.warnings,
                '資料' +
                  player.confidence +
                  '　' +
                  (player.level !== null
                    ? player.level.toFixed(1)
                    : (player.range?.map((x) => x.toFixed(1)).join('–') ?? '尚無等級')),
                ...player.reasons,
              ]
            : ['僅分享可見行為與量測，未附個人估級。']),
          ...player.metrics.map((m) => m.label + '　' + m.value),
          ...player.evidence.slice(0, 16).map((e) => e.time.toFixed(2) + ' 秒　' + e.label + '　' + e.detail),
        ].join('\n')
  return {
    type: 'DinkScope/review/1',
    review: parseReview(review, ref),
    start: ref.start,
    end: ref.end,
    format: ref.format,
    summary,
  }
}
export function openRequest(raw: unknown): Request {
  const { type, start, end, format, review, summary } = obj(raw)
  if (
    type !== 'DinkScope/review/1' ||
    typeof start !== 'number' ||
    typeof end !== 'number' ||
    !(start >= 0 && end <= 604801 && end - start >= 1 && end - start <= 5400) ||
    (format !== 'doubles' && format !== 'singles')
  )
    return fail()
  const invitation = parseReview(review, { format, start, end, edits: 0 })
  valid(invitation)
  return { type, review: invitation, start, end, format, summary: text(summary, 16000) }
}
export function replyTo(req: Request, reply: CoachReply) {
  valid(req.review)
  return { type: 'DinkScope/reply/1', key: req.review.key, reply: readReply(reply, req) }
}
export function acceptReply(raw: unknown, review: Review, ref: MatchRef): Review {
  valid(review)
  if (review.edits !== ref.edits) throw Error('球路已修訂，請重新建立邀請。')
  const v = obj(raw)
  if (v.type !== 'DinkScope/reply/1' || v.key !== review.key) throw Error('這份回覆不屬於目前的邀請。')
  return { ...review, reply: readReply(v.reply, ref) }
}
