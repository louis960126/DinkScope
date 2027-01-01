import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const zeros = (n) => Buffer.alloc(n)
const u32 = (...values) => {
  const b = zeros(values.length * 4)
  values.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4))
  return b
}
const u16 = (...values) => {
  const b = zeros(values.length * 2)
  values.forEach((x, i) => b.writeUInt16BE(x, i * 2))
  return b
}
const text = (s) => Buffer.from(s, 'ascii')
const box = (type, ...parts) => {
  const body = Buffer.concat(parts)
  return Buffer.concat([u32(8 + body.length), text(type), body])
}
const full = (type, ...parts) => box(type, u32(0), ...parts)

// A single chunk, authored timestamps and all-keyframe AVC control movie.
// Unit tests use dummy sample bytes and exercise the exact same metadata builder.
export function movie({ deltas, encoded, offsets, signed = false, edit, qt = false }) {
  const times = deltas.reduce((sum, v) => sum + v, 0)
  const n = deltas.length
  const config = Buffer.from(encoded?.config ?? [])
  const samples = deltas.map((_, i) => Buffer.from(encoded?.frames[i] ?? [i]))
  const matrix = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 1073741824)
  const ftyp = qt
    ? box('ftyp', text('qt  '), u32(0), text('qt  '))
    : box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'))
  const mvhd = full('mvhd', u32(0, 0, 1000, times, 65536), u16(256), zeros(10), matrix, zeros(24), u32(2))
  const tkhd = box('tkhd', u32(7, 0, 0, 1, 0, times), zeros(16), matrix, u32(160 << 16, 96 << 16))
  const mdhd = full('mdhd', u32(0, 0, 1000, times), u16(21956, 0))
  const hdlr = full('hdlr', u32(0), text('vide'), zeros(12), text('VideoHandler\0'))
  const dinf = box('dinf', full('dref', u32(1), box('url ', u32(1))))
  const avc1 = box(
    'avc1',
    zeros(6),
    u16(1),
    zeros(16),
    u16(160, 96),
    u32(4718592, 4718592, 0),
    u16(1),
    zeros(32),
    u16(24, 65535),
    box('avcC', config),
  )
  const tables = [
    full('stsd', u32(1), avc1),
    full('stts', u32(n, ...deltas.flatMap((d) => [1, d]))),
    full('stsc', u32(1, 1, n, 1)),
    full('stsz', u32(0, n, ...samples.map((bytes) => bytes.length))),
    full('stco', u32(1, ftyp.length + 8)),
  ]
  if (offsets)
    tables.push(box('ctts', u32(signed ? 1 << 24 : 0, offsets.length, ...offsets.flatMap((d) => [1, d]))))
  const minf = box('minf', box('vmhd', u32(1), zeros(8)), dinf, box('stbl', ...tables))
  const editBox = edit === undefined ? zeros(0) : box('edts', full('elst', u32(1, times, edit, 65536)))
  const trak = box('trak', tkhd, editBox, box('mdia', mdhd, hdlr, minf))
  return Buffer.concat([ftyp, box('mdat', ...samples), box('moov', mvhd, trak)])
}

const harness = `
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { FrameStep } from './FrameStep.tsx'
import './style.css'
function App(){
  const [video, setVideo] = useState<HTMLVideoElement|null>(null)
  const [file, setFile] = useState<File>()
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const pause = () => video?.pause()
  const jump = (t:number) => { window.jumps++; pause(); video!.currentTime = t; setTime(t) }
  return <main className="inner"><div className="panel player">
    <input hidden type="file" onChange={e => {
      if(video.src) URL.revokeObjectURL(video.src)
      const next = e.currentTarget.files[0]
      window.jumps=0; window.seeks=0; setDuration(0); setTime(0); setFile(next)
      video.src = URL.createObjectURL(next)
    }} />
    <video ref={setVideo} muted playsInline style={{position:'static',width:'100%',maxHeight:180}}
      onSeeking={()=>window.seeks++} onLoadedMetadata={e=>setDuration(e.currentTarget.duration)}
      onTimeUpdate={e=>{if(!e.currentTarget.seeking) setTime(e.currentTarget.currentTime)}} />
    <div className="controls stack">{file && duration>0 &&
      <FrameStep file={file} video={video} time={time} duration={duration} jump={jump} pause={pause} disabled={false} />
    }</div>
  </div></main>
}
createRoot(document.getElementById('root')!).render(<App/>)
`

async function run() {
  const { chromium } = await import('playwright')
  const { createServer } = await import('vite')
  const entry = resolve('src/frameStepHarness.tsx').replaceAll('\\', '/')
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { host: '127.0.0.1', port: 4394, hmr: false, watch: null },
    optimizeDeps: {
      noDiscovery: true,
      include: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom/client', 'lucide-react'],
    },
    plugins: [
      {
        name: 'frame-step-test',
        resolveId(id) {
          if (id === '/harness.tsx') return entry
        },
        load(id) {
          if (id === entry) return harness
        },
      },
    ],
  })
  server.middlewares.use('/test', (_, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(
      '<!doctype html><html lang="zh-Hant"><body><div id="root"></div><script type="module" src="/harness.tsx"></script></body></html>',
    )
  })
  let browser
  try {
    await server.listen()
    const origin = server.resolvedUrls.local[0]
    browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, serviceWorkers: 'block' })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    page.on('console', (m) => {
      if (m.type() === 'error') console.error(m.text().slice(0, 300))
    })
    await page.route('**/*', (route) => {
      if (route.request().url().startsWith(origin)) return route.continue()
      errors.push('Unexpected request ' + route.request().url())
      return route.abort()
    })
    await page.goto(origin + 'test')
    await page.locator('input').waitFor({ state: 'attached' })
    const colours = ['red', 'lime', 'blue', 'yellow', 'cyan', 'magenta', 'white', 'black']
    const encoded = await page.evaluate(async (colours) => {
      const canvas = document.createElement('canvas')
      canvas.width = 160
      canvas.height = 96
      const ctx = canvas.getContext('2d'),
        frames = []
      let config
      const encoder = new VideoEncoder({
        output: (data, meta) => {
          if (data.type !== 'key') throw Error('Non-key control sample')
          const buffer = new Uint8Array(data.byteLength)
          data.copyTo(buffer)
          frames.push(Array.from(buffer))
          if (meta.decoderConfig?.description)
            config = Array.from(new Uint8Array(meta.decoderConfig.description))
        },
        error: (e) => {
          throw e
        },
      })
      encoder.configure({
        codec: 'avc1.42001E',
        avc: { format: 'avc' },
        width: 160,
        height: 96,
        framerate: 10,
        bitrate: 300000,
      })
      for (let i = 0; i < colours.length; i++) {
        ctx.fillStyle = colours[i]
        ctx.fillRect(0, 0, 160, 96)
        const frame = new VideoFrame(canvas, { timestamp: i * 100000 })
        encoder.encode(frame, { keyFrame: true })
        frame.close()
      }
      await encoder.flush()
      encoder.close()
      return { config, frames }
    }, colours)
    assert.equal(encoded.frames.length, colours.length)
    assert.ok(encoded.config.length > 0)
    const input = page.locator('input')
    const next = page.getByRole('button', { name: '下一影格' })
    const prev = page.getByRole('button', { name: '上一影格' })
    const status = page.locator('.frame-step [role=status]')
    const open = async (file) => {
      await input.setInputFiles(file)
      await page.locator('summary').waitFor()
      if (!(await page.locator('details').evaluate((e) => e.open))) await page.locator('summary').click()
    }
    const verify = async (i, expected, checkColour) => {
      await page.getByText('已定位第 ' + (i + 1) + ' 格', { exact: true }).waitFor()
      const data = await page.evaluate(() => {
        const frame = new VideoFrame(document.querySelector('video'))
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        ctx.drawImage(frame, 0, 0)
        const pts = frame.timestamp
        frame.close()
        const pixel = Array.from(ctx.getImageData(8, 8, 1, 1).data).slice(0, 3)
        return {
          pts,
          colour: pixel.map((c) => Number(c >= 127)).join(''),
          jumps: window.jumps,
          seeks: window.seeks,
          fits:
            document.documentElement.scrollWidth <= window.innerWidth &&
            document.querySelector('.frame-step').scrollWidth <=
              document.querySelector('.frame-step').clientWidth,
        }
      })
      assert.ok(data.fits && Math.abs(data.pts - expected * 1e6) <= 2, JSON.stringify(data))
      assert.equal(data.jumps, data.seeks)
      if (checkColour) assert.equal(data.colour, ['100', '010', '001', '110', '011', '101', '111', '000'][i])
    }
    for (const [name, qt, deltas] of [
      ['control.mp4', false, Array(8).fill(150)],
      ['variable.mov', true, [50, 180, 40, 120, 80, 190, 220, 160]],
    ]) {
      await open({
        name,
        mimeType: qt ? 'video/quicktime' : 'video/mp4',
        buffer: movie({ deltas, encoded, qt, edit: 0 }),
      })
      await verify(0, 0, true)
      assert.ok(await prev.isDisabled())
      assert.match(await status.innerText(), qt ? /不等間隔/ : /^等間隔/)
      for (let i = 1; i < deltas.length; i++) {
        await next.click()
        await verify(i, deltas.slice(0, i).reduce((n, d) => n + d, 0) / 1000, true)
      }
      assert.ok(await next.isDisabled())
      for (let i = deltas.length - 2; i >= 0; i--) {
        await prev.click()
        await verify(i, deltas.slice(0, i).reduce((n, d) => n + d, 0) / 1000, true)
      }
      assert.equal(await page.evaluate(() => window.jumps), 14)
      console.log(name, 'all eight verified in both directions at 320px')
    }
    const real = process.env.DINKSCOPE_FRAME_FIXTURE || resolve('.work/test-sport.mp4')
    if (existsSync(real)) {
      await open(real)
      await verify(0, 0, false)
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 760 })
        await next.click()
        await verify(1, 1001 / 30000, false)
        await prev.click()
        await verify(0, 0, false)
      }
      await page.evaluate(() => {
        const v = document.querySelector('video')
        v.currentTime = 25.2
      })
      await page.waitForFunction(
        () =>
          !document.querySelector('video').seeking &&
          document.querySelector('.frame-step-position').textContent.includes('第 756／900 格'),
      )
      await next.click()
      await page.getByText('已定位第 757 格', { exact: true }).waitFor()
      const pts = await page.evaluate(() => {
        const f = new VideoFrame(document.querySelector('video'))
        const p = f.timestamp
        f.close()
        return p
      })
      assert.ok(Math.abs(pts - ((756 * 1001) / 30000) * 1e6) <= 2)
      console.log('900-frame real MP4, widths 320/390/768/1280 and frame 757', pts)
    } else console.warn('No .work/test-sport.mp4, real movie check skipped')
    await page.evaluate(() => {
      const Actual = window.VideoFrame
      window.VideoFrame = class extends Actual {
        get timestamp() {
          return super.timestamp + 10000
        }
      }
    })
    await ((await prev.isDisabled()) ? next : prev).click()
    await page.getByText(/解碼時間與時間表不同/).waitFor()
    assert.doesNotMatch(await status.innerText(), /已定位/)
    await page.evaluate(() => {
      Object.defineProperty(window, 'VideoFrame', { value: undefined, configurable: true })
    })
    await ((await prev.isDisabled()) ? next : prev).click()
    await page.getByText(/尚未核對畫格/).waitFor()
    assert.doesNotMatch(await status.innerText(), /已定位/)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await run()
