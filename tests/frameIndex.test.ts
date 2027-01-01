import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFrameIndex, frameAt } from '../src/frameIndex.ts'

type Fixture = {
  deltas: number[]
  offsets?: number[]
  signed?: boolean
  edit?: number
  qt?: boolean
  encoded?: { config: number[]; frames: number[][] }
}
const { movie }: { movie: (input: Fixture) => Buffer } = await import(
  new URL('./frameStep.mjs', import.meta.url).href
)
const options = { deltas: [50, 160, 80, 110] }
const fixed = { deltas: [100, 100, 100, 100] }
const read = (buffer: Buffer, duration = 0.4) => readFrameIndex(new Blob([Uint8Array.from(buffer)]), duration)

test('AVC demux exposes bounded decode-order bytes with presentation timestamps only when requested', async () => {
  const encoded = { config: [1, 66, 0, 30, 255, 225, 0, 0], frames: [[1], [2, 2], [3, 3, 3], [4, 4, 4, 4]] }
  const bytes = movie({ ...fixed, encoded, offsets: [100, 200, 0, 100], edit: 100 })
  const file = new Blob([Uint8Array.from(bytes)])
  assert.equal((await readFrameIndex(file, 0.4)).avc, undefined)
  const { avc } = await readFrameIndex(file, 0.4, undefined, true)
  assert.ok(avc)
  assert.equal(avc.codec, 'avc1.42001e')
  assert.deepEqual([...avc.sync], [1, 1, 1, 1])
  assert.deepEqual([...avc.timestamps], [0, 200000, 100000, 300000])
  for (let i = 0; i < 4; i++)
    assert.deepEqual([...bytes.subarray(avc.offsets[i], avc.offsets[i] + avc.sizes[i])], encoded.frames[i])
  bytes[bytes.indexOf('avcC') + 4] = 0
  await assert.rejects(readFrameIndex(new Blob([Uint8Array.from(bytes)]), 0.4, undefined, true))
})

test('CFR and VFR use actual sample starts, search at boundaries and clamp at the ends', async () => {
  const c = await read(movie(fixed))
  assert.deepEqual([...c.seconds], [0, 0.1, 0.2, 0.3])
  assert.equal(c.variable, false)
  const v = await read(movie({ ...options, qt: true, edit: 0 }))
  assert.deepEqual([...v.seconds], [0, 0.05, 0.21, 0.29])
  assert.equal(v.variable, true)
  assert.deepEqual(
    [-1, 0, 0.049999, 0.05, 0.20999, 0.21, 0.4, 9].map((t) => frameAt(v, t)),
    [0, 0, 0, 1, 1, 2, 3, 3],
  )
})

test('presentation order handles unsigned offsets with a full edit and signed offsets', async () => {
  const reordered = await read(movie({ ...fixed, offsets: [100, 200, 0, 100], edit: 100 }))
  assert.deepEqual([...reordered.seconds], [0, 0.1, 0.2, 0.3])
  const signed = await read(movie({ ...fixed, offsets: [0, 140, -110, 0], signed: true }))
  assert.deepEqual([...signed.seconds], [0, 0.09, 0.24, 0.3])
  assert.equal(signed.variable, true)
})

test('rejects trims, empty edits, missing offsets, overlapping frames and inconsistent track lengths', async () => {
  for (const malformed of [
    { ...fixed, edit: -1 },
    { ...fixed, edit: 50 },
    { ...fixed, offsets: [100, 200, 0, 100] },
    { ...fixed, offsets: [0, 0] },
    { ...fixed, offsets: [0, 100, 0, 0] },
    { ...fixed, offsets: [0, 0, 0, 1] },
    { deltas: [100, 0, 200, 100] },
  ])
    await assert.rejects(read(movie(malformed)))
  await assert.rejects(read(movie(fixed), 2))
  const slow = movie({ ...fixed, edit: 0 })
  slow.writeUInt32BE(32768, slow.indexOf('elst') + 20)
  await assert.rejects(read(slow))
})

test('cross-checks sample counts, chunk bounds, malformed boxes, fragments and budgets', async () => {
  for (const [id, offset, value] of [
    ['stsz', 12, 500001],
    ['stco', 12, 1],
    ['stsc', 16, 6],
    ['stts', 12, 0xffffffff],
    ['stts', 8, 99999999],
    ['moov', -4, 0xfffffff0],
    ['stsd', -4, 4],
    ['stsz', 16, 0],
  ] as const) {
    const data = movie(options)
    data.writeUInt32BE(value, data.indexOf(id) + offset)
    await assert.rejects(read(data))
  }
  await assert.rejects(read(Buffer.concat([movie(fixed), Buffer.from([0, 0, 0, 8, 109, 111, 111, 102])])))
  await assert.rejects(read(movie(fixed).subarray(0, -1)))
  const huge = {
    size: 17 * 1024 ** 3,
    slice: () => assert.fail('oversized input must be rejected before reading'),
  } as unknown as Blob
  await assert.rejects(readFrameIndex(huge, 0.4), /過大/)
})

test('skips the movie payload and supports cancelling an in-flight read', async () => {
  const b = movie(options)
  const mdat = b.indexOf('mdat') + 4,
    moov = b.indexOf('moov') - 4
  const controller = new AbortController()
  let cancel = false
  class GuardedBlob extends Blob {
    override slice(start = 0, end = this.size) {
      assert.ok(end <= mdat || start >= moov, 'attempted to read mdat')
      if (cancel) controller.abort()
      return super.slice(start, end)
    }
  }
  const data = new GuardedBlob([Uint8Array.from(b)])
  assert.equal((await readFrameIndex(data, 0.4)).seconds.length, 4)
  cancel = true
  await assert.rejects(readFrameIndex(data, 0.4, controller.signal), { name: 'AbortError' })
})
