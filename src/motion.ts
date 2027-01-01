/** 單一球員的二維投影。time 一律是原片秒數，缺幀必須保留。 */
export type Landmark = { x: number; y: number; z?: number; visibility?: number; presence?: number }
export type PoseFrame = { time: number; landmarks: readonly Landmark[] | null }

export const handLabels = { right: '右手', left: '左手' }
export const viewLabels = { side: '側面', front: '正面', back: '背面' }
export const strokeLabels = {
  serve: '發球',
  drive: '抽球',
  drop: '放小球',
  dink: '丁克球',
  volley: '截擊',
  overhead: '高壓扣殺',
  footwork: '步法',
}
export type Hand = keyof typeof handLabels
export type View = keyof typeof viewLabels
export type Stroke = keyof typeof strokeLabels
export type MotionOptions = { width: number; height: number; hand: Hand; view: View; stroke: Stroke }
export type MotionMarker = { time: number; label: string }
export type MotionCue = { time: number; title: string; detail: string; drill: string }
export type MotionMetric = MotionMarker & {
  id: string
  value: number
  unit: string
  detail: string
  coverage: number
}
export type MotionReport = {
  status: 'ok' | 'limited' | 'insufficient'
  summary: string
  coverage: number
  usableFrames: number
  totalFrames: number
  duration: number
  metrics: MotionMetric[]
  cues: MotionCue[]
  warnings: string[]
  markers: MotionMarker[]
}

type Point = { x: number; y: number }
type Row = {
  time: number
  hip: Point
  scale: number
  mismatch: boolean
  unscored: boolean
  tilt?: number
  elbow?: number
  knee?: number
  thigh?: number
  stance?: number
  offset?: number
  wristX?: number
  wristY?: number
  rate?: number
}
type Reading = { value: number; time: number }
type Stats = { low: Reading; high: Reading; coverage: number; span: number }

// These are conservative engineering filters, not cutoffs for skill or injury.
const MIN_CONFIDENCE = 0.6
const MAX_GAP = 0.3
const degrees = 180 / Math.PI
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const tilt = (a: Point, b: Point) => Math.atan2(Math.abs(a.x - b.x), b.y - a.y) * degrees
const round = (x: number, digits = 0) => Number(x.toFixed(digits))
const percent = (x: number) => round(100 * x)

function angle(a: Point, b: Point, c: Point) {
  const ux = a.x - b.x,
    uy = a.y - b.y,
    vx = c.x - b.x,
    vy = c.y - b.y
  return Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) * degrees
}

function measure({ time, landmarks }: PoseFrame, options: MotionOptions): Row | null {
  if (!landmarks || landmarks.length !== 33) return null
  const { width, height, view, hand } = options
  const side = view === 'side'
  const d = hand === 'right' ? 1 : 0
  let unscored = false
  const point = (index: number) => {
    const p = landmarks[index]
    if (
      !p ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)
    )
      return
    for (const confidence of [p.visibility, p.presence]) {
      if (
        confidence !== undefined &&
        (!Number.isFinite(confidence) || confidence < MIN_CONFIDENCE || confidence > 1)
      )
        return
    }
    if (p.visibility === undefined) unscored = true
    // Aspect correction MUST precede any angles, distances or velocities.
    return { x: p.x * width, y: p.y * height }
  }
  const shoulder = point(11 + d),
    hip = point(23 + d)
  const farShoulder = point(12 - d),
    farHip = point(24 - d)
  if (!shoulder || !hip || (!side && (!farShoulder || !farHip))) return null
  const top = !side && farShoulder ? midpoint(shoulder, farShoulder) : shoulder
  const base = !side && farHip ? midpoint(hip, farHip) : hip
  const scale = distance(top, base)
  if (scale < Math.max(24, 0.05 * Math.min(width, height)) || base.y - top.y < 0.25 * scale) return null
  const breadth = farShoulder ? Math.abs(farShoulder.x - shoulder.x) : 0
  const mismatch = side ? breadth > 0.6 * scale : breadth < 0.42 * scale || breadth > 1.35 * scale
  const row: Row = { time, hip: base, scale, mismatch, unscored }
  if (!mismatch) row.tilt = tilt(top, base)

  const plausible = (a: Point, b: Point, min: number, max: number) => {
    const ratio = distance(a, b) / scale
    return ratio >= min && ratio <= max
  }
  const ankle = point(27 + d)
  if (side && !mismatch) {
    const knee = point(25 + d)
    if (
      knee &&
      ankle &&
      knee.y >= hip.y &&
      ankle.y > knee.y &&
      plausible(hip, knee, 0.3, 1.5) &&
      plausible(knee, ankle, 0.3, 1.5)
    ) {
      row.knee = 180 - angle(hip, knee, ankle)
      row.thigh = tilt(hip, knee)
    }
  } else if (!side && !mismatch) {
    const other = point(28 - d)
    if (
      ankle &&
      other &&
      farHip &&
      ankle.y > hip.y &&
      other.y > farHip.y &&
      plausible(hip, ankle, 0.55, 3) &&
      plausible(farHip, other, 0.55, 3)
    ) {
      row.stance = Math.abs(ankle.x - other.x) / breadth
      row.offset = Math.abs(base.x - midpoint(ankle, other).x) / breadth
    }
  }
  if (options.stroke !== 'footwork') {
    const wrist = point(15 + d),
      elbow = point(13 + d)
    if (wrist && distance(wrist, shoulder) <= 1.9 * scale) {
      row.wristX = (wrist.x - shoulder.x) / scale
      row.wristY = (shoulder.y - wrist.y) / scale
      if (
        side &&
        !mismatch &&
        elbow &&
        plausible(shoulder, elbow, 0.18, 1.1) &&
        plausible(elbow, wrist, 0.18, 1.1)
      ) {
        row.elbow = angle(shoulder, elbow, wrist)
      }
    }
  }
  row.unscored = unscored
  if (row.knee === undefined && row.stance === undefined && row.wristX === undefined) return null
  return row
}

function hasRun(readings: readonly { time: number }[]) {
  let start = 0
  for (let i = 1; i < readings.length; ++i) {
    if (readings[i]!.time - readings[i - 1]!.time > MAX_GAP + 1e-6) start = i
    if (i - start >= 5 && readings[i]!.time - readings[start]!.time >= 0.5 - 1e-6) return true
  }
  return false
}

// Use actual samples as quantiles, so every summary has a corresponding frame.
function stats(readings: Reading[], total: number): Stats | undefined {
  if (readings.length < total * 0.5 || !hasRun(readings)) return
  const sorted = [...readings].sort((a, b) => a.value - b.value)
  const trim = Math.round(0.1 * (sorted.length - 1))
  const low = sorted[trim]!,
    high = sorted[sorted.length - 1 - trim]!
  return { low, high, coverage: readings.length / total, span: high.value - low.value }
}

// Symmetric finite differences on consecutive samples only. A one-frame
// landmark jump can produce two spike readings. Median-filter the rate as well.
function wristRates(rows: (Row | null)[]) {
  const raw = rows.map((r, i) => {
    const a = rows[i - 1],
      b = rows[i + 1]
    if (
      r?.wristX === undefined ||
      a?.wristX === undefined ||
      b?.wristX === undefined ||
      a.wristY === undefined ||
      b.wristY === undefined
    )
      return
    const dt = b.time - a.time
    if (dt < 0.03 || dt > 0.4 + 1e-6 || Math.min(r.time - a.time, b.time - r.time) < dt * 0.25) return
    const rate = Math.hypot(b.wristX - a.wristX, b.wristY - a.wristY) / dt
    if (rate <= 20) return rate
  })
  rows.forEach((r, i) => {
    const a = raw[i - 1],
      b = raw[i],
      c = raw[i + 1]
    if (r && a !== undefined && b !== undefined && c !== undefined)
      r.rate = [a, b, c].sort((x, y) => x - y)[1]!
  })
}

const drills: Record<Exclude<Stroke, 'footwork'>, [string, string, string]> = {
  serve: [
    '看發球後的收拍',
    '從標記往後看，隨揮結束後能否留在底線後方準備第三拍？',
    '向斜對角發 10 球。每球收拍後回到預備姿勢，分別記下進球和落在後半區的次數。',
  ],
  drive: [
    '看抽球前的站位',
    '從標記往前看，先移步對準來球了嗎？再看揮拍後能否接下一球。',
    '請搭檔交替餵 5 球近身和 5 球外側球。先用小步調整，抽向同一深區，記下命中數。',
  ],
  drop: [
    '看放小球的隨揮',
    '查看持拍手由低往高的過程，並核對球落在哪裡。',
    '從中場放 5 球，再退到底線放 5 球。各記下落在對方非截擊區的次數，回看差異。',
  ],
  dink: [
    '看丁克球的揮幅',
    '慢放看手臂能否以短揮送球。手腕位置的變化也可能來自肩、肘帶動。',
    '斜線互打 10 球。先移步再輕送，記下浮高被對手搶攻的次數，再對照兩球的揮幅。',
  ],
  volley: [
    '看截擊後的還原',
    '回看持拍手有沒有回到身前，並比對下一球到來的時間。',
    '請搭檔慢速連送 10 球，用短動作擋回，數一數來球前已把拍舉回身前的次數。',
  ],
  overhead: [
    '看高點前的移步',
    '在手腕較高處暫停，往前看有沒有先移動到能從容打球的位置。',
    '請搭檔餵 5 球容易處理的高球。先側身移步再輕扣向空檔，比對落點和回位。',
  ],
}

function buildCues(
  stroke: Stroke,
  metrics: MotionMetric[],
  armMoving: boolean,
  legsMoving: boolean,
  changingStance: boolean,
) {
  const cues: MotionCue[] = []
  const find = (id: string) => metrics.find((m) => m.id === id)
  if (stroke !== 'footwork' && armMoving) {
    const vertical = find('wristVertical'),
      horizontal = find('wristHorizontal')
    const movement = vertical && horizontal && vertical.value < horizontal.value ? horizontal : vertical
    const main =
      (stroke === 'overhead'
        ? find('wristHigh')
        : stroke === 'drive' || stroke === 'volley'
          ? find('wristRate')
          : undefined) ?? movement
    if (main) {
      const [title, note, drill] = drills[stroke]
      cues.push({
        title,
        time: main.time,
        detail: `${main.label}約 ${main.value}${main.unit}。${note}`,
        drill,
      })
    }
  }
  if (legsMoving) {
    const stance = find('stance'),
      knee = find('knee'),
      offset = find('offset')
    if (stance && changingStance)
      cues.push({
        title: '看腳步收窄的時機',
        time: stance.time,
        detail: `較窄時雙踝相距約 ${stance.value} 倍肩寬。回看這一步是移動途中，還是準備接球時。`,
        drill: '在非截擊區線後左右移動，請搭檔隨機喊停 6 次。每次停穩後換向，記下需要補步的次數。',
      })
    else if (offset)
      cues.push({
        title: '看移步後的還原',
        time: offset.time,
        detail: `雙髖中心偏離雙踝中點約 ${offset.value} 倍肩寬。回看這一步之後，身體能否跟上腳步。`,
        drill: '請搭檔左右交替餵 6 球。每次回球後調整位置，數一數下一球前能從容換向的次數。',
      })
    if (knee)
      cues.push({
        title: '看低位時的起身節奏',
        time: knee.time,
        detail: `持拍側屈膝較多時約 ${knee.value}°。從這裡往後看，起身後是否來得及回到預備位置。`,
        drill: '請搭檔交替餵 6 球高低不同的球。移步對球，依來球高度自然屈伸，再回到準備位置。',
      })
  }
  return cues
}

// Pair a hand replay cue with lower-body samples from the same unbroken run.
// The reference frame describes the wrist. It does not locate ball contact.
function footworkAtCue(rows: (Row | null)[], time: number, side: boolean) {
  const pivot = rows.findIndex((r) => r?.time === time)
  const id = side ? 'knee' : 'stance'
  const center = rows[pivot]?.[id]
  if (center === undefined) return ''
  const format = (n: number) => (side ? round(n) + '°' : round(n, 2) + ' 倍肩寬')
  const label = side ? '持拍側屈膝' : '雙踝間距'
  for (const direction of [1, -1]) {
    for (let i = pivot + direction; i >= 0 && i < rows.length; i += direction) {
      const r = rows[i]
      if (!r || r[id] === undefined || r.wristX === undefined) break
      const gap = Math.abs(rows[i - direction]!.time - r.time)
      const dt = Math.abs(r.time - time)
      if (gap > 0.16 || dt > 0.5) break
      if (dt < 0.32) continue
      if (Math.abs(center - r[id]) >= (side ? 8 : 0.15)) {
        const delta = round(dt, 1) + (direction === 1 ? ' 秒後' : ' 秒前')
        return `這一幀${label}約 ${format(center)}，${delta}約 ${format(r[id])}。`
      }
      break
    }
  }
  return ''
}

export function analyzeMotion(input: readonly PoseFrame[], options: MotionOptions): MotionReport {
  const { stroke, view, width, height } = options
  const side = view === 'side'
  const arm = stroke !== 'footwork'
  const frames = input
    .filter((f) => Number.isFinite(f.time) && f.time >= 0)
    .sort((a, b) => a.time - b.time)
    .filter((f, i, all) => !i || f.time !== all[i - 1]!.time)
  const totalFrames = frames.length
  const duration = totalFrames ? frames[totalFrames - 1]!.time - frames[0]!.time : 0
  const warnings: string[] = []
  const metrics: MotionMetric[] = []
  const markers: MotionMarker[] = []
  const report: MotionReport = {
    status: 'insufficient',
    summary: '資料不足，請重拍或重選片段。',
    coverage: 0,
    usableFrames: 0,
    totalFrames,
    duration,
    metrics,
    cues: [],
    warnings,
    markers,
  }
  const stop = (reason: string) => {
    warnings.push(reason)
    return report
  }
  if (![width, height].every((n) => Number.isFinite(n) && n > 0 && n <= 65536))
    return stop('無法確認畫面尺寸，請重新匯入影片。')
  if (totalFrames !== input.length) warnings.push('已略過時間重複或無效的畫面。')
  const rows = frames.map((f) => measure(f, options))
  const valid = rows.filter((r): r is Row => r !== null)
  report.usableFrames = valid.length
  report.coverage = totalFrames ? valid.length / totalFrames : 0
  if (!hasRun(frames)) return stop('取樣太短或太稀疏。請選 2 至 8 秒的完整動作，保留前後預備姿勢。')
  if (report.coverage < 0.5 || !hasRun(valid))
    return stop('可用姿勢不足。請固定相機，讓單一球員從頭到腳清楚入鏡，並確認拍攝方向與持拍手設定。')
  let interrupted = false
  for (let i = 1; i < valid.length; ++i) {
    const a = valid[i - 1]!,
      b = valid[i]!,
      dt = b.time - a.time
    if (dt > MAX_GAP + 1e-6) interrupted = true
    if (
      dt <= MAX_GAP &&
      (distance(a.hip, b.hip) > (0.6 + 10 * dt) * Math.min(a.scale, b.scale) ||
        Math.max(a.scale, b.scale) > 1.8 * Math.min(a.scale, b.scale))
    ) {
      return stop('追蹤位置或大小突然跳動。請排除換人、轉場或相機晃動，再單獨分析一個動作。')
    }
  }
  const read = (key: keyof Row) =>
    stats(
      valid.flatMap((row) => {
        const value = row[key]
        return typeof value === 'number' ? [{ value, time: row.time }] : []
      }),
      totalFrames,
    )
  if (arm) wristRates(rows)
  const x = read('wristX'),
    y = read('wristY'),
    rate = read('rate'),
    elbow = read('elbow')
  const stance = read('stance'),
    offset = read('offset'),
    knee = read('knee'),
    thigh = read('thigh')
  const lean = read('tilt'),
    scale = read('scale')!
  if (!x && !stance && !knee) return stop('手腕或腿部連續可見的時間不足，請從設定的方向重拍。')

  if (interrupted || report.coverage < 0.8) warnings.push('部分畫面追蹤中斷。請比對骨架是否跟著同一名球員。')
  if (valid.some((r) => r.unscored)) warnings.push('部分關節缺少可見度資料，請先核對骨架。')
  if (valid.filter((r) => r.mismatch).length > valid.length / 4)
    warnings.push('部分畫面的肩寬與所選方向不符。轉身或斜拍會影響角度，這些畫面已排除於站姿與關節角度統計。')
  if (scale.high.value > 1.4 * scale.low.value)
    warnings.push('畫面中的身體大小變化明顯。請固定鏡頭並盡量維持拍攝距離。')
  if (arm && (!y || y.coverage < 0.7)) warnings.push('持拍手常被遮住，請讓持拍側靠近鏡頭。')
  const legs = side ? knee : stance
  if (!legs || legs.coverage < 0.7)
    warnings.push(
      side ? '持拍側腿部不夠清楚，請從持拍側重拍全身。' : '雙腳或肩部不夠清楚，請正對或背對鏡頭拍攝全身。',
    )
  const armMoving = !!(x && y && Math.hypot(x.span, y.span) >= 0.12)
  const changingStance = (stance?.span ?? 0) >= 0.15
  const legsMoving = (knee?.span ?? 0) >= 8 || changingStance || (offset?.span ?? 0) >= 0.12
  if (arm ? y && !armMoving : !legsMoving)
    warnings.push(
      arm
        ? '相對同側肩膀的手腕位移很小，無法可靠標記揮拍。可嘗試側拍完整動作。'
        : '可見的腿部變化很小。請選取包含啟動、移動和停步的片段。',
    )

  function add(
    id: string,
    label: string,
    s: Stats,
    value: number,
    unit: string,
    detail: string,
    at = s.high,
  ) {
    metrics.push({ id, label, value, unit, detail, coverage: s.coverage, time: at.time })
  }
  if (y && x) {
    if (stroke === 'overhead')
      add(
        'wristHigh',
        '手腕相對肩高',
        y,
        percent(y.high.value),
        '%',
        '以軀幹長為 100%，正值代表高於肩膀。取較高位置，無法確認擊球高度。',
      )
    add(
      'wristVertical',
      '手腕上下幅度',
      y,
      percent(y.span),
      '%',
      '持拍手相對同側肩膀的高低差，以軀幹長為 100%。標記在較高處。',
    )
    add(
      'wristHorizontal',
      '手腕水平幅度',
      x,
      percent(x.span),
      '%',
      '持拍手相對同側肩膀的畫面左右差，以軀幹長為 100%。標記在畫面較右處。',
    )
    if (rate && armMoving)
      add(
        'wristRate',
        '手腕相對移速',
        rate,
        round(rate.high.value, 1),
        '倍／秒',
        '取較快的片段，每秒移動多少個軀幹長。只看相對同側肩膀的畫面移動，無法推算拍速或球速。',
      )
    if (elbow)
      add(
        'elbow',
        '持拍手肘夾角',
        elbow,
        round(elbow.high.value),
        '°',
        `側面肩、肘、腕的夾角約 ${round(elbow.low.value)}° 至 ${round(elbow.high.value)}°。標記在手臂較伸直處。`,
      )
  }
  if (stance)
    add(
      'stance',
      '較窄站距',
      stance,
      round(stance.low.value, 2),
      '倍肩寬',
      `雙踝水平距離約為肩寬的 ${round(stance.low.value, 2)} 至 ${round(stance.high.value, 2)} 倍。移步和停步請分開看。`,
      stance.low,
    )
  if (offset)
    add(
      'offset',
      '髖部側移量',
      offset,
      round(offset.high.value, 2),
      '倍肩寬',
      '雙髖中心偏離雙踝中點的水平距離，取較大值。無法由此得知雙腳各自承受的重量。',
    )
  if (knee)
    add(
      'knee',
      '持拍側屈膝',
      knee,
      round(knee.high.value),
      '°',
      `以膝伸直為 0°，側面屈膝約 ${round(knee.low.value)}° 至 ${round(knee.high.value)}°。標記在屈膝較多處。`,
    )
  if (thigh)
    add(
      'thigh',
      '大腿傾角',
      thigh,
      round(thigh.high.value),
      '°',
      '持拍側髖至膝的連線偏離垂直的角度，取較大值。',
    )
  if (lean)
    add(
      'tilt',
      side ? '軀幹傾角' : '軀幹側傾',
      lean,
      round(lean.high.value),
      '°',
      `${side ? '持拍側肩髖連線' : '雙肩中點至雙髖中點的連線'}偏離畫面垂直線的角度，取較大值。鏡頭傾斜也會影響讀值。`,
    )
  const mark = (sample: Reading, label: string) => {
    if (markers.every((m) => Math.abs(sample.time - m.time) >= 0.15))
      markers.push({ time: sample.time, label })
  }
  if (armMoving && y && x) {
    if (rate && rate.high.value >= 0.6) mark(rate.high, '手腕移動較快')
    if (y.span >= 0.1) {
      mark(y.high, '手腕較高')
      mark(y.low, '手腕較低')
    }
    if (x.span >= 0.1 && y.span < 0.1) {
      mark(x.low, '手腕偏左')
      mark(x.high, '手腕偏右')
    }
  }
  if (legsMoving) {
    if (knee) {
      mark(knee.high, '屈膝較多')
      mark(knee.low, '屈膝較少')
    }
    if (stance && changingStance) {
      mark(stance.low, '站距較窄')
      mark(stance.high, '站距較寬')
    } else if (offset) mark(offset.high, '髖部偏移較多')
  }
  markers.sort((a, b) => a.time - b.time)
  report.status = warnings.length ? 'limited' : 'ok'
  report.cues = buildCues(stroke, metrics, armMoving, legsMoving, changingStance)
  if (report.status === 'ok' && armMoving && legsMoving && report.cues.length === 2) {
    const first = report.cues[0]!
    first.detail += footworkAtCue(rows, first.time, side)
  }
  report.summary = `${viewLabels[view]}${strokeLabels[stroke]} · ${metrics.length} 項畫面量測。較高、較低與幅度依第 90、10 百分位估算。標記供回放，無法確認觸球時刻。`
  return report
}
