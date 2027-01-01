import { Capacitor } from '@capacitor/core'
import { uid } from './uid'
import { deliverNative, type Output } from './delivery'

export async function exportReel(
  data: Blob,
  signal: AbortSignal,
  progress: (n: number) => void,
  opening: () => void,
  destination: Output,
) {
  const type = data.type.split(';')[0]
  if (!data.size || !['video/webm', 'video/mp4'].includes(type)) throw Error('無法匯出這個影片格式。')
  const name = 'DinkScope-reel-' + uid() + (type === 'video/mp4' ? '.mp4' : '.webm')
  signal.throwIfAborted()
  if (!Capacitor.isNativePlatform()) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(data)
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    return
  }
  await deliverNative(name, data, destination, signal, progress, opening)
}
