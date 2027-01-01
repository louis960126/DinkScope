import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { analyzeAgreement, renderAgreement } from './grade-agreement.mjs'

const template = fileURLToPath(new URL('../docs/grade-agreement.csv', import.meta.url))
const header = readFileSync(template, 'utf8').trim()
const cli = (...args) =>
  spawnSync(process.execPath, [fileURLToPath(new URL('./grade-agreement.mjs', import.meta.url)), ...args], {
    encoding: 'utf8',
  })
const code = (n) => 'P-' + String(n).padStart(12, '0')
const row = (n, grades, format = 'singles', observer = 'self') =>
  [code(n), format, observer, ...grades].join(',')
const report = (...rows) => analyzeAgreement([header, ...rows].join('\n'))

// The small matrices below are arithmetic fixtures only. No athlete data is stored here.
test('empty template and CLI never report a percentage without observations', () => {
  assert.equal(header, 'player_code,format,observer,app_grade,blind_a,blind_b')
  const result = cli(template)
  assert.equal(result.status, 0)
  assert.match(result.stdout, /尚無觀察資料/)
  assert.doesNotMatch(result.stdout, /%|NaN|Infinity/)
  const parsed = JSON.parse(cli('--json', template).stdout)
  assert.equal(parsed.players, 0)
  assert.equal(parsed.groups.length, 4)
  for (const g of parsed.groups)
    for (const c of g.comparisons) {
      assert.equal(c.paired, 0)
      for (const key of [
        'exactRate',
        'withinHalfRate',
        'meanDifference',
        'meanAbsoluteDifference',
        'linearWeightedKappa',
        'pairedRate',
      ])
        assert.equal(c[key], null)
    }
  assert.match(cli('--code').stdout.trim(), /^P-[0-9A-F]{12}$/)
})

test('one player can appear in both formats, never twice in one format even with a different observer', () => {
  const data = report(
    row(1, [2, 2, 2]),
    row(1, [2.5, 3, 3], 'doubles', 'coach'),
    row(2, [3, 4, 4], 'singles', 'coach'),
    row(3, [5, 3.5, 4.5], 'doubles', 'self'),
  )
  assert.equal(data.players, 3)
  assert.equal(data.records, 4)
  assert.deepEqual(
    data.groups.map((g) => [g.format, g.observer, g.records]),
    [
      ['singles', 'self', 1],
      ['singles', 'coach', 1],
      ['doubles', 'self', 1],
      ['doubles', 'coach', 1],
    ],
  )
  assert.throws(
    () => report(row(1, [null, null, null]), row(1, [3, 4, 3], 'singles', 'coach')),
    /第 3 行.*第 2 行.*重複/,
  )
  assert.throws(() => report(row(1, [2, 2, 2]), row(1, [2, 2, 2])), /重複/)
})

test('matrix rows are reference grades and app minus reference keeps its sign', () => {
  const group = report(row(1, [3, 3, 3]), row(2, [4, 3.5, 3.5]), row(3, [2, 3.5, 3.5])).groups[0]
  const [a, b, coaches] = group.comparisons
  assert.equal(a.paired, 3)
  assert.equal(a.exact, 1)
  assert.equal(a.exactRate, 1 / 3)
  assert.equal(a.withinHalf, 2)
  assert.equal(a.withinHalfRate, 2 / 3)
  assert.equal(a.higher, 1)
  assert.equal(a.lower, 1)
  assert.equal(a.meanDifference, -1 / 3)
  assert.equal(a.meanAbsoluteDifference, 2 / 3)
  assert.equal(a.matrix[2][2], 1)
  assert.equal(a.matrix[3][0], 1)
  assert.equal(a.matrix[3][4], 1)
  assert.deepEqual(a.referenceCounts, [0, 0, 1, 2, 0, 0, 0])
  assert.deepEqual(a.valueCounts, [1, 0, 1, 0, 1, 0, 0])
  assert.deepEqual(a.matrix, b.matrix)
  assert.equal(coaches.exactRate, 1)
  assert.equal(coaches.linearWeightedKappa, 1)
})

test('independent denominators include all patterns of missingness and no imputation', () => {
  const data = report(
    row(1, [2, null, 3]),
    row(2, [null, 3, 4]),
    row(3, [null, null, null]),
    row(4, [5, 4.5, null]),
    row(5, [null, 2, null]),
  )
  const g = data.groups[0]
  assert.deepEqual(g.missing, { app_grade: 3, blind_a: 2, blind_b: 3 })
  const [a, b, coaches] = g.comparisons
  assert.deepEqual([a.paired, a.valueOnly, a.referenceOnly, a.bothMissing], [1, 1, 2, 1])
  assert.deepEqual([b.paired, b.valueOnly, b.referenceOnly, b.bothMissing], [1, 1, 1, 2])
  assert.deepEqual(
    [coaches.paired, coaches.valueOnly, coaches.referenceOnly, coaches.bothMissing],
    [1, 1, 2, 1],
  )
  assert.equal(a.pairedRate, 0.2)
  assert.equal(a.withinHalfRate, 1)
  assert.equal(b.meanDifference, -1)
  assert.equal(coaches.meanDifference, 1)
  for (const p of g.comparisons) {
    assert.equal(
      p.matrix.flat().reduce((a, b) => a + b, 0),
      p.paired,
    )
    assert.equal(p.paired + p.unpaired, g.records)
    assert.equal(p.exact + p.higher + p.lower, p.paired)
  }
  const missing = report(row(1, [null, null, null]))
  assert.equal(missing.groups[0].comparisons[0].exactRate, null)
  assert.doesNotMatch(renderAgreement(missing), /NaN|Infinity|完全一致/)
})

test('linear weighted kappa handles fixed marginals, reverse order and partial disagreements', () => {
  const calc = (pairs) =>
    report(...pairs.map(([v, r], i) => row(i, [v, r, null]))).groups[0].comparisons[0].linearWeightedKappa
  assert.equal(
    calc([
      [3, 3],
      [3, 3],
    ]),
    null,
  )
  assert.equal(
    calc([
      [2, 5],
      [5, 2],
    ]),
    -1,
  )
  assert.equal(
    calc([
      [3, 2],
      [3, 4],
    ]),
    0,
  )
  // Observed distance sum 1, marginal cross-products sum 11 for three paired observations.
  assert.ok(
    Math.abs(
      calc([
        [2, 2],
        [3, 3],
        [5, 4],
      ]) -
        8 / 11,
    ) < 1e-12,
  )
})

test('spreadsheet quoting, UTF-8 BOM, CRLF and decimal zeros are supported without exposing row identifiers', () => {
  const text =
    '\uFEFF' +
    header
      .split(',')
      .map((s) => '"' + s + '"')
      .join(',') +
    '\r\n' +
    '"' +
    code(42) +
    '","singles", "self","2.50","5.00",""\r\n'
  const data = analyzeAgreement(text)
  assert.equal(data.groups[0].comparisons[0].meanDifference, -2.5)
  assert.equal(data.groups[0].missing.blind_b, 1)
  assert.ok(!JSON.stringify(data).includes(code(42)))
  assert.ok(!renderAgreement(data).includes(code(42)))
})

test('rejects non-scales, illegal columns, extra information and malformed files without echoing input', () => {
  for (const value of [
    '0',
    '1.5',
    '3.1',
    '3.49999999',
    '5.5',
    'NA',
    'NaN',
    '+2',
    '2e0',
    '0x3',
    '-1',
    '"3',
    'localhost/film.mov',
  ]) {
    for (let col = 0; col < 3; col++) {
      const grades = [3, 3, 3]
      grades[col] = value
      assert.throws(
        () => report(row(1, grades)),
        (error) => /第 2 行/.test(error.message) && !error.message.includes('film.mov'),
      )
    }
  }
  for (const text of [
    '',
    'name,' + header,
    header + '\nname,singles,self,3,3,3',
    header + '\n' + row(1, [3, 3, 3], 'unspecified'),
    header + '\n' + row(1, [3, 3, 3], 'singles', 'other'),
    header + '\n' + row(1, [3, 3, 3]) + ',film.mov',
    header + '\n' + row(1, [3, 3]),
    'Z'.repeat(4 * 1024 * 1024 + 1),
  ]) {
    assert.throws(() => analyzeAgreement(text))
  }
  for (const path of ['https://example.invalid/sensitive.csv', 'sensitive.mp4', 'sensitive-missing.csv']) {
    const failed = cli(path)
    assert.equal(failed.status, 1)
    assert.equal(failed.stdout, '')
    assert.doesNotMatch(failed.stderr, /sensitive|example.invalid/)
  }
})
