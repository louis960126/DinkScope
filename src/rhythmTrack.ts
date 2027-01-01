import draw from './beatAudio/draw.wav?inline'
import hit from './beatAudio/hit.wav?inline'
import send from './beatAudio/send.wav?inline'
import reset from './beatAudio/reset.wav?inline'
import low from './beatAudio/low.wav?inline'
import soft from './beatAudio/soft.wav?inline'
import one from './beatAudio/one.wav?inline'
import two from './beatAudio/two.wav?inline'
import three from './beatAudio/three.wav?inline'
import four from './beatAudio/four.wav?inline'
import type { FormStroke } from './strokeReference'
import { rhythmSchedule, secondsPerSwing, swingsPerSet, type RhythmMode } from './swingRhythm'

export const beatSounds = { draw, hit, send, reset, low, soft, one, two, three, four }
type Clip = { at: number; url: string }

// Both the standalone clock and the spoken five-swing guide use a single
// offline WAV. Starting once avoids separate autoplay gates and timing drift.
export function rhythmTrack(stroke: FormStroke, mode: RhythmMode, voice: Clip[] = [], lead = 0, tail = 0) {
  const stride = 24000 * 2
  const out = new Uint8Array(44 + (lead + secondsPerSwing * swingsPerSet + tail) * stride)
  const decoded = new Map<string, Uint8Array>()
  function wav(url: string) {
    let clip = decoded.get(url)
    if (!clip) {
      clip = Uint8Array.from(atob(url.split(',')[1]), (v) => v.charCodeAt(0))
      decoded.set(url, clip)
    }
    return clip
  }
  out.set(wav(draw).subarray(0, 44))
  const parts = rhythmSchedule(stroke, mode).map(({ at, key }) => ({ at: at + lead, url: beatSounds[key] }))
  let end = 44
  for (const { at, url } of [...voice, ...parts].sort((a, b) => a.at - b.at)) {
    const start = 44 + Math.round(at * 24000) * 2
    const pcm = wav(url).subarray(44)
    if (start < end || start + pcm.length > out.length) throw Error('Overlapping coaching audio')
    out.set(pcm, start)
    end = start + pcm.length
  }
  const view = new DataView(out.buffer)
  view.setUint32(4, out.length - 8, true)
  view.setUint32(40, out.length - 44, true)
  return URL.createObjectURL(new Blob([out], { type: 'audio/wav' }))
}
