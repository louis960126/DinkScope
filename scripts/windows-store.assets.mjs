import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = fileURLToPath(new URL('../art/windows/', import.meta.url))
const logo = await readFile(new URL('../public/mark.svg', import.meta.url))
await mkdir(root, { recursive: true })
for (const [name, width, height] of [
  ['StoreLogo', 50, 50],
  ['Square44x44Logo', 44, 44],
  ['Square71x71Logo', 71, 71],
  ['Square150x150Logo', 150, 150],
  ['Square310x310Logo', 310, 310],
  ['Wide310x150Logo', 310, 150]
]) {
  const side = Math.round(height * (height < 72 ? 0.86 : 0.72))
  const glyph = await sharp(logo, { density: 900 }).resize(side).png().toBuffer()
  const icon = await sharp({ create: { width, height, channels: 4, background: '#0b1014' } })
    .composite([{ input: glyph }]).png().toBuffer()
  await writeFile(root + name + '.png', icon)
}
