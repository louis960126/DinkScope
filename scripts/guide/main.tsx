import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { StrokeGuide } from '@app/StrokeGuide'
import { formNames, isDink, type FormStroke } from '@app/strokeReference'
import { ForehandChoice, useForehandStance, forehandTip } from '@app/ForehandChoice'
import { stanceNames } from '@app/forehandStance'
import { coachCues, type CueId } from '@app/coachCues'
import { cueStage, type CoachLine } from '@app/formPlaylist'
import { motion, setup, framing, stanceLines, guidedList } from './playlist.mjs'
import embedded from 'virtual:guide'
import { Follow, timedTrack } from './Follow'
import { BeatLine, RhythmChoice } from '@app/FourBeatPractice'
import type { RhythmMode } from '@app/swingRhythm'
import './guide.css'
const categories = ['forehand', 'backhand', 'serve', 'dink'] as const
const strokeTitle = {
  forehand: '正手',
  backhand: '反手',
  serve: '發球',
  dink: '丁克球',
  backDink: '反手丁克',
}
const paths = {
  sound: 'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
  headset: 'M3 15v-3a9 9 0 0 1 18 0v3 M3 14q0-2 2-2h2v8H5q-2 0-2-2z M21 14q0-2-2-2h-2v8h2q2 0 2-2z',
  stop: 'M6 6h12v12H6z',
  play: 'M6 4l13 8-13 8z',
  camera: 'M3 3l18 18 M7 7H4a2 2 0 0 0-2 2v8q0 2 2 2h12 M12 6h3q2 0 2 2v3l5-3v9l-2-1',
  sequence: 'M4 6h16M4 12h8M4 18h8M16 11l6 4-6 4z',
  focus: 'M3 9V4h5 M16 4h5v5 M21 15v5h-5 M8 20H3v-5 M15 12a3 3 0 1 0-6 0a3 3 0 0 0 6 0',
}
function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={name === 'play' || name === 'stop' ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
function Guide() {
  const [stroke, choose] = useState<FormStroke>('forehand')
  const [forehandStance, setForehandStance] = useForehandStance()
  const [dink, setDink] = useState<'dink' | 'backDink'>('dink')
  const [hand, setHand] = useState<'right' | 'left'>('right')
  const [section, setSection] = useState(0)
  const [stage, setStage] = useState(0)
  const [epoch, reset] = useState(0)
  const [single, setSingle] = useState(false)
  const [active, setActive] = useState<{ key: CueId; queue: boolean } | null>(null)
  const [error, setError] = useState(false)
  const [progress, setProgress] = useState(0)
  const feet = section === 1 && isDink(stroke)
  const rows: CoachLine[] =
    section === 3
      ? guidedList(stroke)
      : section === 0
        ? motion[stroke]
        : section === 1
          ? feet
            ? [...stanceLines, ...setup]
            : setup
          : framing
  const track = useRef<HTMLAudioElement>(null)
  const timed = useRef<string | null>(null)
  const [following, setFollowing] = useState(false)
  const [mode, changeMode] = useState<RhythmMode>('words')
  const host = useRef<HTMLDivElement>(null)
  const run = useRef(0)
  const haltOnPose = useRef(false)
  const haltSpeech = useCallback(() => {
    run.current++
    const a = track.current
    if (a) {
      a.onended = null
      a.onerror = null
      a.ontimeupdate = null
      a.pause()
      if (a.hasAttribute('src')) {
        a.removeAttribute('src')
        a.load()
      }
    }
    if (timed.current) URL.revokeObjectURL(timed.current)
    timed.current = null
    setFollowing(false)
    setProgress(0)
    setActive(null)
    setError(false)
  }, [])
  const haltPose = useCallback(() => {
    haltOnPose.current = false
    const old = host.current?.contains(document.activeElement) ? document.activeElement : null
    reset((k) => k + 1)
    if (old)
      requestAnimationFrame(() =>
        host.current?.querySelector<HTMLButtonElement>('button.sg-play')?.focus({ preventScroll: true }),
      )
  }, [])
  const stop = useCallback(() => {
    haltSpeech()
    haltPose()
  }, [haltSpeech, haltPose])
  const nextPose = useCallback(
    (n: number) => {
      setStage(n)
      if (n > 0 && haltOnPose.current) haltPose()
    },
    [haltPose],
  )
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') stop()
    }
    function onHide() {
      if (document.hidden) stop()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pagehide', stop)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pagehide', stop)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [stop])
  // Measure the exercise panel after swapping the manual controls for the timer.
  // The wide layout also changes when the phone rotates during a set.
  useEffect(() => {
    if (!following) return
    let frame = 0
    const align = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() =>
        host.current?.closest('.motion')?.scrollIntoView({ block: 'center' }),
      )
    }
    align()
    window.addEventListener('resize', align)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', align)
    }
  }, [following])
  function startGroup() {
    stop()
    setStage(0)
    if (following) return
    const el = track.current!
    const id = run.current
    function fail() {
      if (run.current !== id) return
      haltSpeech()
      setError(true)
    }
    try {
      timed.current = timedTrack(stroke, mode)
      el.src = timed.current
      el.onerror = fail
      el.onended = () => {
        if (run.current === id) haltSpeech()
      }
      setFollowing(true)
      void el.play().catch(fail)
    } catch {
      fail()
    }
  }
  function play(from: number, queue: boolean) {
    const element = track.current!
    stop()
    const id = run.current
    function playAt(index: number) {
      if (run.current !== id) return
      if (index >= rows.length) {
        haltSpeech()
        return
      }
      const [key, , pose] = rows[index]
      setStage(cueStage(pose))
      setActive({ key, queue })
      setProgress(0)
      function fail() {
        if (run.current === id) {
          haltSpeech()
          setError(true)
        }
      }
      element.onerror = fail
      element.onended = () => {
        if (id !== run.current) return
        if (queue) playAt(index + 1)
        else haltSpeech()
      }
      element.ontimeupdate = () => {
        if (run.current === id && element.duration > 0)
          setProgress(Math.min(1, element.currentTime / element.duration))
      }
      element.src = embedded.sounds[key]
      void element.play().catch(fail)
    }
    playAt(from)
  }
  function selectStroke(s: FormStroke) {
    stop()
    choose(s)
    if (s === 'dink' || s === 'backDink') setDink(s)
    setSection(0)
    setStage(0)
  }
  const label = [
    '預備',
    stroke === 'serve' ? '手放低' : isDink(stroke) ? '小幅拉拍' : '拉拍',
    '擊球',
    '送拍',
  ][stage]
  return (
    <>
      <header className="mast">
        <div className="brand">
          <img src={embedded.icon} width="37" height="37" alt="" />
          DinkScope
        </div>
        <div className="privacy">
          <Icon name="camera" size={18} />
          離線試用，不開相機
        </div>
      </header>
      <main>
        <div className="intro">
          <h1>跟著示範練四種球路</h1>
          <p>正手有兩種站姿，停在同一格就能切換比較。</p>
        </div>
        <div className="picker" role="group" aria-label="選擇球路">
          {categories.map((s, i) => (
            <button
              type="button"
              key={s}
              aria-pressed={s === 'dink' ? isDink(stroke) : stroke === s}
              onClick={() => selectStroke(s === 'dink' ? dink : s)}
            >
              <span aria-hidden="true">0{i + 1}</span>
              {strokeTitle[s]}
            </button>
          ))}
        </div>
        {stroke === 'forehand' && (
          <ForehandChoice
            value={forehandStance}
            onChange={(v) => {
              if (!following) stop()
              setForehandStance(v)
            }}
          />
        )}
        {isDink(stroke) && (
          <div className="dink-choice">
            <div role="group" aria-label="丁克打法">
              <button aria-pressed={stroke === 'dink'} onClick={() => selectStroke('dink')}>
                正手丁克
              </button>
              <button aria-pressed={stroke === 'backDink'} onClick={() => selectStroke('backDink')}>
                單手反手丁克
              </button>
            </div>
            <p>左右手都能練兩種打法。切換正反手會保留持拍手。</p>
          </div>
        )}
        <div className="cards" data-following={following}>
          <section className="panel motion" aria-labelledby="motion-name">
            <div className="title">
              <h2 id="motion-name">
                <Icon name="focus" />
                {stroke === 'forehand' ? '正手 · ' + stanceNames[forehandStance] : formNames[stroke]}
              </h2>
              <div className="hands" role="group" aria-label="持拍手">
                {(['right', 'left'] as const).map((h) => (
                  <button
                    key={h}
                    aria-pressed={hand === h}
                    onClick={() => {
                      stop()
                      setStage(0)
                      setHand(h)
                    }}
                  >
                    {h === 'right' ? '右手' : '左手'}
                  </button>
                ))}
              </div>
            </div>
            <div
              className="visual"
              ref={host}
              onClickCapture={(e) => {
                const button = (e.target as Element).closest('button')
                if (!button) return
                haltSpeech()
                haltOnPose.current = single && button.getAttribute('aria-label') === '播放示範'
              }}
            >
              {following ? (
                <Follow
                  mode={mode}
                  player={track}
                  stroke={stroke}
                  hand={hand}
                  forehandStance={forehandStance}
                />
              ) : (
                <StrokeGuide
                  key={epoch}
                  stroke={stroke}
                  hand={hand}
                  stage={stage}
                  onStage={nextPose}
                  forehandStance={forehandStance}
                />
              )}
            </div>
            {!following && (
              <div className="guide-rhythm">
                <RhythmChoice mode={mode} onMode={changeMode} />
                <BeatLine stroke={stroke} step={0} />
              </div>
            )}
            <div className="exercise">
              <button type="button" aria-pressed={following} onClick={startGroup}>
                <Icon name={following ? 'stop' : 'play'} size={15} />
                {following ? '停止跟練' : '跟練五拍'}
              </button>
              <span>
                {following
                  ? mode === 'off'
                    ? '只聽報數，跟著亮格空揮。'
                    : '跟著四拍口令空揮。'
                  : mode === 'off'
                    ? '保留教練提醒與每次報數。'
                    : '每次空揮 4 拍，練 5 次。'}
              </span>
            </div>
            {!following && (
              <>
                <div className="tip" aria-live="polite" aria-atomic="true">
                  <span>{label}</span>
                  <p>{forehandTip(stroke, stage, hand, forehandStance)}</p>
                </div>
                <div className="options">
                  <span>
                    <Icon name="play" size={14} />
                    播放示範，或選階段看定格
                  </span>
                  <label>
                    <input
                      type="checkbox"
                      checked={single}
                      onChange={(e) => {
                        stop()
                        setSingle(e.target.checked)
                      }}
                    />
                    每段暫停
                  </label>
                </div>
              </>
            )}
          </section>
          <section className="panel audio" aria-labelledby="audio-name">
            <div className="title">
              <h2 id="audio-name">
                <Icon name="headset" />
                台灣華語試聽
              </h2>
              <button
                className="queue"
                data-active={!!active}
                onClick={() => (active ? haltSpeech() : play(0, true))}
              >
                <Icon name={active ? 'stop' : 'sequence'} size={17} />
                {active ? '停止試聽' : '連續試聽'}
              </button>
            </div>
            <div className="scenarios" role="group" aria-label="提示情境">
              {[
                (stroke === 'dink' ? '正手丁克' : strokeTitle[stroke]) + '提醒',
                '預備姿勢',
                '入鏡檢查',
                '逐拍帶練',
              ].map((s, i) => (
                <button
                  key={s}
                  aria-pressed={i === section}
                  onClick={() => {
                    stop()
                    setSection(i)
                    setStage(0)
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
            {feet && (
              <p className="guide-stance">定點練習可勾選「檢查預備站距」。先讓雙腳入鏡，站得比肩膀略寬。</p>
            )}
            {section === 3 && (
              <p className="guide-stance">
                這裡只試聽報數。四拍跟練每 6 秒揮拍一次。
                想檢查動作，請從「動作練習」匯入影片。
              </p>
            )}
            <div className="lines">
              {rows.map(([id, situation], index) => {
                const playing = active?.key === id
                return (
                  <button
                    key={id}
                    type="button"
                    className="cue"
                    data-id={id}
                    aria-pressed={playing}
                    aria-label={(playing ? '停止' : '試聽') + '，' + situation + '，' + coachCues[id]}
                    onClick={() => (playing ? haltSpeech() : play(index, false))}
                  >
                    <span className="speak">
                      <Icon name={playing ? 'stop' : 'sound'} size={19} />
                    </span>
                    <span className="transcript">
                      <small>{situation}</small>
                      <span>{coachCues[id]}</span>
                    </span>
                    {playing && (
                      <span className="elapsed" style={{ transform: 'scaleX(' + progress + ')' }} />
                    )}
                  </button>
                )
              })}
            </div>
            <audio ref={track} preload="none" hidden />
            <div className="hint" role="status" data-failure={error}>
              {error
                ? '播放失敗，請用瀏覽器重新開啟本機檔案。'
                : following
                  ? '五拍示範播放中。點選試聽會中止跟練。'
                  : active
                    ? (active.queue ? '連續試聽中，' : '試聽中，') + coachCues[active.key]
                    : '點選任一句，同步查看對應姿勢。'}
            </div>
          </section>
        </div>
        <footer>
          <p>這裡只供示範與試聽。要比對自己的動作，請開啟 DinkScope App 的「動作練習」。</p>
          <details>
            <summary>關於版本與授權</summary>
            <pre>
              DinkScope {embedded.version}
              {'\n\n'}
              {embedded.notice}
            </pre>
          </details>
        </footer>
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Guide />)
