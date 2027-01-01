import type { CueId } from '../../src/coachCues'
const pack = document.getElementById('pack')!
const encoded: Record<string, string> = JSON.parse(pack.textContent!)
pack.remove()
const files = new Map<string, string>()

// Cache only local URLs. The document owns these packaged blobs for its
// lifetime. User-selected videos are handled separately by attachMedia.
function localURL(key: string, type: string) {
  const found = files.get(key)
  if (found) return found
  const source = encoded[key]
  if (!source) throw Error('未包含所需的本機檔案')
  const chunks: ArrayBuffer[] = []
  for (let i = 0; i < source.length; i += 65536) {
    const text = atob(source.slice(i, i + 65536))
    const bytes = new Uint8Array(text.length)
    for (let j = 0; j < text.length; j++) bytes[j] = text.charCodeAt(j)
    chunks.push(bytes.buffer)
  }
  const url = URL.createObjectURL(new Blob(chunks, { type }))
  files.set(key, url)
  delete encoded[key]
  return url
}
export function cueURL(key: CueId) {
  return localURL(key, 'audio/wav')
}
export async function poseFiles() {
  return {
    wasm: {
      wasmLoaderPath: localURL('vision_wasm_internal.js', 'text/javascript'),
      wasmBinaryPath: localURL('vision_wasm_internal.wasm', 'application/wasm'),
    },
    model: { modelAssetPath: localURL('pose.task', 'application/octet-stream') },
  }
}
export const hasSample = !!encoded.sample
export const notices = () => localURL('notices', 'text/plain;charset=utf-8')
export const sampleURL = () => localURL('sample', 'video/mp4')
export async function sampleFile() {
  const b = await (await fetch(sampleURL())).blob()
  return new File([b], 'DinkScope-serve.mp4', { type: 'video/mp4' })
}
