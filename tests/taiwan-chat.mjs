import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

// Run directly against the user-facing offline file. No preview server, account or LINE client.
const filename = process.argv.includes('--release')
  ? 'release/DinkScope-Taiwan-demo.html'
  : 'docs/taiwan-demo.html'
const local = pathToFileURL(filename).href
const key = 'dinkscope.taiwan.demo.v1'
const oldData = {
  me: '舊球友',
  friends: ['小花', '阿棋'],
  games: [
    {
      id: 7,
      v: 1,
      date: '2099-02-02',
      start: '18:00',
      end: '20:00',
      mode: '單打',
      level: '進階',
      cap: 2,
      fee: 135,
      q: ['舊球友', '阿棋', '小花'],
    },
  ],
  next: 8,
  selected: 7,
}
const friend = '藍&球友'
const first = '第一次約球 18:00 🎾'
const second = '收到，我帶球拍！'
const privateText = '只有小花這裡會出現的文字'
const literal = '保留 <b data-chat-probe>標記</b> & "引號"'
const draft = 'LINE 草稿 & 週末 100% #1? + 你和我'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })

async function exercise(width, height) {
  const context = await browser.newContext({
    offline: true,
    serviceWorkers: 'block',
    viewport: { width, height },
    locale: 'zh-TW',
    isMobile: width < 600,
    hasTouch: width < 600,
  })
  const failures = []
  await context.route(/^https?:/i, (route) => route.abort())
  context.on('request', (r) => {
    if (r.url() !== local) failures.push('Unexpected request ' + r.url())
  })
  const page = await context.newPage()
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('popup', () => failures.push('Unexpected external window'))
  await page.addInitScript(
    ({ key, oldData, denied }) => {
      // One-time pre-chat record in the disposable browser profile. Reload must use real saved state.
      if (localStorage.getItem('other-app') === null) {
        localStorage.setItem(key, JSON.stringify(oldData))
        localStorage.setItem('other-app', 'untouched')
      }
      window.testCopies = []
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            if (denied) throw new DOMException('Test clipboard disabled', 'NotAllowedError')
            window.testCopies.push(text)
          },
        },
      })
      // Block legacy clipboard fallbacks too. Never write to the system clipboard.
      Object.defineProperty(document, 'execCommand', { value: () => false })
    },
    { key, oldData, denied: width === 320 },
  )
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => btn(name).click()
  const dialog = page.getByRole('dialog')
  const message = dialog.getByLabel('訊息', { exact: true })
  const preview = dialog.getByLabel('LINE 文字', { exact: true })
  const open = async (name) => {
    await click('和 ' + name + ' 對話')
    await message.waitFor({ state: 'visible' })
    await fit()
  }
  const fit = async () => {
    const clipped = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('main,dialog[open]')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.tagName, el.clientWidth, el.scrollWidth]),
    )
    assert.deepEqual(clipped, [], width + ' px horizontal overflow')
  }
  const store = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key)
  const send = async (text) => {
    await message.fill(text)
    await click('送出')
    assert.equal(await message.inputValue(), '')
    assert((await dialog.innerText()).includes(text), 'Expected literal message text: ' + text)
  }
  const speaker = async (name) => {
    assert(
      (await dialog.innerText()).replace(/\s+/g, '').includes('目前以' + name + '發言'),
      'Expected current identity ' + name,
    )
  }
  const add = async (name) => {
    await click('新增球友')
    await dialog.getByLabel('球友暱稱').fill(name)
    await click('加入名單')
  }
  const closePreview = async () => {
    await click('返回對話')
    await message.waitFor({ state: 'visible' })
  }
  try {
    await page.goto(local)
    await fit()
    assert.match(await page.locator('article').innerText(), /板橋/)
    assert.match(await page.getByRole('list', { name: '候補名單' }).innerText(), /小花/)
    assert.equal((await store()).me, oldData.me)
    await click('球友名單')
    await add(friend)
    await fit()
    await open(friend)
    await speaker(oldData.me)
    assert.equal(await dialog.locator('#clearThread').isVisible(), false)
    assert.equal(await message.getAttribute('maxlength'), '300')
    const clean = await store()
    await message.fill('   \n\t  ')
    if (await btn('送出').isEnabled()) await click('送出')
    assert.deepEqual(await store(), clean, 'Whitespace mutated chat history')
    await send(first)
    assert.equal(await dialog.locator('#clearThread').isVisible(), true)
    await send(literal)
    assert.equal(await page.locator('[data-chat-probe]').count(), 0)
    await message.fill('我這邊還沒寫完')
    await click('切換模擬身分')
    await speaker(friend)
    assert.equal(await message.inputValue(), '')
    await send(second)
    assert((await dialog.innerText()).indexOf(first) < (await dialog.innerText()).indexOf(second))
    await click('切換模擬身分')
    await speaker(oldData.me)
    assert.equal(await message.inputValue(), '我這邊還沒寫完')
    await message.clear()
    await fit()

    // The blank-draft path must not expose chat history to LINE.
    await click('轉到 LINE')
    const greeting = await preview.inputValue()
    assert(greeting.trim().length > 0)
    for (const text of [first, second, literal]) assert(!greeting.includes(text))
    await closePreview()
    assert.equal(await message.inputValue(), '')
    await message.fill(draft)
    await click('轉到 LINE')
    await fit()
    assert.equal(await preview.inputValue(), draft)
    const link = dialog.getByRole('link', { name: '開啟 LINE', exact: true })
    assert.equal(new URL(await link.getAttribute('href')).searchParams.get('text'), draft)
    await preview.fill('   ')
    assert(await btn('複製文字').isDisabled())
    assert.equal(await link.count(), 0)
    const text = draft + '（僅編輯預覽）'
    await preview.fill(text)
    const href = new URL(await link.getAttribute('href'))
    assert.equal(href.origin, 'https://line.me')
    assert.equal(href.pathname, '/R/share')
    assert.equal(href.searchParams.get('text'), text)
    assert.deepEqual(await page.evaluate(() => window.testCopies), [])
    await click('複製文字')
    if (width === 320) {
      assert.deepEqual(await page.evaluate(() => window.testCopies), [])
      assert.equal(
        await preview.evaluate((el) => el.value.substring(el.selectionStart, el.selectionEnd)),
        text,
      )
    } else assert.deepEqual(await page.evaluate(() => window.testCopies), [text])
    await closePreview()
    assert.equal(await message.inputValue(), draft)
    await click('關閉')

    await open('小花')
    const other = await dialog.innerText()
    for (const text of [first, literal, second, draft]) assert(!other.includes(text))
    assert.equal(await message.inputValue(), '')
    await send(privateText)
    await page.reload()
    const migrated = await store()
    assert.equal(migrated.selected, 7)
    assert.equal(migrated.next, 8)
    assert.deepEqual(migrated.games[0].q, oldData.games[0].q)
    const history = migrated.chats.find((entry) => entry.name === friend)
    assert.deepEqual(
      history.items.map(({ by, text }) => [by, text]),
      [
        [0, first],
        [0, literal],
        [1, second],
      ],
    )
    await click('球友名單')
    await open(friend)
    const again = await dialog.innerText()
    for (const text of [first, second, literal]) assert(again.includes(text))
    assert(!again.includes(privateText))
    assert.equal(await page.locator('[data-chat-probe]').count(), 0)
    await click('關閉')
    await click('移除 ' + friend)
    await click('確認移除')
    assert.equal(await btn('和 ' + friend + ' 對話').count(), 0)
    const remaining = JSON.stringify(await store())
    assert(remaining.includes(privateText))
    for (const text of [first, second]) assert(!remaining.includes(text))
    await add(friend)
    await open(friend)
    assert(!(await dialog.innerText()).includes(first), 'Removed conversation was restored')
    const log = dialog.getByRole('log', { name: '對話紀錄' })
    await send('一般文字 https://line.me/ti/p/fake-demo')
    assert.equal(await log.getByRole('link').count(), 0)
    await message.fill('https://line.me/ti/p/fake-demo')
    await click('送出')
    assert.equal(await log.getByRole('link').getAttribute('href'), 'https://line.me/ti/p/fake-demo')
    await click('清除對話')
    await click('返回對話')
    assert.match(await log.innerText(), /一般文字/)
    await click('清除對話')
    await click('確認清除')
    assert.doesNotMatch(await log.innerText(), /一般文字/)
    assert(!(await store()).chats.some((entry) => entry.name === friend))
    await click('關閉')
    await open('小花')
    assert((await dialog.innerText()).includes(privateText))
    await click('關閉')
    await click('清空資料')
    await click('確認清空')
    await page.reload()
    assert.equal(await page.evaluate(() => localStorage.getItem('other-app')), 'untouched')
    assert(!JSON.stringify(await store()).includes(privateText))
    await click('球友名單')
    assert.equal(await btn('和 小花 對話').count(), 0)
    assert.match(await page.locator('main').innerText(), /球友 0 人/)
    assert.equal(page.url(), local)
    assert.deepEqual(failures, [])
    console.log(width + '×' + height + ' offline chat OK · ' + filename)
  } finally {
    await context.close()
  }
}
try {
  for (const [w, h] of [
    [1280, 900],
    [390, 844],
    [320, 640],
  ])
    await exercise(w, h)
} finally {
  await browser.close()
}
