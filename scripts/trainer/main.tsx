import { useState, useRef, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { samePractice } from '../../src/practiceAliases'
import {
  ArrowUpRight,
  ScanLine,
  Film,
  Headphones,
  Play,
  Square,
  CheckCircle2,
  NotebookPen,
  LockKeyhole,
  Download,
  Trash2,
} from 'lucide-react'
import { version } from '../../package.json'
import '../../src/style.css'
import { LiveCoach } from '../../src/LivePractice'
import { StrokeGuide } from '../../src/StrokeGuide'
import { createCuePlayer } from '../../src/coachAudio'
import { CoachVolume } from '../../src/CoachVolume'
import { coachCues, type CueId } from '../../src/coachCues'
import type { Library, Practice } from '../../src/data'
import { hasSample, sampleFile, sampleURL, notices } from './embedded'
import './trainer.css'

const player: Library['player'] = { id: 'local', name: '我的練習', hand: 'right' }
type Mode = 'start' | 'clip' | 'live' | 'sample'
const preview: CueId[] = [
  'test',
  'readyLow',
  'foreLow',
  'matchLow',
  'backLift',
  'serveLift',
  'dinkSmall',
  'backDinkSide',
  'feetReady',
  'fiveDone',
]
function Audition() {
  const sound = useRef<ReturnType<typeof createCuePlayer> | undefined>(undefined)
  const [key, select] = useState<CueId>()
  const [error, notify] = useState(false)
  function clear() {
    sound.current?.close()
    sound.current = undefined
    select(undefined)
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) clear()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      sound.current?.close()
    }
  }, [])
  function play(next: CueId) {
    clear()
    if (key === next) return
    notify(false)
    const fail = () => {
      clear()
      notify(true)
    }
    try {
      const voice = createCuePlayer(fail)
      sound.current = voice
      select(next)
      void voice.say(next, clear)
    } catch {
      fail()
    }
  }
  return (
    <div className="tr-samples">
      <div className="tr-sub">
        <h2>先聽一句</h2>
        <span>台灣華語女聲</span>
      </div>
      <CoachVolume />
      <div className="tr-voices">
        {preview.map((k) => (
          <button type="button" key={k} aria-pressed={k === key} onClick={() => play(k)}>
            {key === k ? <Square /> : <Play />}
            <span>{coachCues[k]}</span>
          </button>
        ))}
      </div>
      {error && <p role="alert">試音沒有成功，請確認瀏覽器允許播放聲音。</p>}
    </div>
  )
}

function Home({ open, loading }: { open: (m: Mode) => void; loading: boolean }) {
  const [pose, stage] = useState(0)
  return (
    <>
      <div className="tr-hero">
        <div className="tr-main">
          <div className="tr-eyebrow">
            <i /> 匹克球　／　單人慢練
          </div>
          <h1>
            這一拍，
            <br />
            聽聽哪裡能<span>更好。</span>
          </h1>
          <p>
            跟著正手、反手、發球和丁克球示範，先擺好預備姿勢，再用耳機聽修正重點。定點練丁克時也能檢查站距。
          </p>
          <div className="tr-actions">
            <button className="btn primary big" onClick={() => open('live')} disabled={loading}>
              <Headphones />
              動作練習
              <ArrowUpRight />
            </button>
            <button className="btn big" onClick={() => open('clip')} disabled={loading}>
              <Film />
              匯入練習影片
            </button>
          </div>
          <small>
            <LockKeyhole />
            全程在這台裝置分析。不開相機、不收音。
          </small>
        </div>
        {hasSample ? (
          <div className="tr-film">
            <video
              muted
              playsInline
              preload="metadata"
              src={sampleURL() + '#t=3.05'}
              aria-label="發球示範預覽"
            />
            <div className="tr-frame">
              <i />
              <i />
              <i />
              <i />
            </div>
            <b>範例　·　右手發球　 00:13</b>
            <button className="btn" onClick={() => open('sample')} disabled={loading}>
              <ScanLine />
              {loading ? '正在準備影片…' : '用範例試三拍'}
              <ArrowUpRight />
            </button>
          </div>
        ) : (
          <div className="tr-illustration">
            <StrokeGuide stroke="backDink" hand="right" stage={pose} onStage={stage} />
          </div>
        )}
      </div>
      {hasSample && (
        <p className="tr-intro">
          第一次試用可以選「用範例試三拍」，再按「開始影片比對」。同一次發球重播三次，方便練習選拍與慢放。
        </p>
      )}
      <Audition />
    </>
  )
}
function Trainer() {
  const [mode, set] = useState<Mode>('start')
  const [error, notify] = useState(false)
  const [loading, wait] = useState(false)
  const [sample, file] = useState<File>()
  const [practice, change] = useState<Practice[]>([])
  const id = useRef(0)
  const data: Library = { player, players: [player], practice, clips: [], grades: [] }
  async function open(m: Mode) {
    notify(false)
    if (m === 'sample') {
      wait(true)
      try {
        file(await sampleFile())
      } catch {
        notify(true)
        return
      } finally {
        wait(false)
      }
    } else file(undefined)
    set(m)
    window.scrollTo(0, 0)
  }
  function add(title: string, detail: string) {
    const entry: Practice = {
      id: String(++id.current),
      player: player.id,
      title,
      detail,
      date: new Date().toISOString(),
    }
    change((old) => (old.some((p) => samePractice(p.detail, detail)) ? old : [entry, ...old]))
  }
  function download() {
    const text = practice.map((p) => p.title + '\n' + p.detail).join('\n\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/plain;charset=utf-8' }))
    a.download = 'DinkScope-練習計畫.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <div className="tr-shell">
      <div className="tr-top">
        <strong>
          <svg viewBox="0 0 48 48" fill="#c0f65a" aria-hidden="true">
            <path d="M5 6H27a18 18 0 0 1 0 36H1l5.2-9H27a9 9 0 0 0 0-18H10zM4 20h12l-4.5 8H0z" />
            <circle cx="26" cy="24" r="5.4" />
          </svg>
          DinkScope
        </strong>
        <span>離線陪練　{version}</span>
      </div>
      <main>
        {mode === 'start' ? (
          <Home open={open} loading={loading} />
        ) : (
          <LiveCoach
            blocked={false}
            plan={{ data, add }}
            back={() => open('start')}
            launch={
              mode === 'clip'
                ? { stroke: 'forehand' }
                : mode === 'sample'
                  ? { stroke: 'serve', file: sample }
                  : undefined
            }
          />
        )}
        {error && <p role="alert">範例載入失敗。仍可自行匯入影片。</p>}
        {practice.length > 0 && (
          <section className="tr-notes">
            <div className="tr-sub">
              <h2>
                <NotebookPen /> 本頁訓練計畫
              </h2>
              <button className="btn" onClick={download}>
                <Download />
                另存文字
              </button>
            </div>
            <p>關閉或重整這頁會清空計畫。如需保留，請先另存文字。</p>
            {practice.map((p) => (
              <article key={p.id}>
                <div>
                  <b>{p.title}</b>
                  <p>{p.detail}</p>
                </div>
                <button
                  className="btn"
                  onClick={() => change((list) => list.filter((item) => item.id !== p.id))}
                  aria-label={'移除' + p.title}
                >
                  <Trash2 />
                </button>
              </article>
            ))}
          </section>
        )}
      </main>
      <div className="tr-bottom">
        <strong>
          <CheckCircle2 /> 本機內測版
        </strong>
        <p>
          本頁只在記憶體暫放本次的練習計畫，與安裝版的紀錄庫分開。單人正面慢練時，請保留至少一秒穩定的預備姿勢。手腕路徑只供練習參考，無法判斷觸球、拍面或發球違例。
        </p>
        {hasSample && (
          <p>
            範例經停格與重播，僅供內部試用。影像來源為美軍 Pfc. Tayshawn Hutcherson，Tropic Lightning Week
            Pickleball Tournament，DVIDS 1032572。出鏡人物與單位未替產品背書。
          </p>
        )}
        <p>
          台灣華語口令由 Gemini 3.8 Flash-Lite TTS 預先合成，使用 Leda 女聲。
          <a href={notices()} target="_blank" rel="noopener">
            開源聲明
          </a>
        </p>
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Trainer />)
