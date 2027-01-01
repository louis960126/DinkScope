// Experimental second opinion for SINGLES. Only numeric image statistics enter the model.
export const features = ['centralMass', 'centralShare', 'motionMass', 'motionShare']
// At a camera cut, never use a later frame from another shot to infer motion.
export function measureStill(frames, window) {
  let closest = null,
    distance = 0.4
  for (const f of frames) {
    const delta = Math.abs(f.time - window.time)
    if (f.time >= window.start && f.time <= window.stop && delta <= distance) {
      distance = delta
      closest = f
    }
  }
  if (
    !closest ||
    !Number.isFinite(closest.base) ||
    !Number.isFinite(closest.center) ||
    !(closest.base > 0) ||
    !(closest.center >= 0) ||
    closest.center > closest.base
  )
    return null
  return [Math.log1p(closest.center), closest.center / (100 + closest.base)]
}
export function measureWindow(frames, window) {
  const selected = frames.filter(
    (f) =>
      f.time >= Math.max(window.start, window.time - 0.55) &&
      f.time <= Math.min(window.stop, window.time + 0.8),
  )
  if (
    selected.length < 4 ||
    selected.some((f, i) => i && (f.time <= selected[i - 1].time || f.time - selected[i - 1].time > 0.36))
  )
    return null
  if (
    selected.some(
      (f) => ![f.base, f.center, f.baseMotion, f.centerMotion].every((n) => Number.isFinite(n) && n >= 0),
    )
  )
    return null
  const mean = (k) => selected.reduce((s, f) => s + f[k], 0) / selected.length
  const x = [
    Math.log1p(mean('center')),
    mean('center') / (100 + mean('base')),
    Math.log1p(mean('centerMotion')),
    mean('centerMotion') / (100 + mean('baseMotion')),
  ]
  return x.every(Number.isFinite) ? x : null
}
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
const logistic = (z) => 1 / (1 + Math.exp(-z))
const standard = (m, x) => x.map((v, i) => (v - m.center[i]) / m.scale[i])
// Minimise mean cross entropy plus 0.5 * lambda * ||weights||². Intercept is unpenalised.
export function fit(samples, still = false) {
  const names = still ? features.slice(0, 2) : features.slice()
  if (
    samples.length < 10 ||
    new Set(samples.map((t) => t.y)).size !== 2 ||
    samples.some(
      ({ x, y }) =>
        !Array.isArray(x) || x.length !== names.length || !x.every(Number.isFinite) || (y !== 0 && y !== 1),
    )
  )
    throw Error('Provide two labelled classes with at least 10 complete samples')
  const avg = (fn) => samples.reduce((s, t) => s + fn(t), 0) / samples.length
  const center = names.map((_, i) => avg(({ x }) => x[i]))
  const scale = center.map((m, i) => Math.max(1e-6, Math.sqrt(avg(({ x }) => (x[i] - m) ** 2))))
  const model = {
    version: 1,
    format: 'singles',
    features: names,
    center,
    scale,
    bias: 0,
    weights: names.map(() => 0),
    lambda: 0.025,
    margin: still ? 0.9 : 0.75,
  }
  const xs = samples.map(({ x }) => standard(model, x))
  for (let k = 0; k < 700; k++) {
    const err = xs.map((x, i) => logistic(model.bias + dot(x, model.weights)) - samples[i].y)
    model.bias -= (0.25 * err.reduce((a, b) => a + b, 0)) / samples.length
    model.weights = model.weights.map(
      (w, i) => w - 0.25 * (model.lambda * w + xs.reduce((g, x, j) => g + x[i] * err[j], 0) / samples.length),
    )
  }
  return model
}
export function review(model, x, previous, format) {
  if (
    !Array.isArray(x) ||
    format !== 'singles' ||
    model.format !== format ||
    x.length !== model.features.length ||
    !x.every(Number.isFinite)
  )
    return { end: previous, probability: null, abstain: true }
  const p = logistic(model.bias + dot(standard(model, x), model.weights))
  const abstain = !Number.isFinite(p) || Math.max(p, 1 - p) < model.margin
  return { end: abstain ? previous : p > 0.5 ? 'near' : 'far', probability: p, abstain }
}
