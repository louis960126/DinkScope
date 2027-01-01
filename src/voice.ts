// Voice notes are always uncompressed mono 16-bit PCM. Imported data cannot
// supply a media URL, container, codec, filename or WAV header.
export type VoiceNote = { time: number; pcm: string }
export const voiceLimit = 4,
  voiceSeconds = 30,
  voiceRate = 16000
const maxBytes = voiceSeconds * voiceRate * 2
export function parseVoice(raw: unknown, duration: number): VoiceNote[] {
  function fail(): never {
    throw Error('語音註記格式不正確。')
  }
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > voiceLimit) return fail()
  return raw.map((row) => {
    if (
      !row ||
      typeof row !== 'object' ||
      typeof row.time !== 'number' ||
      !(row.time >= 0 && row.time <= duration)
    )
      return fail()
    const pcm = row.pcm
    if (
      typeof pcm !== 'string' ||
      pcm.length > 4 * Math.ceil(maxBytes / 3) ||
      pcm.length < 4 ||
      pcm.length % 4 ||
      /[^A-Za-z0-9+/=]/.test(pcm)
    )
      return fail()
    try {
      const bytes = atob(pcm)
      if (bytes.length > maxBytes || bytes.length % 2 || btoa(bytes) !== pcm) return fail()
    } catch {
      return fail()
    }
    return { time: row.time, pcm }
  })
}
export function packVoice(samples: Float32Array) {
  const n = Math.min(voiceSeconds * voiceRate, samples.length)
  if (!n) throw Error('未收到語音。')
  const bytes = new Uint8Array(2 * n),
    view = new DataView(bytes.buffer)
  for (let i = 0; i < n; i++)
    view.setInt16(2 * i, Math.round(Math.min(1, Math.max(-1, samples[i])) * 32767), true)
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s)
}
export function voiceWave(note: VoiceNote) {
  const s = atob(note.pcm)
  const a = new Uint8Array(44 + s.length),
    v = new DataView(a.buffer)
  function tag(at: number, text: string) {
    a.set(new TextEncoder().encode(text), at)
  }
  tag(0, 'RIFF')
  v.setUint32(4, a.length - 8, true)
  tag(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, voiceRate, true)
  v.setUint32(28, 2 * voiceRate, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  tag(36, 'data')
  v.setUint32(40, s.length, true)
  for (let i = 0; i < s.length; i++) a[i + 44] = s.charCodeAt(i)
  return new Blob([a], { type: 'audio/wav' })
}
