import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const files = ['docs/taiwan-demo.html', 'release/DinkScope-Taiwan-demo.html']
assert.deepEqual(await readFile(files[0]), await readFile(files[1]))
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
try {
  for (const [width, height, index] of [
    [1280, 900, 0],
    [390, 844, 1],
    [320, 640, 1],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: width < 600,
      hasTouch: width < 600,
      locale: 'zh-TW',
      offline: true,
    })
    const errors = []
    const page = await context.newPage()
    page.setDefaultTimeout(3500)
    page.on('pageerror', (e) => errors.push(e.message))
    context.on('request', (r) => {
      if (!r.url().startsWith('file:')) errors.push(r.url())
    })
    await page.addInitScript(
      ({ blocked }) => {
        // Keep clipboard tests isolated from the desktop. Test the denied branch too.
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (text) => {
              if (blocked) throw Error('permission denied')
              window.copied = text
            },
          },
        })
      },
      { blocked: width === 320 },
    )
    await page.goto(pathToFileURL(files[index]).href)
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const click = (name) => btn(name).click()
    const field = (name) => page.locator('dialog [name="' + name + '"]')
    const list = (name) => page.getByRole('list', { name: name + '名單' })
    const fit = async () =>
      assert(
        await page.evaluate(() =>
          [document.documentElement, ...document.querySelectorAll('dialog[open],main')].every(
            (node) => node.scrollWidth <= node.clientWidth + 1,
          ),
        ),
        width + ' px viewport overflow',
      )
    await fit()
    assert.match(await page.locator('main').innerText(), /尚未訂場/)
    await page.locator('.event-btn').nth(1).click()
    assert.match(await list('候補').innerText(), /小田/)
    await click('取消 Max 的報名')
    await click('確認取消報名')
    assert.match(await list('正取').innerText(), /小田/)
    assert.equal(await list('候補').locator('li').count(), 0)
    await click('編輯我的暱稱')
    await field('nickname').fill('阿丹')
    await click('儲存暱稱')
    assert.match(await list('正取').innerText(), /阿丹/)
    await click('球友名單')
    await click('新增球友')
    await field('nickname').fill('阿丹')
    await click('加入名單')
    assert.match(await page.getByRole('alert').innerText(), /已使用/)
    await field('nickname').fill('A&B<球友>')
    await click('加入名單')
    assert.match(await page.locator('main').innerText(), /A&B<球友>/)
    await click('場地探索')
    await fit()
    assert.deepEqual(await page.locator('a').evaluateAll((links) => links.map((l) => l.href)), [
      'https://funpickleball.com.tw/',
      'https://banqiao.loho-pickleball.com/',
      'https://wedid.ntpc.gov.tw/Governance/Detail/RApPko96Pe64',
    ])
    await click('在三重揪團')
    await fit()
    assert.equal(await field('v').inputValue(), '2')
    await field('mode').selectOption('單打')
    assert.equal(await field('cap').inputValue(), '2')
    await field('level').selectOption('進階')
    await field('fee').fill('125')
    await field('start').fill('20:00')
    await field('end').fill('19:00')
    await click('建立活動')
    assert.match(await page.getByRole('alert').innerText(), /晚於/)
    await field('end').fill('22:00')
    await click('建立活動')
    await fit()
    assert.match(await page.locator('article').innerText(), /大都會公園/)
    await click('登記報名')
    await click('A&B<球友>')
    await click('加入候補')
    assert.equal(await btn('A&B<球友>').count(), 0)
    await click('小晴')
    await click('加入候補')
    await click('新增球友並報名')
    await field('nickname').fill('小蕙')
    await click('新增並報名')
    await page.reload()
    assert.match(await list('候補').innerText(), /小晴[\s\S]*小蕙/)
    await click('取消 A&B<球友> 的報名')
    await click('先不要')
    assert.match(await list('正取').innerText(), /A&B/)
    await click('取消 A&B<球友> 的報名')
    await click('確認取消報名')
    assert.match(await list('正取').innerText(), /小晴/)
    assert.doesNotMatch(await list('正取').innerText(), /小蕙/)
    assert.match(await list('候補').innerText(), /小蕙/)
    await click('LINE 邀請文字')
    await fit()
    const text = await page.getByLabel('邀請內容').inputValue()
    for (const phrase of [
      '單打',
      '進階',
      '20:00–22:00',
      '三重',
      '正取 2/2',
      '候補 1',
      'NT$ 125',
      '尚未訂場',
      '阿丹',
    ])
      assert(text.includes(phrase), phrase)
    assert(!text.includes('小晴'))
    await click('複製邀請文字')
    if (width === 320) {
      assert.match(await page.locator('#copyNote').innerText(), /長按/)
      assert.equal(await page.locator('textarea').evaluate((t) => t.selectionEnd - t.selectionStart), text.length)
    } else assert.equal(await page.evaluate(() => window.copied), text)
    await click('關閉')
    await click('取消活動')
    await click('確認取消活動')
    assert.equal(await page.locator('.event-btn').count(), 2)
    await click('球友名單')
    await click('移除 小蕙')
    await click('確認移除')
    assert.doesNotMatch(await page.locator('main').innerText(), /小蕙/)
    await page.evaluate(() => localStorage.setItem('other', 'safe'))
    await click('清空資料')
    await click('確認清空')
    await page.reload()
    assert.match(await page.locator('main').innerText(), /還沒有活動/)
    assert.equal(await page.evaluate(() => localStorage.getItem('other')), 'safe')
    assert.equal(await page.locator('.event-btn').count(), 0)
    await click('球友名單')
    assert.match(await page.locator('main').innerText(), /球友 0 人/)
    await page.addInitScript(() =>
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw Error('denied')
        },
      }),
    )
    await page.reload()
    assert.match(await page.locator('#saved').innerText(), /暫存模式/)
    assert.deepEqual(errors, [])
    await context.close()
    console.log(width + '×' + height + ' offline file OK · ' + files[index])
  }
} finally {
  await browser.close()
}
