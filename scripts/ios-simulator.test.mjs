import assert from 'node:assert/strict'
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import sharp from 'sharp'
import { captureDevice, chooseTargets, looksLikeHome } from './ios-simulator.mjs'

const id = '169E1A39-254E-4A9D-801F-04A7C03ED707'
const device = name => ({ identifier: 'com.apple.CoreSimulator.SimDeviceType.' + name })
const runtime = (version, isAvailable = true) => ({
  version, isAvailable, identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-' + version.replaceAll('.', '-'),
  supportedDeviceTypes: ['iPhone-16', 'iPhone-17-Pro-Max', 'iPad-mini-A17-Pro', 'iPad-Pro-13-inch-M4'].map(device),
})

test('uses only an installed iOS 26 runtime that supports both target families', () => {
  const options = [
    runtime('26.9', false), runtime('27.1'), runtime('26.2'), runtime('26.4'),
    { ...runtime('26.6'), supportedDeviceTypes: [device('iPhone-17')] },
  ]
  const [phone, tablet] = chooseTargets(options)
  assert.equal(phone.version, '26.4')
  assert.equal(tablet.version, '26.4')
  assert.equal(phone.model, device('iPhone-17-Pro-Max').identifier)
  assert.equal(tablet.model, device('iPad-Pro-13-inch-M4').identifier)
  assert.throws(() => chooseTargets([runtime('27.0'), runtime('26.5', false)]), /iOS 26/)
})

function session() {
  const ctl = new AbortController()
  const calls = []
  const target = chooseTargets([runtime('26.5')])[0]
  const settings = {
    app: '/Build Products/App.app', output: '', bundle: 'app.dinkscope.coach',
    signal: ctl.signal, wait: async () => {}, log: () => {},
    simctl: async (args, signal) => {
      signal?.throwIfAborted()
      calls.push(args)
      if (args[0] === 'create') return id + '\n'
      if (args[0] === 'io') await writeFile(args.at(-1), await sample())
    },
  }
  return { target, settings, calls, ctl }
}

// Small color regions to exercise the readiness test without claiming an iOS rendering.
const sample = () => sharp(Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="320">' +
  '<rect width="240" height="320" fill="#0b1014"/><rect x="13" y="13" width="9" height="9" fill="#c0f65a"/>' +
  '<rect x="19" y="70" width="79" height="12" fill="white"/><rect x="19" y="108" width="49" height="19" fill="#c0f65a"/></svg>'
)).png().toBuffer()

test('screens out the project splash image and a blank view', async () => {
  assert.equal(await looksLikeHome('ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png'), false)
  const blank = await sharp({ create: { width: 240, height: 320, channels: 3, background: 'white' } }).png().toBuffer()
  assert.equal(await looksLikeHome(blank), false)
})

test('targets the new UDID, captures two consecutive frames and shuts down after verification', async t => {
  const { target, settings, calls } = session()
  settings.output = await mkdtemp(join(tmpdir(), 'dinkscope-test-'))
  t.after(async () => {
    await unlink(join(settings.output, 'iPhone.png')).catch(() => {})
    await unlink(join(settings.output, '.iPhone-next.png')).catch(() => {})
    await rmdir(settings.output)
  })
  const result = await captureDevice(target, settings)
  assert.equal(result.width, 240)
  assert.equal(result.height, 320)
  assert.deepEqual(calls.map(a => a[0]),
    ['create', 'boot', 'bootstatus', 'install', 'launch', 'io', 'io', 'terminate', 'shutdown', 'delete'])
  assert(calls.slice(1).every(a => a[1] === id))
  assert.equal(calls[3][2], settings.app)
  assert.equal(calls[4][2], settings.bundle)
})

test('never uses unvalidated IDs and still deletes its own device after cancellation or shutdown failure', async () => {
  const { target, settings, calls } = session()
  settings.simctl = async args => { calls.push(args); return 'booted' }
  await assert.rejects(captureDevice(target, settings), /Unexpected simulator ID/)
  assert.deepEqual(calls.map(a => a[0]), ['create'])
  for (const fail of ['cancel', 'shutdown']) {
    const s = session()
    const run = s.settings.simctl
    s.settings.simctl = async (args, signal) => {
      const result = await run(args, signal)
      if (args[0] === 'boot') s.ctl.abort()
      if (args[0] === fail) throw new Error('shutdown failure')
      return result
    }
    await assert.rejects(captureDevice(target, s.settings))
    assert.deepEqual(s.calls.slice(-2), [['shutdown', id], ['delete', id]])
  }
})
