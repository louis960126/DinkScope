import { Capacitor, registerPlugin } from '@capacitor/core'

export const supportsSaveAs = Capacitor.getPlatform() === 'android'
export type Output = 'save' | 'share'
const documents = registerPlugin<{ save(options: { name: string }): Promise<{ saved: boolean }> }>(
  'FileExport',
)

// A single implementation for UTF-8 backups, reports and silent video. Each
// bridge call carries a bounded chunk. Native storage receives bytes, so a
// multibyte character split across calls is preserved.
export async function deliverNative(
  name: string,
  data: Blob,
  destination: Output,
  signal?: AbortSignal,
  progress?: (n: number) => void,
  opening?: () => void,
) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  const options = { directory: Directory.Cache, path: name }
  let uri = ''
  const chunk = 768 * 1024
  try {
    for (let offset = 0; offset < data.size; offset += chunk) {
      signal?.throwIfAborted()
      const part = await new Promise<string>((ok, no) => {
        const reader = new FileReader()
        reader.onerror = () => no(reader.error)
        reader.onload = () => ok(String(reader.result).split(',')[1])
        reader.readAsDataURL(data.slice(offset, offset + chunk))
      })
      signal?.throwIfAborted()
      if (!offset) uri = (await Filesystem.writeFile({ ...options, data: part })).uri
      else await Filesystem.appendFile({ ...options, data: part })
      progress?.(Math.min(1, (offset + chunk) / data.size))
    }
    signal?.throwIfAborted()
  } catch {
    await Filesystem.deleteFile(options).catch(() => {})
    throw Error('無法寫入匯出暫存，請確認儲存空間。')
  }
  opening?.()
  if (destination === 'save' && supportsSaveAs) {
    try {
      const result = await documents.save({ name }).catch(() => {
        throw Error('無法儲存檔案，請檢查目的資料夾的可用空間。')
      })
      if (!result.saved) throw Error('已取消另存檔案。')
      return '檔案已儲存。'
    } finally {
      await Filesystem.deleteFile(options).catch(() => {})
    }
  }
  // A share recipient can keep reading after the chooser returns. The next
  // startup clears only the app's own temporary files.
  const { Share } = await import('@capacitor/share')
  await Share.share({ files: [uri], title: 'DinkScope' }).catch(() => {
    throw Error('分享已取消或無法完成。')
  })
}
