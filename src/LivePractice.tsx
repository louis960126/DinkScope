import { useCallback, useEffect, useRef, useState } from 'react'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { ChevronLeft, Headphones, LockKeyhole, Square, Volume2, ScanLine, Film } from 'lucide-react'
import { createCuePlayer } from './coachAudio'
import { CoachVolume } from './CoachVolume'
import { coachCues, type CueId } from './coachCues'
import './liveCoach.css'
import { StrokeGuide } from './StrokeGuide'
import { ForehandChoice, forehandTip, useForehandStance } from './ForehandChoice'
import { FourBeatPractice, RhythmChoice } from './FourBeatPractice'
import { type RhythmMode } from './swingRhythm'
import type { Actions } from './ui'
import type { Comparison } from './formComparison'
import { FormClip } from './FormClip'
import { cueStage, motion as examples, stanceLines, turnPreview, type CoachLine } from './formPlaylist'
import { formNames, isDink, type FormStroke, type FormProfile } from './strokeReference'

import { FormCriteria, StanceChoice } from './FormReview'
function Switch<T extends string | number>({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string
  options: [T, string][]
  selected: T
  onSelect: (v: T) => void
}) {
  return (
    <div className="lc-options" role="group" aria-label={label}>
      {options.map(([v, s]) => (
        <button key={v} aria-pressed={v === selected} onClick={() => onSelect(v)}>
          {s}
        </button>
      ))}
    </div>
  )
}
type Player = ReturnType<typeof createCuePlayer>
export function LiveCoach({
  back,
  blocked,
  plan,
  launch,
}: {
  back: () => void
  blocked: boolean
  plan: Pick<Actions, 'data' | 'add'>
  launch?: { stroke: FormStroke; file?: File }
}) {
  // Self-paced practice has no live camera session. Only an explicitly
  // selected file can enter the video analysis workflow.
  const [config, set] = useState<FormProfile>({ hand: 'right', stroke: launch?.stroke ?? 'forehand' })
  const { stroke, hand } = config
  const checkFeet = !!(isDink(stroke) && config.stance)
  const sound = useRef<Player | null>(null)
  const fourBeatRef = useRef<{ stop: () => void }>(null)
  const [stage, setStage] = useState(0)
  const [forehandStance, setForehandStance] = useForehandStance()
  const [rhythmMode, setRhythmMode] = useState<RhythmMode>('words')
  const [rhythmPlaying, setRhythmPlaying] = useState(false)
  const [audioError, audioNote] = useState('')
  const [testing, test] = useState(false)
  const [demoCue, audition] = useState<CueId>()
  const [turnDemo, showTurnDemo] = useState(false)
  const [guideId, resetGuide] = useState(0)
  const [clip, reviewClip] = useState(!!launch)
  const [firstFile, setFirstFile] = useState(launch?.file)
  const [comparison, compare] = useState<Comparison>()
  const release = useCallback(() => {
    fourBeatRef.current?.stop()
    const s = sound.current
    sound.current = null
    s?.close()
    audition(undefined)
    showTurnDemo(false)
    test(false)
  }, [])
  const startRhythm = useCallback(() => {
    release()
    resetGuide((id) => id + 1)
    setStage(0)
    setRhythmPlaying(true)
  }, [release])
  const endRhythm = useCallback(() => setRhythmPlaying(false), [])

  useEffect(() => {
    const suspend = release
    const visibility = () => {
      if (document.hidden) suspend()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', suspend)
    const listener = Capacitor.isNativePlatform()
      ? App.addListener('appStateChange', ({ isActive }) => {
          if (!isActive) suspend()
        })
      : undefined
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', suspend)
      void listener?.then((l) => l.remove()).catch(() => {})
      release()
    }
  }, [release])
  useEffect(() => {
    if (blocked) release()
  }, [blocked, release])
  function speaker() {
    release()
    audioNote('')
    function failed() {
      release()
      audioNote('語音無法播放，請再試音。')
    }
    try {
      sound.current = createCuePlayer(failed)
    } catch {
      failed()
    }
    return sound.current
  }
  function tryVoice() {
    const audio = speaker()
    if (!audio) return
    test(true)
    void audio.say('test', () => {
      test(false)
      release()
    })
  }
  function previewCue(key: CueId, pose: CoachLine[2]) {
    if (demoCue === key) {
      release()
      return
    }
    const audio = speaker()
    if (!audio) return
    // Stop an automatic demonstration before showing the selected correction.
    resetGuide((id) => id + 1)
    setStage(cueStage(pose))
    audition(key)
    void audio.say(key, release)
  }
  function previewRotation() {
    if (turnDemo || !stroke || blocked || document.hidden) {
      release()
      return
    }
    const audio = speaker()
    if (!audio) return
    const lines = turnPreview[stroke]
    resetGuide((id) => id + 1)
    showTurnDemo(true)
    audio.sequence(
      lines.map(([key]) => key),
      release,
      (key) => {
        const step = lines.find(([cue]) => cue === key)
        if (step) setStage(cueStage(step[1]))
        audition(key)
      },
    )
  }

  function choose(stroke: FormStroke) {
    release()
    setStage(0)
    set({ ...config, stroke })
  }
  if (clip && stroke)
    return (
      <FormClip
        stroke={stroke}
        forehandStance={forehandStance}
        onForehandStanceChange={setForehandStance}
        initialFile={firstFile}
        comparison={comparison}
        onCompare={compare}
        hand={hand}
        plan={plan}
        blocked={blocked}
        stance={config.stance}
        back={(s, h, stance) => {
          setFirstFile(undefined)
          choose(s)
          set((prev) => ({ ...prev, hand: h, stance }))
          reviewClip(false)
          window.scrollTo(0, 0)
        }}
      />
    )

  return (
    <section className="lc lc-standard lc-practice">
      <div className="lc-head">
        <button className="link" onClick={back}>
          <ChevronLeft />
          返回
        </button>
        <h1>動作練習</h1>
        <span>
          <Headphones />
        </span>
      </div>
      {audioError && (
        <p role="alert" className="lc-notice">
          {audioError}
        </p>
      )}
      <div className="lc-columns">
        <div className="lc-panel">
          <div className="lc-heading">
            <span className="lc-state idle">
              <i />
              動作示範
            </span>
            <span>
              {formNames[stroke]} · {hand === 'right' ? '右手' : '左手'}
            </span>
          </div>
          <div className="lc-image">
            <StrokeGuide
              key={stroke + hand + guideId}
              onInteract={rhythmPlaying || turnDemo || demoCue ? release : undefined}
              stroke={stroke}
              forehandStance={forehandStance}
              hand={hand}
              stage={stage}
              onStage={setStage}
            />
          </div>
          {stroke === 'forehand' && (
            <ForehandChoice
              value={forehandStance}
              onChange={(value) => {
                release()
                setForehandStance(value)
              }}
            />
          )}
          <div className="lc-rhythm">
            <RhythmChoice
              mode={rhythmMode}
              onMode={(mode) => {
                release()
                setRhythmMode(mode)
              }}
            />
            <FourBeatPractice
              ref={fourBeatRef}
              stroke={stroke}
              hand={hand}
              forehandStance={forehandStance}
              mode={rhythmMode}
              onStart={startRhythm}
              onEnd={endRhythm}
              onStage={setStage}
            />
          </div>
          <div className="lc-instruction">
            <ScanLine />
            <div>
              <b>{demoCue ? coachCues[demoCue] : forehandTip(stroke, stage, hand, forehandStance)}</b>
              <div className="lc-turn-audio">
                <button type="button" className="link" onClick={previewRotation}>
                  {turnDemo ? <Square /> : <Volume2 />}
                  {turnDemo ? '停止轉身示範' : '聽轉身示範'}
                </button>
                <small>
                  {stroke === 'serve'
                    ? '進階發力選練'
                    : isDink(stroke)
                      ? '穩住重心，輕推就好'
                      : '拉拍、轉肩、送拍'}
                </small>
              </div>
            </div>
          </div>
        </div>
        <div className="lc-setup">
          <div className="fr-choice">
            <Switch<FormStroke>
              label="球種"
              selected={isDink(stroke) ? 'dink' : stroke}
              onSelect={choose}
              options={[
                ['forehand', '正手'],
                ['backhand', '反手'],
                ['serve', '發球'],
                ['dink', '丁克球'],
              ]}
            />
            {isDink(stroke) && (
              <Switch<FormStroke>
                label="丁克方向"
                selected={stroke}
                onSelect={choose}
                options={[
                  ['dink', '正手丁克'],
                  ['backDink', '單手反手丁克'],
                ]}
              />
            )}

            <label>
              持拍手
              <select
                aria-label="持拍手"
                value={hand}
                onChange={(e) => {
                  release()
                  setStage(0)
                  set({ ...config, hand: e.target.value === 'left' ? 'left' : 'right' })
                }}
              >
                <option value="right">右手</option>
                <option value="left">左手</option>
              </select>
            </label>
          </div>
          <p>選好球種和持拍手，跟著四拍口令空揮。想檢查自己的動作，可以選一段練習影片來比對。</p>
          <CoachVolume />
          <button className="btn" disabled={testing} onClick={tryVoice}>
            <Headphones />
            {testing ? '試音中…' : '耳機試音'}
          </button>
          {isDink(stroke) && (
            <StanceChoice value={checkFeet} onChange={(stance) => set({ ...config, stance })} />
          )}
          <button
            className="btn fr-import"
            onClick={() => {
              release()
              reviewClip(true)
              window.scrollTo(0, 0)
            }}
          >
            <Film /> 用練習影片比對
          </button>
          {comparison && (
            <div className="lc-reference">
              <span>
                已選{formNames[comparison.stroke]}第 {comparison.number}{' '}
                拍，匯入同球種的影片即可對照。離開動作練習即清除。
              </span>
              <button type="button" className="link" onClick={() => compare(undefined)}>
                清除對照
              </button>
            </div>
          )}
        </div>
      </div>
      <details
        className="fr-info fr-samples"
        onToggle={(event) => {
          if (!event.currentTarget.open && demoCue) release()
        }}
      >
        <summary>
          <Headphones size={16} />
          台灣華語 · 試聽教練口令
        </summary>
        <p>點選一句，聽聽{formNames[stroke]}的動作要領。再點一次就會停止。</p>
        <div>
          {[...examples[stroke], ...(checkFeet ? stanceLines : [])].map(([key, label, pose]) => (
            <button
              type="button"
              key={key}
              aria-pressed={demoCue === key}
              onClick={() => previewCue(key, pose)}
            >
              {demoCue === key ? <Square /> : <Volume2 />}
              <span>
                <small>{label}</small>
                {coachCues[key]}
              </span>
            </button>
          ))}
        </div>
      </details>

      <FormCriteria stroke={stroke} />
      <div className="lc-bottom">
        <span>
          <LockKeyhole size={16} />
          練習不開鏡頭，影片在本機分析。
        </span>
        <span>切到背景或離開練習頁面時，四拍口令就會停止。</span>
      </div>
    </section>
  )
}
