import { Capacitor } from '@capacitor/core'
import { uid } from './uid'

// Android WebView can leave its default poster over a decoded, paused first
// picture. A single explicit seek clears it without starting playback. Respect
// an existing seek (saved clip, comparison, evidence or court mark).
export function revealFirstPicture(video: HTMLVideoElement) {
  function show() {
    if (video.paused && !video.seeking && video.currentTime === 0 && video.readyState >= 2)
      video.currentTime = 0
  }
  if (Capacitor.getPlatform() === 'android') video.addEventListener('loadeddata', show, { once: true })
  return () => video.removeEventListener('loadeddata', show)
}

// The Files picker can omit the MIME type. For that case verify the container
// and a video track before copying a user file into the private playback cache.
// Walk only box headers, skipping media payloads, with a fixed I/O budget.
async function hasVideoTrack(file: File, mov: boolean, active: () => boolean) {
  let remaining = 96
  const chain = ['moov', 'trak', 'mdia', 'hdlr']
  async function scan(start: number, end: number, depth: number): Promise<boolean> {
    for (let pos = start; pos + 8 <= end;) {
      if (!active() || remaining-- <= 0) return false
      const view = new DataView(await file.slice(pos, Math.min(pos + 28, end)).arrayBuffer())
      const short = view.getUint32(0)
      const header = short === 1 ? 16 : 8
      if (view.byteLength < header) return false
      const size = short === 1 ? Number(view.getBigUint64(8)) : short || end - pos
      if (size < header || size > end - pos) return false
      const code = (at: number) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4))
      const kind = code(4)
      if (pos === 0) {
        if (kind !== 'ftyp' || size < header + 8 || size % 4 !== 0) return false
        const brand = code(header)
        if (mov ? brand !== 'qt  ' : !/^(isom|iso[2-9]|mp4[12]|M4V |avc1|dash|MSNV)$/.test(brand))
          return false
      }
      if (kind === chain[depth]) {
        if (kind === 'hdlr') return size >= header + 12 && code(header + 8) === 'vide'
        if (await scan(pos + header, pos + size, depth + 1)) return true
      }
      pos += size
    }
    return false
  }
  return scan(0, file.size, 0)
}

export async function iosPreviewSuffix(file: Blob, active = () => true) {
  if (!file.size || file.size > 512 * 1024 * 1024 || !active()) return
  const type = file.type.split(';')[0].trim().toLowerCase()
  if (type === 'video/quicktime') return 'mov'
  if (type === 'video/mp4' || type === 'video/x-m4v') return 'mp4'
  if ((type && type !== 'application/octet-stream') || !(file instanceof File)) return
  const ext = /\.(mp4|m4v|mov)$/i.exec(file.name)?.[1].toLowerCase()
  if (!ext || !(await hasVideoTrack(file, ext === 'mov', active))) return
  return ext === 'mov' ? 'mov' : 'mp4'
}

// Try a short-lived object URL first. On Apple devices only, WKWebView can also
// request byte ranges through Capacitor's private file scheme. No HTTP upload.
export function attachMedia(video: HTMLVideoElement, file: Blob, failed: (msg: string) => void) {
  const objectURL = URL.createObjectURL(file)
  let active = true,
    attempted = false
  let clear: (() => Promise<void>) | undefined
  const unavailable = '裝置無法讀取這支影片。請改用 H.264 MP4，或從相簿匯出較短的影片。'
  async function handleError() {
    if (!active || !video.hasAttribute('src')) return
    if (attempted || Capacitor.getPlatform() !== 'ios') {
      failed(unavailable)
      return
    }
    attempted = true
    try {
      const suffix = await iosPreviewSuffix(file, () => active)
      if (!active) return
      if (!suffix) return failed(unavailable)
      const { Filesystem, Directory } = await import('@capacitor/filesystem')
      if (!active) return
      const options = { path: 'DinkScope-preview-' + uid() + '.' + suffix, directory: Directory.Cache }
      const chunk = 768 * 1024
      let uri = ''
      for (let offset = 0; offset < file.size; offset += chunk) {
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onerror = () => reject(reader.error)
          reader.onload = () => resolve(String(reader.result).split(',')[1])
          reader.readAsDataURL(file.slice(offset, offset + chunk))
        })
        if (!active) return
        if (offset === 0) {
          clear = () => Filesystem.deleteFile(options).catch(() => {})
          uri = (await Filesystem.writeFile({ ...options, data })).uri
        } else await Filesystem.appendFile({ ...options, data })
        if (!active) {
          await clear?.()
          return
        }
      }
      if (active && uri) {
        video.src = Capacitor.convertFileSrc(uri)
        video.load()
      }
    } catch {
      await clear?.()
      if (active) failed(unavailable)
    }
  }
  video.addEventListener('error', handleError)
  const removePosterHandler = revealFirstPicture(video)
  video.src = objectURL
  return () => {
    active = false
    removePosterHandler()
    video.removeEventListener('error', handleError)
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(objectURL)
    void clear?.()
  }
}
