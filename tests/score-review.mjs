// Isolated component test. Run with node tests/score-review.mjs.
// No production build, match footage or existing user data is needed.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer, normalizePath } from 'vite'

const folder = resolve('.work/score-review')
await mkdir(folder, { recursive: true })
const entry = normalizePath(resolve('score-review-fixture.tsx'))
const fixture = `
import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './src/style.css'
import './src/match.css'
import { MatchBoard } from './src/MatchBoard'

function Test() {
  const stage = useRef(null)
  const [time, seek] = useState(20)
  const [value, set] = useState(window.initialBoard)
  const report = { rallies: [{ start: 20, winner: null }, { start: 30, winner: 'A' }] }
  const playback = (t) => {
    window.playCalls.push(t)
    seek(t)
    stage.current.scrollIntoView()
  }
  return (
    <main className="mx inner">
      <div className="mx-grid">
        <div className="stack">
          <section className="mx-stage stack compact" ref={stage}>
            <div className="mx-film" style={{ aspectRatio: '16/9' }}/>
            <input type="range" min={19} max={34} step={0.001} value={time} readOnly aria-label="比賽時間"/>
            <div className="between"><small>測試回合</small><small>{time}</small></div>
            <div className="mx-toggles"><button>場線</button><button>球路</button></div>
            <details className="mx-edit"><summary>修正人員與事件</summary></details>
          </section>
          <MatchBoard
            data={{ format: 'doubles', start: 19, end: 34 }}
            report={report} value={value} onChange={set} time={time} seek={seek}
            {...(window.inline ? {} : { reviewStage: stage, reviewSeek: playback })}
          />
        </div>
      </div>
      <output hidden>{JSON.stringify(value)}</output>
    </main>
  )
}
createRoot(document.querySelector('#root')).render(<Test/>)
`

const server = await createServer({
  configFile: false,
  publicDir: false,
  cacheDir: resolve(folder, 'vite'),
  server: { port: 4527, host: '127.0.0.1', strictPort: true, hmr: false, watch: null },
  optimizeDeps: { entries: ['src/MatchBoard.tsx'], include: ['react', 'react-dom/client', 'lucide-react'] },
  plugins: [
    {
      name: 'score-review-fixture',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) => html.replace('/src/main.tsx', '/score-review-fixture.tsx'),
      },
      resolveId: (id) => (id === '/score-review-fixture.tsx' ? entry : null),
      load: (id) => (id === entry ? fixture : null),
    },
  ],
})

let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-TW' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(7000)
  const rules = { format: 'doubles', firstServe: 'A' }
  const rallies = [
    { time: 19.2, winner: null, candidate: 'A' },
    { time: 20, winner: 'B' },
    { time: 24.5, winner: null, candidate: null, near: 'B' },
    { time: 26, winner: 'replay' },
    { time: 27, winner: 'B', candidate: 'A' },
    { time: 30, winner: 'replay' },
    { time: 33, winner: null, candidate: 'B' },
    { time: 34, winner: null, candidate: 'A' },
  ]
  await page.addInitScript(
    ({ rules, rallies }) => {
      const mode = location.search
      window.playCalls = []
      window.inline = mode === '?inline'
      window.initialBoard =
        mode === '?early'
          ? { rules: { ...rules, target: 2, scoring: 'rally', winBy: 1 }, rallies: rallies.slice(0, 3) }
          : mode === '?inline'
            ? undefined
            : { rules, rallies }
    },
    { rules, rallies },
  )
  const board = page.locator('.mx-board')
  const review = page.getByRole('region', { name: '逐球核對' })
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => btn(name).click()
  const current = async () => Number(await page.getByLabel('比賽時間').inputValue())
  const read = async () => JSON.parse(await page.locator('output').textContent())
  const open = async (query = '') => {
    await page.goto(server.resolvedUrls.local[0] + query)
    await board.locator('summary').first().click()
  }
  const snap = (component, name) => component.screenshot({ path: resolve(folder, name + '.png') })
  await open()
  await click('回看第一筆待確認')
  assert.equal(await current(), 19.2)
  await click('開始逐球核對 · 剩 4 球')
  await review.waitFor()
  assert.equal(await current(), 19)
  assert.equal(await btn('撤回上一球').isDisabled(), true)
  assert.deepEqual((await read()).rallies, rallies)
  for (const width of [320, 390, 820, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
    const box = await review.boundingBox()
    assert.ok(box.y + box.height <= (await page.locator('.mx-toggles').boundingBox()).y)
    assert.ok(box.y + box.height <= 844)
    if (width === 390 || width === 1280) await snap(review, 'review-' + width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await click('採用本球候選 · A 勝')
  assert.equal(await current(), 23)
  assert.match(await review.innerText(), /第 3 球.*\n[\s\S]*近端 B/)
  assert.equal(await review.getByRole('button', { name: /採用/ }).count(), 0)
  await click('回看本球')
  await click('本球判定 重打')
  assert.equal(await current(), 31.5)
  assert.equal(await page.getByLabel('第 7 筆結果').inputValue(), '')
  assert.equal((await read()).rallies[2].winner, 'replay')
  await click('撤回上一球')
  assert.equal(await current(), 23)
  assert.deepEqual((await read()).rallies[2], rallies[2])
  await click('本球判定 B 勝')
  await click('本球判定 A 勝')
  assert.equal(await current(), 32.5)
  await click('本球判定 重打')
  assert.match(await review.innerText(), /已核對全部回合/)
  const expected = ['A', 'B', 'B', 'replay', 'B', 'replay', 'A', 'replay']
  assert.deepEqual(
    (await read()).rallies,
    rallies.map((r, i) => ({ ...r, winner: expected[i] })),
  )
  await click('撤回上一球')
  await click('撤回上一球')
  assert.deepEqual((await read()).rallies.slice(6), rallies.slice(6))
  assert.deepEqual(
    await page.evaluate(() => window.playCalls),
    [19, 23, 23, 31.5, 23, 31.5, 32.5, 32.5, 31.5],
  )
  await click('回到計分板')
  assert.equal(await review.count(), 0)
  await click('開始逐球核對 · 剩 2 球')
  assert.equal(await btn('撤回上一球').isDisabled(), true)
  await page.getByLabel('第 7 筆結果').selectOption('B')
  assert.equal(await review.count(), 0)
  assert.equal((await read()).rallies[6].winner, 'B')
  await open('?early')
  await click('開始逐球核對 · 剩 2 球')
  await click('本球判定 B 勝')
  await review.getByRole('alert').waitFor()
  assert.deepEqual((await read()).rallies, rallies.slice(0, 3))
  await snap(review, 'review-guard')
  await click('本球判定 A 勝')
  await click('本球判定 B 勝')
  assert.match(await review.innerText(), /B 隊獲勝/)
  await click('回到計分板')
  await page.getByLabel('第 1 筆結果').selectOption('B')
  await btn('回看完賽這一球').waitFor()
  assert.match(await board.innerText(), /後面 1 筆未計入/)
  await open('?inline')
  await click('匯入交換候選')
  await click('開始逐球核對 · 剩 2 球')
  assert.equal(await current(), 19)
  await click('本球判定 重打')
  assert.equal(await current(), 28.5)
  await click('採用本球候選 · A 勝')
  assert.deepEqual(
    (await read()).rallies.map((r) => r.winner),
    ['replay', 'A'],
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS per-rally review, clamped seeks, undo, edits, match-point guard and mobile layout',
    folder,
  )
} finally {
  await browser?.close()
  await server.close()
}
