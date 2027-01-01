// Some Android WebViews retain hardware buffers on the displayed video during
// rapid seeks. Decode through an independent player outside the render tree.
// The source URL still belongs to Studio. Never persist or revoke it here.
export function usesAndroidReader() {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
}
export async function withFrameReader<T>(
  source: HTMLVideoElement,
  signal: AbortSignal,
  read: (video: HTMLVideoElement) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted()
  if (!usesAndroidReader() || !source.currentSrc.startsWith('blob:')) return read(source)
  const player = document.createElement('video')
  player.muted = true
  player.playsInline = true
  player.preload = 'auto'
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => done(Error('影片解碼失敗，請重新匯入或改用較低解析度的 MP4。'))
      const cancel = () => done(signal.reason)
      const timeout = setTimeout(fail, 12000)
      function done(error?: unknown) {
        clearTimeout(timeout)
        player.onloadeddata = player.onerror = null
        signal.removeEventListener('abort', cancel)
        if (error) reject(error)
        else resolve()
      }
      signal.addEventListener('abort', cancel, { once: true })
      player.onerror = fail
      player.onloadeddata = () => done()
      player.src = source.currentSrc
    })
    signal.throwIfAborted()
    if (player.videoWidth !== source.videoWidth || player.videoHeight !== source.videoHeight)
      throw Error('影片尺寸不符，請重新匯入影片。')
    return await read(player)
  } finally {
    player.pause()
    player.removeAttribute('src')
    player.load()
  }
}
