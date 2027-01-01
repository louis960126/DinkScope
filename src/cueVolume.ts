// Only applies to this running app. Do not modify OS volume, speaker
// routing, match playback, the mute preference or any saved player data.
let current = 100
const listeners = new Set<() => void>()
export const cueVolume = () => current
export function watchCueVolume(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function setCueVolume(value: number) {
  if (!Number.isFinite(value)) return
  const safe = Math.min(100, Math.max(10, Math.round(value / 5) * 5))
  if (current === safe) return
  current = safe
  listeners.forEach((listener) => listener())
}
