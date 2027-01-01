import assert from 'node:assert/strict'

// Read pixels from the actual SVG image element. Different labels, markup,
// animation progress or filenames must not count as distinct teaching poses.
export async function portrait(page, stroke, pose, left, scope = '', stage = pose) {
  const figure = page.locator(scope + ' .sg-player')
  await figure.locator('.sg-portrait').waitFor({ state: 'visible' })
  const state = await figure.evaluate(async (svg) => {
    const node = svg.querySelector('.sg-athlete image.sg-portrait')
    if (!node) throw Error('The illustration must be inside the mirrored athlete group')
    const url = node.href.baseVal
    if (!/^data:image\/(?:png|webp|jpeg|avif);base64,/.test(url))
      throw Error('The offline illustration must embed its bitmap')
    const loaded = new Image()
    loaded.src = url
    await loaded.decode()
    // The source is a sprite sheet. Read just the cell selected by the
    // element's actual clipPath + transforms, not the complete sprite.
    const parent = node.closest('[clip-path]')
    const ref = parent?.getAttribute('clip-path')?.match(/^url\(#(.+)\)$/)?.[1]
    const crop = [...(document.getElementById(ref)?.querySelectorAll('rect') ?? [])].map((r) => r.getBBox())
    if (!crop.length) throw Error('Missing sprite crop')
    const sheet = node.getBBox()
    if (sheet.x || sheet.y || sheet.width !== loaded.naturalWidth || sheet.height !== loaded.naturalHeight)
      throw Error('SVG must display the sprite sheet at its natural size')
    const start = new DOMPoint(Math.min(...crop.map((r) => r.x)), Math.min(...crop.map((r) => r.y)))
    const end = new DOMPoint(
      Math.max(...crop.map((r) => r.x + r.width)),
      Math.max(...crop.map((r) => r.y + r.height)),
    )
    const a = start.matrixTransform(parent.getScreenCTM())
    const b = end.matrixTransform(parent.getScreenCTM())

    const cell = [start.x, start.y, end.x - start.x, end.y - start.y]
    const size = 64
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const pixels = (source) => {
      ctx.clearRect(0, 0, size, size)
      ctx.save()
      try {
        ctx.beginPath()
        for (const r of crop)
          ctx.rect(
            ((r.x - start.x) * size) / cell[2],
            ((r.y - start.y) * size) / cell[3],
            (r.width * size) / cell[2],
            (r.height * size) / cell[3],
          )
        ctx.clip()
        ctx.drawImage(source, ...cell, 0, 0, size, size)
      } finally {
        ctx.restore()
      }
      return ctx.getImageData(0, 0, size, size).data
    }
    const expected = pixels(loaded)
    let actual
    for (let i = 0; i < 12; i++) {
      if (i) await new Promise(requestAnimationFrame)
      try {
        actual = pixels(node)
        if (actual.some((n) => n !== 0)) break
      } catch (e) {
        if (e.name !== 'InvalidStateError') throw e
      }
    }
    if (!actual || !actual.some((n) => n !== 0)) throw Error('SVG portrait never painted')
    const totalDifference = actual.reduce((sum, n, i) => sum + Math.abs(n - expected[i]), 0)
    const colors = new Set()
    const viewport = svg.getBoundingClientRect()
    const wrist = svg.querySelector('.sg-wrist').getBoundingClientRect()
    const cx = wrist.left + wrist.width / 2
    const cy = wrist.top + wrist.height / 2
    // Map the rendered overlay back through the actual crop, scale and mirror.
    // All five source sheets use an orange band on the playing wrist.
    const inverse = node.getScreenCTM().inverse()
    const sample = (x, y) => {
      const pt = new DOMPoint(x, y).matrixTransform(inverse)
      ctx.clearRect(0, 0, 1, 1)
      ctx.drawImage(loaded, Math.round(pt.x) - 2, Math.round(pt.y) - 2, 5, 5, 0, 0, 1, 1)
      return ctx.getImageData(0, 0, 1, 1).data
    }
    const [red, green, blue, alpha] = sample(cx, cy)
    const onBand = alpha > 200 && red > 160 && red > green * 1.35 && green > blue * 1.4
    const joints = svg.querySelectorAll('.sg-shoulders > circle, .sg-hips > circle')
    const clearJoints =
      joints.length === 4 &&
      [...joints].every((dot) => {
        const m = dot.getScreenCTM()
        const pt = new DOMPoint(dot.cx.baseVal.value, dot.cy.baseVal.value).matrixTransform(m)
        const radius =
          (dot.r.baseVal.value + parseFloat(getComputedStyle(dot).strokeWidth) / 2) * Math.abs(m.a)
        return sample(pt.x, pt.y)[3] > 160 && Math.hypot(pt.x - cx, pt.y - cy) > wrist.width / 2 + radius
      })
    let hash = 2166136261,
      clipped = false,
      onImage = false
    for (let i = 0; i < expected.length; i++) {
      hash = Math.imul(hash ^ expected[i], 16777619)
      if (i % 4 === 3 && expected[i] > 128) {
        colors.add(expected[i - 3] * 65536 + expected[i - 2] * 256 + expected[i - 1])
        // Transparent gutters may extend above the viewBox. Inspect only painted pixels.
        const x = a.x + (((Math.floor(i / 4) % size) + 0.5) * (b.x - a.x)) / size
        const y = a.y + ((Math.floor(i / 4 / size) + 0.5) * (b.y - a.y)) / size
        if (
          x < viewport.left - 1 ||
          x > viewport.right + 1 ||
          y < viewport.top - 1 ||
          y > viewport.bottom + 1
        )
          clipped = true
        if (Math.hypot(x - cx, y - cy) < wrist.width / 2) onImage = true
      }
    }
    const athlete = svg.querySelector('.sg-athlete')
    return {
      stroke: svg.dataset.stroke,
      stage: svg.dataset.stage,
      pose: svg.dataset.pose,
      cell,
      left: athlete.getScreenCTM().a < 0,
      reflected: node.getScreenCTM().a < 0,
      visible: [svg, athlete, parent, node].every((el) => {
        const css = getComputedStyle(el)
        return css.visibility === 'visible' && +css.opacity > 0 && css.display !== 'none'
      }),
      dimensions: [loaded.naturalWidth, loaded.naturalHeight],
      hash,
      colorCount: colors.size,
      error: totalDifference / actual.length,
      wrist: [(cx - viewport.left) / viewport.width, (cy - viewport.top) / viewport.height],
      onImage,
      onBand,
      clearJoints,
      clipped,
    }
  })
  const info = JSON.stringify(state)
  assert.equal(state.stroke, stroke, info)
  assert.equal(state.pose, String(pose), info)
  assert.equal(state.stage, String(stage), info)
  assert.equal(state.left, left, info)
  assert.equal(state.reflected, left, info)
  assert(state.visible && !state.clipped && state.onImage, info)
  assert(state.onBand && state.clearJoints, info)
  const [x, y, w, h] = state.cell
  assert(
    x >= -1 &&
      y >= -1 &&
      w >= 64 &&
      h >= 64 &&
      x + w <= state.dimensions[0] + 1 &&
      y + h <= state.dimensions[1] + 1,
    info,
  )
  assert(state.colorCount > 64, info)
  assert(state.error < 2, info)
  return state
}

export function distinctPoses(rows) {
  assert.deepEqual(rows.map((r) => Number(r.pose)).sort(), [0, 1, 2, 3])
  assert.equal(new Set(rows.map((r) => r.hash)).size, 4, 'The four poses must show different artwork')
  assert.equal(
    new Set(rows.map((r) => r.wrist.map((x) => x.toFixed(3)).join(','))).size,
    4,
    'Wrist markers must move with each pose',
  )
}
