import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const file = 'release/store/FFmpeg-Electron-' + pkg.devDependencies.electron + '-source.zip'
if (!existsSync(file) || !existsSync(file + '.sha256'))
  throw Error('Build FFmpeg source archive via ./scripts/windows-store.sources.ps1 -Fetch first.')
const hash = createHash('sha256').update(readFileSync(file)).digest('hex')
if (
  hash !==
  readFileSync(file + '.sha256', 'utf8')
    .trim()
    .split(' ')[0]
    .toLowerCase()
)
  throw Error('FFmpeg source hash mismatch')
