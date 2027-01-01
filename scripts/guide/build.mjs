// From DinkScope repository root after installing the app's pinned dependencies.
// node scripts/guide/build.mjs
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { playlists } from './playlist.mjs'
import { coachNotice } from '../coach-notice.mjs'
const dir = dirname(fileURLToPath(import.meta.url))
const root = process.cwd()
const read = (path) => readFileSync(resolve(root, path), 'utf8')
const meta = (path) => JSON.parse(read(path + '/package.json'))
const { version } = meta('.')
const keys = [...new Set(playlists.flatMap((list) => list.map(([id]) => id)))]
const sounds = Object.fromEntries(
  keys.map((k) => {
    const buf = readFileSync(resolve(root, 'public/coach', k + '.wav'))
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw Error(k)
    if (
      buf.readUInt16LE(20) !== 1 ||
      buf.readUInt16LE(22) !== 1 ||
      buf.readUInt32LE(24) !== 24000 ||
      buf.readUInt16LE(34) !== 16 ||
      buf.toString('ascii', 36, 40) !== 'data' ||
      buf.readUInt32LE(40) !== buf.length - 44 ||
      buf.length - 44 > 48000 * 3
    )
      throw Error('Unexpected format or length: ' + k)
    if (!read('src/coachCues.ts').includes(k + ':')) throw Error('Missing transcript ' + k)
    return [k, 'data:audio/wav;base64,' + buf.toString('base64')]
  }),
)
const packages = ['react', 'react-dom', 'scheduler']
const notices = packages.map((id) => {
  const path = 'node_modules/' + id
  const pkg = meta(path)
  return [pkg.name + ' ' + pkg.version + ' / ' + pkg.license, read(path + '/LICENSE')]
})
const notice =
  notices.map(([name]) => name).join('\n') +
  '\n\n' +
  [...new Set(notices.map(([, v]) => v))].join('\n') +
  '\n' +
  coachNotice
const icon = 'data:image/svg+xml;base64,' + Buffer.from(read('public/mark.svg')).toString('base64')
const buildResult = await build({
  root: dir,
  configFile: false,
  publicDir: false,
  cacheDir: join(root, '.work', 'form', 'guide', '.cache'),
  logLevel: 'warn',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  resolve: { alias: { '@app': join(root, 'src') } },
  plugins: [
    {
      name: 'offline-coach',
      resolveId(id) {
        if (id === 'virtual:guide') return '\0' + id
      },
      load(id) {
        if (id === '\0virtual:guide')
          return 'export default ' + JSON.stringify({ version, sounds, icon, notice })
      },
    },
  ],
  build: {
    write: false,
    target: ['safari16', 'chrome105'],
    minify: true,
    cssCodeSplit: false,
    modulePreload: false,
    lib: { entry: join(dir, 'main.tsx'), formats: ['iife'], name: 'DinkScopeGuide' },
  },
})
const output = [buildResult].flat().flatMap((x) => x.output)
const js = output.filter((x) => x.type === 'chunk'),
  css = output.filter((x) => x.type === 'asset' && x.fileName.endsWith('.css'))
if (js.length !== 1 || css.length !== 1 || output.length !== 2)
  throw Error('Expected a single script and stylesheet. ' + output.map((x) => x.fileName))
const modules = Object.keys(js[0].modules).filter((id) => id.includes('node_modules'))
for (const m of modules)
  if (!packages.some((id) => m.replaceAll('\\', '/').includes('/node_modules/' + id + '/')))
    throw Error('Check license for ' + m)
const style = String(css[0].source)
const script = js[0].code.replace(/<\/script/gi, '<\\/script')
if (/@import|url\(/.test(style) || /\bfetch\(|\bgetUserMedia\b/.test(script))
  throw Error('Unexpected external dependency')
const page = [
  '<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8">',
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; base-uri 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data: blob:; connect-src 'none'; object-src 'none'; form-action 'none'\">",
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  '<meta name="theme-color" content="#091316">',
  '<title>四種球路示範與語音試聽｜DinkScope</title><link rel="icon" href="' + icon + '">',
  '<style>' + style + '</style></head><body><div id="root"></div>',
  '<noscript>請使用支援 JavaScript 的瀏覽器開啟本機檔案。</noscript>',
  '<script>' + script + '</script></body></html>',
].join('\n')
mkdirSync(resolve('release'), { recursive: true })
const target = resolve('release', 'DinkScope-' + version + '-form.html')
writeFileSync(target, page, 'utf8')
console.log(target, keys.length, 'audio clips', Buffer.byteLength(page), 'bytes')
