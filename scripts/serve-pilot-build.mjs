// Self-contained local evaluation tool. No deployment or connection to user profiles.
import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { measureStill, measureWindow, review } from './serve-model.mjs'
const root = '.work/serve-model/'
const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const model = read(root + 'weights.json')
const sample = read('docs/serve-audit/auto-s.json')
const { windows, frames } = read(root + 'motion.json')
const audit = read(root + 'sha256.json')
for (const [k, f] of Object.entries({
  model: root + 'weights.json',
  motion: root + 'motion.json',
  predictions: root + 'predictions.json',
  code: 'scripts/serve-model.mjs',
})) {
  assert.equal(audit[k], createHash('sha256').update(readFileSync(f)).digest('hex'))
}
const decisions = read(root + 'predictions.json')
const demo = windows.map((w, i) => {
  const x = measureWindow(frames, w)
  const method = x ? 'motion' : 'still'
  const values = x ?? measureStill(frames, w)
  assert.equal(review(model[method], values, w.end, 'singles').end, decisions[i].end)
  return { method, values }
})
const source = read('release/DinkScope-1.3.0-serve-example.json').matches[0].source
const bundle = await build({
  entryPoints: ['scripts/serve-pilot.mjs'],
  bundle: true,
  resolveExtensions: ['.ts', '.tsx', '.mjs', '.js', '.json'],
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  write: false,
  minify: true,
  legalComments: 'inline',
  define: { PILOT_SAMPLE: JSON.stringify({ sample, demo, source }), PILOT_WEIGHTS: JSON.stringify(model) },
})
const text = readFileSync('scripts/serve-pilot.html', 'utf8').replace('/*BUNDLE*/', () =>
  bundle.outputFiles[0].text.replaceAll('</script', '<\\/script'),
)
mkdirSync('release', { recursive: true })
writeFileSync('release/DinkScope-serve-pilot.html', text)
writeFileSync('release/DinkScope-serve-weights.json', JSON.stringify(model, null, 2) + '\n')
console.log('Built offline comparison', text.length, 'characters')
