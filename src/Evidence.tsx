import { useEffect, useMemo, useRef, useState } from 'react'
import { PlayCircle } from 'lucide-react'
import { getAnalysis, nameOf, type Clip } from './data'
import { collectEvidence, evidenceClips, type Moment } from './evidence.ts'
import { skills, type SkillId } from './grading'
import { attachMedia } from './media'
import { rallyTime, rallyWings, tagLabel } from './rally.ts'
import { Modal } from './ui'
import './evidence.css'

const notes: Record<SkillId, string> = {
  forehand: '只計標為正手的抽球。回看直線與斜線的方向控制。',
  backhand: '只計標為反手的抽球。回看受壓下的深度與變線。',
  serve: '回看合法性、發球深度及左右區的變化。',
  return: '回看正反手接發球的深度與回位。',
  dink: '只計丁克球。回看連續對放時的球高和選球。',
  third: '候選拍需回看確認。同回合我方發球延續後，下一筆為本人抽球或放小球。若漏記，拍序可能有誤。',
  volley: '回看正反手截擊的落點與非截擊區線附近的腳步。',
  strategy: '只計同回合連續兩拍以上我方標記中的本人拍次。請回看整段的站位與決策，拍次結果無法判定戰術成效。',
}
const wingNames = { ...rallyWings, unknown: '未標正反手' }

function Replay({ moment: { clip, tag }, close }: { moment: Moment; close: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let active = true
    let detach: (() => void) | undefined
    const missing = '無法讀取原片，請核對影片紀錄。'
    getAnalysis(clip)
      .then(({ file }) => {
        if (!active) return
        if (!file || !ref.current) return setError(missing)
        detach = attachMedia(ref.current, file, setError)
      })
      .catch(() => {
        if (active) setError(missing)
      })
    return () => {
      active = false
      detach?.()
    }
  }, [clip])
  function seek(time: number) {
    const video = ref.current!
    video.pause()
    video.currentTime = Math.max(0, time)
  }
  return (
    <Modal title="回看標記" close={close}>
      <b>{nameOf(clip)}</b>
      <small>
        {rallyTime(tag.time)}　{tagLabel(tag)}
      </small>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          <video
            ref={ref}
            className="evidence-video"
            controls
            playsInline
            muted
            preload="auto"
            aria-label="原片回看"
            onLoadedMetadata={() => {
              seek(tag.time)
              setReady(true)
            }}
          />
          {ready ? (
            <div className="row wrap">
              <button className="btn small" onClick={() => seek(tag.time - 2)}>
                拍前 2 秒
              </button>
              <button className="btn small" onClick={() => seek(tag.time)}>
                回到標記
              </button>
            </div>
          ) : (
            <small role="status">正在讀取原片…</small>
          )}
        </>
      )}
    </Modal>
  )
}

type Props = {
  clips: Clip[]
  player: string
  focus?: SkillId
  onFocus: (id: SkillId) => void
}

export function Evidence({ clips, player, focus, onFocus }: Props) {
  const { tagged, defaults } = useMemo(() => evidenceClips(clips, player), [clips, player])
  const names = useMemo(
    () => new Map(tagged.map((clip, i) => [clip.id, '#' + (i + 1) + ' ' + nameOf(clip)])),
    [tagged],
  )
  const [chosen, setChosen] = useState<Set<string>>()
  const [showConflicts, setShowConflicts] = useState(false)
  const selected = chosen ?? defaults
  const result = useMemo(() => collectEvidence(clips, player, selected), [clips, player, selected])
  const [replay, setReplay] = useState<Moment>()
  const active = focus ?? skills.find((s) => result.skills[s.id].total)?.id ?? 'forehand'
  const group = result.skills[active]
  const legacy = tagged.length - defaults.size
  function toggle(id: string) {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setChosen(next)
  }
  return (
    <details className="item evidence">
      <summary>
        跨影片觀察 <small>本人 {result.total} 拍</small>
      </summary>
      {!tagged.length ? (
        <small>在分析室用「逐球標記」記下球員、正反手、回合及結果，儲存影片紀錄後即可比對。</small>
      ) : (
        <div className="stack compact">
          <details className="evidence-filter" open={!defaults.size || undefined}>
            <summary>
              篩選影片 · 已選 {result.included} / {tagged.length} 筆
            </summary>
            <small>
              只列有標記的紀錄，含分析區間外的拍次。請選相同賽制與條件，排除重複的剪輯。篩選只用於本次查看。
            </small>
            <div className="row wrap">
              <button className="link" onClick={() => setChosen(undefined)}>
                恢復預設
              </button>
              <button className="link" onClick={() => setChosen(new Set())}>
                全部取消
              </button>
            </div>
            <div className="evidence-list">
              {tagged.map((clip) => (
                <label className="check" key={clip.id}>
                  <input type="checkbox" checked={selected.has(clip.id)} onChange={() => toggle(clip.id)} />
                  <span>
                    {names.get(clip.id)}
                    <small>
                      {rallyTime(clip.start)} – {rallyTime(clip.end)} · {clip.tags.length} 筆標記
                      {!clip.sourceId && ' · 來源未明'}
                    </small>
                  </span>
                </label>
              ))}
            </div>
          </details>
          {legacy > 0 && <small>{legacy} 筆缺少原片識別，預設不納入。請先確認沒有重複再勾選。</small>}
          {result.duplicates > 0 && <small>已合併同來源的 {result.duplicates} 筆重複標記。</small>}
          {!!result.conflicts.length && (
            <details className="evidence-conflict" onToggle={(e) => setShowConflicts(e.currentTarget.open)}>
              <summary>已排除 {result.conflicts.length} 組標記衝突</summary>
              <small>同來源的標記時間過近但內容不同或拍次不明。請核對並只選正確版本。</small>
              <div className="evidence-list">
                {showConflicts &&
                  result.conflicts.map((items, i) => (
                    <div key={i}>
                      <b>第 {i + 1} 組</b>
                      {items.map(({ clip, tag }) => (
                        <small key={clip.id + '/' + tag.id}>
                          {names.get(clip.id)}　{rallyTime(tag.time)}　{tagLabel(tag)}
                        </small>
                      ))}
                    </div>
                  ))}
              </div>
            </details>
          )}
          {!!(result.partners || result.unknown) && (
            <small>
              未計搭檔 {result.partners} 拍、未指定球員 {result.unknown} 拍。請在逐球標記中指定「本人」。
            </small>
          )}
          {!result.included ? (
            <small>請勾選要觀察的影片紀錄。</small>
          ) : (
            <>
              <div className="evidence-grid" role="group" aria-label="選擇觀察技能">
                {skills.map((skill) => (
                  <button key={skill.id} aria-pressed={active === skill.id} onClick={() => onFocus(skill.id)}>
                    {skill.id === 'third' ? '第三拍候選' : skill.label}
                    <span>
                      {result.skills[skill.id].total ? result.skills[skill.id].total + ' 拍' : '待補'}
                    </span>
                  </button>
                ))}
              </div>
              <small>{notes[active]}</small>
              {(active === 'forehand' || active === 'backhand') && !!result.missingWing && (
                <small>另有 {result.missingWing} 拍抽球未指定正反手。</small>
              )}
              {(active === 'strategy' || active === 'third') && !!result.missingRally && (
                <small>另有 {result.missingRally} 拍未填回合編號，無法判讀拍序。</small>
              )}
              {!group.total ? (
                <small>尚無符合這項條件的本人標記，建議先留白。</small>
              ) : (
                <>
                  <div className="evidence-summary" aria-live="polite">
                    <b>
                      成功 {group.success}　失誤 {group.errors}　共 {group.total} 拍
                    </b>
                    <small>
                      延續 {group.kept} · 致勝 {group.winner} · 掛網 {group.net} · 出界 {group.out} · 其他失誤{' '}
                      {group.fault}
                    </small>
                    <small>
                      {(['forehand', 'backhand', 'unknown'] as const)
                        .flatMap((key) => {
                          const { success, errors } = group.wings[key]
                          return success || errors
                            ? [wingNames[key] + ' ' + success + ' 成 ' + errors + ' 失']
                            : []
                        })
                        .join('　')}
                    </small>
                    <small>
                      來自 {group.clips} 筆紀錄 · {group.sequences} 段已編號回合
                    </small>
                  </div>
                  <b>代表拍次</b>
                  {group.examples.map((m) => (
                    <div className="evidence-example" key={m.tag.result}>
                      <div className="grow">
                        <b>
                          {rallyTime(m.tag.time)}　{tagLabel(m.tag)}
                        </b>
                        <small>
                          {names.get(m.clip.id)}
                          {!m.clip.hasVideo && ' · 未保留原片'}
                        </small>
                      </div>
                      {m.clip.hasVideo && (
                        <button
                          className="link"
                          aria-label={'回看 ' + rallyTime(m.tag.time) + ' ' + tagLabel(m.tag)}
                          onClick={() => setReplay(m)}
                        >
                          <PlayCircle size={16} />
                          回看
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}
              <small>
                延續和致勝計為成功。各項可重疊，只反映已標記拍次。請另行判斷技能等級，實戰拍次不能代填十球測試。
              </small>
            </>
          )}
        </div>
      )}
      {replay && <Replay moment={replay} close={() => setReplay(undefined)} />}
    </details>
  )
}
