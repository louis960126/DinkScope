import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// Dev middleware serves the actual TypeScript module. No fixture or built app required.
const server = await createServer({
  configFile: false,
  appType: 'custom',
  server: { host: '127.0.0.1', port: 4387, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
server.middlewares.use('/test', (_, res) => {
  res.setHeader('Content-Type', 'text/html')
  res.end('<!doctype html><body></body>')
})
let browser
try {
  await server.listen()
  const origin = server.resolvedUrls.local[0]
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    if (route.request().url().startsWith(origin)) return route.continue()
    errors.push('Unexpected request to ' + route.request().url())
    return route.abort()
  })
  await page.goto(origin + 'test')
  const result = await page.evaluate(async (webmOnly) => {
    const { renderHighlights, supportsHighlights } = await import('/src/highlights.ts')
    const supports = MediaRecorder.isTypeSupported.bind(MediaRecorder)
    MediaRecorder.isTypeSupported = () => false
    if (supportsHighlights()) throw Error('Missing codecs not detected')
    MediaRecorder.isTypeSupported = (type) => (!webmOnly || type.startsWith('video/webm')) && supports(type)
    if (!supportsHighlights()) throw Error('No video export support')
    const once = (target, event) =>
      new Promise((resolve, reject) => {
        target.addEventListener(event, resolve, { once: true })
        target.onerror = () =>
          reject(Error('Failed while waiting for ' + event + ' ' + target.error?.message))
      })
    // A portrait movie with guard colours before, between and after the two cuts.
    // The synthetic audio is routed to the file only. The output should have no audio.
    const canvas = document.createElement('canvas')
    canvas.width = 180
    canvas.height = 320
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const source = canvas.captureStream(24)
    const audio = new AudioContext()
    await audio.resume()
    const sound = audio.createMediaStreamDestination()
    const oscillator = audio.createOscillator()
    oscillator.connect(sound)
    oscillator.start()
    source.addTrack(sound.stream.getAudioTracks()[0])
    const recorder = new MediaRecorder(source, { mimeType: 'video/webm;codecs=vp8,opus' })
    const pieces = []
    recorder.ondataavailable = (event) => pieces.push(event.data)
    recorder.start()
    for (const [colour, count] of [
      ['cyan', 10],
      ['red', 23],
      ['magenta', 10],
      ['lime', 27],
      ['cyan', 10],
    ]) {
      for (let i = 0; i < count; i++) {
        ctx.fillStyle = colour
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        await new Promise((r) => setTimeout(r, 38))
      }
    }
    const stopped = once(recorder, 'stop')
    recorder.stop()
    await stopped
    oscillator.stop()
    source.getTracks().forEach((track) => track.stop())
    await audio.close()
    const open = async (blob) => {
      const element = document.createElement('video')
      element.muted = true
      const ready = once(element, 'loadeddata')
      element.src = URL.createObjectURL(blob)
      await ready
      return element
    }
    const input = await open(new Blob(pieces, { type: 'video/webm' }))
    // Inspect decoded frame timestamps, independent of timer rounding during recording.
    async function sample(video) {
      if (!(video.duration > 0 && video.duration <= 15)) throw Error('Bad duration ' + video.duration)
      const groups = []
      for (let t = 0; t < video.duration; t += 0.016) {
        const ready = once(video, 'seeked')
        video.currentTime = t
        await ready
        const frame = new VideoFrame(video)
        const pts = frame.timestamp / 1e6
        ctx.drawImage(frame, 0, 0)
        frame.close()
        const [r, g, b] = ctx.getImageData(90, 160, 1, 1).data
        const rgb = [r, g, b].map((v) => Number(v > 150)).join('')
        if (groups.at(-1)?.rgb !== rgb) groups.push({ rgb, pts })
        groups.at(-1).last = pts
      }
      return groups
    }
    const stamps = await sample(input)
    const red = stamps.findIndex((s) => s.rgb === '100')
    const green = stamps.findIndex((s) => s.rgb === '010')
    if (red < 1 || green < 1 || green === stamps.length - 1) throw Error(JSON.stringify(stamps))
    // Begin within the previous guard frame, stop exactly at the next guard frame.
    const ranges = [green, red].map((i) => ({ start: stamps[i - 1].last + 0.001, end: stamps[i + 1].pts }))
    const initial = input.currentTime
    const originalAudio = input.captureStream().getAudioTracks().length
    const controller = new AbortController()
    const fractions = []
    const captured = []
    const writes = []
    const drawImage = CanvasRenderingContext2D.prototype.drawImage
    const capture = HTMLCanvasElement.prototype.captureStream
    HTMLCanvasElement.prototype.captureStream = function (...args) {
      const stream = capture.apply(this, args)
      captured.push(...stream.getTracks())
      return stream
    }
    CanvasRenderingContext2D.prototype.drawImage = function (frame, ...args) {
      if (frame instanceof VideoFrame) writes.push(frame.timestamp / 1e6)
      return drawImage.call(this, frame, ...args)
    }
    const output = await renderHighlights(input, ranges, controller.signal, (n) => fractions.push(n))
    CanvasRenderingContext2D.prototype.drawImage = drawImage
    const player = await open(output)
    await player.play()
    const audioTracks = player.captureStream().getAudioTracks().length
    await once(player, 'ended')
    const groups = await sample(player)
    const abort = new AbortController()
    const reason = await renderHighlights(input, ranges, abort.signal, (n) => {
      if (n > 0.1) abort.abort()
    }).then(
      () => 'unexpected success',
      (e) => e.name,
    )
    const preCancelled = await renderHighlights(input, ranges, abort.signal, () => {}).then(
      () => 'unexpected success',
      (e) => e.name,
    )
    const start = MediaRecorder.prototype.start
    MediaRecorder.prototype.start = () => {
      throw new DOMException('Simulated encoding failure')
    }
    const failed = await renderHighlights(input, ranges, controller.signal, () => {}).then(
      () => '',
      (e) => e.message,
    )
    MediaRecorder.prototype.start = start
    HTMLCanvasElement.prototype.captureStream = capture
    const invalid = []
    for (const selection of [
      [],
      [{ start: -1, end: 1 }],
      [{ start: 1, end: 0 }],
      [{ start: 0, end: 0.1 }],
      [{ start: 0, end: NaN }],
      [{ start: 0, end: input.duration + 1 }],
      Array(100).fill({ start: 0, end: 1 }),
    ]) {
      invalid.push(
        await renderHighlights(input, selection, controller.signal, () => {}).then(
          () => '',
          (e) => e.message,
        ),
      )
    }
    URL.revokeObjectURL(input.src)
    URL.revokeObjectURL(player.src)
    return {
      type: output.type,
      size: output.size,
      width: player.videoWidth,
      height: player.videoHeight,
      originalAudio,
      audioTracks,
      groups,
      reason,
      preCancelled,
      failed,
      invalid,
      ranges,
      duration: player.duration,
      guarded:
        writes.length > 1 &&
        writes.every((pts) => ranges.some((range) => pts >= range.start && pts < range.end)),
      untouched: input.paused && initial === input.currentTime,
      allStopped: captured.length === 3 && captured.every((track) => track.readyState === 'ended'),
      increasing:
        fractions[0] === 0 &&
        fractions.at(-1) === 1 &&
        fractions.every((n, i) => !i || n >= fractions[i - 1]),
    }
  }, !!process.env.TEST_WEBM_ONLY)
  console.log(result)
  const wanted = result.ranges.reduce((n, r) => n + r.end - r.start, 0)
  assert.deepEqual(errors, [])
  assert.match(result.type, /^video\/(mp4|webm)$/)
  if (process.env.TEST_WEBM_ONLY) assert.equal(result.type, 'video/webm')
  assert.ok(result.size > 500 && result.untouched && result.allStopped && result.increasing && result.guarded)
  assert.deepEqual([result.width, result.height, result.originalAudio, result.audioTracks], [180, 320, 1, 0])
  assert.deepEqual(
    result.groups.map((g) => g.rgb),
    ['010', '100'],
  )
  assert.ok(Math.abs(result.duration - wanted) < 0.25)
  assert.ok(Math.abs(result.groups[1].pts - (result.ranges[0].end - result.ranges[0].start)) < 0.2)
  assert.equal(result.reason, 'AbortError')
  assert.equal(result.preCancelled, 'AbortError')
  assert.match(result.failed, /無法完成精華影片/)
  assert.ok(result.invalid.every((message) => /[\u4e00-\u9fff]/.test(message)))
  assert.match(result.invalid.at(-1), /90/)
} finally {
  await browser?.close()
  await server.close()
}
