import type { CueId } from './coachCues'

// Installed and single-file builds share the coaching logic. Only the
// addresses of the packaged model, runtime and audio samples differ.
export function cueURL(key: CueId) {
  return new URL('./coach/' + key + '.wav', document.baseURI)
}
export async function poseFiles() {
  const { FilesetResolver } = await import('@mediapipe/tasks-vision')
  const base = new URL('./engine/', document.baseURI).href
  const wasm = await FilesetResolver.forVisionTasks(base.slice(0, -1))
  return { wasm, model: { modelAssetPath: base + 'pose.task' } }
}

