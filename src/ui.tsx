import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X, Share2 } from 'lucide-react'
import { supportsSaveAs, type Output } from './delivery'
import type { Library, Notify, Clip, Evaluation } from './data'
import { exportFor } from './data'
import { Download } from 'lucide-react'
export type Page = 'home' | 'history' | 'grade' | 'practice' | 'studio' | 'match' | 'live'
export type Actions = {
  data: Library
  refresh: () => Promise<void>
  notify: Notify
  go: (p: Page) => void
  open: (c: Clip) => void
  study: (clip: import('./data').Pending) => void
  pickView: (framing: 'side' | 'pair') => void
  match: (index?: import('./matchArchive').MatchIndex) => void
  evaluate: (id?: string, a?: Evaluation) => void
  add: (title: string, detail: string) => void
}
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.stopPropagation()
        close()
      }}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modalbody stack">
        <div className="between">
          <h2>{title}</h2>
          <button className="icon" aria-label="關閉" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Export({
  data,
  notify,
  body,
  label,
}: {
  data: Library
  notify: Notify
  body?: string
  label?: string
}) {
  const [choose, setChoose] = useState(false)
  const hasAudio = !body && data.clips.some((c) => c.voices?.length)
  const [includeAudio, setAudio] = useState(false)
  const [writing, setWriting] = useState(false)
  const title = label ?? (body ? '匯出報告' : '匯出球員資料')
  async function send(destination: Output) {
    if (writing) return
    setChoose(false)
    setWriting(true)
    try {
      const message = await exportFor(data, body, destination, hasAudio && includeAudio)
      if (message) notify(message)
    } catch (e) {
      notify(
        e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
          ? e.message
          : '已取消或無法匯出，請確認可用空間。',
      )
    } finally {
      setWriting(false)
    }
  }
  return (
    <>
      <button
        className="btn"
        disabled={writing}
        onClick={() => (supportsSaveAs || hasAudio ? (setAudio(false), setChoose(true)) : void send('share'))}
      >
        <Download />
        {writing ? '準備匯出…' : title}
      </button>
      {choose && (
        <Modal title={title} close={() => setChoose(false)}>
          <p>
            {body
              ? '文字檔會包含球員名稱、結果與筆記。'
              : 'JSON 備份含此球員的姿態座標、整場追蹤紀錄、評估和筆記，不含原片。'}
            檔案未加密，請確認儲存位置或分享對象。
          </p>
          {hasAudio && (
            <label className="row">
              <input type="checkbox" checked={includeAudio} onChange={(e) => setAudio(e.target.checked)} />
              一併匯出錄製的語音註記
            </label>
          )}
          <button className="btn primary" onClick={() => void send(supportsSaveAs ? 'save' : 'share')}>
            <Download />
            {supportsSaveAs ? '另存檔案' : '匯出備份'}
          </button>
          {supportsSaveAs && (
            <button className="btn" onClick={() => void send('share')}>
              <Share2 />
              分享至其他 App
            </button>
          )}
        </Modal>
      )}
    </>
  )
}
export function Choice<T extends string>({
  options,
  label,
  value,
  onChange,
}: {
  options: Record<T, string>
  label: string
  value: T
  onChange: (v: T) => void
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {(Object.keys(options) as T[]).map((k) => (
          <option key={k} value={k}>
            {options[k]}
          </option>
        ))}
      </select>
    </label>
  )
}
