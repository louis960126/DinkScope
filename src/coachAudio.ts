import { coachCues, type CueId } from './coachCues'
import { beatSounds } from './rhythmTrack'
import type { BeatKey } from './swingRhythm'
import { cueURL } from './practiceFiles'
import { cueVolume, watchCueVolume } from './cueVolume'

// Open on the user's tap. Route through the system media output, without a
// microphone, network speech service or an assumption that a headset exists.
export function createCuePlayer(failed: () => void) {
  const audio = new AudioContext()
  const volume = audio.createGain()
  volume.gain.value = cueVolume() / 100
  volume.connect(audio.destination)
  const unsubscribe = watchCueVolume(() =>
    volume.gain.setTargetAtTime(cueVolume() / 100, audio.currentTime, 0.018),
  )
  const abort = new AbortController()
  const clips = new Map<CueId | BeatKey, Promise<AudioBuffer>>()
  let active: AudioBufferSourceNode | undefined
  let serial = 0
  let speaking = false
  let pause: number | undefined
  let after: (() => void) | undefined
  const resumed = audio.resume()
  void resumed.catch(() => {})
  function load(key: CueId | BeatKey) {
    const old = clips.get(key)
    if (old) return old
    const bytes =
      key in beatSounds
        ? Promise.resolve(
            Uint8Array.from(atob(beatSounds[key as BeatKey].split(',')[1]), (c) => c.charCodeAt(0)).buffer,
          )
        : fetch(cueURL(key as CueId), { signal: abort.signal }).then((r) => {
            if (!r.ok) throw Error('cue')
            return r.arrayBuffer()
          })
    const buffer = bytes.then((b) => audio.decodeAudioData(b))
    clips.set(key, buffer)
    return buffer
  }
  function silence() {
    window.clearTimeout(pause)
    pause = undefined
    serial++
    speaking = false
    after = undefined
    active?.stop()
    active?.disconnect()
    active = undefined
  }
  // On a first web visit, load the same assets irrespective of posture.
  for (const key of Object.keys(coachCues) as CueId[]) void load(key).catch(() => {})
  for (const key of Object.keys(beatSounds) as BeatKey[]) void load(key).catch(() => {})
  async function say(key: CueId | BeatKey, done?: () => void) {
    if (abort.signal.aborted) return
    silence()
    speaking = true
    const id = serial
    const start = performance.now()
    const timeout = window.setTimeout(() => {
      if (id === serial) {
        silence()
        failed()
      }
    }, 3200)
    try {
      const [clip] = await Promise.all([load(key), resumed])
      if (id !== serial) return
      if (audio.state !== 'running' || performance.now() - start > 3000) throw Error('output')
      const src = audio.createBufferSource()
      src.buffer = clip
      src.connect(volume)
      src.onended = () => {
        src.disconnect()
        if (id === serial) {
          active = undefined
          speaking = false
          const next = after
          after = undefined
          done?.()
          if (id === serial) next?.()
        }
      }
      active = src
      src.start()
    } catch {
      if (id === serial) {
        silence()
        failed()
      }
    } finally {
      clearTimeout(timeout)
    }
  }
  function sequence(keys: readonly CueId[], done: () => void, onCue?: (key: CueId) => void) {
    function play(i: number) {
      if (abort.signal.aborted) return
      const key = keys[i]
      if (!key) {
        done()
        return
      }
      onCue?.(key)
      void say(key, () => {
        if (i + 1 === keys.length) {
          done()
          return
        }
        speaking = true
        pause = window.setTimeout(() => play(i + 1), 300)
      })
    }
    play(0)
  }
  return {
    say,
    sayBeat: (key: BeatKey) => say(key),
    sequence,
    get speaking() {
      return speaking
    },
    // A count-limited session can end on the exact frame of the last
    // correction. Release the camera immediately and finish the sentence.
    finish(key: 'end' | 'fiveDone' | readonly CueId[], done: () => void, onCue?: (cue: CueId) => void) {
      const play = () => sequence(typeof key === 'string' ? [key] : key, done, onCue)
      if (speaking) after = play
      else play()
    },
    close() {
      if (abort.signal.aborted) return
      abort.abort()
      unsubscribe()
      silence()
      volume.disconnect()
      void audio.close().catch(() => {})
    },
  }
}
