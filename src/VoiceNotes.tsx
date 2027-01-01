import { useState, useEffect, useRef } from 'react'
import { Mic, Trash2, Square } from 'lucide-react'
import { packVoice, voiceWave, voiceLimit, voiceSeconds, voiceRate, type VoiceNote } from './voice'
import { timeLabel } from './data'
type Props = {
  time: number
  value: VoiceNote[]
  change: (notes: VoiceNote[]) => void
  jump: (t: number) => void
}
function Recording({ note, jump }: { note: VoiceNote; jump: (t: number) => void }) {
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const audio = ref.current!
    const url = URL.createObjectURL(voiceWave(note))
    audio.src = url
    const stop = () => {
      if (document.hidden) audio.pause()
    }
    document.addEventListener('visibilitychange', stop)
    return () => {
      audio.pause()
      audio.removeAttribute('src')
      URL.revokeObjectURL(url)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [note])
  return (
    <audio
      aria-label={'語音 ' + timeLabel(note.time)}
      style={{ display: 'block', width: '100%', minWidth: 0 }}
      ref={ref}
      preload="metadata"
      controls
      onPlay={() => jump(note.time)}
    />
  )
}
export function VoiceNotes({ time, value, change, jump }: Props) {
  const [phase, setPhase] = useState(''),
    [error, setError] = useState(''),
    [elapsed, setElapsed] = useState(0)
  const active = useRef<AbortController | null>(null),
    rec = useRef<MediaRecorder | null>(null)
  const supported =
    typeof MediaRecorder !== 'undefined' &&
    typeof OfflineAudioContext !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia
  function stop() {
    if (rec.current?.state === 'recording') {
      rec.current.stop()
      rec.current.stream.getTracks().forEach((t) => t.stop())
    }
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) {
        if (rec.current) stop()
        else if (active.current) {
          active.current.abort()
          active.current = null
          setPhase('')
        }
      }
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      active.current?.abort()
      stop()
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])
  async function start() {
    if (active.current || value.length >= voiceLimit || document.hidden) return
    const op = new AbortController()
    active.current = op
    jump(time)
    setPhase('等待麥克風授權')
    setError('')
    setElapsed(0)
    let stream: MediaStream | undefined,
      clock = 0
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false })
      op.signal.throwIfAborted()
      if (document.hidden) throw Error()
      const codec = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) =>
        MediaRecorder.isTypeSupported(t),
      )
      const encoder = new MediaRecorder(stream, codec ? { mimeType: codec } : undefined)
      rec.current = encoder
      const chunks: Blob[] = []
      await new Promise<void>((resolve, reject) => {
        encoder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data)
        }
        encoder.onstop = () => resolve()
        encoder.onerror = () => reject(Error())
        const t = performance.now()
        encoder.start()
        setPhase('錄音中')
        clock = window.setInterval(() => {
          const s = Math.floor((performance.now() - t) / 1000)
          if (!op.signal.aborted) setElapsed(Math.min(voiceSeconds, s))
          if (s >= voiceSeconds) stop()
        }, 200)
      })
      window.clearInterval(clock)
      stream.getTracks().forEach((t) => t.stop())
      op.signal.throwIfAborted()
      setPhase('準備試聽')
      const bytes = await new Blob(chunks, { type: encoder.mimeType }).arrayBuffer()
      const audio = await new OfflineAudioContext(1, 1, voiceRate).decodeAudioData(bytes)
      op.signal.throwIfAborted()
      const pcm = packVoice(audio.getChannelData(0))
      change([...value, { time, pcm }])
    } catch {
      if (!op.signal.aborted) setError('未能錄下語音。請確認麥克風權限、錄音時間與裝置支援，或改用文字筆記。')
    } finally {
      window.clearInterval(clock)
      stream?.getTracks().forEach((t) => t.stop())
      if (active.current === op) {
        active.current = null
        rec.current = null
        if (!op.signal.aborted) setPhase('')
      }
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          if (rec.current) stop()
          else if (active.current) {
            active.current.abort()
            active.current = null
            setPhase('')
          }
        }
      }}
    >
      <summary>
        語音註記（{value.length}／{voiceLimit}）
      </summary>
      <div className="stack compact">
        <small>
          錄音前請取得在場者同意。每段最多 {voiceSeconds}{' '}
          秒，完成後按「儲存紀錄」。語音只存於裝置，備份時可選擇一併匯出。
        </small>
        {supported ? (
          phase === '錄音中' ? (
            <button className="btn danger" onClick={stop}>
              <Square />
              停止錄音 · {elapsed} 秒
            </button>
          ) : (
            <button className="btn" disabled={!!phase || value.length >= voiceLimit} onClick={start}>
              <Mic />
              {phase || '在目前時間錄音'}
            </button>
          )
        ) : (
          <small>這個環境不支援錄音，仍可使用文字筆記。</small>
        )}
        {error && (
          <small className="warn" role="alert">
            {error}
          </small>
        )}
        {value.map((v, i) => (
          <div key={i} className="stack compact">
            <div className="between">
              <button className="link" onClick={() => jump(v.time)}>
                回到 {timeLabel(v.time)}
              </button>
              <button
                className="icon"
                disabled={!!phase}
                aria-label={'移除語音 ' + (i + 1)}
                onClick={() => change(value.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </button>
            </div>
            <Recording note={v} jump={jump} />
          </div>
        ))}
      </div>
    </details>
  )
}
