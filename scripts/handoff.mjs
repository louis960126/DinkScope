// Run from the source workspace after native verification. Excludes test media,
// personal SDK installations, signing material, caches and generated projects' assets.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const yauzl = require('yauzl')
const pkg = require('../package.json')
const name = 'DinkScope-' + pkg.version
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const sum = (p) => sha(readFileSync(p))
const walk = (dir) =>
  readdirSync(dir, { recursive: true })
    .filter((p) => statSync(dir + '/' + p).isFile())
    .map((p) => p.replaceAll('\\', '/'))
    .sort()
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean)
  .sort()
const allowed =
  /^(?:(?:\.github\/workflows|android|art|desktop|docs|ios|models|public|scripts|src|tests)\/|(?:README\.md|NOTICE\.md|LICENSE|\.gitattributes|\.gitignore|\.prettierrc\.json|capacitor\.config\.json|package(?:-lock)?\.json|tsconfig\.json|index\.html|vite\.config\.ts)$)/
const forbidden =
  /(?:^|\/)(?:\.\.|\.env[^/]*|\.tools|\.work|node_modules|\.git|local\.properties|google-services\.json|GoogleService-Info\.plist|[^/]+\.(?:apk|aab|mp4|webm|mov|keystore|jks|p12|pem|pfx|cer|mobileprovision|key|log))$|[\r\n]/i
for (const f of files)
  assert(allowed.test(f) && !forbidden.test(f) && statSync(f).isFile(), 'Review unexpected file ' + f)
for (const f of [
  'README.md',
  'LICENSE',
  'NOTICE.md',
  'android/gradle/wrapper/gradle-wrapper.jar',
  'ios/App/CapApp-SPM/Package.swift',
  'ios/App/App.xcodeproj/project.pbxproj',
  '.github/workflows/ios.yml',
  'models/pose_landmarker_lite.task',
  'models/efficientdet_lite0.tflite',
  'src/MatchLab.tsx',
  'src/coachPortrait.ts',
  'src/ForehandChoice.tsx',
  'src/forehandStance.ts',
  'src/FourBeatPractice.tsx',
  'src/rhythmTrack.ts',
  'src/swingRhythm.ts',
  ...['draw', 'hit', 'send', 'reset', 'low', 'soft', 'one', 'two', 'three', 'four'].map(
    (id) => 'src/beatAudio/' + id + '.wav',
  ),
  'src/coachArt/forehandStep.png',
  ...['forehand', 'backhand', 'serve', 'dink', 'backDink'].map((id) => 'src/coachArt/' + id + '.webp'),
  'src/AbilityPanel.tsx',
  'src/ability.ts',
  'src/matchAbility.ts',
  'docs/taiwan-demo.html',
  'src/main.tsx',
  'package-lock.json',
])
  assert(files.includes(f), f)
mkdirSync('.work', { recursive: true })
async function pack(suffix, root, entries) {
  const file = name + '-' + suffix + '.zip',
    list = '.work/' + suffix + '-entries.txt'
  writeFileSync(list, entries.join('\n') + '\n')
  execFileSync('tar.exe', ['-a', '-cf', 'release/' + file, '-C', root, '-T', list])
  const zip = await new Promise((ok, fail) =>
    yauzl.fromBuffer(readFileSync('release/' + file), { lazyEntries: true }, (err, z) =>
      err ? fail(err) : ok(z),
    ),
  )
  const seen = new Set()
  await new Promise((ok, fail) => {
    zip.on('error', fail)
    zip.on('end', ok)
    zip.on('entry', (entry) => {
      const f = entry.fileName
      if (seen.has(f) || !entries.includes(f)) return fail(new Error('Unexpected ' + f))
      seen.add(f)
      zip.openReadStream(entry, (err, s) => {
        if (err) return fail(err)
        const h = createHash('sha256')
        s.on('error', fail)
        s.on('data', (c) => h.update(c))
        s.on('end', () =>
          h.digest('hex') === sum(root + '/' + f) ? zip.readEntry() : fail(Error('Changed ' + f)),
        )
      })
    })
    zip.readEntry()
  })
  assert.equal(seen.size, entries.length)
  console.log('Verified', file, seen.size, 'files')
  return file
}
const source = await pack('source', '.', files)
const web = await pack('web', 'dist', walk('dist'))
const store = await pack('store-art', 'art/store', walk('art/store'))
const help = await pack('support-draft', 'release/support-draft', ['index.html', 'privacy.html'])
const desktop = await pack('windows-x64', 'release/win-unpacked', walk('release/win-unpacked'))
const examples = ['html', 'txt', 'json'].map((ext) => name + '-demo.' + ext)
const includeDemo = examples.some((file) => existsSync('release/' + file))
if (includeDemo) {
  const demo = JSON.parse(readFileSync('release/' + examples[2], 'utf8'))
  assert.equal(demo.player.name, '雙打示範')
  assert.equal(demo.matches.length, 1)
  assert.equal(demo.matches[0].source, '3c42b7f0314b474e7e3b2fa4bf8f542987437a6e0682f2c25a60f7c25289ac73')
  assert(
    !demo.matches[0].review &&
      !demo.matches[0].labels.some(Boolean) &&
      !demo.clips.length &&
      !demo.grades.length &&
      !demo.practice.length,
  )
}
const scoring = ['score-test.html', 'score-test.csv', 'score-example.json'].map((s) => name + '-' + s)
const includeScoring = scoring.some((file) => existsSync('release/' + file))
if (includeScoring) {
  const example = JSON.parse(readFileSync('release/' + scoring[2], 'utf8'))
  assert.equal(example.player.name, '官方計分核對')
  assert.equal(example.matches.length, 2)
  for (const [i, m] of example.matches.entries()) {
    assert.equal(m.scoreboard.rallies.length, i ? 66 : 101)
    assert.equal(m.scoreboard.rules.format, i ? 'doubles' : 'singles')
    assert.ok(!m.review && !m.labels.some(Boolean))
  }
  assert.ok(!example.clips.length && !example.grades.length && !example.practice.length)
  assert.equal(
    readFileSync('release/' + scoring[1], 'utf8')
      .trim()
      .split(/\r?\n/).length,
    168,
  )
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/score-audit.mjs'])
}
const serving = ['serve-test.html', 'serve-test.csv', 'serve-example.json'].map((s) => name + '-' + s)
const includeServes = serving.some((file) => existsSync('release/' + file))
if (includeServes) {
  const sample = JSON.parse(readFileSync('release/' + serving[2], 'utf8'))
  assert.equal(sample.player.name, '發球練習簿')
  assert.equal(sample.matches.length, 2)
  for (const [i, m] of sample.matches.entries()) {
    assert.equal(m.guide.marks.length, i ? 66 : 101)
    assert(!m.scoreboard && !m.review && !m.labels.some(Boolean))
    const fixed = JSON.parse(readFileSync('docs/serve-audit/' + (i ? 'd' : 's') + '.json', 'utf8'))
    assert.deepEqual(m.guide, fixed.guide)
  }
  assert.equal(
    readFileSync('release/' + serving[1], 'utf8')
      .trim()
      .split(/\r?\n/).length,
    351,
  )
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/serve-audit.mjs'])
}
const ball = existsSync('release/' + name + '-ball.html') ? name : 'DinkScope-1.4.0'
if (existsSync('release/DinkScope-Taiwan-demo.html'))
  assert.equal(sum('release/DinkScope-Taiwan-demo.html'), sum('docs/taiwan-demo.html'))
// Use exactly the assets referenced by the local preview. Never archive
// the entire release tree or repack an earlier user's recordings.
const trialFiles = existsSync('release/' + name + '-start.html')
  ? (await import('./tryout.mjs')).trialFiles
  : []
if (trialFiles.length) {
  for (const f of trialFiles)
    assert(
      f === '00-START-' + name + '.txt' ||
        f === name + '-poses-right.png' ||
        f === name + '-poses-left.png' ||
        f === name + '-stances-right.png' ||
        f === name + '-stances-left.png' ||
        /^(?:android\/)?DinkScope-\d+\.\d+\.\d+-[\w-]+(?:\.zh-TW)?\.(?:html|apk|zip|mp[34]|srt)$/.test(f),
      f,
    )
}
const products = [
  ...(trialFiles.length ? [await pack('trial', 'release', trialFiles)] : []),
  ...[
    ball + '-ball.html',
    ball + '-ball.csv',
    'DinkScope-Taiwan.docx',
    'DinkScope-Taiwan-demo.html',
    name + '-skills.png',
    name + '-match.png',
    name + '-replay.html',
    name + '-replay.png',
    name + '-tracking.mp4',
    name + '-coach.mp3',
    name + '-earphone.mp3',
    name + '-earphone.zh-TW.srt',
    name + '-earphone-count.mp3',
    name + '-earphone-count.zh-TW.srt',
    name + '-rhythm-preview.mp3',
    '00-START-' + name + '.txt',
    name + '-poses-right.png',
    name + '-poses-left.png',
    name + '-stances-right.png',
    name + '-stances-left.png',
    name + '-shadow-right.mp4',
    name + '-shadow-left.mp4',
    name + '-rotation.mp4',
    name + '-rotation.zh-TW.srt',
    name + '-turn-tw.mp3',
    name + '-gemini-tw.mp3',
    name + '-terms.html',
    name + '-start.html',
    name + '-trainer.html',
    name + '-trainer-clean.html',
    name + '-practice-sample.mp4',
    name + '-form.html',
    name + '-TW-intro.mp3',
    ...['coach', 'review', 'spot-tw', 'pair-tw', 'tour-tw'].flatMap((id) => {
      const prefix = existsSync('release/' + name + '-' + id + '.mp4') ? name : 'DinkScope-1.11.0'
      return ['.mp4', '.zh-TW.srt'].map((suffix) => prefix + '-' + id + suffix)
    }),
    name + '-volley.mp4',
  ].filter((file) => existsSync('release/' + file)),
  ...(includeServes ? serving : []),
  ...(includeScoring ? scoring : []),
  ...(includeDemo ? examples : []),
  source,
  web,
  store,
  help,
  desktop,
  'assets.json',
  'android/' + name + '-test.apk',
  'android/' + name + '-unsigned.aab',
  'DinkScope Setup ' + pkg.version + '.exe',
  'store/' + name + '.0-x64-preview.msix',
  'store/FFmpeg-Electron-' + pkg.devDependencies.electron + '-source.zip',
]
for (const entry of trialFiles) assert(products.includes(entry), entry)
writeFileSync('release/SHA256SUMS.txt', products.map((p) => sum('release/' + p) + '  ' + p).join('\n') + '\n')
console.log(products.length, 'release digests saved')
