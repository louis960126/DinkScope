import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import sharp from 'sharp'

const exec = promisify(execFile)
const udidFormat = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const families = ['iPhone', 'iPad']

// Select from the runtime's own supported types. An Xcode installation may
// contain newer models that cannot boot a particular iOS runtime.
export function chooseTargets(runtimes) {
  const candidates = runtimes.filter(r =>
    r.isAvailable && r.identifier?.startsWith('com.apple.CoreSimulator.SimRuntime.iOS-26-') &&
    /^26(?:\.\d+)+$/.test(r.version)
  ).sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))
  for (const runtime of candidates) {
    const targets = families.map(family => {
      const types = (runtime.supportedDeviceTypes ?? [])
        .filter(t => t.identifier?.startsWith('com.apple.CoreSimulator.SimDeviceType.' + family + '-'))
        .sort((a, b) => b.identifier.localeCompare(a.identifier, 'en', { numeric: true }))
      const preferred = family === 'iPhone' ? /-Pro-Max$/ : /-Pro-13-inch-/
      const type = types.find(t => preferred.test(t.identifier)) ?? types[0]
      if (type) return { family, model: type.identifier, runtime: runtime.identifier, version: runtime.version }
    })
    if (targets.every(Boolean)) return targets
  }
  throw new Error('Install an available iOS 26.x Simulator runtime supporting iPhone and iPad in Xcode Settings > Components.')
}

// Use an in-memory thumbnail for this heuristic. The original PNG stays intact.
// The import button is left of center. The centered splash logo must not pass.
export async function looksLikeHome(path) {
  const pixels = await sharp(path).resize(240, 320, { fit: 'fill' })
    .toColourspace('srgb').removeAlpha().raw().toBuffer()
  let dark = 0, lime = 0, light = 0, logo = 0
  for (let y = 0; y < 245; y++) {
    for (let x = 4; x < 70; x++) {
      const i = 3 * (240 * y + x)
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2]
      const green = r > 145 && g > 194 && g - r > 12 && g - b > 80
      if (x < 45 && y < 65 && green) logo++
      if (x < 10 || y < 32) continue
      if (Math.max(r, g, b) < 80) dark++
      if (green) lime++
      if (Math.min(r, g, b) > 179) light++
    }
  }
  return dark > 5000 && lime > 120 && light > 15 && logo > 5
}

export async function captureDevice(target, { app, bundle, output, simctl, signal, wait = delay, log = console.log }) {
  const { family, model, runtime } = target
  const name = 'DinkScope-' + family + '-' + randomUUID()
  signal.throwIfAborted()
  const id = (await simctl(['create', name, model, runtime])).trim()
  if (!udidFormat.test(id)) throw new Error('Unexpected simulator ID for ' + name)
  const run = args => simctl(args, signal)
  const file = join(output, family + '.png')
  const next = join(output, '.' + family + '-next.png')
  try {
    log('Temporary simulator', name, id, runtime, model)
    await run(['boot', id])
    await run(['bootstatus', id])
    await run(['install', id, app])
    await run(['launch', id, bundle, '-AppleLanguages', '(zh-Hant)', '-AppleLocale', 'zh_TW'])
    let ready = 0
    for (let attempt = 0; attempt < 15; attempt++) {
      await wait(2000, undefined, { signal })
      await run(['io', id, 'screenshot', '--type=png', next])
      await rename(next, file)
      ready = await looksLikeHome(file) ? ready + 1 : 0
      if (ready === 2) break
    }
    if (ready < 2) throw new Error(family + ' did not show the expected home screen. Review its last PNG.')
    // A successful screenshot alone does not establish that the app stayed alive.
    await run(['terminate', id, bundle])
    const { width, height } = await sharp(file).metadata()
    log('Cold launch captured', file, width, height)
    return { ...target, width, height }
  } finally {
    // Never target "booted", "all", a device name, or an ID from the user's list.
    // Do not propagate a cancelled test's abort signal to cleanup.
    try { await simctl(['shutdown', id]) }
    finally { await simctl(['delete', id]) }
  }
}

async function simctl(args, signal) {
  const result = await exec('xcrun', ['simctl', ...args], {
    signal, timeout: args[0] === 'bootstatus' ? 210000 : 60000, maxBuffer: 8 * 1024 * 1024,
  })
  return result.stdout
}

async function main() {
  if (process.platform !== 'darwin' || process.argv.length !== 4) {
    throw new Error('On macOS, run node scripts/ios-simulator.mjs <App.app> <output-directory>')
  }
  const app = resolve(process.argv[2])
  const { appId: bundle } = JSON.parse(await readFile(join(app, 'capacitor.config.json'), 'utf8'))
  if (typeof bundle !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9.-]+$/.test(bundle)) throw new Error('Invalid bundle ID')
  const parent = resolve(process.argv[3])
  await mkdir(parent, { recursive: true })
  const output = await mkdtemp(join(parent, 'run-'))
  const ctl = new AbortController()
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => ctl.abort())
  const listing = JSON.parse(await simctl(['list', 'runtimes', '--json'], ctl.signal))
  const results = [], failures = []
  for (const target of chooseTargets(listing.runtimes)) {
    ctl.signal.throwIfAborted()
    try {
      results.push(await captureDevice(target, { app, bundle, output, simctl, signal: ctl.signal }))
    } catch (error) {
      console.error(target.family, error.message)
      failures.push(target.family)
    }
  }
  await writeFile(join(output, 'results.json'), JSON.stringify({ bundle, results, failures }, null, 2))
  if (failures.length) throw new Error('Simulator verification failed on ' + failures.join(', '))
}

if (import.meta.main) await main()
