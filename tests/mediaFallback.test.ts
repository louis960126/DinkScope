import { test } from 'node:test'
import assert from 'node:assert/strict'
import { iosPreviewSuffix } from '../src/media'

const { movie }: { movie: (options: { deltas: number[]; qt?: boolean }) => Buffer } = await import(
  new URL('./frameStep.mjs', import.meta.url).href
)
const mp4 = movie({ deltas: [40, 40] })
const mov = movie({ deltas: [40, 40], qt: true })
const pick = (name: string, type = '', bytes = mp4) => new File([Uint8Array.from(bytes)], name, { type })

test('iOS 暫存保留已知類型、無檔名 Blob 和 MIME 參數支援', async () => {
  assert.equal(
    await iosPreviewSuffix(new Blob([Uint8Array.from(mp4)], { type: 'video/mp4; codecs=avc1' })),
    'mp4',
  )
  assert.equal(await iosPreviewSuffix(pick('swing.m4v', 'video/x-m4v')), 'mp4')
  assert.equal(await iosPreviewSuffix(pick('swing.mov', 'video/quicktime', mov)), 'mov')
})

test('無類型及通用 MIME 僅允許具有對應容器和視訊軌的 MP4、M4V、MOV', async () => {
  for (const type of ['', 'application/octet-stream', 'Application/Octet-Stream; charset=binary']) {
    assert.equal(await iosPreviewSuffix(pick('我的第一拍.MP4', type)), 'mp4')
    assert.equal(await iosPreviewSuffix(pick('試打.2.m4V', type)), 'mp4')
    assert.equal(await iosPreviewSuffix(pick('截擊式發球.MOV', type, mov)), 'mov')
  }
  for (const type of ['text/html', 'image/heic', 'audio/mp4', 'video/webm', 'video/x-msvideo']) {
    assert.equal(await iosPreviewSuffix(pick('looks-ok.mp4', type)), undefined)
  }
  for (const name of ['swing', 'swing.webm', 'swing.avi', 'swing.mp4.txt', 'swing.mov.exe', 'swing.mp4 ']) {
    assert.equal(await iosPreviewSuffix(pick(name, 'application/octet-stream')), undefined)
  }
  assert.equal(await iosPreviewSuffix(new Blob([Uint8Array.from(mp4)])), undefined)
})

test('改名的文字、音訊、圖片或損壞的容器均不會以通用 MIME 進入快取', async () => {
  const sound = Buffer.from(mp4)
  sound.write('soun', sound.indexOf('vide'))
  const image = Buffer.from(mp4)
  image.write('heic', 8)
  const badSize = Buffer.from(mp4)
  badSize.writeUInt32BE(0xffffffff, badSize.indexOf('trak') - 4)
  for (const bytes of [Buffer.from('not a video'), sound, image, badSize, mp4.subarray(0, 20), mov]) {
    assert.equal(await iosPreviewSuffix(pick('fake.mp4', 'application/octet-stream', bytes)), undefined)
  }
})

test('上限為 512 MiB，空檔、過大檔案及關閉後的選檔不觸發暫存', async () => {
  const limit = 512 * 1024 * 1024
  const file = pick('swing.mp4', 'video/mp4')
  const sized = (size: number) => Object.defineProperty(file, 'size', { value: size, configurable: true })
  assert.equal(await iosPreviewSuffix(sized(limit)), 'mp4')
  assert.equal(await iosPreviewSuffix(sized(limit + 1)), undefined)
  assert.equal(await iosPreviewSuffix(sized(0)), undefined)
  let active = true
  const pending = iosPreviewSuffix(pick('swing.mp4'), () => active)
  active = false
  assert.equal(await pending, undefined)
})
