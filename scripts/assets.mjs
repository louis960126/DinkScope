import sharp from 'sharp'
import { coachNotice } from './coach-notice.mjs'
import { copyFile, mkdir, readFile, writeFile, readdir, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import pngToIco from 'png-to-ico'

const pkg = 'node_modules/@mediapipe/tasks-vision/'
await mkdir('public/engine', { recursive: true })
const model = 'models/pose_landmarker_lite.task'
const digest = createHash('sha256')
  .update(await readFile(model))
  .digest('hex')
if (digest !== '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a')
  throw new Error('Unexpected pose model')
await copyFile(model, 'public/engine/pose.task')
const person = 'models/efficientdet_lite0.tflite'
if (
  createHash('sha256')
    .update(await readFile(person))
    .digest('hex') !== '4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993'
)
  throw Error('Unexpected object model')
await copyFile(person, 'public/engine/person.task')
for (const file of ['vision_wasm_internal.wasm', 'vision_wasm_internal.js'])
  await copyFile(pkg + 'wasm/' + file, 'public/engine/' + file)
const version = JSON.parse(await readFile('package.json', 'utf8')).version
let notices =
  'DinkScope ' +
  version +
  '\n\nPose Landmarker Lite (float16, v1)\nhttps://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task\n\n'
notices +=
  'BlazePose GHUM Lite (Google), Apache-2.0\nhttps://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf\n'
notices +=
  '\nEfficientDet-Lite0 (Google, float16 v1, Apache-2.0)\nhttps://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite\nhttps://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0\n'
notices +=
  'Windows 版透過 ffmpeg.dll 使用 FFmpeg，適用 GNU LGPL 2.1 或更新版本。對應原始碼包為 FFmpeg-Electron-45.8.2-source.zip。\n'
notices +=
  '\nApache Cordova\nCopyright 2015-2020 The Apache Software Foundation\n\nThis product includes software developed at\nThe Apache Software Foundation (http://www.apache.org/).\n'
notices +=
  '\nionfilesystem-android 2.0.0 and ion-ios-filesystem 2.0.1: MIT, Copyright (c) 2025 Ionic. See @capacitor/filesystem below.\n@capacitor/synapse declares ISC in package.json and supplies the MIT license text below.\n'
for (const name of [
  '@mediapipe/tasks-vision',
  'react',
  'react-dom',
  'scheduler',
  'idb',
  'lucide-react',
  'electron',
  '@capacitor/core',
  '@capacitor/app',
  '@capacitor/filesystem',
  '@capacitor/share',
  '@capacitor/android',
  '@capacitor/ios',
  '@capacitor/synapse',
  'tslib',
]) {
  const root = 'node_modules/' + name + '/'
  const meta = JSON.parse(await readFile(root + 'package.json', 'utf8'))
  notices += '\n\n' + name + ' ' + meta.version + ' • ' + meta.license + '\n'
  for (const f of await readdir(root))
    if (/^(license|notice)(\.(txt|md))?$/i.test(f)) notices += await readFile(root + f, 'utf8')
}
notices += '\n\n' + (await readFile('models/ball-notice.txt', 'utf8'))
notices += '\n\n' + coachNotice + '\n'
await writeFile('public/notices.txt', notices)
await sharp('art/player.png').webp({ quality: 91 }).toFile('public/player.webp')
const src = await readFile('public/mark.svg')
async function icon(size, scale = 0.64, transparent = false, h = size) {
  const side = Math.round(Math.min(size, h) * scale)
  const mark = await sharp(src, { density: 2400 }).resize(side).png().toBuffer()
  const img = sharp({
    create: { width: size, height: h, channels: 4, background: transparent ? '#00000000' : '#0b1014' },
  }).composite([{ input: mark, gravity: 'center' }])
  const bytes = await img.png().toBuffer()
  return transparent ? bytes : sharp(bytes).removeAlpha().png().toBuffer()
}
for (const size of [192, 512]) await writeFile('public/icon-' + size + '.png', await icon(size))
await writeFile(
  'art/icon.ico',
  await pngToIco(await Promise.all([16, 32, 48, 64, 128, 256].map((s) => icon(s, 0.9, true)))),
)
if (process.argv.includes('--native')) {
  const ios = 'ios/App/App/Assets.xcassets/'
  await writeFile(ios + 'AppIcon.appiconset/AppIcon-512@2x.png', await icon(1024))
  const splash = await icon(2732, 0.19)
  for (const f of await readdir(ios + 'Splash.imageset'))
    if (f.endsWith('.png')) await writeFile(ios + 'Splash.imageset/' + f, splash)
  const res = 'android/app/src/main/res/'
  for (const [dpi, s] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
    const p = res + 'mipmap-' + dpi + '/ic_launcher'
    for (const suffix of ['', '_round']) {
      const radius = suffix ? s / 2 : s * 0.25
      const mask = Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
          s +
          '" height="' +
          s +
          '"><rect width="100%" height="100%" rx="' +
          radius +
          '"/></svg>',
      )
      await writeFile(
        p + suffix + '.png',
        await sharp(await icon(s, 0.72))
          .ensureAlpha()
          .composite([{ input: mask, blend: 'dest-in' }])
          .png()
          .toBuffer(),
      )
    }
    await writeFile(p + '_foreground.png', await icon(s * 2.25, 0.53, true))
  }
  for (const dir of await readdir(res)) {
    const f = res + dir + '/splash.png'
    if (!(await stat(f).catch(() => false))) continue
    const { width, height } = await sharp(f).metadata()
    await writeFile(f, await icon(width, 0.23, false, height))
  }
}
