import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { samePractice } from './practiceAliases'
import { version } from '../package.json'
import {
  ScanLine,
  FolderOpen,
  Trophy,
  Dumbbell,
  UserRound,
  ChevronDown,
  CircleHelp,
  Video,
  Upload,
  Check,
  Plus,
  ShieldCheck,
  Trash2,
  BookOpen,
} from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { App as Platform } from '@capacitor/app'
import { MatchLab } from './MatchLab'
import { getMatch } from './data'
import type { MatchRecord } from './matchArchive'
import { CameraGuide } from './CameraGuide'
import { LiveCoach } from './LivePractice'
import { Studio } from './Studio'
import { Grading, History, Training } from './Pages'
import { Home, tip } from './Home'
import { Choice, Export, Modal, type Page, type Actions } from './ui'
import {
  load,
  getAnalysis,
  erasePlayer,
  selectPlayer,
  clearExports,
  saveDrill,
  uid,
  now,
  storageError,
  type Player,
  type Analysis,
  type Pending,
  type Library,
  type Evaluation,
} from './data'
import { strokeLabels, handLabels, type Stroke } from './motion'
import { importLibrary } from './data'
import { parseBackup, MAX_BACKUP_BYTES, type RestoredBackup } from './restore'
import './style.css'

const mobile = Capacitor.isNativePlatform() || /Android|iPad|iPhone/i.test(navigator.userAgent)
const nav = [
  ['home', '分析室', ScanLine],
  ['history', '紀錄庫', FolderOpen],
  ['grade', '球員分級', Trophy],
  ['practice', '訓練計畫', Dumbbell],
] as const
function Profile({ actions, close }: { actions: Actions; close: () => void }) {
  const { data, notify, refresh, go } = actions
  const [p, setP] = useState(data.player),
    [remove, setRemove] = useState(false)
  const [backup, setBackup] = useState<RestoredBackup>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const restore = useRef<HTMLInputElement>(null)
  async function readFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError('')
    if (file.size > MAX_BACKUP_BYTES) {
      setError('檔案超過 32 MiB，無法整檔還原。')
      return
    }
    setBusy(true)
    try {
      const b = parseBackup(await file.text())
      if (data.players.some((v) => v.name === b.player.name))
        b.player.name = b.player.name.slice(0, 18) + '（還原）'
      setBackup(b)
    } catch (err) {
      setError(err instanceof Error ? err.message : '無法讀取這份備份。')
    } finally {
      setBusy(false)
    }
  }
  async function restorePlayer() {
    if (!backup || busy) return
    setBusy(true)
    try {
      await importLibrary(backup)
      await refresh()
      close()
      go('home')
      notify('已還原為獨立球員')
    } catch {
      setError(storageError)
    } finally {
      setBusy(false)
    }
  }
  async function submit(player: Player) {
    if (!player.name.trim()) {
      notify('請輸入球員名稱')
      return
    }
    try {
      await selectPlayer({ ...player, name: player.name.trim() })
      await refresh()
      close()
      go('home')
    } catch {
      notify(storageError)
    }
  }
  return (
    <Modal title="球員管理" close={close}>
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
      {backup ? (
        <>
          <h3>還原「{backup.player.name}」</h3>
          <p>
            {backup.matches?.length ?? 0} 場比賽、{backup.clips.length} 筆分析、{backup.grades.length}{' '}
            筆評估、{backup.practice.length}{' '}
            項練習。將重新計算動作指標，建立獨立球員。原片不在備份內。若備份含語音註記也會匯入，現有紀錄會保留。
          </p>
          <button className="btn primary" disabled={busy} onClick={restorePlayer}>
            確認還原
          </button>
          <button className="btn" disabled={busy} onClick={() => setBackup(undefined)}>
            取消
          </button>
        </>
      ) : remove ? (
        <>
          <p>刪除「{p.name}」的所有影片、分析、評估及練習？此操作無法復原，已匯出的檔案不受影響。</p>
          <button
            className="btn danger"
            onClick={async () => {
              try {
                await erasePlayer(p.id)
                await refresh()
                close()
                go('home')
              } catch {
                notify(storageError)
              }
            }}
          >
            永久刪除
          </button>
          <button className="btn" onClick={() => setRemove(false)}>
            取消
          </button>
        </>
      ) : (
        <>
          <div className="stack compact">
            {data.players.map((v) => (
              <button
                className="btn between"
                key={v.id}
                onClick={() => (v.id === data.player.id ? setP(v) : submit(v))}
              >
                <UserRound />
                {v.name}
                {v.id === data.player.id && <Check />}
              </button>
            ))}
            <button className="link" onClick={() => setP({ id: uid(), name: '', hand: 'right' })}>
              <Plus />
              新增球員
            </button>
          </div>
          <label>
            球員名稱
            <input
              maxLength={24}
              placeholder="輸入暱稱"
              value={p.name}
              onChange={(e) => setP({ ...p, name: e.target.value })}
            />
          </label>
          <Choice
            label="慣用手"
            options={handLabels}
            value={p.hand}
            onChange={(hand) => setP({ ...p, hand })}
          />
          <button className="btn primary" onClick={() => submit(p)}>
            儲存球員
          </button>
          {p.id === data.player.id && (
            <>
              <Export data={data} notify={notify} />
              <button className="link red" onClick={() => setRemove(true)}>
                <Trash2 />
                刪除此球員與所有紀錄
              </button>
            </>
          )}
          <input
            type="file"
            hidden
            ref={restore}
            accept="application/json,.json"
            aria-label="選擇球員備份"
            onChange={readFile}
          />
          <button className="btn" disabled={busy} onClick={() => restore.current?.click()}>
            <Upload />
            從球員備份還原
          </button>
          <small>
            支援 32 MiB 以內的第 1
            版球員備份，另有項目數量限制。共用裝置上的使用者皆可切換球員，請使用暱稱並妥善鎖定裝置。
          </small>
        </>
      )}
    </Modal>
  )
}
type Dialog = 'camera' | 'guide' | 'profile' | 'privacy' | 'notices' | 'import' | null
function App() {
  const [data, setData] = useState<Library>(),
    [failure, setFailure] = useState(false)
  const [page, setPage] = useState<Page>('home'),
    [key, setKey] = useState(0)
  const [dialog, setDialog] = useState<Dialog>(null),
    [toast, setToast] = useState('')
  const [warning, setWarning] = useState<null | (() => void)>(null)
  const [matchRecord, setMatchRecord] = useState<MatchRecord>()
  const [matchKey, setMatchKey] = useState(0)
  const [input, setInput] = useState<Pending | Analysis>()
  const [evaluation, setEvaluation] = useState<Evaluation>(),
    [linked, setLinked] = useState<string>()
  const [notices, setNotices] = useState('')
  const clip = useRef<HTMLInputElement>(null),
    cam = useRef<HTMLInputElement>(null)
  const [stroke, setStroke] = useState<Stroke>('drive')
  const pickIntent = useRef<Pick<Pending, 'framing' | 'stroke'>>({ stroke: 'drive' })
  const unsaved = useRef(false)
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const dirty = (v: boolean) => {
    unsaved.current = v
  }
  function notify(text: string) {
    setToast(text)
    clearTimeout(timeout.current)
    timeout.current = setTimeout(() => setToast(''), 3600)
  }
  async function refresh() {
    setData(await load())
  }
  useEffect(() => {
    refresh().catch(() => setFailure(true))
    clearExports().catch(() => notify('無法清理上次的分享暫存，請檢查儲存空間。'))
    const before = (e: BeforeUnloadEvent) => {
      if (unsaved.current) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [])
  function guard(fn: () => void) {
    if (unsaved.current)
      setWarning(() => () => {
        dirty(false)
        setWarning(null)
        fn()
      })
    else fn()
  }
  function change(p: Page) {
    dirty(false)
    setDialog(null)
    setPage(p)
    setKey((k) => k + 1)
    if (p !== 'studio') setInput(undefined)
    if (p !== 'match') setMatchRecord(undefined)
    if (p !== 'grade') {
      setEvaluation(undefined)
      setLinked(undefined)
    }
    window.scrollTo(0, 0)
  }
  function go(p: Page) {
    guard(() => {
      setEvaluation(undefined)
      setLinked(undefined)
      change(p)
    })
  }
  function evaluate(id?: string, a?: Evaluation) {
    guard(() => {
      setEvaluation(a)
      setLinked(id)
      change('grade')
    })
  }
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return
    const h = Platform.addListener('backButton', () => {
      const activeModal = Array.from(document.querySelectorAll('dialog[open]')).at(-1)
      const replayBack = document.querySelector<HTMLButtonElement>('.mx-stage.rp-mode .rp-back')
      if (warning) setWarning(null)
      else if (activeModal) activeModal.dispatchEvent(new Event('cancel', { cancelable: true }))
      else if (dialog) setDialog(null)
      else if (replayBack) replayBack.click()
      else if (page === 'home') void Platform.minimizeApp()
      else go('home')
    })
    return () => {
      void h.then((x) => x.remove())
    }
  }, [page, dialog, warning])
  function pick(camera = false, framing?: Pending['framing']) {
    pickIntent.current = {
      framing,
      stroke: framing === 'pair' ? 'footwork' : dialog === 'import' ? stroke : 'drive',
    }
    ;(camera ? cam : clip).current?.click()
  }
  function imported(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (
      file.size === 0 ||
      (file.type && !file.type.startsWith('video/') && !/\.(mp4|mov|m4v|webm)$/i.test(file.name))
    ) {
      notify('請選擇可播放的影片檔案')
      return
    }
    setInput({ file, ...pickIntent.current })
    pickIntent.current = { stroke: 'drive' }
    change('studio')
  }
  if (failure)
    return (
      <main>
        <h1>無法存取本機資料</h1>
        <p>請啟用儲存權限，離開私密瀏覽或釋出裝置空間。</p>
        <button className="btn" onClick={() => location.reload()}>
          重試
        </button>
      </main>
    )
  if (!data) return <main role="status">正在開啟分析室…</main>
  const actions: Actions = {
    data,
    notify,
    go,
    refresh,
    evaluate,
    pickView: (framing) => pick(false, framing),
    study: (pending) =>
      guard(() => {
        setInput(pending)
        change('studio')
      }),
    match: (index) =>
      guard(async () => {
        try {
          setMatchRecord(index ? await getMatch(index) : undefined)
          setMatchKey((k) => k + 1)
          change('match')
        } catch {
          notify('這場比賽的追蹤資料無法讀取。')
        }
      }),
    open: async (c) => {
      try {
        const v = await getAnalysis(c)
        setInput(v)
        change('studio')
      } catch {
        notify('這筆分析無法讀取。')
      }
    },
    add: async (title, detail) => {
      if (data.practice.some((p) => !p.done && samePractice(p.detail, detail))) {
        notify('此練習已在待練項目中')
        return
      }
      try {
        await saveDrill({ id: uid(), date: now(), player: data.player.id, title, detail })
        await refresh()
        notify('已加入訓練計畫')
      } catch {
        notify(storageError)
      }
    },
  }
  const close = () => setDialog(null)
  return (
    <>
      <header>
        <div className="head inner">
          <button className="brand" aria-label="DinkScope 首頁" onClick={() => go('home')}>
            <img src="./mark.svg" alt="" />
            DinkScope
          </button>
          <nav aria-label="主選單">
            {nav.map(([id, label, Icon]) => (
              <button
                key={id}
                aria-current={
                  (page === 'studio' || page === 'match' || page === 'live' ? 'home' : page) === id
                    ? 'page'
                    : undefined
                }
                onClick={() => {
                  if (page !== id) go(id)
                }}
              >
                <Icon />
                {label}
              </button>
            ))}
          </nav>
          <div className="row account">
            <button className="icon" aria-label="拍攝指南" onClick={() => setDialog('guide')}>
              <CircleHelp />
            </button>
            <button
              className="profile"
              aria-label="球員管理"
              onClick={() =>
                guard(() => {
                  if (unsaved.current === false && page !== 'home') change('home')
                  setDialog('profile')
                })
              }
            >
              <span>
                <UserRound />
              </span>
              <b>{data.player.name}</b>
              <ChevronDown size={16} />
            </button>
          </div>
        </div>
      </header>
      <input
        hidden
        type="file"
        accept="video/*,.mp4,.mov,.m4v,.webm"
        aria-label="選擇影片"
        ref={clip}
        onChange={imported}
      />
      <input
        hidden
        type="file"
        accept="video/*"
        capture="environment"
        aria-label="錄製影片"
        ref={cam}
        onChange={imported}
      />
      <main key={key} className="inner">
        {page === 'home' && (
          <Home
            actions={actions}
            pick={() => pick()}
            choose={(s) => {
              setStroke(s)
              setDialog('import')
            }}
            guide={() => setDialog('guide')}
            record={mobile ? () => pick(true) : undefined}
          />
        )}
        {page === 'match' && (
          <MatchLab key={matchKey} actions={actions} initial={matchRecord} dirty={dirty} />
        )}
        {page === 'history' && <History actions={actions} />}
        {page === 'grade' && <Grading actions={actions} initial={evaluation} linked={linked} dirty={dirty} />}
        {page === 'practice' && <Training actions={actions} />}
        {page === 'live' && <LiveCoach blocked={!!dialog} back={() => go('home')} plan={actions} />}
        {page === 'studio' && input && <Studio actions={actions} input={input} dirty={dirty} />}
        <footer>
          <span>DinkScope　{version}</span>
          <button onClick={() => setDialog('privacy')}>
            <ShieldCheck size={15} />
            隱私權與資料
          </button>
          <button
            onClick={() => {
              setDialog('notices')
              fetch('./notices.txt')
                .then((r) => r.text())
                .then(setNotices)
                .catch(() => setNotices('無法載入授權內容'))
            }}
          >
            開源授權
          </button>
        </footer>
      </main>
      {dialog === 'profile' && <Profile actions={actions} close={close} />}
      {dialog === 'import' && (
        <Modal title={strokeLabels[stroke] + '分析'} close={close}>
          <p>{tip(stroke)}</p>
          <small>請使用經球員同意的影片，並確認整個動作都在畫面內。建議 H.264 MP4。</small>
          <button className="btn primary" onClick={() => pick()}>
            <Upload />
            匯入影片
          </button>
          {mobile && (
            <button className="btn" onClick={() => pick(true)}>
              <Video />
              錄影
            </button>
          )}
        </Modal>
      )}
      {dialog === 'camera' && <CameraGuide notify={notify} close={close} />}
      {dialog === 'guide' && (
        <Modal title="拍攝指南" close={close}>
          <button className="btn" onClick={() => setDialog('camera')}>
            <ScanLine />
            開啟即時構圖檢查
          </button>
          <h3 className="row">
            <Video />
            固定手機，讓全身入鏡
          </h3>
          <p>
            橫向拍攝並保留頭頂、腳底和球拍的空間。別用鏡像自拍。可以框選一位球員的活動範圍。多人同框時，選「多人追蹤」後點選球員，逐段確認換邊或遮擋後的編號。每張最多辨識四人。
          </p>
          <h3 className="row">
            <ScanLine />
            根據目的選擇角度
          </h3>
          <p>
            觀察手肘或屈膝時，從持拍側的正側面拍。觀察站距及橫移時，從正面或背面拍。鏡頭保持水平，避免逆光。要分析站位，須拍到場地四個外角，固定鏡頭與焦距，再於報告中選「球場定位」。
          </p>
          <h3 className="row">
            <BookOpen />
            整場比賽分析
          </h3>
          <p>
            從底線後方高處橫拍，讓四個外角和雙方全程入鏡。保持原速，避免變焦、切鏡與慢動作重播。建議分開分析換邊前後的影片，逐一檢查人員編號、球拍及球路。長片請保持
            App 在前景。
          </p>
          <h3>只拍到同一側的兩位搭檔</h3>
          <p>
            從「半場雙人」匯入，確認拍攝方向，分別框住每人的活動範圍。兩人重疊時可改用「多人追蹤」確認人選。分開儲存動作報告，無法推算另一側的擊球或完整比分。
          </p>
          <h3 className="row">
            <Video />
            一段保留一個完整動作
          </h3>
          <p>
            建議使用 H.264 MP4，每秒 30 或 60 格。匯入後選出 2–8 秒的連續動作，最長 30 秒。部分 MP4、MOV
            可用「原片逐格」核對觸球位置。可手動記錄落點與結果，並用完整實戰觀察評估八項技能。
          </p>
          <p>
            長影片可用「多段分析」掃描，逐段預覽後再勾選。可調整起訖時間、合併或拆分，並指定各段球種。批次結果不保存原片。想保留影片做雙片對照時，請用單段分析並勾選保留原片。
          </p>
          <small>
            姿態模型無法辨認球員身分，可能受重疊或模糊影響。請回看骨架確認，尤其是推估的揮拍時間。
          </small>
          <button className="btn primary" onClick={close}>
            知道了
          </button>
        </Modal>
      )}
      {dialog === 'privacy' && (
        <Modal title="隱私權與資料" close={close}>
          <h3>影片與模型</h3>
          <p>
            僅選用你有權分析的影片。DinkScope 在裝置上分析影片，不需帳號。MediaPipe SDK
            含使用與效能統計功能，本版以內容安全政策限制對外連線。模型不作人臉識別。
          </p>
          <h3>整場比賽</h3>
          <p>
            僅在本機短暫比對衣著與位置以追蹤球員。按下儲存會保留球員編號、暱稱、場地、球員、球拍及球路座標、判讀事件與原片比對碼。比對碼由檔案大小和少量內容計算，會隨備份匯出。完整報告不另存影片或外觀特徵。選擇「儲存進度並離開」時，裝置會另存球衣顏色數值和追蹤進度。續算後儲存報告會清除暫存，也可在整場分析首頁清除。
          </p>
          <p>
            發球掃描在本機暫時比對站位、動作與衣著。儲存及備份會保留發球時間、場端、相鄰兩球發球者的相似度、換人及換邊設定、略過標記與計分紀錄，不保留掃描影格或衣著特徵。
          </p>
          <h3>教練問答</h3>
          <p>
            由你決定邀請分享範圍並親自交付檔案。預設分享觀察和時間，隱藏估級。已儲存的問題、邀請碼和回覆會隨單場及球員備份匯出。檔案未加密，請核對寄件人。移除邀請不能收回已交付的副本。
          </p>
          <h3>保留與刪除</h3>
          <p>
            球員資料、語音註記、姿態點位、選人編號、球場四角、手動落點、標記、評估和練習儲存在本機。專項分析的多人追蹤只儲存所選骨架，原片仍包含所有入鏡者。只有勾選保留原片才會在紀錄中另存完整影片。可在紀錄庫刪除個別紀錄，或在球員管理刪除整份檔案。刪除不影響相簿原件和匯出檔。
          </p>
          <h3>選用相機與麥克風</h3>
          <p>
            構圖檢查只在本機預覽，不錄影、不收音。動作練習使用內建口令，不啟用相機。語音註記經你啟動後才會錄音，隨分析紀錄在本機保存。匯出球員備份時預設排除語音，勾選後才會包含音訊。
          </p>
          <h3>分享與備份</h3>
          <p>
            為減少重複統計，會用球員識別碼、檔案大小與少量影片內容在本機計算來源分組碼。匯出報告含球員名稱和筆記。匯出球員資料另含姿態座標與分組碼，不含影片。
          </p>
          <p>
            匯出的無聲精華會保留所選時段的完整畫面，包括框選以外的人。行動版下次啟動時會嘗試清理分享暫存。系統備份、分享目的地及共用裝置可能保留副本。請保護裝置，避免在筆記填入敏感資訊。
          </p>
          <p>
            若 iPhone 或 iPad
            無法直接讀取影片，程式會嘗試以本機暫存副本播放。離開影片時刪除暫存，異常中斷則於下次啟動嘗試清理。匯出的資料也包含畫面註記，請留意文字內容。
          </p>
          <small>
            移除應用程式或清除網站資料可能導致紀錄遺失。可在「球員管理」還原 32 MiB 以內的球員 JSON 備份。
          </small>
        </Modal>
      )}
      {dialog === 'notices' && (
        <Modal title="開源授權" close={close}>
          <pre>{notices || '載入中…'}</pre>
        </Modal>
      )}
      {warning && (
        <Modal title="有尚未儲存的變更" close={() => setWarning(null)}>
          <p>離開會捨棄這次的變更。</p>
          <button className="btn primary" onClick={() => setWarning(null)}>
            繼續編輯
          </button>
          <button className="btn danger" onClick={warning}>
            捨棄並離開
          </button>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
if (
  import.meta.env.PROD &&
  !Capacitor.isNativePlatform() &&
  /^https?:$/.test(location.protocol) &&
  'serviceWorker' in navigator
) {
  navigator.serviceWorker.register('./sw.js').catch(() => console.warn('Offline cache unavailable'))
}
