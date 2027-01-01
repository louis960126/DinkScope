import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { coachCues } from '../src/coachCues.ts'
import { changes, currentPairs } from './coach-audit.mjs'
const require = createRequire(import.meta.url)
// Pinned by electron-builder and its extractor via package-lock.json.
const asar = require('@electron/asar')
const yauzl = require('yauzl')
const pkg = require('../package.json')
const root = 'release/win-unpacked/'
const archive = root + 'resources/app.asar'
const v = pkg.version
const sidecar = 'FFmpeg-Electron-' + pkg.devDependencies.electron + '-source.zip'
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const sum = (path) => digest(readFileSync(path))
const assets = readdirSync('dist', { recursive: true })
  .filter((x) => statSync(join('dist', x)).isFile())
  .map((x) => x.replaceAll('\\', '/'))
  .sort()
assert(
  assets.includes('engine/pose.task') &&
    assets.includes('engine/person.task') &&
    assets.includes('notices.txt'),
)
const coach = Object.keys(coachCues)
  .map((id) => 'coach/' + id + '.wav')
  .sort()
assert(coach.length, 'Missing coach prompts')
const { keep, ...pending } = changes(currentPairs())
assert(
  keep.length === coach.length && Object.values(pending).every((list) => !list.length),
  'Run node scripts/coach-audit.mjs and check changed cues before packaging',
)
assert.deepEqual(
  assets.filter((p) => p.endsWith('.wav')),
  coach,
)
assert(
  assets.every(
    (p) => coach.includes(p) || /\.(?:webp|png|svg|webmanifest|task|wasm|js|css|html|txt)$/.test(p),
  ),
)
const hashes = Object.fromEntries(assets.map((name) => [name, sum(join('dist', name))]))
const worker = readFileSync('dist/sw.js', 'utf8')
for (const name of coach) {
  const audio = readFileSync(join('public', name))
  assert(
    audio.length > 44 &&
      audio.toString('ascii', 0, 4) === 'RIFF' &&
      audio.toString('ascii', 8, 12) === 'WAVE',
    'Invalid coach prompt ' + name,
  )
  assert.equal(hashes[name], digest(audio), 'Web ' + name)
  assert(worker.includes(JSON.stringify('./' + name)), 'Missing offline prompt ' + name)
}
for (const name of assets) {
  assert.equal(digest(asar.extractFile(archive, join('dist', name))), hashes[name], 'Windows ' + name)
  assert.equal(sum(join('ios/App/App/public', name)), hashes[name], 'iOS staging ' + name)
}
const desktop = asar.extractFile(archive, join('desktop', 'main.cjs'))
assert.equal(digest(desktop), sum('desktop/main.cjs'))
for (const detail of ['構圖檢查', '即時陪練', '揮拍', '回位', '本機', '不錄影', '不收音']) {
  assert(desktop.includes(detail), 'Missing Windows camera explanation ' + detail)
}
assert.equal(sum(root + sidecar), sum('release/store/' + sidecar))
assert.equal(sum(root + sidecar + '.sha256'), sum('release/store/' + sidecar + '.sha256'))
async function checkAndroid(file, prefix) {
  const zip = await new Promise((ok, fail) =>
    yauzl.fromBuffer(readFileSync(file), { lazyEntries: true }, (e, z) => (e ? fail(e) : ok(z))),
  )
  const found = new Set()
  const nativeClasses = new Set(['MainActivity', 'FileExportPlugin', 'ExportFiles'])
  return new Promise((ok, fail) => {
    zip.on('error', fail)
    zip.on('entry', (entry) => {
      if (/\.(?:mp4|mov|webm|jks|keystore)$/i.test(entry.fileName)) return fail(new Error(entry.fileName))
      if (/^(?:base\/dex\/)?classes\d*\.dex$/.test(entry.fileName)) {
        zip.openReadStream(entry, (e, s) => {
          if (e) return fail(e)
          const parts = []
          s.on('error', fail)
          s.on('data', (b) => parts.push(b))
          s.on('end', () => {
            const dex = Buffer.concat(parts)
            for (const name of nativeClasses) {
              if (dex.includes('Lapp/dinkscope/coach/' + name + ';')) nativeClasses.delete(name)
            }
            zip.readEntry()
          })
        })
        return
      }
      if (!entry.fileName.startsWith(prefix)) return zip.readEntry()
      const key = entry.fileName.slice(prefix.length)
      if (!Object.hasOwn(hashes, key)) return zip.readEntry()
      if (found.has(key)) return fail(new Error('Duplicate ' + key))
      found.add(key)
      zip.openReadStream(entry, (e, s) => {
        if (e) return fail(e)
        const h = createHash('sha256')
        s.on('error', fail)
        s.on('data', (b) => h.update(b))
        s.on('end', () => {
          if (h.digest('hex') !== hashes[key]) return fail(new Error('Mismatched ' + key))
          zip.readEntry()
        })
      })
    })
    zip.on('end', () => {
      if (nativeClasses.size)
        return fail(new Error(file + ' missing Android DEX types: ' + [...nativeClasses].join(', ')))
      if (found.size !== assets.length)
        return fail(new Error('Missing assets: ' + assets.filter((p) => !found.has(p))))
      ok()
    })
    zip.readEntry()
  })
}
await checkAndroid('release/android/DinkScope-' + v + '-test.apk', 'assets/public/')
const signed = process.argv.includes('--signed')
await checkAndroid(
  'release/android/DinkScope-' + v + (signed ? '-upload' : '-unsigned') + '.aab',
  'base/assets/public/',
)
writeFileSync(
  'release/assets.json',
  JSON.stringify(
    {
      version: v,
      verified: [
        'dist',
        'Windows ASAR',
        'Android APK',
        signed ? 'Android upload AAB' : 'Android unsigned AAB',
        'iOS staging only',
      ],
      sha256: hashes,
    },
    null,
    2,
  ) + '\n',
)
console.log(
  assets.length +
    ' identical assets including ' +
    coach.length +
    ' offline coach prompts across web, Windows ASAR, Android APK and AAB, iOS staging. Android DEX types, desktop code and FFmpeg source package also verified.',
)
