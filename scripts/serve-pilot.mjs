import { runServeScan } from '../src/serveScan.ts'
import { createServeCapture } from '../src/serveCapture.ts'
import { createServeVision } from '../src/serveVision.ts'
import { groupForMovie } from '../src/sequence.ts'
import { packMatch, exportMatch } from '../src/matchArchive.ts'
import { measureWindow, measureStill, review } from './serve-model.mjs'

const $ = (s) => document.getElementById(s)
const video = document.querySelector('video')
const config = PILOT_WEIGHTS
const { sample, demo, source } = PILOT_SAMPLE
const label = (end) => (end === 'near' ? '近端' : '遠端')
const clock = (t) => {
  const n = Math.round(t * 10)
  return (
    String(Math.floor(n / 600)).padStart(2, '0') +
    ':' +
    String(Math.floor(n / 10) % 60).padStart(2, '0') +
    '.' +
    (n % 10)
  )
}
let active, url, file, current
function info(text) {
  $('status').textContent = text
}
function reset() {
  video.pause()
  video.hidden = true
  video.onloadeddata = video.onerror = null
  video.removeAttribute('src')
  video.load()
  if (url) URL.revokeObjectURL(url)
  url = file = current = undefined
  $('results').hidden = true
  $('run').disabled = true
}
function settings(running) {
  $('file').disabled = $('demo').disabled = running
  $('run').disabled = running || !file || video.readyState < 2
  $('progress').hidden = $('cancel').hidden = !running
}
function summary() {
  const count = current.rows.filter((r) => r.diff && r.take).length
  $('changes').textContent = '將採用 ' + count + ' 筆模型修正。其他發球保留原判讀。'
}
function show(scan, inputs, key) {
  const rows = scan.guide.marks.map((m, i) => {
    const { method, values } = inputs[i]
    const r = review(config[method], values, m.end, 'singles')
    return { idx: i, mark: m, method, ...r, diff: r.end !== m.end, take: r.end !== m.end }
  })
  current = { scan, rows, key }
  const diff = rows.filter((r) => r.diff).length,
    uncertain = rows.filter((r) => r.abstain).length
  $('total').textContent = rows.length
  $('diff').textContent = diff
  $('abstained').textContent = uncertain
  $('filter').value = diff ? 'diff' : uncertain ? 'abstained' : 'all'
  $('results').hidden = false
  $('save').disabled = !rows.length
  summary()
  list()
}
function list() {
  const filter = $('filter').value
  const nodes = current.rows
    .filter((r) => filter === 'all' || (filter === 'diff' ? r.diff : r.abstain))
    .map((r) => {
      const { idx, mark } = r
      const row = document.createElement('div')
      row.className = 'entry'
      const head = document.createElement('div')
      head.className = 'row'
      const jump = document.createElement(file ? 'button' : 'span')
      jump.className = 'time'
      jump.textContent = (file ? '▶ ' : '') + '第 ' + (idx + 1) + ' 球 · ' + clock(mark.time)
      if (file)
        jump.onclick = () => {
          video.currentTime = Math.max(0, mark.time - 1.5)
          video.scrollIntoView({ block: 'center' })
          video.play().catch(() => info('請按播放器的播放鍵回看。'))
        }
      const tag = document.createElement('small')
      tag.textContent = r.abstain ? '保留原判讀' : r.method === 'still' ? '單格站位' : '連續動作'
      head.append(jump, tag)
      const line = document.createElement('p')
      line.textContent = '原判讀 ' + label(mark.end) + '　→　模型 ' + (r.abstain ? '未判' : label(r.end))
      row.append(head, line)
      if (r.diff) {
        const control = document.createElement('label'),
          box = document.createElement('input')
        box.type = 'checkbox'
        box.checked = r.take
        box.onchange = () => {
          r.take = box.checked
          summary()
        }
        control.append(box, '採用第 ' + (idx + 1) + ' 球的修正')
        row.append(control)
      }
      if (mark.skip || mark.uncertain || r.diff) {
        const note = document.createElement('small')
        note.textContent = mark.skip
          ? '原分析已略過。'
          : r.diff
            ? '兩種判讀不同，匯入後請優先核對。'
            : '原分析標示此筆需優先回看。'
        row.append(note)
      }
      return row
    })
  $('entries').replaceChildren(...nodes)
  $('entries').scrollTop = 0
}
function loadDemo() {
  reset()
  $('file').value = ''
  show(sample, demo, source)
  info('內建範例 · 50 分 51 秒單打轉播，僅附分析資料。選擇自己的影片即可重新掃描。')
}
$('demo').onclick = loadDemo
$('filter').onchange = list
$('file').onchange = () => {
  const f = $('file').files?.[0]
  if (!f) return
  reset()
  file = f
  info('正在讀取影片…')
  video.hidden = false
  video.onloadeddata = () => {
    const valid = Number.isFinite(video.duration) && video.duration >= 1 && video.duration <= 5400
    $('run').disabled = !valid
    info(
      valid
        ? f.name + ' · ' + clock(video.duration) + '，請按「開始比對」。'
        : '請選長度 1 秒至 90 分鐘的原速影片。',
    )
  }
  video.onerror = () => {
    info('此影片無法播放，請改用 H.264 MP4。')
    $('run').disabled = true
  }
  url = URL.createObjectURL(file)
  video.src = url
}
$('cancel').onclick = () => active?.abort()
$('run').onclick = async () => {
  if (!file || active) return
  active = new AbortController()
  $('progress').value = 0
  $('results').hidden = true
  settings(true)
  video.pause()
  const inputs = []
  function capture(corners, format) {
    const scanner = createServeCapture(corners, format)
    const observe = createServeVision(corners)
    const frames = []
    return {
      get visible() {
        return scanner.visible
      },
      sample(t, pixels) {
        scanner.sample(t, pixels)
        const f = observe(t, pixels)
        if (f) frames.push(f)
      },
      finish() {
        const raw = scanner.finish()
        for (const w of raw.observations) {
          const x = measureWindow(frames, w)
          inputs.push({ method: x ? 'motion' : 'still', values: x ?? measureStill(frames, w) })
        }
        return raw
      },
    }
  }
  try {
    const record = await runServeScan(
      file,
      video,
      { format: 'singles', start: 0, end: video.duration, speed: true },
      active.signal,
      (p) => {
        $('progress').value = p.fraction
        info(p.phase + ' · ' + Math.floor(100 * p.fraction) + '%')
      },
      undefined,
      capture,
    )
    const key = await groupForMovie(file, 'match')
    active.signal.throwIfAborted()
    show(record, inputs, key)
    info('掃描完成 · ' + clock(record.result.end) + ' · ' + record.result.mode)
  } catch (e) {
    info(
      active.signal.aborted
        ? '已取消掃描。'
        : e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
          ? e.message.replace('，請在全場主鏡手動標出四角。', '。請選擇全場定鏡，或回到 DinkScope 手動定位。')
          : '無法解碼，請改用 H.264 MP4。',
    )
  } finally {
    active = undefined
    settings(false)
  }
}
$('save').onclick = () => {
  try {
    const { scan, rows, key } = current
    const guide = structuredClone(scan.guide)
    for (const r of rows)
      if (r.diff && r.take) Object.assign(guide.marks[r.idx], { end: r.end, uncertain: true })
    const date = new Date().toISOString(),
      player = { id: crypto.randomUUID(), name: '單打模型試用', hand: 'right' }
    const result = scan.result
    const index = {
      id: crypto.randomUUID(),
      player: player.id,
      date,
      name: '單打 · 發球模型比對',
      start: 0,
      end: result.end,
      format: 'singles',
      source: key,
      labels: ['', '', '', ''],
      edits: 0,
      guide,
    }
    const backup = {
      version: 1,
      exportedAt: date,
      player,
      clips: [],
      grades: [],
      practice: [],
      matches: [exportMatch(index, packMatch({ result, index }))],
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }))
    a.download = 'DinkScope-serve-' + Date.now() + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  } catch {
    info('無法匯出，請改用電腦版 Chrome 或 Edge。')
  }
}
loadDemo()
