// Isolated Vite page. No device permission grants, physical cameras, microphones
// or external requests. A generated court is the only source of video frames.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'
const csp = (await readFile('index.html', 'utf8')).match(
  /<meta http-equiv="Content-Security-Policy".*?>/i,
)?.[0]
assert.ok(csp?.includes("connect-src 'self'"))
const boot = `
  import { createElement } from 'react'
  import { createRoot } from 'react-dom/client'
  import { CameraGuide } from '/src/CameraGuide.tsx'
  import { courtLines,courtTransform } from '/src/court.ts'
  import '/src/style.css'
  const canvas=document.createElement('canvas')
  canvas.width=640
  canvas.height=360
  const ctx=canvas.getContext('2d')
  const tr=courtTransform([{x:.31,y:.2},{x:.69,y:.2},{x:.91,y:.91},{x:.09,y:.91}])
  function draw(){
    ctx.fillStyle='#174652'
    ctx.fillRect(0,0,640,360)
    ctx.lineWidth=2.8
    ctx.strokeStyle='#fff'
    for(const [a,b,c,d] of courtLines){
      const p=tr.image(a,b),q=tr.image(c,d)
      ctx.beginPath()
      ctx.moveTo(p.x*640,p.y*360)
      ctx.lineTo(q.x*640,q.y*360)
      ctx.stroke()
    }
  }
  draw()
  window.requests=[]
  window.tracks=[]
  window.mode='ok'
  window.setCamera=function(mode){
    window.mode=mode
    const value=mode==='unsupported'?undefined:{getUserMedia:async(options)=>{
      window.requests.push(options)
      if(window.mode==='denied')throw new DOMException('test only','NotAllowedError')
      if(window.mode==='delayed')await new Promise(resolve=>window.finish=resolve)
      const stream=canvas.captureStream(10)
      const track=stream.getVideoTracks()[0]
      window.tracks.push(track)
      const handle=setInterval(()=>{
        if(track.readyState==='ended'){clearInterval(handle);return}
        draw()
      },80)
      return stream
    }}
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value})
  }
  window.setCamera('ok')
  window.show=()=>{
    const root=createRoot(document.querySelector('#fixture'))
    window.destroy=()=>root.unmount()
    root.render(createElement(CameraGuide,{close:window.destroy,notify:()=>{}}))
  }
  window.show()
`
const server = await createServer({
  cacheDir: '.work/skill-camera-cache',
  server: { host: '127.0.0.1', port: 4454, watch: null, hmr: false },
  plugins: [
    {
      name: 'guide-test',
      resolveId(id) {
        if (id === '/@camera-fixture.js') return id
      },
      load(id) {
        if (id === '/@camera-fixture.js') return boot
      },
    },
  ],
  optimizeDeps: {
    include: [
      'react',
      'react-dom/client',
      'lucide-react',
      'idb',
      '@capacitor/core',
      '@capacitor/app',
      '@capacitor/filesystem',
      '@capacitor/share',
      '@mediapipe/tasks-vision',
    ],
  },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    args: ['--use-fake-device-for-media-stream'],
  })
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = [],
    external = []
  p.on('pageerror', (e) => errors.push(String(e)))
  await p.addInitScript(() => {
    window.blockedConnections = 0
    document.addEventListener('securitypolicyviolation', (e) => {
      if (e.violatedDirective === 'connect-src') window.blockedConnections++
    })
  })
  const origin = server.resolvedUrls.local[0]
  await p.route('**/*', async (route) => {
    const url = route.request().url()
    if (!url.startsWith(origin)) {
      external.push(url)
      return route.abort()
    }
    if (url === origin + 'fixture')
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<!doctype html><html lang="zh-Hant">' +
          csp +
          '<meta name="viewport" content="width=device-width"><div id="fixture"></div><script type="module" src="/@camera-fixture.js"></script></html>',
      })
    return route.continue()
  })
  await p.goto(origin + 'fixture')
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const start = () => btn('啟用相機檢查').click()
  const ended = () => p.evaluate(() => window.tracks.every((t) => t.readyState === 'ended'))
  const show = async (mode = 'ok') => {
    await p.evaluate((mode) => {
      window.setCamera(mode)
      window.show()
    }, mode)
    await btn('關閉').waitFor()
  }
  await btn('啟用相機檢查').waitFor({ timeout: 20000 })
  assert.equal(await p.evaluate(() => window.requests.length), 0)
  await start()
  await btn('停止相機').waitFor()
  await p.getByText('四角位置可辨', { exact: true }).waitFor({ timeout: 12000 })
  await p.getByText('近期畫面穩定', { exact: true }).waitFor({ timeout: 12000 })
  await p.getByText('等待球員入鏡', { exact: true }).waitFor({ timeout: 30000 })
  assert(!(await ended()))
  assert.equal(await p.locator('.guide-stage ellipse').count(), 4)
  for (const width of [320, 390, 980]) {
    await p.setViewportSize({ width, height: 812 })
    assert.equal(await p.locator('dialog').evaluate((d) => d.scrollWidth <= d.clientWidth + 1), true)
  }
  await btn('停止相機').click()
  assert(await ended())
  assert.equal(await p.locator('video').evaluate((v) => v.srcObject), null)
  await p.locator('select').selectOption('user')
  await start()
  await btn('停止相機').waitFor()
  await p.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await btn('啟用相機檢查').waitFor()
  assert(await ended())
  await start()
  await btn('停止相機').waitFor()
  await p.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await btn('啟用相機檢查').waitFor()
  assert(await ended())
  assert.equal(await p.evaluate(() => window.requests.length), 3)
  await start()
  await btn('停止相機').waitFor()
  await p.keyboard.press('Escape')
  await p.locator('dialog').waitFor({ state: 'detached' })
  assert(await ended())
  await show('delayed')
  await start()
  await btn('取消啟用').waitFor()
  await btn('關閉').click()
  await p.evaluate(() => window.finish())
  await p.waitForFunction(() => window.tracks.length === 5)
  assert(await ended())
  await show('denied')
  await start()
  await p.getByText(/相機權限未開啟/).waitFor()
  await btn('關閉').click()
  await show('unsupported')
  assert.equal(await btn('啟用相機檢查').count(), 0)
  await p.getByText('此環境無法預覽相機').waitFor()
  await btn('關閉').click()
  await show()
  await start()
  await btn('停止相機').waitFor()
  await p.evaluate(() => window.destroy())
  assert(await ended())
  await show('delayed')
  await start()
  await btn('取消啟用').click()
  await p.evaluate(() => window.setCamera('ok'))
  await start()
  await btn('停止相機').waitFor()
  await p.evaluate(() => window.finish())
  await p.waitForFunction(() => window.tracks.length === 8)
  assert.deepEqual(await p.evaluate(() => window.tracks.slice(-2).map((t) => t.readyState)), [
    'live',
    'ended',
  ])
  await p.evaluate(() => window.tracks.at(-2).dispatchEvent(new Event('ended')))
  await btn('啟用相機檢查').waitFor()
  assert(await ended())
  const requests = await p.evaluate(() => window.requests)
  assert(requests.every((x) => x.audio === false))
  assert.equal(requests[1].video.facingMode.ideal, 'user')
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log(
    'Camera guide OK',
    await browser.version(),
    'synthetic video streams only, no permission grants or external requests, CSP blocked connection attempts',
    await p.evaluate(() => window.blockedConnections),
  )
} finally {
  await browser?.close()
  await server.close()
}
