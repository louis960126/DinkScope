import { randomBytes } from 'node:crypto'
import { lstat, open } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const fields = ['player_code', 'format', 'observer', 'app_grade', 'blind_a', 'blind_b']
const levels = [2, 2.5, 3, 3.5, 4, 4.5, 5]
const labels = { app_grade: 'App', blind_a: '盲評甲', blind_b: '盲評乙' }
const formats = { singles: '單打', doubles: '雙打' }
const observers = { self: '球員自評', coach: '教練觀察' }
const maxBytes = 4 * 1024 * 1024
const maxRows = 50_000
const usage = `用法
  node scripts/grade-agreement.mjs [--json] 本機匿名資料.csv
  node scripts/grade-agreement.mjs --code

請複製 docs/grade-agreement.csv 作為空白範本，勿輸入真名、影片、網址或球員備份。
--code 只產生一個隨機球員代碼。--json 輸出彙總資料。詳見 docs/grade-agreement.md。`

class InputError extends Error {}
function check(ok, message, line) {
  if (!ok) throw new InputError((line ? '第 ' + line + ' 行，' : '') + message)
}

// Accepted fields contain no quotes, commas or newlines. Permit ordinary spreadsheet quoting.
function splitRow(text, line) {
  check(text.length <= 256, '超過每行長度限制。', line)
  const cells = text.split(',')
  check(cells.length === fields.length, '必須恰有六欄，缺測仍需保留分隔逗號。', line)
  return cells.map((cell) => {
    const value = cell.trim()
    if (!value.includes('"')) return value
    check(/^"[^"]*"$/.test(value), '引號格式有誤。', line)
    return value.slice(1, -1).trim()
  })
}

function grade(raw, field, line) {
  if (raw === '') return null
  check(
    /^(?:[234](?:\.0+|\.50*)?|5(?:\.0+)?)$/.test(raw),
    field + ' 應為 2.0 至 5.0 的半級刻度，缺測請留空。',
    line,
  )
  return Number(raw)
}

function pair(value, reference) {
  return {
    value,
    reference,
    valueOnly: 0,
    referenceOnly: 0,
    bothMissing: 0,
    // Reference grades run down the rows. The first named rater runs across columns.
    matrix: levels.map(() => levels.map(() => 0)),
  }
}

function group(format, observer) {
  return {
    format,
    observer,
    records: 0,
    missing: { app_grade: 0, blind_a: 0, blind_b: 0 },
    comparisons: [pair('app_grade', 'blind_a'), pair('app_grade', 'blind_b'), pair('blind_b', 'blind_a')],
  }
}

function add(g, scores) {
  g.records++
  for (const key of Object.keys(scores)) if (scores[key] === null) g.missing[key]++
  for (const p of g.comparisons) {
    const grade = scores[p.value],
      ref = scores[p.reference]
    if (grade === null && ref === null) p.bothMissing++
    else if (grade === null) p.referenceOnly++
    else if (ref === null) p.valueOnly++
    else p.matrix[levels.indexOf(ref)][levels.indexOf(grade)]++
  }
}

function summarize(p, total) {
  const rows = p.matrix.map((row) => row.reduce((a, b) => a + b, 0))
  const cols = levels.map((_, j) => p.matrix.reduce((sum, row) => sum + row[j], 0))
  const paired = rows.reduce((a, b) => a + b, 0)
  let exact = 0,
    withinHalf = 0,
    higher = 0,
    lower = 0
  let signed = 0,
    distance = 0,
    expected = 0
  p.matrix.forEach((row, i) =>
    row.forEach((count, j) => {
      const d = levels[j] - levels[i]
      if (d === 0) exact += count
      if (Math.abs(d) <= 0.5) withinHalf += count
      if (d > 0) higher += count
      if (d < 0) lower += count
      signed += count * d
      distance += count * Math.abs(d)
      expected += rows[i] * cols[j] * Math.abs(d)
    }),
  )
  const mean = (value) => (paired ? value / paired : null)
  return {
    ...p,
    paired,
    unpaired: total - paired,
    pairedRate: total ? paired / total : null,
    exact,
    exactRate: mean(exact),
    withinHalf,
    withinHalfRate: mean(withinHalf),
    higher,
    lower,
    meanDifference: mean(signed),
    meanAbsoluteDifference: mean(distance),
    linearWeightedKappa: expected ? 1 - (paired * distance) / expected : null,
    referenceCounts: rows,
    valueCounts: cols,
  }
}

/** Return aggregate counts only, without player identifiers or record-level grades. */
export function analyzeAgreement(text) {
  check(typeof text === 'string' && Buffer.byteLength(text) <= maxBytes, '請提供 4 MiB 以內的 UTF-8 CSV。')
  const groups = Object.keys(formats).flatMap((f) => Object.keys(observers).map((o) => group(f, o)))
  const ids = new Set()
  const seen = new Map()
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  check(
    splitRow(lines[0], 1).every((cell, i) => cell === fields[i]),
    '請完整保留範本的欄位與順序。',
    1,
  )
  for (let i = 1; i < lines.length; i++) {
    const line = i + 1
    if (!lines[i].trim()) continue
    check(seen.size < maxRows, '超過 50,000 筆資料。', line)
    const [id, format, observer, app, a, b] = splitRow(lines[i], line)
    check(/^P-[0-9A-F]{12}$/.test(id), 'player_code 請使用 --code 產生的匿名代碼。', line)
    check(Object.hasOwn(formats, format), 'format 只接受 singles 或 doubles。', line)
    check(Object.hasOwn(observers, observer), 'observer 只接受 self 或 coach。', line)
    const key = id + '/' + format
    check(!seen.has(key), '與第 ' + seen.get(key) + ' 行重複，同一球員每種賽制只能有一筆。', line)
    seen.set(key, line)
    ids.add(id)
    add(
      groups.find((g) => g.format === format && g.observer === observer),
      {
        app_grade: grade(app, 'app_grade', line),
        blind_a: grade(a, 'blind_a', line),
        blind_b: grade(b, 'blind_b', line),
      },
    )
  }
  return {
    players: ids.size,
    records: seen.size,
    levels,
    groups: groups.map((g) => ({ ...g, comparisons: g.comparisons.map((p) => summarize(p, g.records)) })),
  }
}

function ratio(count, n) {
  return n ? count + '/' + n + '（' + ((100 * count) / n).toFixed(1) + '%）' : '無分母'
}

export function renderAgreement(report) {
  const lines = [
    'DinkScope 球員分級一致性',
    '共 ' + report.players + ' 名球員，' + report.records + ' 筆球員與賽制紀錄。',
  ]
  if (!report.records) return [...lines, '尚無觀察資料，無法計算一致性。'].join('\n')
  lines.push('差值採前者減後者。盲評是比較依據，無法據此認定官方等級。')
  for (const g of report.groups) {
    lines.push('', formats[g.format] + ' · ' + observers[g.observer] + ' · ' + g.records + ' 筆')
    if (!g.records) continue
    lines.push(
      Object.entries(g.missing)
        .map(([field, count]) => labels[field] + ' 缺測 ' + ratio(count, g.records))
        .join('，'),
    )
    for (const p of g.comparisons) {
      const value = labels[p.value],
        reference = labels[p.reference]
      lines.push(
        '',
        value + ' 對 ' + reference + '　可配對 ' + ratio(p.paired, g.records),
        '只有' +
          value +
          ' ' +
          p.valueOnly +
          ' 筆，只有' +
          reference +
          ' ' +
          p.referenceOnly +
          ' 筆，兩者皆缺 ' +
          p.bothMissing +
          ' 筆。',
      )
      if (!p.paired) {
        lines.push('無可配對資料，無法計算一致性。')
        continue
      }
      lines.push(
        '完全一致 ' + ratio(p.exact, p.paired) + '，半級內 ' + ratio(p.withinHalf, p.paired),
        value + ' 較高 ' + ratio(p.higher, p.paired) + '，較低 ' + ratio(p.lower, p.paired),
        '平均差 ' +
          p.meanDifference.toFixed(3) +
          '，平均絕對差 ' +
          p.meanAbsoluteDifference.toFixed(3) +
          '，線性加權 κ ' +
          (p.linearWeightedKappa?.toFixed(3) ?? '無法計算'),
        '混淆矩陣（每列為' + reference + '，每欄為' + value + '，單位為人）',
        ['級別', ...levels.map((level) => level.toFixed(1)), '合計'].join('\t'),
        ...p.matrix.map((row, i) => [levels[i].toFixed(1), ...row, p.referenceCounts[i]].join('\t')),
        ['合計', ...p.valueCounts, p.paired].join('\t'),
      )
    }
  }
  return lines.join('\n')
}

async function readLocal(file) {
  check(/\.csv$/i.test(file) && !/^(?:[a-z][a-z\d+.-]*:\/\/|[\\/]{2})/i.test(file), '請指定本機 CSV 檔案。')
  const info = await lstat(file)
  check(info.isFile() && info.size <= maxBytes, '請使用 4 MiB 以內的本機一般檔案。')
  const handle = await open(file, 'r')
  try {
    const data = Buffer.alloc(info.size + 1)
    let size = 0
    while (size < data.length) {
      const { bytesRead } = await handle.read(data, size, data.length - size, size)
      if (!bytesRead) break
      size += bytesRead
    }
    check(size === info.size, '檔案在讀取時變更，請關閉編輯器再試。')
    return new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, size))
  } finally {
    await handle.close()
  }
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') return usage
  if (args.length === 1 && args[0] === '--code') return 'P-' + randomBytes(6).toString('hex').toUpperCase()
  const json = args[0] === '--json'
  const file = args[json ? 1 : 0]
  check(args.length === (json ? 2 : 1) && file && !file.startsWith('-'), usage)
  const report = analyzeAgreement(await readLocal(file))
  return json ? JSON.stringify(report, null, 2) : renderAgreement(report)
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    console.log(await main(process.argv.slice(2)))
  } catch (error) {
    // Do not echo file paths, rejected values, or stack traces into reports or logs.
    console.error(
      error instanceof InputError ? error.message : '無法讀取 CSV，請檢查檔案位置、讀取權限及 UTF-8 編碼。',
    )
    process.exitCode = 1
  }
}
