import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test, type TestContext } from 'node:test'
import { withFrameReader } from '../src/reader.ts'

const android = 'Mozilla/5.0 (Linux; Android 15; wv) Chrome/137 Mobile'
const blob = 'blob:https://localhost/fixture'

class Video extends EventTarget {
  src = ''
  currentTime = 0
  videoWidth = 960
  videoHeight = 540
  muted = false
  playsInline = false
  preload = 'none'
  readyState = 0
  onloadeddata: (() => void) | null = null
  onerror: (() => void) | null = null
  cleanup: string[] = []
  get currentSrc() {
    return this.src
  }
  fire(event: 'loadeddata' | 'error') {
    if (event === 'loadeddata') {
      this.readyState = 2
      this.onloadeddata?.()
    } else this.onerror?.()
    this.dispatchEvent(new Event(event))
  }
  pause() {
    this.cleanup.push('pause')
  }
  removeAttribute(name: string) {
    assert.equal(name, 'src')
    this.src = ''
    this.cleanup.push('remove src')
  }
  load() {
    this.cleanup.push('load')
  }
}

function setup(t: TestContext, userAgent = android, url = blob) {
  const players: Video[] = []
  const original = new Video()
  original.src = url
  original.currentTime = 4.75
  original.readyState = 2
  const controller = new AbortController()
  const revoke = t.mock.method(URL, 'revokeObjectURL', () => {})
  function replace(key: string, value: unknown) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  replace('navigator', { userAgent })
  replace('document', {
    createElement(tag: string) {
      assert.equal(tag, 'video')
      const player = new Video()
      players.push(player)
      return player
    },
  })
  t.after(() => {
    assert.equal(original.currentTime, 4.75)
    assert.equal(original.src, url)
    assert.deepEqual(original.cleanup, [])
    assert.equal(revoke.mock.callCount(), 0, 'Studio owns the source URL')
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
    for (const player of players) {
      assert.equal(player.src, '')
      assert.deepEqual(player.cleanup, ['pause', 'remove src', 'load'])
      assert.equal(player.onloadeddata, null)
      assert.equal(player.onerror, null)
      assert.equal(getEventListeners(player, 'loadeddata').length, 0)
      assert.equal(getEventListeners(player, 'error').length, 0)
    }
  })
  const source = original as unknown as HTMLVideoElement
  const run = <T>(read: (v: HTMLVideoElement) => Promise<T>) =>
    withFrameReader(source, controller.signal, read)
  return { players, source, controller, run }
}

for (const [platform, ua, url] of [
  ['Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', blob],
  ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)', blob],
  ['Android non-Blob', android, 'https://localhost/movie.mp4'],
]) {
  test(platform + ' passes the original video directly without creating a player', async (t) => {
    const { run, players, source } = setup(t, ua, url)
    assert.equal(await run(async (v) => v), source)
    assert.equal(players.length, 0)
  })
}

test('Android Blob waits for loadeddata and keeps the detached player alive through the async read', async (t) => {
  const { run, players, source } = setup(t)
  const read = t.mock.fn(async (v: HTMLVideoElement) => {
    assert.notEqual(v, source)
    v.currentTime = 2
    await Promise.resolve()
    assert.equal(v.currentSrc, blob)
    assert.deepEqual(players[0].cleanup, [])
    return { decoded: v.currentTime }
  })
  const result = run(read)
  assert.equal(players.length, 1)
  const [player] = players
  assert.deepEqual([player.muted, player.playsInline, player.preload, player.src], [true, true, 'auto', blob])
  player.dispatchEvent(new Event('loadedmetadata'))
  await Promise.resolve()
  assert.equal(read.mock.callCount(), 0)
  player.fire('loadeddata')
  assert.deepEqual(await result, { decoded: 2 })
  assert.equal(read.mock.callCount(), 1)
})

test('a failed load releases the player and the same source can be retried', async (t) => {
  const { run, players } = setup(t)
  const read = t.mock.fn(async () => 'ready')
  const failed = run(read)
  players[0].fire('error')
  await assert.rejects(failed, /解碼/)
  assert.equal(read.mock.callCount(), 0)
  assert.equal(players[0].src, '')
  const retry = run(read)
  assert.notEqual(players[1], players[0])
  players[1].fire('loadeddata')
  assert.equal(await retry, 'ready')
  assert.equal(read.mock.callCount(), 1)
})

test('stalled Android preparation times out and frees the player without real-time waiting', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { run } = setup(t)
  const read = t.mock.fn(async () => {})
  const result = run(read)
  t.mock.timers.tick(12000)
  await assert.rejects(result, /解碼|逾時/)
  assert.equal(read.mock.callCount(), 0)
})

for (const property of ['videoWidth', 'videoHeight'] as const) {
  test('Android rejects mismatched ' + property + ' before analysis', async (t) => {
    const { run, players } = setup(t)
    const read = t.mock.fn(async () => {})
    const result = run(read)
    players[0][property] /= 2
    players[0].fire('loadeddata')
    await assert.rejects(result, /尺寸/)
    assert.equal(read.mock.callCount(), 0)
  })
}

for (const phase of ['before creation', 'during loading', 'immediately after loadeddata']) {
  test('cancellation ' + phase + ' preserves the reason and skips decoding', async (t) => {
    const { run, controller, players } = setup(t)
    const reason = new DOMException('cancelled', 'AbortError')
    const read = t.mock.fn(async () => {})
    if (phase === 'before creation') controller.abort(reason)
    const result = run(read)
    if (phase === 'immediately after loadeddata') players[0].fire('loadeddata')
    if (!controller.signal.aborted) controller.abort(reason)
    await assert.rejects(result, (error) => error === reason)
    assert.equal(players.length, phase === 'before creation' ? 0 : 1)
    assert.equal(read.mock.callCount(), 0)
  })
}

test('read errors propagate unchanged after releasing the Android player', async (t) => {
  const { run, players } = setup(t)
  const error = Error('frame decoder failed')
  const result = run(async () => {
    throw error
  })
  players[0].fire('loadeddata')
  await assert.rejects(result, (e) => e === error)
  assert.equal(players[0].src, '')
})

test('cooperative cancellation during a frame read releases only the detached player', async (t) => {
  const { run, controller, players } = setup(t)
  const result = run(async (v) => {
    v.currentTime = 1.5
    await Promise.resolve()
    assert.equal(v.currentSrc, blob)
    controller.abort()
    controller.signal.throwIfAborted()
  })
  players[0].fire('loadeddata')
  await assert.rejects(result, { name: 'AbortError' })
  assert.equal(players[0].src, '')
})
