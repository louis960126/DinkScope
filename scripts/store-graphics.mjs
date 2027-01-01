import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import sharp from 'sharp'

// Store listing graphics only. Keep these separate from OS launcher assets and screenshots.
const root = fileURLToPath(new URL('../', import.meta.url))
const out = join(root, 'art/store')
const hero = await readFile(join(root, 'art/player.png'))
const logo = await readFile(join(root, 'public/mark.svg'))
const meta = await sharp(hero).metadata()
assert.equal(meta.width, 2022)
assert.equal(meta.height, 778)
const image = 'data:image/png;base64,' + hero.toString('base64')
const mark = 'data:image/svg+xml;base64,' + logo.toString('base64')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const specs = [
  { filename: 'google-play-feature-zh-TW.png', width: 1024, height: 500, design: 'feature' },
  { filename: 'google-play-icon.png', width: 512, height: 512, design: 'icon', alpha: true },
  { filename: 'microsoft-store-poster-zh-TW.png', width: 720, height: 1080, design: 'poster' },
  { filename: 'microsoft-store-box-zh-TW.png', width: 1080, height: 1080, design: 'box' },
  { filename: 'microsoft-store-tile.png', width: 300, height: 300, design: 'icon', alpha: true },
]

// Same illustration as Home.tsx. No inferred numbers or fabricated app screenshots.
const joints = [[1402,251],[1284,344],[1194,399],[1619,417],[1377,423],[1202,635],[1783,509],[1892,603],[1683,134],[1790,158],[1867,204]]
const overlays = `<svg viewBox="0 0 2022 778" fill="none" aria-hidden="true">
  <defs>
    <path id="limbs" d="M1194 399L1284 344L1402 251L1619 417L1377 423L1202 635M1619 417L1783 509L1892 603M1402 251L1683 134L1790 158L1867 204"/>
  </defs>
  <g stroke-linejoin="round">
    <use href="#limbs" stroke="#061a18" stroke-width="8" opacity=".34"/>
    <use href="#limbs" stroke="#c0f65a" stroke-width="4.8" opacity=".92"/>
    <path d="M1683 134L1619 417" stroke="#c0f65a" stroke-width="4.5" opacity=".74" stroke-dasharray="9 9"/>
    ${joints.map(([x, y]) => `<g transform="translate(${x} ${y})">
      <circle r="18" stroke="#c0f65a" stroke-width="2" fill="#12221a" opacity=".64"/>
      <circle r="9" stroke="#fff" stroke-width="3" fill="#c0f65a"/>
    </g>`).join('')}
  </g>
</svg>`
const scene = `<div class="scene"><img alt="" src="${image}"/>${overlays}</div>`
const brand = `<div class="brand"><img alt="" src="${mark}"/>DinkScope</div>`
const stripe = `<svg class="stripe" viewBox="0 0 43 26" fill="#c0f65a" aria-hidden="true">
  <path d="M0 26L15 0H24L9 26Z"/><path opacity=".65" d="M15 26L30 0H39L24 26Z"/>
</svg>`
const prints = {
  feature: scene + `<main><div class="name">${stripe}DinkScope</div><h1>匹克球<br><em>動作分析</em></h1></main>`,
  poster: scene + `<main>${brand}<h1>匹克球動作分析</h1></main>`,
  box: scene + `<main>${brand}<h1>匹克球動作分析</h1></main>`,
  icon: `<img alt="" src="${mark}"/>`,
}
const css = `
  *{box-sizing:border-box;margin:0}
  html,body{overflow:hidden;height:100%}
  body{position:relative;isolation:isolate;background:#07191c;color:#f3fcfa;font-family:"Segoe UI",Arial,"Microsoft JhengHei","PingFang TC","Noto Sans CJK TC",sans-serif}
  img,svg{display:block}
  main{position:absolute;white-space:nowrap}
  h1{font-weight:700}
  em{color:#c0f65a;font-style:normal}
  .scene{position:absolute;aspect-ratio:2022/778}
  .scene img,.scene svg{position:absolute;inset:0;width:100%;height:100%}
  .feature{background:linear-gradient(180deg,#071819,#152d35 95%)}
  .feature .scene{height:407px;right:-1px;top:48px;mask-image:linear-gradient(180deg,transparent,#000 5%,#000 94%,transparent)}
  .feature::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#0c393d 0%,#093235de 12%,#07252699 26%,transparent 39%),linear-gradient(0deg,#081e25 0%,transparent 20%,transparent 87%,#071819 100%);pointer-events:none}
  .feature main{z-index:1;left:110px;top:136px}
  .name,.brand{display:flex;gap:.28em;align-items:center;font-weight:700;line-height:1.2;letter-spacing:-.025em}
  .name{font-size:32px;color:#dcece5;gap:8px}
  .stripe{width:34px;margin-top:4px}
  .feature h1{font-size:62px;line-height:1.23;letter-spacing:.015em;margin-top:16px}
  .poster,.box{background:radial-gradient(ellipse 92% 56% at 15% 0%,#125155,transparent 83%),linear-gradient(180deg,#092b30 0%,#061418 35%,#102729 54%,#223941 72%,#08191e 100%)}
  .poster .scene,.box .scene{mask-image:linear-gradient(180deg,transparent,#000 6%,#000 94%,transparent)}
  .poster .scene{height:553px;left:-507px;top:318px}
  .box .scene{height:635px;right:-2px;top:300px}
  .poster::after,.box::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(170deg,transparent 69%,#081c2077 82%,#0a1c20 96%)}
  .poster::before,.box::before{content:"";position:absolute;inset:0;background:linear-gradient(161deg,transparent 81.6%,#9ed1c353 81.7%,#9ed1c353 82.6%,transparent 82.7%),linear-gradient(158deg,transparent 87.1%,#79e6b522 87.2%,#79e6b522 87.4%,transparent 87.5%)}
  .poster main,.box main{left:0;right:0;top:98px;display:grid;justify-items:center;gap:20px}
  .brand{font-size:82px;gap:.24em}
  .brand img{width:1.44em;margin-top:.06em}
  .poster h1,.box h1{font-size:35px;line-height:1.25;color:#c0f65a;letter-spacing:.2em;padding-left:.2em}
  .box main{top:70px;gap:13px}
  .box .brand{font-size:91px}
  .box h1{font-size:37px}
  .icon{background:#0b1014;display:grid;place-items:center}
  .icon img{width:64%;height:64%}
`

function luminance(red, green, blue) {
  const linear = byte => {
    const unit = byte/255
    return unit <= .04045 ? unit/12.92 : ((unit+.055)/1.055)**2.4
  }
  return .2126*linear(red) + .7152*linear(green) + .0722*linear(blue)
}

// Test the darkest title fill against the lightest pixel in the entire title area.
async function checkContrast(page, bounds) {
  const title = page.locator('main')
  await title.evaluate(el=>{el.style.visibility='hidden'})
  const bg = await page.screenshot({type:'png', clip:{x:bounds.left,y:bounds.top,width:bounds.width,height:bounds.height}})
  await title.evaluate(el=>{el.style.visibility='visible'})
  const pixels = await sharp(bg).removeAlpha().raw().toBuffer()
  let brightest = 0
  for (let i = 0; i < pixels.length; i+=3) brightest = Math.max(brightest,luminance(pixels[i],pixels[i+1],pixels[i+2]))
  const dimmest = Math.min(luminance(192,246,90),luminance(243,252,250),luminance(220,236,229))
  const ratio = (dimmest+.05)/(brightest+.05)
  assert(ratio >= 4.5, 'Title needs more contrast')
  return Math.floor(ratio*100)/100
}

async function render(browser, spec) {
  const {filename, width, height, design, alpha = false} = spec
  const page = await browser.newPage({viewport: {width, height}, deviceScaleFactor: 2, locale: 'zh-TW'})
  try {
    await page.setContent(`<!doctype html><html lang="zh-Hant-TW"><meta charset="utf-8"><style>${css}</style><body class="${design}">${prints[design]}</body></html>`)
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map(img => img.decode()))
    })
    const bounds = await page.evaluate(() => {
      const main = document.querySelector('main')
      return main ? main.getBoundingClientRect().toJSON() : null
    })
    if (bounds) {
      assert(bounds.left >= 0 && bounds.top >= 0 && bounds.right <= width && bounds.bottom <= height)
      if (design !== 'feature') assert(bounds.bottom <= 2 * height / 3)
    }
    const titleContrastFloor = bounds ? await checkContrast(page,bounds) : undefined
    const shot = await page.screenshot({type: 'png'})
    // Encode the finished browser layout, leaving source assets untouched.
    const layout = sharp(shot).resize(width, height).toColourspace('srgb')
    const png = await (alpha ? layout.ensureAlpha() : layout.removeAlpha()).png({palette:false, compressionLevel:9}).toBuffer()
    const info = await sharp(png).metadata()
    assert.equal(info.width, width)
    assert.equal(info.height, height)
    assert.equal(info.space, 'srgb')
    assert.equal(info.hasAlpha, alpha)
    assert.equal(png[24], 8)  // PNG IHDR bits per sample
    assert.equal(png[25], alpha ? 6 : 2)
    assert(png.length <= (filename.startsWith('google') ? 1024 ** 2 : 50 * 1024 ** 2))
    await writeFile(join(out,filename), png)
    console.log(filename, width+'×'+height, alpha?'RGBA':'RGB', png.length, 'bytes')
    return { filename, width, height, channels:info.channels, bytes:png.length, titleContrastFloor, sha256:sha(png) }
  } finally { await page.close() }
}

await mkdir(out,{recursive:true})
const browser = await chromium.launch({
  channel:process.env.BROWSER_CHANNEL || 'chrome',
  args:['--disable-gpu','--force-color-profile=srgb'],
})
try {
  const output = []
  for (const spec of specs) output.push(await render(browser,spec))
  await writeFile(join(out,'manifest.json'), JSON.stringify({
    renderer:browser.version(),
    inputs: {'art/player.png': sha(hero), 'public/mark.svg':sha(logo)},
    output,
  },null,2)+'\n')
} finally { await browser.close() }
