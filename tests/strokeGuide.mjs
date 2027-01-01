// node tests/strokeGuide.mjs [--webkit] [--sheet]. Render only this component in memory with the
// app's actual CSS. No server, media, camera, network access or dist output.
import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { build } from 'vite'
import { portrait, distinctPoses } from './portrait.mjs'

if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('.tools/browser')) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = resolve('.tools/browser')
}
const { chromium, webkit } = await import('playwright')
const entry = resolve('src/rotation-check.tsx').replaceAll('\\', '/')
const variants = [['forehand', 'open'], ['forehand', 'step'], ['backhand'], ['serve'], ['dink'], ['backDink']]
const fixture = `
import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import './style.css'
import './formReview.css'
import './formClip.css'
import {StrokeGuide,Illustration} from './StrokeGuide'
import {formNames} from './strokeReference'
import {stanceNames} from './forehandStance'
window.variants = ${JSON.stringify(variants)}
const root = createRoot(document.getElementById('root'))
// Render all sprites together to catch duplicate IDs or stale clipPath references.
window.sheet = hand=>flushSync(()=>root.render(
  <div className="qa-sheet">
    <div className="qa-title">DinkScope · {hand==='left'?'左':'右'}手持拍</div>
    <div className="qa-legend">AI 動作分解圖　<span style={{color:'#77f5e6'}}>肩線</span>　<span style={{color:'#ffc27d'}}>髖線</span>　<span style={{color:'#ceff6d'}}>手腕</span></div>
    {window.variants.map(([stroke,stance])=><div key={stroke+(stance||'')}>
      <div className="qa-label">{formNames[stroke]}{stance?' · '+stanceNames[stance]:''}
      {stance&&<span className="qa-tip">{stance==='step'?(hand==='left'?'右腳':'左腳')+'往前跨，重心向前移':'雙腳左右分開，轉身迎球'}</span>}
      </div>
      {[0,1,2,3].map(stage=><div className="stroke-guide" key={stage} data-frame={stroke+(stance||"")+stage}>
        <Illustration stroke={stroke} hand={hand} stage={stage} progress={0} forehandStance={stance}/>
        <div>{stage===0?'預備':stage===3?'送拍':stage===2?'擊球':stroke==='serve'?'手放低':stroke.toLowerCase().includes('dink')?'小幅拉拍':'拉拍'}</div>
      </div>)}
    </div>)}
  </div>
))
window.stage = n => flushSync(()=> document.querySelectorAll('.sg-step')[n].click())
function Card({stroke,hand,stance}) {
  const [stage,setStage] = useState(0)
  return <div className="lc-standard"><StrokeGuide stroke={stroke} hand={hand} stage={stage} onStage={setStage} forehandStance={stance}/></div>
}
window.show=(stroke,hand,stage,t,stance)=>flushSync(()=>root.render(
  stage===undefined ? <Card key={stroke+hand+stance} stroke={stroke} hand={hand} stance={stance}/> :
    <div className="fc-guide"><Illustration stroke={stroke} hand={hand} stage={stage} progress={t} forehandStance={stance}/></div>
))
`
const bundle = await build({
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'test-canvas',
      resolveId: (id) => (id === entry ? entry : null),
      load: (id) => (id === entry ? fixture : null),
    },
  ],
  build: { write: false, minify: false, rolldownOptions: { input: entry, output: { format: 'iife' } } },
})
const browser = process.argv.includes('--webkit')
  ? await webkit.launch()
  : await chromium.launch({ channel: 'chrome' })
try {
  const p = await browser.newPage({ offline: true, locale: 'zh-TW' })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.setContent('<div id="root"></div>')
  for (const file of bundle.output) {
    if (file.type === 'asset' && file.fileName.endsWith('.css')) await p.addStyleTag({ content: file.source })
    if (file.type === 'chunk') await p.addScriptTag({ content: file.code })
  }
  await p.addStyleTag({ content: 'body { margin:0; min-width:0 }' })
  for (const [width, height] of [
    [260, 660],
    [350, 844],
    [590, 920],
  ]) {
    await p.setViewportSize({ width: width > 400 ? 1200 : Math.max(320, width), height })
    const swings = new Set()
    for (const [stroke, stance] of variants) {
      const baseline = []
      for (const hand of ['right', 'left']) {
        const left = hand === 'left'
        await p.evaluate(
          ({ stroke, stance, hand, width }) => {
            document.querySelector('#root').style.width = width + 'px'
            window.show(stroke, hand, undefined, undefined, stance)
          },
          { stroke, stance, hand, width },
        )
        const frames = []
        for (const stage of [0, 1, 2, 3]) {
          await p.evaluate((i) => window.stage(i), stage)
          const pose = await portrait(p, stroke, stage, left)
          assert.equal(await p.locator('.sg-player').getAttribute('data-stance'), stance ?? null)
          frames.push(pose)
          if (!left) baseline.push(pose)
          else {
            const other = baseline[stage]
            assert.equal(pose.hash, other.hash, stroke + ' mirror must reuse the same pose')
            assert.ok(Math.abs(pose.wrist[0] + other.wrist[0] - 1) < 0.005, stroke + ' wrist must mirror')
            assert.ok(Math.abs(pose.wrist[1] - other.wrist[1]) < 0.005, stroke + ' wrist height changed')
          }
        }
        distinctPoses(frames)
      }
      for (const frame of baseline) swings.add(frame.hash)
    }
    assert.equal(swings.size, 24, 'Two drills accidentally reused the same swing artwork')
    const faults = await p.evaluate((width) => {
      const host = document.querySelector('#root')
      const problems = []
      const same = (a, b) => Math.abs(a - b) < 0.01
      for (const [stroke, stance] of window.variants)
        for (const hand of ['right', 'left']) {
          host.style.width = width + 'px'
          window.show(stroke, hand, undefined, undefined, stance)
          const find = (s) => host.querySelector(s)
          const box = (s) => find(s).getBoundingClientRect()
          const check = (v, what) => {
            if (!v) problems.push([stroke, hand, what])
          }
          for (const i of [0, 1, 2, 3]) {
            window.stage(i)
            check(
              find('.sg-step[aria-pressed="true"]') === host.querySelectorAll('.sg-step')[i],
              'step selection',
            )
            const wrist = box('.sg-wrist')
            for (const key of host.querySelectorAll('.sg-key,.sg-credit')) {
              const rect = key.getBoundingClientRect()
              check(
                rect.right <= wrist.left ||
                  wrist.right <= rect.left ||
                  rect.bottom <= wrist.top ||
                  wrist.bottom <= rect.top,
                'wrist blocks label',
              )
            }
            for (const el of host.querySelectorAll('button,.sg-orientation'))
              check(el.scrollWidth <= el.clientWidth + 1, 'overflow ' + el.textContent)
          }
          const short = stroke === 'dink' || stroke === 'backDink'
          const left = hand === 'left'
          let previous
          host.style.width = Math.floor(width * 0.49) + 'px'
          for (const stage of [0, 1, 2, 3])
            for (const t of stage === 3 ? [1] : [0, 0.499, 0.5, 0.75, 1]) {
              window.show(stroke, hand, stage, t, stance)
              const svg = box('.sg-player'),
                marker = box('.sg-wrist')
              for (const text of host.querySelectorAll('.sg-overhead text')) {
                const caption = text.getBoundingClientRect()
                check(
                  marker.bottom <= caption.top ||
                    marker.top >= caption.bottom ||
                    marker.right <= caption.left ||
                    marker.left >= caption.right,
                  'wrist blocks overhead caption',
                )
              }
              const player = find('.sg-player')
              check(player.dataset.stroke === stroke && player.dataset.stage === String(stage), 'phase tags')
              check(player.dataset.stance === (stance ?? undefined), 'stance')
              const imageStage = Number(player.dataset.pose)
              check(imageStage === Math.min(3, stage + Number(t >= 0.5)), 'unexpected pose for phase')
              const points = (selector) =>
                [...find(selector).querySelectorAll(':scope > circle')].map((c) =>
                  new DOMPoint(c.cx.baseVal.value, c.cy.baseVal.value).matrixTransform(c.getScreenCTM()),
                )
              const tilt = (selector) => {
                const [a, b] = points(selector)
                return (a.y - b.y) / Math.hypot(a.y - b.y, a.x - b.x)
              }
              const shoulder = tilt('.sg-overhead-shoulders'),
                hip = tilt('.sg-overhead-hips')
              // Perspective in the drawing can slope the front shoulder line
              // either way. Only the overhead sketch encodes relative depth.
              for (const sign of [
                '.sg-overhead-shoulders',
                '.sg-overhead-hips',
                '.sg-shoulders',
                '.sg-hips',
              ]) {
                const [a, b] = points(sign)
                check(a.x > b.x === left, 'mirror ' + sign)
                check(
                  [a, b].every(
                    ({ x, y }) => x >= svg.left && x <= svg.right && y >= svg.top && y <= svg.bottom,
                  ),
                  'joint clipped ' + sign,
                )
              }
              const wrist = find('.sg-wrist').transform.baseVal.getItem(0).matrix
              const pose = [wrist.e, wrist.f, shoulder, hip]
              if (stage > 0 && (t === 0 || stage === 3))
                check(
                  pose.every((n, i) => same(n, previous[i])),
                  'phase continuity',
                )
              previous = pose
              if (stage === 1 && t === 0) {
                if (short)
                  check(
                    Math.abs(shoulder) < 0.25 && Math.abs(hip) < 0.12 && !find('.sg-leading-shoulder'),
                    'soft dink',
                  )
                else {
                  const side = stroke === 'backhand' ? 1 : -1
                  // The underhand serve uses a smaller unit turn than a groundstroke.
                  const serve = stroke === 'serve'
                  check(
                    side * shoulder > (serve ? 0.4 : 0.6) && side * hip > (serve ? 0.25 : 0.35),
                    'draw direction',
                  )
                  for (const selector of ['.sg-overhead-shoulders', '.sg-shoulders']) {
                    const [a, b] = points(selector)
                    const ring = box(selector + ' .sg-leading-shoulder')
                    check(same(ring.x + ring.width / 2, (side > 0 ? a : b).x), 'near shoulder')
                  }
                }
              }
              if (stage === 2 && t === 0.5 && stroke === 'serve')
                check(
                  hip > 0 &&
                    shoulder > 0 &&
                    imageStage === 3 &&
                    player.getAttribute('aria-label').includes('髖部帶動送拍'),
                  'serve finish cues must match the visible pose',
                )
              if (stage === 3) check(Math.abs(shoulder) < 0.4 && Math.abs(hip) < 0.3, 'easy finish')
              check(
                marker.left >= svg.left &&
                  marker.right <= svg.right &&
                  marker.top >= svg.top &&
                  marker.bottom <= svg.bottom,
                'wrist clipped',
              )
            }
        }
      return problems
    }, width)
    assert.deepEqual(faults, [], width + 'px')
  }
  await p.evaluate(() => {
    document.querySelector('#root').style.width = '265px'
    window.show('forehand', 'left')
  })
  const step = p.locator('.sg-step')
  assert.equal(await step.count(), 4)
  await step.nth(1).click()
  assert.equal(await p.locator('.sg-orientation strong').textContent(), '右肩朝向來球')
  await step.nth(3).click()
  await p.locator('.sg-play').click()
  await p.locator('.sg-play[aria-label="停止示範"]').waitFor()
  for (const n of [0, 1, 2, 3]) {
    await p.locator(`.sg-player[data-stage="${n}"][data-pose="${n}"]`).waitFor({ timeout: 3000 })
    assert.equal(await step.nth(n).getAttribute('aria-pressed'), 'true')
  }
  await p.locator('.sg-play[aria-label="播放示範"]').waitFor({ timeout: 6000 })
  assert.equal(await step.nth(3).getAttribute('aria-pressed'), 'true')
  await step.nth(0).click()
  if (process.argv.includes('--sheet')) {
    await p.setViewportSize({ width: 1424, height: 2150 })
    await p.addStyleTag({
      content: `
      #root {width:100% !important}
      .qa-sheet {padding:20px 28px;background:#09181e;color:#e8faf8;font:600 21px/1.5 "Microsoft JhengHei",sans-serif}
      .qa-title {display:inline-block;font-size:30px}
      .qa-legend {float:right;line-height:45px}
      .qa-label {margin:12px 0 6px;color:#ceff6d}
      .qa-tip {margin-inline-start:20px;font-size:18px;color:#c3dbda;font-weight:500}
      .qa-sheet .stroke-guide {display:inline-block;width:25%;height:auto;text-align:center;padding-bottom:7px;border:1px solid #213c42}
      .qa-sheet .sg-player {height:245px}
    `,
    })
    for (const hand of ['right', 'left']) {
      await p.evaluate((hand) => window.sheet(hand), hand)
      const nodes = p.locator('.qa-sheet .sg-player')
      const ids = await nodes.evaluateAll((all) => all.map((el) => el.querySelector('clipPath').id))
      assert.equal(new Set(ids).size, 24)
      for (const [stroke, stance] of variants)
        for (const stage of [0, 1, 2, 3])
          await portrait(
            p,
            stroke,
            stage,
            hand === 'left',
            '[data-frame="' + stroke + (stance ?? '') + stage + '"]',
          )
      await p.locator('.qa-sheet').screenshot({ path: resolve('.work/form/guide/poses-' + hand + '.png') })
      const onlyForehands = await p.addStyleTag({
        content: '.qa-sheet > div:nth-child(n+5) { display:none }',
      })
      await p.locator('.qa-sheet').screenshot({ path: resolve('.work/form/guide/stances-' + hand + '.png') })
      await onlyForehands.evaluate((style) => style.remove())
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'Verified 144 embedded portraits and 576 replay poses across 6 demonstrations, 2 hands, 3 widths, stage continuity, manual steps and playback.',
  )
} finally {
  await browser.close()
}
