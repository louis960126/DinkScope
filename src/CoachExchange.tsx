import { useRef, useState, type ChangeEvent } from 'react'
import { MessageSquareText } from 'lucide-react'
import { Modal, type Actions } from './ui'
import { download, timeLabel, dateLabel, type Notify } from './data'
import type { MatchReport } from './matchSkill'
import type { MatchIndex } from './matchArchive'
import { acceptReply, askCoach, newReview, openRequest, replyTo, type ShareScope, type Review } from './coach'
import { code } from './matchReview'

const error = (err: unknown) =>
  err instanceof Error && /[\u4e00-\u9fff]/.test(err.message)
    ? err.message
    : '讀取或匯出失敗，請確認使用正確的 JSON 檔案。'
async function read(e: ChangeEvent<HTMLInputElement>) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file || file.size > 96 * 1024) throw Error('請選擇 96 KiB 以內的教練交流 JSON。')
  return JSON.parse(await file.text())
}
export function CoachInbox({ notify }: { notify: Notify }) {
  const [opened, setOpen] = useState(false),
    [request, setRequest] = useState<ReturnType<typeof openRequest>>()
  const [name, setName] = useState(''),
    [comment, setComment] = useState(''),
    [exercise, setExercise] = useState(''),
    [time, setTime] = useState('')
  const [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  function clear() {
    setOpen(false)
    setRequest(undefined)
    setName('')
    setComment('')
    setExercise('')
    setTime('')
    setMessage('')
  }
  async function answer() {
    if (!request || busy) return
    setBusy(true)
    try {
      const packet = replyTo(request, {
        from: name.trim(),
        comment: comment.trim(),
        exercise: exercise.trim(),
        time: time.trim() ? Number(time) : undefined,
      })
      const result = await download(JSON.stringify(packet), 'json')
      notify(result || '已準備回覆檔，請親自交還球員。')
    } catch (e) {
      setMessage(error(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button className="link" onClick={() => setOpen(true)}>
        <MessageSquareText />
        教練回覆球員
      </button>
      {opened && (
        <Modal title="教練回覆球員" close={clear}>
          {message && <p role="alert">{message}</p>}
          {!request ? (
            <>
              <p>請開啟球員交給你的邀請檔。回覆後親自將檔案交還球員。僅接受來自可信任對象的交流檔案。</p>
              <label>
                讀取教練邀請
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={async (e) => {
                    try {
                      setRequest(openRequest(await read(e)))
                      setMessage('')
                    } catch (err) {
                      setMessage(error(err))
                    }
                  }}
                />
              </label>
            </>
          ) : (
            <>
              <b>
                {code(request.review.subject)} · {request.review.question}
              </b>
              <small>
                {request.format === 'singles' ? '單打' : '雙打'} · 至{' '}
                {dateLabel(new Date(request.review.due).toISOString())} 到期
              </small>
              <details>
                <summary>查看球員分析</summary>
                <pre>{request.summary}</pre>
              </details>
              <label>
                教練暱稱
                <input maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                回覆內容
                <textarea value={comment} maxLength={1800} onChange={(e) => setComment(e.target.value)} />
              </label>
              <label>
                建議練習（選填）
                <textarea value={exercise} maxLength={400} onChange={(e) => setExercise(e.target.value)} />
              </label>
              <label>
                回看秒數（選填，{request.start} 至 {request.end} 秒）
                <input
                  type="number"
                  min={request.start}
                  max={request.end}
                  step=".01"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </label>
              <button
                className="btn primary"
                disabled={busy || !name.trim() || !comment.trim()}
                onClick={answer}
              >
                匯出教練回覆
              </button>
              <small>回覆檔含暱稱、文字、秒數和邀請碼，未加密。關閉視窗即清除本次草稿。</small>
            </>
          )}
        </Modal>
      )}
    </>
  )
}
type Props = {
  idx: MatchIndex
  report: MatchReport
  selected: number
  seek: (t: number) => void
  actions: Actions
  save: (review?: Review) => Promise<void>
}
function preview(idx: MatchIndex, r: Review, report: MatchReport) {
  try {
    return askCoach(idx, r, report).summary
  } catch (e) {
    return error(e)
  }
}
export function CoachReview({ idx, report, selected, seek, actions, save }: Props) {
  const r = idx.review
  const [scope, setScope] = useState<ShareScope>('observations')
  const scopes = {
    question: '只附問題',
    observations: '附觀察與時間，隱藏估級',
    analysis: '附觀察、時間及個人估級',
  }
  const [question, setQuestion] = useState(''),
    [busy, setBusy] = useState(false),
    [remove, setRemove] = useState(false)
  const [pending, setPending] = useState<Review>()
  const file = useRef<HTMLInputElement>(null)
  async function handle(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    try {
      await task()
    } catch (e) {
      actions.notify(error(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <details>
      <summary>請教教練{r ? ' · ' + code(r.subject) + (r.reply ? ' 已收到回覆' : ' 等待回覆') : ''}</summary>
      <div className="stack compact">
        {!r ? (
          <>
            <label>
              向教練詢問 {code(selected)} 的表現
              <textarea
                placeholder="想請教教練的問題"
                value={question}
                maxLength={500}
                onChange={(e) => setQuestion(e.target.value)}
              />
            </label>
            <label>
              分享範圍
              <select value={scope} onChange={(e) => setScope(e.target.value as ShareScope)}>
                {Object.entries(scopes).map(([value, title]) => (
                  <option value={value} key={value}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <small>
              邀請含問題、場內代號、賽制、起訖秒數、期限與邀請碼。選擇附觀察會加入整場摘要與所選球員的量測。邀請不含暱稱、原片、聲音或座標，請避免在問題內輸入個資。
            </small>
            <button
              className="btn"
              disabled={busy || !question.trim()}
              onClick={() =>
                handle(async () => {
                  await save(newReview(idx, selected, question, scope))
                  setScope('observations')
                  setQuestion('')
                })
              }
            >
              建立 14 天邀請
            </button>
          </>
        ) : (
          <>
            <b>
              {code(r.subject)} · {r.question}
            </b>
            <small>{scopes[r.scope ?? 'observations']}</small>
            {r.edits !== idx.edits && <small>比賽判讀已變更，這份邀請對應較早的紀錄。</small>}
            {r.reply ? (
              <>
                <p>
                  {r.reply.from}　{r.reply.comment}
                </p>
                {r.reply.time !== undefined && (
                  <button className="link" onClick={() => seek(r.reply!.time!)}>
                    回看 {timeLabel(r.reply.time)}
                  </button>
                )}
                {r.reply.exercise && (
                  <>
                    <p>{r.reply.exercise}</p>
                    <button
                      className="btn"
                      onClick={() => actions.add(code(r.subject) + ' · 教練建議', r.reply!.exercise)}
                    >
                      加入教練練習
                    </button>
                  </>
                )}
              </>
            ) : r.edits !== idx.edits ? (
              <small>為避免更新後的內容和回覆不符，請移除舊邀請後重建。</small>
            ) : Date.now() > r.due ? (
              <small>已到期。移除後可以建立新邀請。</small>
            ) : (
              <>
                <small>
                  請親自將邀請檔交給教練。教練可在「紀錄庫 →
                  教練回覆球員」讀取檔案，回覆後再交還給你。到期日為{' '}
                  {dateLabel(new Date(r.due).toISOString())}。
                </small>
                <details>
                  <summary>預覽附加內容</summary>
                  <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {preview(idx, r, report)}
                  </pre>
                </details>
                <button
                  disabled={busy || r.edits !== idx.edits}
                  className="btn"
                  onClick={() =>
                    handle(async () => {
                      const msg = await download(JSON.stringify(askCoach(idx, r, report)), 'json')
                      if (msg) actions.notify(msg)
                    })
                  }
                >
                  匯出邀請檔
                </button>
                <input
                  type="file"
                  hidden
                  aria-label="選擇教練回覆檔"
                  ref={file}
                  accept=".json,application/json"
                  onChange={(e) => handle(async () => setPending(acceptReply(await read(e), r, idx)))}
                />
                <button disabled={busy} className="btn" onClick={() => file.current?.click()}>
                  匯入教練回覆
                </button>
                {pending?.reply && (
                  <Modal title="確認教練回覆" close={() => setPending(undefined)}>
                    <p>檔案符合邀請碼，請自行確認寄件人。每份邀請只接受一份回覆。</p>
                    <b>{pending.reply.from}</b>
                    <p>{pending.reply.comment}</p>
                    <p>{pending.reply.exercise}</p>
                    <button
                      className="btn primary"
                      onClick={() =>
                        handle(async () => {
                          if (Date.now() > r.due) throw Error('已到期。')
                          await save(pending)
                          setPending(undefined)
                        })
                      }
                    >
                      接受回覆
                    </button>
                  </Modal>
                )}
              </>
            )}
            <button className="link red" disabled={busy} onClick={() => setRemove(true)}>
              移除邀請與回覆
            </button>
            {remove && (
              <Modal title="移除教練交流紀錄" close={() => setRemove(false)}>
                <p>將停止接受這份邀請的回覆，已傳送或備份的檔案仍由持有人保管。</p>
                <button
                  className="btn danger"
                  onClick={() =>
                    handle(async () => {
                      await save()
                      setRemove(false)
                    })
                  }
                >
                  確認移除
                </button>
              </Modal>
            )}
          </>
        )}
        <small>交流檔未加密，邀請碼只供比對。請向對方確認身分。移除或到期都無法撤回已傳送的檔案。</small>
      </div>
    </details>
  )
}
