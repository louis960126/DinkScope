// Local benchmark. Only masked video and its mask manifest enter the analysis.
// Pose inference is stateless, so compute it in parallel then feed the trackers
// chronologically, with a single identity and trajectory history across all games.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const key = process.argv[2]
assert(['d', 's'].includes(key))
const root = resolve('.work/blind')
const file = root + '/' + key + '.mp4'
const meta = JSON.parse(readFileSync(root + '/' + key + '.mask.json', 'utf8'))
const hash = (b) => createHash('sha256').update(b).digest('hex')
assert.equal(hash(readFileSync(file)), meta.sha256)
assert.equal(meta.verifiedFrames, meta.frames)
assert.equal(meta.fps, 30)
assert.ok(meta.scoreAreaPeak <= 20)
const config = {
  format: key === 'd' ? 'doubles' : 'singles',
  width: 640,
  height: 360,
  corners: [
    [334, 88],
    [512, 88],
    [689, 362],
    [166, 364],
  ].map(([x, y]) => ({ x: x / 854, y: y / 480 })),
}
const id = hash(
  meta.sha256 +
    JSON.stringify(config) +
    hash(readFileSync('src/matchPose.ts')) +
    hash(readFileSync('src/matchDecode.ts')),
)
const path = root + '/' + key + '-' + id.slice(0, 12)
mkdirSync(path, { recursive: true })
const workers = Number(process.argv[3] ?? 4)
const server = await createServer({
  configFile: false,
  appType: 'custom',
  server: { host: '127.0.0.1', port: 4462, watch: null, hmr: false },
  optimizeDeps: { include: ['@mediapipe/tasks-vision'] },
})
server.middlewares.use('/experiment', (_, res) => {
  res.setHeader('Content-Type', 'text/html')
  res.end('<!doctype html><input type=file><video muted playsinline></video>')
})
await server.listen()
const url = server.resolvedUrls.local[0]
const chrome = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
})
const model = await chrome.newContext()
await model.route('**/*', (route) =>
  route.request().url().startsWith(url) ? route.continue() : route.abort(),
)
const jobs = []
const size = 3600
for (let first = 0; first < meta.frames; first += size)
  jobs.push([first, Math.min(first + size, meta.frames)])
const setup = async () => {
  const p = await model.newPage()
  p.on('console', (m) => {
    if (m.text().startsWith('SCAN:')) console.log(m.text())
  })
  p.on('pageerror', (e) => console.error('browser', e.message))
  await p.goto(url + 'experiment')
  await p.locator('input').setInputFiles(file)
  await p.evaluate(
    async ({ config, meta }) => {
      const video = document.querySelector('video'),
        source = document.querySelector('input').files[0]
      video.src = URL.createObjectURL(source)
      await new Promise((yes, no) => {
        video.onloadeddata = yes
        video.onerror = no
      })
      if (Math.abs(video.duration - meta.frames / meta.fps) > 0.05) throw Error('duration changed')
      const active = new Uint8Array(meta.frames)
      for (const [a, b] of meta.windows) active.fill(1, a, b)
      const { readMatch } = await import('/src/matchDecode.ts')
      const ctrl = new AbortController()
      Object.assign(window, { active, config, meta, ctrl })
      window.scan = async (start, end, rate, callback) => {
        const result = await readMatch(
          source,
          video,
          start / 30,
          end / 30,
          rate,
          ctrl.signal,
          (time, img, canvas) => {
            const i = Math.round(time * 30)
            if (i < start || i >= end) return
            callback(i, img, canvas)
          },
        )
        if (result.mode !== 'WebCodecs') throw Error('expected WebCodecs ' + JSON.stringify(result))
      }
    },
    { config, meta },
  )
  return p
}
function save(filename, b) {
  writeFileSync(filename + '.part', b)
  renameSync(filename + '.part', filename)
}
const todo = jobs.filter(([start]) => !existsSync(path + '/' + start + '.json'))
async function detect() {
  const p = await setup()
  try {
    await p.evaluate(async () => {
      const { createMatchPose } = await import('/src/matchPose.ts')
      window.pose = await createMatchPose(config, ctrl.signal)
    })
    while (todo.length) {
      const bounds = todo.shift()
      const result = await p.evaluate(async ([start, end]) => {
        const cache = {}
        await scan(start, end, 6, (i, img, cvs) => {
          if (i % 5) throw Error('timestamp drift ' + i)
          if (active[i]) cache[i] = pose.detect(cvs)
        })
        for (let i = start; i < end; i += 5) if (active[i] && !cache[i]) throw Error('missing pose ' + i)
        return JSON.stringify(cache)
      }, bounds)
      save(path + '/' + bounds[0] + '.json', result)
      console.log(new Date().toISOString(), key, bounds[0], result.length, 'pending', todo.length)
    }
  } finally {
    await p.close()
  }
}
try {
  if (todo.length) await Promise.all(Array.from({ length: workers }, detect))
  const p = await setup()
  await p.evaluate(async () => {
    const { createBallTracker } = await import('/src/matchBall.ts')
    const { createPlayerTracker } = await import('/src/matchPlayers.ts')
    Object.assign(window, {
      ball: createBallTracker(config),
      players: createPlayerTracker(config),
      lineups: [],
      frames: 0,
      skipped: 0,
    })
  })
  for (const [start, end] of jobs) {
    const cache = readFileSync(path + '/' + start + '.json', 'utf8')
    await p.evaluate(
      async ({ start, end, cache }) => {
        const found = JSON.parse(cache)
        await scan(start, end, 30, (i, img) => {
          if (i !== window.frames) throw Error('frame order ' + i + ' expected ' + window.frames)
          window.frames++
          const time = Math.round((i / 30) * 1e6) / 1e6
          if (!active[i]) window.skipped++
          else ball.push(time, img)
          if (i % 5 === 0)
            lineups.push(
              active[i] ? players.push(time, img, found[i].people, found[i].boxes) : { time, players: [] },
            )
        })
      },
      { start, end, cache },
    )
    console.log('replayed to', end)
  }
  const output = await p.evaluate(async () => {
    const { analyzeMatch } = await import('/src/matchSkill.ts')
    const result = {
      ...config,
      start: 0,
      end: meta.frames / 30,
      frames,
      skipped,
      mode: 'WebCodecs',
      autoCourt: false,
      autoFormat: false,
      speed: true,
      sourceDuration: meta.frames / 30,
      lineups,
      ...ball.finish(lineups),
    }
    return JSON.stringify({ result, report: analyzeMatch(result) })
  })
  const { result, report } = JSON.parse(output)
  assert.equal(result.frames, meta.frames)
  assert.equal(result.frames - result.skipped, meta.visibleFrames)
  save(root + '/' + key + '.tracking.json', output)
  const snapshot = {
    source: meta.sha256,
    frames: result.frames,
    visible: meta.visibleFrames,
    ball: result.points.length,
    events: result.events.length,
    summary: report.summary,
    rallies: report.rallies,
  }
  save(root + '/' + key + '.baseline.json', JSON.stringify(snapshot, null, 2))
  console.log('DONE', key, report.summary, hash(output))
} finally {
  await chrome.close()
  await server.close()
}
