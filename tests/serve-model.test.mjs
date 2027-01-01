import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fit, measureStill, measureWindow, review } from '../scripts/serve-model.mjs'

const frame = (time, n = 1) => ({
  time,
  center: 10 * n,
  base: 100 * n,
  centerMotion: 4 * n,
  baseMotion: 20 * n,
})
const shot = { start: 0, time: 0.3, stop: 1 }
const columns = ['centralMass', 'centralShare', 'motionMass', 'motionShare']
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + ' ≠ ' + b)

test('單格只選同一鏡頭內最接近發球的影格，依序輸出面積與占比', () => {
  const frames = [frame(0.1), frame(0.25, 2), frame(0.31, 3), frame(0.45, 4)]
  assert.deepEqual(measureStill(frames, shot), [Math.log1p(30), 30 / 400])
  assert.deepEqual(measureStill(frames, { ...shot, stop: 0.3 }), [Math.log1p(20), 20 / 300])
  const start = { ...shot, time: 0 }
  assert.deepEqual(measureStill([frame(0.4)], start), [Math.log1p(10), 10 / 200])
  assert.equal(measureStill([frame(0.401)], start), null)
})

test('單格沒有影像或面積不合理時保留未知，零中央面積仍為有效觀察', () => {
  assert.equal(measureStill([], shot), null)
  assert.deepEqual(measureStill([{ ...frame(0.3), center: 0 }], shot), [0, 0])
  for (const bad of [
    { base: 0 },
    { center: -1 },
    { center: 101 },
    { base: NaN },
    { center: undefined },
    { base: Infinity },
    { base: Infinity, center: Infinity },
  ]) {
    assert.equal(measureStill([frame(0.2), { ...frame(0.3), ...bad }], shot), null)
  }
})

test('多格取發球前 0.55 秒到後 0.8 秒與鏡頭的交集，先求平均再計算四個特徵', () => {
  const middle = [frame(1.75), frame(2, 2), frame(2.25, 3), frame(2.5, 4)]
  const expected = [Math.log1p(25), 25 / 350, Math.log1p(10), 10 / 150]
  const frames = [frame(1.44, NaN), ...middle, frame(2.81, NaN)]
  assert.deepEqual(measureWindow(frames, { start: 1, time: 2, stop: 3 }), expected)
  const cut = [frame(1.7, NaN), ...middle, frame(2.6, NaN)]
  assert.deepEqual(measureWindow(cut, { start: 1.75, time: 2, stop: 2.5 }), expected)
})

test('多格缺測、少於四格或相隔超過 0.36 秒時停用動態特徵', () => {
  const valid = [0, 0.36, 0.5, 0.7].map((t) => frame(t))
  assert.ok(measureWindow(valid, shot))
  assert.equal(measureWindow([], shot), null)
  assert.equal(measureWindow(valid.slice(1), shot), null)
  assert.equal(measureWindow([frame(0), frame(0.361), ...valid.slice(2)], shot), null)
})

test('多格時間須嚴格遞增，不使用重複或逆序影格', () => {
  for (const times of [
    [0, 0.15, 0.15, 0.3],
    [0, 0.2, 0.1, 0.3],
  ]) {
    const frames = times.map((t) => frame(t))
    assert.equal(measureWindow(frames, shot), null)
  }
})

test('多格資料有面積或動作量缺失或為非有限值時略過整段', () => {
  const rest = [frame(0.1), frame(0.2), frame(0.3)]
  for (const key of ['center', 'base', 'centerMotion', 'baseMotion']) {
    for (const value of [NaN, undefined, Infinity]) {
      assert.equal(measureWindow([{ ...frame(0), [key]: value }, ...rest], shot), null, key + '=' + value)
    }
  }
})

// The first two columns separate ends. The other two are constant, so the
// standardisation step must avoid a zero divisor without adding a signal.
function samples(still = false) {
  return Array.from({ length: 10 }, (_, i) => {
    const y = i % 2
    return { x: [1 + 2 * y, 0.25 + 0.5 * y, 3, 0.25].slice(0, still ? 2 : 4), y }
  })
}

test('訓練至少要十筆、同時包含 0 和 1 且欄數與模式相符', () => {
  const all = samples()
  const invalid = /two labelled classes/
  assert.throws(() => fit(all.slice(1)), invalid)
  assert.throws(() => fit(all.map(({ x }) => ({ x, y: 0 }))), invalid)
  assert.throws(() => fit(all.map(({ x, y }) => ({ x, y: 2 * y }))), invalid)
  assert.throws(() => fit(all, true), invalid)
  assert.throws(() => fit(samples(true)), invalid)
  for (const x of [null, [], [1, 2, 3, NaN], [1, 2, Infinity, 4], [1, 2, 3, '4']]) {
    assert.throws(() => fit([{ x, y: 0 }, ...all.slice(1)]), invalid)
  }
})

test('兩種訓練可重現，保留欄位順序與資料原值，常數欄不造成誤判', () => {
  for (const still of [false, true]) {
    const all = samples(still)
    const original = structuredClone(all)
    const model = fit(all, still)
    const n = still ? 2 : 4
    assert.deepEqual(model, fit(all, still))
    assert.deepEqual(all, original)
    assert.equal(model.format, 'singles')
    assert.deepEqual(model.features, columns.slice(0, n))
    assert.deepEqual(model.center, [2, 0.5, 3, 0.25].slice(0, n))
    assert.deepEqual(model.scale, [1, 0.25, 1e-6, 1e-6].slice(0, n))
    assert.ok(model.weights.every(Number.isFinite))
    assert.equal(model.margin, still ? 0.9 : 0.75)
    const reversed = fit([...all].reverse(), still)
    for (const { x, y } of all) {
      const previous = y ? 'far' : 'near'
      const result = review(model, x, previous, 'singles')
      assert.equal(result.end, y ? 'near' : 'far')
      assert.equal(result.abstain, false)
      close(result.probability, review(reversed, x, previous, 'singles').probability)
    }
  }
})

test('雙打、不相符的模型、缺值及維度錯誤皆沿用原場端，不提供機率', () => {
  const model = fit(samples())
  const x = samples()[1].x
  const unchanged = { end: 'far', probability: null, abstain: true }
  assert.deepEqual(review(model, x, 'far', 'doubles'), unchanged)
  assert.deepEqual(review({ ...model, format: 'doubles' }, x, 'far', 'singles'), unchanged)
  for (const missing of [
    null,
    undefined,
    '1234',
    { length: 4 },
    [],
    x.slice(0, 2),
    [1, 2, 3, Infinity],
    [NaN, 2, 3, 4],
  ]) {
    assert.deepEqual(review(model, missing, 'far', 'singles'), unchanged)
  }
})

test('近遠端採對稱門檻，剛好達標可改判，未達標時保留原場端和估計機率', () => {
  const model = { ...fit(samples()), bias: 0, weights: [1, 0, 0, 0] }
  for (const sign of [1, -1]) {
    const previous = sign > 0 ? 'far' : 'near'
    const at = (z) => review({ ...model, bias: sign * z }, model.center, previous, 'singles')
    // Rounded log(3). Math.log(3) on some JS engines rounds a ULP lower, giving 0.7499999999999999.
    const hit = at(1.0986122886681098)
    close(hit.probability, sign > 0 ? 0.75 : 0.25)
    assert.equal(hit.abstain, false)
    assert.equal(hit.end, sign > 0 ? 'near' : 'far')
    assert.equal(at(1.09).abstain, true)
    assert.equal(at(1.09).end, previous)
    assert.deepEqual(at(0), { end: previous, probability: 0.5, abstain: true })
  }
})

test('標準化後按欄位順序套用權重，八成把握足以採用多格結果但單格仍需保留原判', () => {
  for (const still of [false, true]) {
    const model = fit(samples(still), still)
    const weights = [1, -2, 0, 0].slice(0, model.features.length)
    const x = [3, 0.25, 3, 0.25].slice(0, model.features.length)
    const r = review({ ...model, weights, bias: Math.log(4) - 3 }, x, 'far', 'singles')
    close(r.probability, 0.8)
    assert.equal(r.abstain, still)
    assert.equal(r.end, still ? 'far' : 'near')
  }
})
