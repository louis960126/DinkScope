/** Local coaching rubric. Sources, thresholds and examples are in docs/grading.md. */
export const gradingNotice = '依技能觀察估級，僅供安排訓練。未經官方認證，也不等同 DUPR 或賽事排名。'
export const formatLabels = { singles: '單打', doubles: '雙打', unspecified: '未註明' } as const
export type MatchFormat = keyof typeof formatLabels
export const formatFocus = {
  singles: {
    task: '單打請看擊球後的回位、對手還能打出的角度，以及上網時機。',
    drill: '選 5 個單打回合。對手觸球前暫停，指出最難守的角度，重播確認回位是否能兼顧直線和斜線。',
  },
  doubles: {
    task: '雙打請看與搭檔的移動、補位及中路球分工，只評這名球員的決策。',
    drill: '選 5 個雙打中路來球，逐球記下誰接、誰補位。和搭檔約定喊球方式，再練 5 次檢查空檔。',
  },
  unspecified: {
    task: '若能辨識賽制，請分開記錄單打與雙打。舊紀錄也可補填賽制。',
    drill: '',
  },
}
export const levels = [2, 2.5, 3, 3.5, 4, 4.5, 5] as const
export type Level = (typeof levels)[number]
const labels: Record<Level, string> = {
  2: '入門',
  2.5: '初階',
  3: '初中階',
  3.5: '中階',
  4: '中高階',
  4.5: '高階',
  5: '精熟',
}

// With an even profile these are practice ideas, not diagnosed deficiencies.
const practicePairs: Record<Level, SkillId[]> = {
  2: ['serve', 'return'],
  2.5: ['forehand', 'backhand'],
  3: ['dink', 'third'],
  3.5: ['third', 'volley'],
  4: ['dink', 'strategy'],
  4.5: ['strategy', 'third'],
  5: [],
}

export type SkillId = 'forehand' | 'backhand' | 'serve' | 'return' | 'dink' | 'third' | 'volley' | 'strategy'
export interface Skill {
  id: SkillId
  label: string
  task: string
  anchors: readonly string[] & { length: typeof levels.length }
  drill: string
}

export const skills: readonly Skill[] = [
  {
    id: 'forehand',
    label: '正手抽球',
    task: '從底線接正手落地球，交替打直線與斜線。',
    anchors: [
      '定點餵球時偶爾能回過網',
      '能朝指定方向回球，但常失誤',
      '中速球能打出方向，深度不穩',
      '多數能控方向，移動後較不穩',
      '移動後仍能控制落點與深度',
      '以深淺和快慢變化迫使對手回短',
      '受壓時也能用旋轉與變速製造攻勢',
    ],
    drill: '底線兩側各設一個深區。先連打同側 5 球，再交替打 10 球，分別記錄命中數。',
  },
  {
    id: 'backhand',
    label: '反手抽球',
    task: '接身體反手側的落地球，觀察能否直接回擊。',
    anchors: [
      '需要提示才能以反手接球',
      '能接簡單來球，常繞到正手',
      '能回中速球，較難控制方向',
      '能連續回球，偶爾主動變線',
      '可控制深度，受壓時偶爾失準',
      '能穩定變線、調整深度與速度',
      '不同站位都能以反手化解壓力並反擊',
    ],
    drill: '先用反手回斜線 10 球，再由球伴隨機送至兩側，記下反手側有幾球能直接回到深區。',
  },
  {
    id: 'serve',
    label: '發球',
    task: '左右區輪流發球，記錄 10 球中合法進入對角發球區的球數。',
    anchors: [
      '仍需提示正確發球區與動作',
      '知道發球區，能發進部分球',
      '能發中速球，瞄準後深度不穩',
      '多數發進，能刻意發深',
      '變化速度與深度後仍穩定進球',
      '能以旋轉、速度和落點限制接發球',
      '比分緊張時仍可依對手站位安排發球與下一拍',
    ],
    drill: '左右各發 5 球。先計合法進球，再數其中落在發球區後半的球，分開追蹤穩定度和深度。',
  },
  {
    id: 'return',
    label: '接發球',
    task: '正、反手各接 10 球，等球落地後回擊，觀察回球深度和後續站位。',
    anchors: [
      '仍在練習判斷落地後的擊球時機',
      '能把部分簡單發球回進場內',
      '能回中速發球，落點常偏短',
      '多數能回進場，開始有意回深',
      '面對不同速度能穩定調整回球深度',
      '能依站位選擇深區目標，壓縮對手第三拍選擇',
      '受壓時能變換弧線與方向，爭取下一拍主動權',
    ],
    drill: '正、反手各接 10 球，瞄準底線前的深區。回看對手擊打第三拍時，自己是否已準備好接球。',
  },
  {
    id: 'dink',
    label: '網前小球',
    task: '與球伴在非截擊區線附近互放小球，觀察落點、高度與選球。',
    anchors: [
      '正學習將球輕放過網',
      '能與同程度球伴短暫對放',
      '能連續對放，容易回太高',
      '能維持多拍，開始調整高低和深淺',
      '能穩定壓低回球並辨認可攻擊的球',
      '能主動調動對手，把握偏高的回球',
      '能用旋轉和節奏誘出攻擊機會，受壓仍有耐心',
    ],
    drill: '先斜線對放 5 拍，再改直線。做 3 組，記下每組能維持幾拍才出現可被攻擊的高球。',
  },
  {
    id: 'third',
    label: '第三拍',
    task: '發球方等接發球落地再打第三拍，觀察放短或抽球能否創造前進機會。',
    anchors: [
      '仍需提醒何時擊打第三拍',
      '能完成第三拍，偶爾嘗試放短',
      '能回中速球，落點尚難控制',
      '開始以放短或抽球爭取上網',
      '會依來球選擇放短或抽球，效果有起伏',
      '能穩定控制落點，讓對手難以主動進攻',
      '正反手都能靈活切換放短與抽球，安排後續攻勢',
    ],
    drill: '讓球伴交替回深球和短球。每球先決定放短或抽球，再記錄 10 次裡有幾次能安全前進。',
  },
  {
    id: 'volley',
    label: '截擊',
    task: '站在非截擊區線外，正、反手各截擊 10 球，兼顧回球落點與腳步。',
    anchors: [
      '正在學習不落地直接擋球',
      '能擋回簡單的正面來球',
      '能接中速球，方向不穩',
      '能連續截擊中速球並選擇落點',
      '能處理不同速度，開始把快球卸力回短',
      '能穩定化解快球，也能終結高球',
      '能將球壓向對手腳邊，快速切換防守與反攻',
    ],
    drill: '請球伴各送 10 球到正、反手側。先擋回指定區域，再練卸力放短，留意擊球後別因慣性踩線。',
  },
  {
    id: 'strategy',
    label: '站位與戰術',
    task: '觀察完整回合的計分、補位與攻守切換。雙打也看搭檔配合。',
    anchors: [
      '計分、規則和站位還需要提示',
      '會記分，知道雙彈地規則（接發方、發球方各等球落地一次）和基本站位',
      '能獨立打完一局，開始判斷上網時機',
      '懂得快慢球的用途，會隨球移動補空檔',
      '能找出對手弱點並調整站位，受壓時嘗試重整',
      '能依對手調整攻守，主動製造與利用空檔',
      '能預判後續回球，受壓仍能調整戰術、由守轉攻',
    ],
    drill: '選 5 個失分回合，暫停在對手觸球前，指出當時的空檔，重播檢查下一步是否補到位。',
  },
]

export const tenBallTests = [
  { id: 'serve', label: '發球', skill: 'serve' },
  { id: 'returnForehand', label: '正手接發', skill: 'return' },
  { id: 'returnBackhand', label: '反手接發', skill: 'return' },
  { id: 'volleyForehand', label: '正手截擊', skill: 'volley' },
  { id: 'volleyBackhand', label: '反手截擊', skill: 'volley' },
] as const
export type TestId = (typeof tenBallTests)[number]['id']
export const minimumHits: Readonly<Record<Level, number>> = {
  2: 0,
  2.5: 5,
  3: 7,
  3.5: 8,
  4: 9,
  4.5: 10,
  5: 10,
}

export interface Assessment {
  id: string
  date: string
  videoId?: string
  /** Records created before match format was added have no format field. */
  format?: MatchFormat
  observer: 'self' | 'coach'
  /** Complete games observed during this assessment, not wins or rallies. */
  games: number
  ratings: Partial<Record<SkillId, number>>
  /** Successes per set of ten, omit unfinished sets. Zero is a real result. */
  tests?: Partial<Record<TestId, number>>
  notes?: string
}

export interface Grade {
  level: Level | null
  label: string
  confidence: '不足' | '初步' | '中等' | '較充分'
  covered: number
  missing: string[]
  reasons: string[]
  priorities: SkillId[]
  next: string
}

export function formatOf(a: Pick<Assessment, 'format'>): MatchFormat {
  return a.format ?? 'unspecified'
}

/** Keep drafts in the list, but give each format its own eight most recent complete estimates. */
export function assessmentHistory<T extends Assessment>(records: readonly T[], filter: MatchFormat | 'all') {
  const rows = records
    .filter((a) => filter === 'all' || formatOf(a) === filter)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((a) => ({ a, result: grade(a) }))
  const trends = (Object.keys(formatLabels) as MatchFormat[])
    .map((format) => {
      const points = rows
        .filter(({ a, result }) => formatOf(a) === format && result.level !== null)
        .slice(0, 8)
        .reverse()
      return { format, points }
    })
    .filter(({ points }) => points.length > 0)
  return { rows, trends }
}

function highest(passes: (level: Level) => boolean): Level {
  return levels.reduce<Level>((best, level) => (passes(level) ? level : best), 2)
}

/** Pure assessment of one observation session. Video metadata cannot increase a grade. */
export function grade(input: Assessment): Grade {
  const { observer, games, ratings, tests } = input
  const missing: string[] = []
  const reasons: string[] = []
  const scores: { skill: Skill; score: number }[] = []
  for (const skill of skills) {
    const score = ratings?.[skill.id]
    if (score !== undefined && levels.some((level) => level === score)) {
      scores.push({ skill, score })
    } else {
      missing.push(skill.label)
    }
  }
  const covered = scores.length
  if (!Number.isSafeInteger(games) || games < 0) reasons.push('實戰局數請填 0 或正整數。')
  if (observer !== 'self' && observer !== 'coach') reasons.push('請選擇自評或教練觀察。')
  if (
    input.format !== undefined &&
    (typeof input.format !== 'string' || !Object.hasOwn(formatLabels, input.format))
  )
    reasons.push('請選擇單打、雙打或未註明。')
  const results: { id: SkillId; label: string; hits: number }[] = []
  for (const test of tenBallTests) {
    const hits = tests?.[test.id]
    if (hits === undefined) continue
    if (Number.isInteger(hits) && hits >= 0 && hits <= 10) {
      results.push({ id: test.skill, label: test.label, hits })
    } else {
      reasons.push(`${test.label}成功球數請填 0 到 10 的整數，未測請留空。`)
    }
  }
  const error = reasons[0]
  if (missing.length) reasons.push(`還需觀察${missing.join('、')}。未觀察的項目請留空。`)
  if (reasons.length) {
    return {
      level: null,
      label: '待評估',
      confidence: '不足',
      covered,
      missing,
      reasons,
      priorities: [],
      next: error ?? `尚有 ${missing.length} 項未評，可從「${missing[0]}」開始。`,
    }
  }

  // The six-of-eight, strategy and weakest-skill checks are local coaching rules.
  const observed = highest(
    (level) =>
      ratings.strategy! >= level &&
      scores.every(({ score }) => score >= level - 0.5) &&
      scores.filter(({ score }) => score >= level).length >= (level === 5 ? 8 : 6),
  )
  const hits = Math.min(10, ...results.map((result) => result.hits))
  const level = highest((candidate) => candidate <= observed && hits >= minimumHits[candidate])
  const reached = scores.filter(({ score }) => score >= observed).length
  reasons.push('至少六項達級，含站位與戰術，其他項目最多落後半級。5.0 須八項全達標。')
  reasons.push(
    reached === skills.length
      ? `八項觀察均達 ${observed.toFixed(1)} 以上。`
      : `${reached} 項達 ${observed.toFixed(1)} 以上，含站位與戰術，其餘差半級。`,
  )
  const limiting = results.filter((result) => result.hits === hits && level < observed)
  if (limiting.length) {
    const names = limiting.map((result) => result.label).join('、')
    reasons.push(`${names}成功 ${hits}/10，本次估級上限為 ${level.toFixed(1)}，建議複測。`)
  }
  if (results.length < tenBallTests.length) {
    reasons.push(`十球測試完成 ${results.length}/5 組，缺少的組別尚未驗證。`)
  } else if (!limiting.length) {
    reasons.push(`十球測試全部完成，最低一組成功 ${hits}/10。`)
  }
  const source = observer === 'coach' ? '教練觀察' : '球員自評'
  reasons.push(
    games ? `${source}共 ${games} 局，未校正對手強度。` : `${source}尚無完整實戰，請以比賽回合複核。`,
  )
  const preliminary = games === 0 || results.length < tenBallTests.length || observed - level >= 1
  const confidence = preliminary ? '初步' : observer === 'coach' && games >= 3 ? '較充分' : '中等'
  const lowest = Math.min(...scores.map(({ score }) => score))
  const weak = scores.filter(({ score }) => score === lowest).map(({ skill }) => skill)
  let priorities: SkillId[]
  let next: string
  if (limiting.length) {
    priorities = [...new Set(limiting.map((result) => result.id))].slice(0, 2)
    const target = levels[levels.indexOf(level) + 1]!
    next = `先複測${limiting.map((result) => result.label).join('、')}。要達 ${target.toFixed(1)}，每組至少成功 ${minimumHits[target]}/10。`
  } else if (level === 5) {
    priorities = []
    next = preliminary
      ? '請完成五組十球測試，並請教練觀察完整實戰，確認高壓下的表現。'
      : '已達本量表上限。請與教練複盤不同對手的完整比賽，確認受壓下的選球。'
  } else if (weak.length === skills.length) {
    priorities = [...practicePairs[level]]
    const pair = skills.filter((skill) => priorities.includes(skill.id)).map((skill) => skill.label)
    next = `八項觀察在同一級。可搭配練習「${pair.join('」和「')}」，再回到完整回合中檢查穩定度。`
  } else {
    // A lagging strategy rating blocks progression even if the other seven skills pass.
    const focus = weak.find((skill) => skill.id === 'strategy') ?? weak[0]!
    priorities = [...new Set([focus.id, ...weak.map((skill) => skill.id)])].slice(0, 2)
    const target = levels.findIndex((candidate) => candidate > lowest)
    next = `${focus.label}下次觀察目標為 ${levels[target]!.toFixed(1)}，${focus.anchors[target]}。`
  }
  return { level, label: labels[level], confidence, covered, missing, reasons, priorities, next }
}
