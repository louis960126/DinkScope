import { useCallback, useEffect, useRef, useState } from 'react'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { ChevronLeft, ChevronRight, CircleCheck, ListPlus, Play, Square, Volume2 } from 'lucide-react'
import { createCuePlayer } from './coachAudio'
import { coachCues, type CueId } from './coachCues'
import { canCompare, sameSwing, type ComparisonProps } from './formComparison'
import { focusList, nextDrill } from './formPractice'
import { samePractice } from './practiceAliases'
import { FormTable, TurnNote, reportTitle } from './FormReview'
import { TurnComparison } from './TurnComparison'
import { WristPath } from './WristPath'
import type { FormProfile, SwingReport } from './strokeReference'
import type { FormStats } from './strokeCoach'
import type { Actions } from './ui'
import './formBook.css'

type Plan = Pick<Actions, 'data' | 'add'>
type Props = FormProfile &
  ComparisonProps & {
    stats: FormStats
    plan: Plan
    onTime?: (time: number) => void
    onTurn?: (time: number) => void
    at?: number
    play?: (report: SwingReport) => void
    beforeVoice?: () => void
    blocked?: boolean
  }
function usePreview(beforeVoice?: () => void) {
  const player = useRef<ReturnType<typeof createCuePlayer> | null>(null)
  const [speaking, say] = useState<CueId>()
  const [error, problem] = useState(false)
  const stop = useCallback(() => {
    player.current?.close()
    player.current = null
    say(undefined)
  }, [])
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop()
    }
    window.addEventListener('pagehide', stop)
    document.addEventListener('visibilitychange', hide)
    // On iOS the app can resign active before the web view becomes hidden.
    const listener = Capacitor.isNativePlatform()
      ? App.addListener('appStateChange', ({ isActive }) => {
          if (!isActive) stop()
        })
      : undefined
    return () => {
      window.removeEventListener('pagehide', stop)
      document.removeEventListener('visibilitychange', hide)
      void listener?.then((l) => l.remove()).catch(() => {})
      stop()
    }
  }, [stop])
  function toggle(key: CueId) {
    stop()
    if (speaking === key) return
    beforeVoice?.()
    problem(false)
    function fail() {
      stop()
      problem(true)
    }
    try {
      const audio = createCuePlayer(fail)
      player.current = audio
      say(key)
      void audio.say(key, stop)
    } catch {
      fail()
    }
  }
  return { speaking, stop, toggle, error }
}
function PracticeCard({ stroke, fix, plan }: Pick<Props, 'stroke' | 'plan'> & { fix?: CueId }) {
  const { title, focus, repeat, detail } = nextDrill(stroke, fix)
  const planned = plan.data.practice.some((p) => !p.done && samePractice(p.detail, detail))
  const [busy, set] = useState(false)
  async function add() {
    if (busy || planned) return
    set(true)
    try {
      await plan.add(title, detail)
    } finally {
      set(false)
    }
  }
  return (
    <div className="fb-plan">
      <strong>下一組怎麼練</strong>
      <p>
        {focus}
        {repeat}
      </p>
      <button className="btn" disabled={planned || busy} onClick={add}>
        {planned ? <CircleCheck /> : <ListPlus />}
        {planned ? '已在訓練計畫' : '加入訓練計畫'}
      </button>
      <small>只加入練習文字，不存影片或身體數據。</small>
    </div>
  )
}

export function FormBook({
  stroke,
  hand,
  stats,
  plan,
  onTime,
  onTurn,
  play,
  beforeVoice,
  at,
  blocked,
  comparison,
  onCompare,
}: Props) {
  const { recent, attempts, preparation } = stats
  const base = attempts - recent.length
  const summary = focusList(stats)
  const voice = usePreview(beforeVoice)
  useEffect(() => {
    if (blocked) voice.stop()
  }, [blocked, voice.stop])
  const [chosen, choose] = useState(recent.length - 1)
  useEffect(() => {
    if (at === undefined) return
    const within = recent.findIndex((r) => at >= r.start && at <= r.at)
    if (within >= 0 && within !== chosen) {
      voice.stop()
      choose(within)
    }
  }, [at, recent, chosen, voice.stop])
  const report = recent[chosen]
  const reference = comparison?.stroke === stroke ? comparison : undefined
  const selected = !!report && !!reference && sameSwing(report, reference.report)
  const eligible = !!report && canCompare(report)
  const source = onTime ? 'clip' : 'live'
  const number = base + chosen + 1
  const comparisonTools = (onCompare || reference) && (report || reference) && (
    <div className="fb-compare" role="group" aria-label="揮拍對照">
      {reference && (
        <strong>
          對照 · {reference.source === 'clip' ? '影片' : '即時訓練'}第 {reference.number} 拍
          {selected && '（目前這拍）'}
        </strong>
      )}
      {report && !reference && comparison && (
        <small>已選的對照屬於其他球種，這組不套用。重新選拍會取代原對照。</small>
      )}
      {onCompare && (
        <div className="fb-compare-actions">
          {report && !selected && (
            <button
              type="button"
              className="btn"
              disabled={!eligible || blocked}
              onClick={() => onCompare({ stroke, hand, report, number, source })}
            >
              選這拍做對照
            </button>
          )}
          {reference && (
            <button type="button" className="link" onClick={() => onCompare(undefined)}>
              清除對照
            </button>
          )}
        </div>
      )}
      {selected || !report ? (
        <small>查看同一球種的另一拍，可以比較肩髖轉向和手腕路徑。</small>
      ) : !eligible ? (
        <small>只有這組沒有修正提示的完整揮拍能選為對照。</small>
      ) : !reference ? (
        <small>可對照同一球種的練習影片。離開動作練習時清除。</small>
      ) : null}
      {reference && report && !selected && (
        <small>
          兩條手腕路徑分拉拍、送拍，按時間比例同步。
          {reference.hand !== hand && '持拍手不同，已左右翻轉對照路徑和肩髖圖。'}
        </small>
      )}
      <b>對照僅供觀察，固定參考不變。</b>
    </div>
  )
  const currentKey = report?.fix ?? report?.praise ?? 'niceSwing'
  const torsoKey = report?.turn?.fix ?? report?.turn?.listen
  const speak = (key: CueId, label: string) => (
    <button className="btn" onClick={() => voice.toggle(key)}>
      {voice.speaking === key ? <Square /> : <Volume2 />}
      {voice.speaking === key ? '停止語音' : label}
    </button>
  )
  function select(i: number) {
    const next = recent[i]
    if (!next) return
    voice.stop()
    choose(i)
    onTime?.(next.path[next.split].t)
  }
  return (
    <div className="fb">
      {!!stats.relocated && (
        <div className="fb-prep">
          <strong>有 {stats.relocated} 段橫移未列入比對</strong>
          <p>請固定手機，在原地練短推。要練移動擊球時，請關閉站距檢查。</p>
        </div>
      )}
      {preparation && (
        <div className="fb-prep">
          <strong>起始姿勢提醒</strong>
          <p>{coachCues[preparation.key]}</p>
          {preparation.ratio !== undefined && (
            <small>當時站距約為肩寬的 {preparation.ratio.toFixed(2)} 倍</small>
          )}
          <div>
            {speak(preparation.key, '聽預備提示')}
            {onTime && (
              <button className="link" onClick={() => onTime(preparation.t)}>
                查看這一格
              </button>
            )}
          </div>
        </div>
      )}
      {voice.error && <small role="alert">語音暫時無法播放，請參考畫面提示。</small>}
      {summary.length > 0 && (
        <div className="fb-top">
          <strong>這組最常提醒</strong>
          {summary.map(({ key, label, count, index }) => (
            <button className="fb-row" key={key} disabled={index < 0} onClick={() => select(index)}>
              <span>{label}</span>
              <span>{count} 次</span>
              {index >= 0 && <ChevronRight />}
            </button>
          ))}
          <small>每拍只統計第一項修正。點選可回看最近一拍。</small>
        </div>
      )}
      {report ? (
        <>
          <div className="fb-pick">
            <button disabled={chosen === 0} aria-label="上一拍" onClick={() => select(chosen - 1)}>
              <ChevronLeft />
            </button>
            <select aria-label="選擇揮拍" value={chosen} onChange={(e) => select(+e.target.value)}>
              {recent.map((r, i) => (
                <option key={i} value={i}>
                  第 {base + i + 1} 拍 ·{' '}
                  {r.fix ? '需修正' : r.turn?.kind === 'unknown' ? '手腕符合' : '符合參考'}
                </option>
              ))}
            </select>
            <button
              aria-label="下一拍"
              disabled={chosen === recent.length - 1}
              onClick={() => select(chosen + 1)}
            >
              <ChevronRight />
            </button>
          </div>
          {base > 0 && <small>保留最近 {recent.length} 拍的路徑，次數統計涵蓋整組。</small>}
          <h3 aria-live="polite" className={report.fix ? 'fr-fix' : ''}>
            {reportTitle(report)}
          </h3>
          <div className="fb-tools">
            {speak(currentKey, report.fix ? '聽修正提示' : '聽鼓勵')}
            {torsoKey && torsoKey !== currentKey && speak(torsoKey, '聽轉身提示')}
            {play && (
              <button className="btn" onClick={() => play(report)}>
                <Play />
                慢放這一拍
              </button>
            )}
          </div>
          <TurnNote report={report} />
          <TurnComparison
            hand={hand}
            report={report}
            reference={selected ? undefined : reference}
            at={at}
            onTurn={
              onTurn
                ? (time) => {
                    voice.stop()
                    onTurn(time)
                  }
                : undefined
            }
          />
          <FormTable report={report} />
          <small>肩到髖的長度為 100%，髖部高度為 0%。數字代表距離，並非得分。</small>
          {comparisonTools}
          <WristPath
            key={chosen}
            report={report}
            stroke={stroke}
            hand={hand}
            onTime={onTime}
            at={at}
            comparison={reference}
          />
          <PracticeCard stroke={stroke} fix={report.fix} plan={plan} />
        </>
      ) : (
        <>
          <p>這組還沒有可比對的完整揮拍。請正面入鏡，手放身前停穩，再慢慢拉拍、送拍和回位。</p>
          {comparisonTools}
          {preparation && <PracticeCard stroke={stroke} fix={preparation.key} plan={plan} />}
        </>
      )}
    </div>
  )
}
