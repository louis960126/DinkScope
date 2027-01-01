// node scripts/trainer/build.mjs [--fixture]
// The optional sample is locked to the approved internal test cut. Personal
// clips must be explicitly selected in the browser and are never bundled.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, resolve, join } from 'node:path'
import assert from 'node:assert/strict'
import { build } from 'vite'
import { coachCues } from '../../src/coachCues.ts'
const here = dirname(fileURLToPath(import.meta.url))
const root = process.cwd()
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const read = (file) => readFileSync(resolve(root, file))
const content = {}
const keys = Object.keys(coachCues)
assert.deepEqual(
  keys.map((k) => k + '.wav').sort(),
  readdirSync('public/coach')
    .filter((n) => n.endsWith('.wav'))
    .sort(),
)
function add(id, path) {
  const binary = read(path)
  content[id] = binary.toString('base64')
  return createHash('sha256').update(binary).digest('hex')
}
for (const k of keys) add(k, 'public/coach/' + k + '.wav')
for (const k of ['vision_wasm_internal.wasm', 'vision_wasm_internal.js', 'pose.task']) {
  const hash = add(k, 'public/engine/' + k)
  assert.equal(
    hash,
    createHash('sha256')
      .update(
        read(
          k === 'pose.task'
            ? 'models/pose_landmarker_lite.task'
            : 'node_modules/@mediapipe/tasks-vision/wasm/' + k,
        ),
      )
      .digest('hex'),
    k,
  )
}
add('notices', 'public/notices.txt')
assert(
  Buffer.from(content.notices, 'base64').toString('utf8').startsWith('DinkScope ' + version + '\n'),
  'Finish the current app asset build before creating an offline trainer.',
)
const fixture = process.argv.includes('--fixture')
if (fixture)
  assert.equal(
    add('sample', '.work/form/clips/three.mp4'),
    '9f134e019e3a7f965e9b5a054281c2ef38b2d5cda07070dbd26606205a159db4',
    'Unexpected demonstration video',
  )
const result = await build({
  root: here,
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  cacheDir: join(root, '.work/form/trainer/cache'),
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  resolve: { alias: [{ find: /^\.\/practiceFiles$/, replacement: join(here, 'embedded.ts') }] },
  build: {
    target: ['chrome105', 'safari16'],
    write: false,
    cssCodeSplit: false,
    modulePreload: false,
    lib: { entry: join(here, 'main.tsx'), formats: ['iife'], name: 'DinkScopeTrainer' },
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
const output = [result].flat().flatMap((q) => q.output)
const script = output.filter((f) => f.type === 'chunk'),
  styles = output.filter((f) => f.type === 'asset' && f.fileName.endsWith('.css'))
assert(
  script.length === 1 && styles.length === 1 && output.length === 2,
  'Review offline output ' + output.map((f) => f.fileName),
)
const modules = Object.keys(script[0].modules).map((f) => f.replaceAll('\\', '/'))
assert(!modules.some((f) => f.endsWith('/src/practiceFiles.ts')))
assert(modules.some((f) => f.endsWith('/scripts/trainer/embedded.ts')))
const css = String(styles[0].source)
assert(!/@import|url\(/.test(css), 'Standalone page must include every asset')
const js = script[0].code.replace(/<\/script/gi, '<\\/script')
const hash = createHash('sha256').update(js.replaceAll('\r\n', '\n')).digest('base64')
const icon = 'data:image/svg+xml;base64,' + read('public/mark.svg').toString('base64')
const policy =
  "default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'sha256-" +
  hash +
  "' 'wasm-unsafe-eval' blob:; media-src blob:; worker-src blob:; connect-src blob:"
const html = [
  '<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8">',
  '<meta http-equiv="Content-Security-Policy" content="' + policy + '">',
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0b1014">',
  '<title>DinkScope｜離線陪練</title><link rel="icon" href="' + icon + '">',
  '<style>' +
    css +
    '</style></head><body><div id="root"><p>正在準備離線陪練，請用桌面版 Chrome 或 Edge 開啟這個檔案。</p></div>',
  '<script id="pack" type="application/json">' + JSON.stringify(content) + '</script>',
  '<script>' + js + '</script></body></html>',
].join('\n')
mkdirSync('release', { recursive: true })
const target = resolve(
  'release',
  'DinkScope-' + version + (fixture ? '-trainer.html' : '-trainer-clean.html'),
)
writeFileSync(target, html)
console.log(
  target,
  keys.length + ' voice cues, ' + Buffer.byteLength(html) + ' bytes, with internal sample: ' + fixture,
)
