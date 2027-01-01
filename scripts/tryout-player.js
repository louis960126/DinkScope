// Inlined by tryout.mjs so the preview also works without an HTTP server.
const entries = /* videos */ []
const drills = /* practice */ {}

const q = (s) => document.querySelector(s)
const audio = q('audio'),
  video = q('video'),
  pace = q('#pace'),
  repeat = q('#repeat')
const words = q('#words'),
  topics = q('#chapters')
const stamp = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
let current = -1,
  chapter = -1,
  loop = null,
  frame = 0,
  pending
function follow(list, idx) {
  const marked = list.querySelector('[aria-current]')
  const next = list.children[idx]
  if (marked === next) return
  marked?.removeAttribute('aria-current')
  next?.setAttribute('aria-current', 'time')
}
function highlight() {
  const t = video.currentTime
  const item = entries[current]
  const index = item.captions.findIndex(([start, , end]) => t >= start && t < end)
  follow(words, index)
  chapter = item.chapters.findLastIndex(([, start]) => t >= start - 0.002)
  follow(topics, chapter)
  repeat.disabled = chapter < 0
}
function setLoop(row) {
  loop = row
  repeat.setAttribute('aria-pressed', String(!!row))
  repeat.textContent = row ? '停止重複' : '重複這段'
}
function advance() {
  if (video.paused || document.hidden) return
  if (loop && !video.seeking && video.currentTime >= loop[2]) video.currentTime = loop[1]
  frame = requestAnimationFrame(advance)
}
function watch() {
  audio.pause()
  track.pause()
  const rect = video.getBoundingClientRect()
  if (innerWidth <= 660 || rect.top < 0 || rect.bottom > innerHeight)
    q('.screen').scrollIntoView({ block: 'start' })
  video.play().catch((e) => {
    if (e.name !== 'AbortError')
      q('#error').textContent = '請按播放器的播放鍵，或用「另開影片」搭配本機播放器。'
  })
}
function jump(t, row) {
  if (loop) setLoop(row)
  if (video.readyState >= 1) video.currentTime = t
  else pending = t
  watch()
}
function select(i, play) {
  if (current !== i) {
    const item = entries[i]
    video.pause()
    setLoop(null)
    pending = undefined
    current = i
    chapter = -1
    repeat.disabled = true
    q('#error').textContent = ''
    q('.screen').classList.toggle('wide', item.base.endsWith('-tour-tw'))
    video.src = item.base + '.mp4'
    video.setAttribute('aria-label', item.title)
    q('#now').textContent = item.title
    q('#movie').href = video.src
    q('#srt').href = item.base + '.zh-TW.srt'
    for (const [j, b] of [...q('.deck').children].entries()) b.setAttribute('aria-pressed', String(j === i))
    topics.replaceChildren()
    for (const row of item.chapters) {
      const [title, t] = row
      const b = document.createElement('button'),
        time = document.createElement('time')
      time.textContent = stamp(t)
      b.setAttribute('aria-label', title + '，從 ' + stamp(t) + ' 開始')
      b.append(title, time)
      b.onclick = () => jump(t, row)
      topics.append(b)
    }
    words.replaceChildren()
    for (const [t, line] of item.captions) {
      const b = document.createElement('button'),
        time = document.createElement('time'),
        span = document.createElement('span')
      time.textContent = stamp(t)
      span.textContent = line
      b.append(time, span)
      b.onclick = () => jump(Math.max(0, t - 0.1), null)
      words.append(b)
    }
    words.scrollTop = 0
  } else if (play) {
    setLoop(null)
    if (video.readyState >= 1) video.currentTime = 0
  }
  if (play) watch()
}
for (const [i, item] of entries.entries()) {
  const button = document.createElement('button')
  const number = document.createElement('i'),
    title = document.createElement('b'),
    detail = document.createElement('small')
  number.textContent = String(i + 1).padStart(2, '0')
  title.textContent = item.title
  detail.textContent = item.detail
  button.append(number, title, detail)
  button.onclick = () => select(i, true)
  q('.deck').append(button)
}
pace.onchange = () => {
  video.defaultPlaybackRate = video.playbackRate = Number(pace.value)
}
repeat.onclick = () => {
  if (loop) {
    setLoop(null)
    return
  }
  if (chapter < 0) return
  const row = entries[current].chapters[chapter]
  setLoop(row)
  jump(row[1], row)
}
video.onloadedmetadata = () => {
  video.playbackRate = Number(pace.value)
  if (pending !== undefined) {
    video.currentTime = pending
    pending = undefined
  }
  highlight()
}
const track = q('#track')
const oneSet = q('#oneSet')
const setList = q('#sets')
const stepList = q('#swingSteps')
const modes = q('#cueMode')
const sets = drills.sets
let stopAt = Infinity,
  mode = 'words',
  shownSet,
  shownMode,
  pulseFrame,
  waiting
const trackTime = () => waiting ?? track.currentTime
function setAt(t) {
  return Math.max(
    0,
    sets.findLastIndex((row) => t >= row.start - 0.002),
  )
}
function boundary(index) {
  const next = sets[index + 1]
  stopAt = oneSet.checked && next ? next.start - 0.45 : Infinity
}
function refreshSet() {
  if (waiting === undefined && !track.seeking && !track.paused && track.currentTime >= stopAt) {
    track.pause()
    track.currentTime = stopAt
  }
  const t = trackTime()
  const index = setAt(t)
  const set = sets[index]
  follow(setList, index)
  const beat = set.beats.filter((x) => t >= x).length
  const rest = t >= set.end
  const label = track.ended ? '播放完畢' : rest ? '休息' : beat ? '第 ' + beat + ' / 5 拍' : '預備'
  const position = set.label + '　·　' + label
  if (q('#position').textContent !== position) {
    q('#position').textContent = position
    for (const [i, bar] of [...q('#pulses').children].entries()) bar.classList.toggle('past', i < beat)
  }
  if (set !== shownSet || mode !== shownMode) {
    shownSet = set
    shownMode = mode
    stepList.replaceChildren(
      ...set.actions.map((action, i) => {
        const li = document.createElement('li')
        const small = document.createElement('small')
        const numeric = mode === 'numbers'
        small.textContent = numeric ? action : '第 ' + (i + 1) + ' 步'
        li.append(numeric ? '一二三四'[i] : action, small)
        return li
      }),
    )
  }
  const step = beat && !rest ? set.timing.findLastIndex((start) => t >= start) - (beat - 1) * 4 : -1
  follow(stepList, step)
  const line = drills.cues[mode].findLast(([start]) => start >= set.start && t >= start)
  const text = track.error
    ? '這裡無法播放，請用上方連結下載 MP3。'
    : track.ended
      ? '今天先練到這裡。'
      : (line?.[1] ?? '先聽提示，再揮第一拍。')
  if (q('#activeCue').textContent !== text) q('#activeCue').textContent = text
}
function advanceTrack() {
  if (track.paused || document.hidden) return
  refreshSet()
  pulseFrame = requestAnimationFrame(advanceTrack)
}
function playTrack() {
  video.pause()
  audio.pause()
  track.play().catch((e) => {
    if (e.name !== 'AbortError') q('#activeCue').textContent = '請直接按播放，或下載 MP3。'
  })
}
for (const button of modes.children) {
  button.onclick = () => {
    const next = button.dataset.mode
    if (mode === next) return
    // Reuse the same element to make overlapping voices impossible. Keep
    // the target time if another switch happens before metadata arrives.
    const resume = !track.paused && !track.ended
    const speed = track.playbackRate
    waiting = trackTime()
    track.pause()
    mode = next
    const base = drills.media[mode]
    for (const b of modes.children) b.setAttribute('aria-pressed', String(b === button))
    q('#earMp3').href = base + '.mp3'
    q('#earMp3').textContent = '下載' + button.textContent + ' MP3'
    q('#earSrt').href = base + '.zh-TW.srt'
    q('#earSrt').setAttribute('aria-label', '下載' + button.textContent + '逐句字幕')
    track.setAttribute('aria-label', '六組空揮帶練，' + button.textContent)
    track.src = base + '.mp3'
    track.defaultPlaybackRate = track.playbackRate = speed
    boundary(setAt(waiting))
    refreshSet()
    if (resume) playTrack()
  }
}
for (const [idx, set] of sets.entries()) {
  const b = document.createElement('button')
  const time = document.createElement('time')
  time.textContent = stamp(set.start)
  b.append(set.label, time)
  b.onclick = () => {
    boundary(idx)
    if (waiting === undefined && track.readyState >= 1) track.currentTime = set.start
    else waiting = set.start
    playTrack()
  }
  setList.append(b)
}
q('#rhythm').onchange = (e) => {
  track.defaultPlaybackRate = track.playbackRate = Number(e.target.value)
}
oneSet.onchange = () => boundary(setAt(trackTime()))
track.onloadedmetadata = () => {
  track.playbackRate = track.defaultPlaybackRate
  if (waiting !== undefined) track.currentTime = waiting
  waiting = undefined
  refreshSet()
}
track.onseeking = () => boundary(setAt(trackTime()))
track.onseeked = track.ontimeupdate = track.onended = track.onerror = refreshSet
track.onplaying = () => {
  cancelAnimationFrame(pulseFrame)
  advanceTrack()
}
track.onpause = () => cancelAnimationFrame(pulseFrame)
track.onplay = () => {
  if (track.paused) return
  video.pause()
  audio.pause()
  const idx = setAt(trackTime())
  boundary(idx)
  if (waiting === undefined && track.currentTime >= stopAt - 0.02) track.currentTime = sets[idx].start
}
refreshSet()
video.onplay = () => {
  if (video.paused) return
  audio.pause()
  track.pause()
}
video.onplaying = () => {
  cancelAnimationFrame(frame)
  advance()
}
video.onpause = () => cancelAnimationFrame(frame)
video.onseeking = () => {
  if (loop && (video.currentTime < loop[1] - 0.01 || video.currentTime > loop[2] + 0.05)) setLoop(null)
}
video.onseeked = video.ontimeupdate = highlight
video.onerror = () => {
  q('#error').textContent = '找不到影片或裝置無法解碼。請先完整解壓縮，或按「另開影片」。'
}
audio.onplay = () => {
  if (audio.paused) return
  video.pause()
  track.pause()
}
function pauseAll() {
  video.pause()
  audio.pause()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseAll()
  else if (!track.paused) {
    cancelAnimationFrame(pulseFrame)
    advanceTrack()
  }
})
window.addEventListener('pagehide', () => {
  pauseAll()
  track.pause()
})
select(0, false)
