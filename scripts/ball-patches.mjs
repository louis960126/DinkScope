// Stream [JSON size (u32 LE), JSON metadata, RGBA bytes] from the dataset loader.
import { patchCandidates } from '../src/ballPatch.ts'
import { once } from 'node:events'
let buffer = Buffer.alloc(0)
for await (const bytes of process.stdin) {
  buffer = Buffer.concat([buffer, bytes])
  while (buffer.length >= 4) {
    const start = 4 + buffer.readUInt32LE(0)
    if (buffer.length < start) break
    const meta = JSON.parse(buffer.toString('utf8', 4, start))
    const { width, height } = meta
    const end = start + width * height * 4
    if (buffer.length < end) break
    const data = buffer.subarray(start, end)
    const items = patchCandidates({ width, height, data }).map(({ x, y, f }) => [x, y, ...f])
    if (!process.stdout.write(JSON.stringify({ ...meta, items }) + '\n')) await once(process.stdout, 'drain')
    buffer = buffer.subarray(end)
  }
}
if (buffer.length) throw Error('short read')
