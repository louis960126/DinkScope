export type AvcSamples = {
  codec: string
  description: Uint8Array<ArrayBuffer>
  offsets: Float64Array
  sizes: Uint32Array
  timestamps: Float64Array
  sync: Uint8Array
}
export type FrameIndex = {
  avc?: AvcSamples
  /** Presentation timestamps in seconds, ordered for display, without a sentinel. */
  seconds: Float64Array
  end: number
  variable: boolean
}

type Box = { name: string; start: number; end: number }
const MAX_FRAMES = 500_000
const LIMIT = '影片或時間表過大，請改用較短的 MP4 或 MOV。'
const INVALID = '無法確認原片的影格時間表。'
const EDIT = '這支影片的剪輯或影格重排時間無法可靠對應。'
const FORMAT = '逐格檢視支援有完整時間表的單一視訊軌 MP4 或 MOV。'

function check(valid: unknown, message = INVALID): asserts valid {
  if (!valid) throw Error(message)
}

function code(v: DataView, pos: number) {
  return String.fromCharCode(v.getUint8(pos), v.getUint8(pos + 1), v.getUint8(pos + 2), v.getUint8(pos + 3))
}

function header(view: DataView, pos: number, absolute: number, end: number): Box {
  const short = view.getUint32(pos)
  if (short === 1) check(pos + 16 <= view.byteLength && end - absolute >= 16)
  const size = short === 1 ? Number(view.getBigUint64(pos + 8)) : short || end - absolute
  const head = short === 1 ? 16 : 8
  check(Number.isSafeInteger(size) && size >= head && size <= end - absolute)
  return { name: code(view, pos + 4), start: absolute + head, end: absolute + size }
}

function one(boxes: Box[], name: string, optional: true): Box | undefined
function one(boxes: Box[], name: string): Box
function one(boxes: Box[], name: string, optional = false) {
  const found = boxes.filter((box) => box.name === name)
  check(found.length === 1 || (optional && !found.length))
  return found[0]
}

// Only descend through known container boxes. Never recurse into media or arbitrary metadata.
function parse(
  view: DataView,
  media: Box[],
  duration: number,
  decode: boolean,
  audio: boolean,
): FrameIndex | AacIndex {
  const u32 = (p: number) => view.getUint32(p)
  let budget = 4096
  function children(box: Box) {
    const result: Box[] = []
    for (let pos = box.start; pos < box.end;) {
      check(--budget >= 0, LIMIT)
      check(box.end - pos >= 8)
      check(u32(pos) !== 0)
      const child = header(view, pos, pos, box.end)
      result.push(child)
      pos = child.end
    }
    return result
  }
  function version(box: Box) {
    check(box.end - box.start >= 4)
    const v = view.getUint8(box.start)
    check(v === 0 || v === 1)
    return v
  }
  function clock(box: Box) {
    const wide = version(box)
    const p = box.start + (wide ? 20 : 12)
    check(p + (wide ? 12 : 8) <= box.end)
    const scale = u32(p)
    const ticks = wide ? Number(view.getBigUint64(p + 4)) : u32(p + 4)
    check(scale > 0 && ticks > 0 && Number.isSafeInteger(ticks))
    return { scale, ticks }
  }
  function table(box: Box, width: number, allowSigned = false) {
    check(box.end - box.start >= 8 && (u32(box.start) === 0 || (allowSigned && u32(box.start) === 0x1000000)))
    const count = u32(box.start + 4)
    check(count <= MAX_FRAMES, LIMIT)
    check(count > 0 && box.end - box.start === 8 + width * count)
    return count
  }

  function locations(stbl: Box[], decode: boolean) {
    check(!one(stbl, 'stz2', true), FORMAT)
    const sizes = one(stbl, 'stsz')
    check(sizes.end - sizes.start >= 12 && u32(sizes.start) === 0)
    const fixed = u32(sizes.start + 4)
    const n = u32(sizes.start + 8)
    check(n <= MAX_FRAMES, LIMIT)
    check(n > 0 && sizes.end - sizes.start === 12 + (fixed ? 0 : 4 * n))
    // Cross-check the number of samples, sizes and byte ranges without reading any mdat payload.
    const offsets = stbl.filter((b) => b.name === 'stco' || b.name === 'co64')
    check(offsets.length === 1)
    const chunks = offsets[0]
    const bytes = chunks.name === 'stco' ? 4 : 8
    const chunkCount = table(chunks, bytes)
    const runs = one(stbl, 'stsc')
    const runCount = table(runs, 12)
    check(u32(runs.start + 8) === 1 && chunkCount <= n)
    const starts = decode ? new Float64Array(n) : undefined
    const lengths = decode ? new Uint32Array(n) : undefined
    let sample = 0,
      run = 0,
      previousEnd = 0,
      segment = 0
    for (let i = 0; i < chunkCount; i++) {
      if (run + 1 < runCount && u32(runs.start + 8 + 12 * (run + 1)) === i + 1) run++
      const row = runs.start + 8 + 12 * run
      const count = u32(row + 4)
      check(count > 0 && count <= n - sample && u32(row + 8) === 1)
      const p = chunks.start + 8 + i * bytes
      const offset = bytes === 4 ? u32(p) : Number(view.getBigUint64(p))
      check(Number.isSafeInteger(offset) && offset >= previousEnd)
      while (segment < media.length && offset >= media[segment].end) segment++
      check(segment < media.length && offset >= media[segment].start)
      previousEnd = offset
      for (let j = 0; j < count; j++, sample++) {
        const size = fixed || u32(sizes.start + 12 + sample * 4)
        check(size > 0)
        if (starts && lengths) {
          check(size <= 32 * 1024 * 1024)
          starts[sample] = previousEnd
          lengths[sample] = size
        }
        previousEnd += size
      }
      check(previousEnd <= media[segment].end)
    }
    check(sample === n && run + 1 === runCount)

    return { n, starts, lengths }
  }
  const movie = children({ name: 'moov', start: 0, end: view.byteLength })
  check(!one(movie, 'mvex', true), FORMAT)
  const mv = clock(one(movie, 'mvhd'))
  const video = movie
    .filter((b) => b.name === 'trak')
    .map((track) => {
      const fields = children(track)
      const mdia = children(one(fields, 'mdia'))
      const handler = one(mdia, 'hdlr')
      check(handler.end - handler.start >= 12)
      return { fields, mdia, type: code(view, handler.start + 8) }
    })
    .filter((t) => t.type === (audio ? 'soun' : 'vide'))
  check(video.length === 1, FORMAT)
  const { fields, mdia } = video[0]
  const md = clock(one(mdia, 'mdhd'))
  const end = md.ticks / md.scale
  if (audio) {
    // Only single-track, contiguous AAC-LC with a simple encoder delay is safe to align.
    const stbl = children(one(children(one(mdia, 'minf')), 'stbl'))
    const desc = one(stbl, 'stsd')
    check(desc.end - desc.start >= 44 && u32(desc.start + 4) === 1)
    const mp4a = header(view, desc.start + 8, desc.start + 8, desc.end)
    check(mp4a.name === 'mp4a' && mp4a.end === desc.end && view.getUint16(mp4a.start + 8) === 0)
    const es = one(children({ ...mp4a, start: mp4a.start + 28 }), 'esds')
    let pos = es.start + 4
    function tag(id: number) {
      check(view.getUint8(pos++) === id)
      for (let k = 0; k < 4; k++) if (!(view.getUint8(pos++) & 128)) return
      throw Error(FORMAT)
    }
    tag(3)
    check(!(view.getUint8(pos + 2) & 224))
    pos += 3
    tag(4)
    check(view.getUint8(pos) === 0x40)
    pos += 13
    tag(5)
    check(pos + 2 <= es.end)
    const cfg = view.getUint16(pos)
    const freq = (cfg >> 7) & 15,
      channels = (cfg >> 3) & 15
    check(cfg >> 11 === 2 && (cfg & 4) === 0 && (channels === 1 || channels === 2))
    check(
      [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350][freq] ===
        md.scale,
    )
    let delay = 0
    const edits = one(fields, 'edts', true)
    if (edits) {
      const list = one(children(edits), 'elst')
      const wide = version(list)
      check(
        list.end - list.start === (wide ? 28 : 20) &&
          u32(list.start + 4) === 1 &&
          u32(list.end - 4) === 65536,
        EDIT,
      )
      delay = wide ? Number(view.getBigInt64(list.start + 16)) : view.getInt32(list.start + 12)
      check(delay >= 0 && delay <= md.scale / 4, EDIT)
    }
    const { n, starts, lengths } = locations(stbl, true)
    check(starts && lengths && !one(stbl, 'ctts', true))
    const stts = one(stbl, 'stts')
    const count = table(stts, 8)
    let frames = 0,
      ticks = 0
    for (let i = 0; i < count; i++) {
      const p = stts.start + 8 + i * 8,
        num = u32(p),
        step = u32(p + 4)
      check(num > 0 && (step === 1024 || (i === count - 1 && num === 1 && step > 0 && step <= 1024)), EDIT)
      frames += num
      ticks += num * step
    }
    check(frames === n && ticks === md.ticks && Math.abs((ticks - delay) / md.scale - duration) < 0.25, EDIT)
    return { starts, lengths, delay, rate: md.scale, freq, channels }
  }
  const tk = one(fields, 'tkhd')
  const wide = version(tk)
  check(tk.end - tk.start >= (wide ? 36 : 24) && (u32(tk.start) & 1) !== 0, FORMAT)
  const trackLength = wide ? Number(view.getBigUint64(tk.start + 28)) : u32(tk.start + 20)
  check(Number.isSafeInteger(trackLength) && Math.abs(trackLength - end * mv.scale) <= 1.001, EDIT)
  // Allow a small audio tail and rounding to the movie's timescale, never infer an offset.
  check(Math.abs(duration - mv.ticks / mv.scale) <= 0.1 && Math.abs(duration - end) <= 0.1, EDIT)
  const minf = children(one(mdia, 'minf'))
  const dref = one(children(one(minf, 'dinf')), 'dref')
  check(dref.end - dref.start >= 20 && u32(dref.start + 4) === 1, FORMAT)
  const ref = header(view, dref.start + 8, dref.start + 8, dref.end)
  check(ref.end === dref.end && ref.end - ref.start >= 4 && (u32(ref.start) & 1) === 1, FORMAT)
  const stbl = children(one(minf, 'stbl'))
  check(!one(stbl, 'cslg', true), EDIT)
  const desc = one(stbl, 'stsd')
  check(desc.end - desc.start >= 24 && u32(desc.start) === 0 && u32(desc.start + 4) === 1, FORMAT)
  const format = header(view, desc.start + 8, desc.start + 8, desc.end)
  check(
    format.end === desc.end &&
      format.end - format.start >= 78 &&
      view.getUint16(format.start + 6) === 1 &&
      ['avc1', 'avc3', 'hvc1', 'hev1', 'mp4v', 'av01', 'vp09'].includes(format.name),
    FORMAT,
  )

  const { n, starts, lengths } = locations(stbl, decode)
  const stts = one(stbl, 'stts')
  const entries = table(stts, 8)
  const ctts = one(stbl, 'ctts', true)
  const compositionEntries = ctts ? table(ctts, 8, true) : 0
  const signed = ctts && version(ctts) === 1
  const seconds = new Float64Array(n)
  let index = 0,
    dts = 0,
    remaining = 0,
    offset = 0,
    entry = 0
  let last = -Infinity,
    lastDelta = 0
  for (let i = 0; i < entries; i++) {
    const p = stts.start + 8 + 8 * i
    const count = u32(p),
      delta = u32(p + 4)
    check(count > 0 && count <= n - index && delta > 0)
    for (let k = 0; k < count; k++) {
      if (ctts) {
        if (!remaining) {
          check(entry < compositionEntries)
          const row = ctts.start + 8 + 8 * entry++
          remaining = u32(row)
          check(remaining > 0 && remaining <= n - index)
          offset = signed ? view.getInt32(row + 4) : u32(row + 4)
        }
        remaining--
      }
      const pts = dts + offset
      if (pts > last) {
        last = pts
        lastDelta = delta
      }
      seconds[index++] = pts
      dts += delta
    }
  }
  check(index === n && entry === compositionEntries && !remaining && dts === md.ticks)
  const presentation = decode ? seconds.slice() : undefined
  if (ctts) seconds.sort()
  let origin = 0
  const edits = one(fields, 'edts', true)
  if (edits) {
    const list = one(children(edits), 'elst')
    const v = version(list)
    const p = list.start + 8
    check(list.end - p === (v ? 20 : 12) && u32(list.start + 4) === 1, EDIT)
    const span = v ? Number(view.getBigUint64(p)) : u32(p)
    origin = v ? Number(view.getBigInt64(p + 8)) : view.getInt32(p + 4)
    check(u32(list.end - 4) === 65536 && origin >= 0 && span === trackLength, EDIT)
  }
  // Recognise full-length unit-rate edits only, including a codec's initial reordering delay.
  check(seconds[0] === origin && last + lastDelta === origin + dts, EDIT)
  let variable = false
  for (let i = 0; i < n; i++) {
    const start = seconds[i] - origin
    const diff = (i + 1 < n ? seconds[i + 1] - origin : dts) - start
    check(diff / md.scale >= 0.0001, EDIT)
    if (diff !== lastDelta) variable = true
    seconds[i] = start / md.scale
  }
  check(seconds[n - 1] < duration, EDIT)
  if (presentation && starts && lengths && ['avc1', 'avc3'].includes(format.name)) {
    // Only decode upright, unmirrored tracks directly. The system player
    // handles metadata rotations, edit lists and other formats.
    const m = tk.start + (wide ? 52 : 40)
    check(m + 36 <= tk.end)
    for (const [i, value] of [65536, 0, 0, 0, 65536, 0, 0, 0, 1073741824].entries())
      check(view.getInt32(m + 4 * i) === value, FORMAT)
    const avcc = one(children({ ...format, start: format.start + 78 }), 'avcC')
    check(avcc.end - avcc.start >= 7 && avcc.end - avcc.start <= 65536)
    const description = new Uint8Array(avcc.end - avcc.start)
    description.set(new Uint8Array(view.buffer, view.byteOffset + avcc.start, description.length))
    check(description[0] === 1)
    const codec =
      format.name + '.' + Array.from(description.slice(1, 4), (v) => v.toString(16).padStart(2, '0')).join('')
    const stss = one(stbl, 'stss', true)
    const sync = new Uint8Array(n)
    if (stss) {
      const count = table(stss, 4)
      let prev = 0
      for (let i = 0; i < count; i++) {
        const number = u32(stss.start + 8 + 4 * i)
        check(number > prev && number <= n)
        sync[number - 1] = 1
        prev = number
      }
    } else sync.fill(1)
    check(sync[0] === 1)
    for (let i = 0; i < n; i++) presentation[i] = Math.round(((presentation[i] - origin) / md.scale) * 1e6)
    return {
      seconds,
      end,
      variable,
      avc: { codec, description, offsets: starts, sizes: lengths, timestamps: presentation, sync },
    }
  }
  return { seconds, end, variable }
}

type AacIndex = {
  starts: Float64Array
  lengths: Uint32Array
  rate: number
  delay: number
  freq: number
  channels: number
}
export async function readAacIndex(file: Blob, duration: number, signal: AbortSignal) {
  return (await readIndex(file, duration, signal, false, true)) as AacIndex
}
export async function readFrameIndex(
  file: Blob,
  duration: number,
  signal?: AbortSignal,
  decode = false,
): Promise<FrameIndex> {
  return (await readIndex(file, duration, signal, decode, false)) as FrameIndex
}
async function readIndex(
  file: Blob,
  duration: number,
  signal: AbortSignal | undefined,
  decode: boolean,
  audio: boolean,
) {
  check(file.size <= 16 * 1024 ** 3 && duration <= 24 * 3600, LIMIT)
  check(Number.isFinite(duration) && duration > 0 && file.size >= 16, FORMAT)
  const read = async (pos: number, size: number) => {
    signal?.throwIfAborted()
    const data = await file.slice(pos, pos + size).arrayBuffer()
    signal?.throwIfAborted()
    check(data.byteLength === size)
    return new DataView(data)
  }
  const boxes: Box[] = []
  for (let pos = 0; pos < file.size;) {
    check(boxes.length < 128, LIMIT)
    let v = await read(pos, 8)
    if (v.getUint32(0) === 1) v = await read(pos, 16)
    const box = header(v, 0, pos, file.size)
    check(box.name !== 'moof', FORMAT)
    boxes.push(box)
    pos = box.end
  }
  const moov = one(boxes, 'moov', true)
  const media = boxes.filter((box) => box.name === 'mdat')
  check(moov && media.length, FORMAT)
  check(moov.end - moov.start <= 12 * 1024 ** 2, LIMIT)
  return parse(await read(moov.start, moov.end - moov.start), media, duration, decode, audio)
}

/** Time-table position only. This does not assert which picture was decoded. */
export function frameAt({ seconds }: FrameIndex, time: number) {
  let lo = 0,
    hi = seconds.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1
    if (seconds[mid] <= time) lo = mid
    else hi = mid
  }
  return lo
}
