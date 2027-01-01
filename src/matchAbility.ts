import type { MatchMetric, MatchPlayer } from './matchSkill'
import type { MatchFormat } from './matchTypes'

export type AbilityRow = {
  id: 'consistency' | 'placement' | 'recovery' | 'pressure'
  label: string
  /** Rounded share of eligible observations, independent of the level rubric. */
  score: number | null
  yes: number
  n: number
  min: number
  detail: string
  drill: string
  time?: number
  reason?: string
}

type Rule = Pick<AbilityRow, 'id' | 'label' | 'min' | 'detail' | 'drill'> & { source: string }

function rules(format: MatchFormat): Rule[] {
  const doubles = format === 'doubles'
  return [
    {
      id: 'consistency',
      label: '回球穩定性',
      source: '可判回球',
      min: 4,
      detail: '在可判結果的擊球中，對手接續回擊或球明確落在對場內即算符合。結果不明的球不列入。',
      drill: '和搭檔直線對打 10 球，維持相同節奏，記錄最長連續回球拍數。',
    },
    {
      id: 'placement',
      label: '深短及邊路落點',
      source: '深、短或邊路落點',
      min: 2,
      detail:
        '第一落點在對側場內的深區、非截擊區或邊路即算符合，每拍只計一次。分母含可判出界，無法得知原先瞄準的目標。',
      drill: '在底線前與非截擊區各放一個目標，交替打深球和短球各 5 次，分開記錄命中次數。',
    },
    {
      id: 'recovery',
      label: doubles ? '雙打隊形' : '單打回位',
      source: doubles ? '回擊後隊形' : '回擊後回位',
      min: 2,
      detail: doubles
        ? '排除發球候選。對手下次觸球時，本人與搭檔前後差約 1.52 m 內、橫距約 1.22 至 4.27 m 即算符合。接發分工會影響比例。'
        : '排除發球候選。對手下次觸球時，本人已在中線左右約 1.22 m 內，或向中線收回至少約 0.61 m 即算符合。',
      drill: doubles
        ? '和搭檔並排接 10 次左右交替來球。回球後一起橫移，在對手觸球時停格核對兩人間距。'
        : '請搭檔交替送 10 球到兩側。每次回擊後向中路收步，在搭檔觸球時檢查回位。',
    },
    {
      id: 'pressure',
      label: '快球或移位後回球',
      source: '快球或移位後回球',
      min: 2,
      detail:
        '前後拍相隔不超過 0.55 秒、來球偏邊或本人橫移至少約 1.22 m 時，計算可判回球中由對手續打或落在對場內的比例。',
      drill: '請搭檔左右交替送 10 球。以小幅拉拍擋回中路，記錄移位後仍落在場內的球數。',
    },
  ]
}

// matchSkill currently exposes counts only through pct(). Accept its exact
// representation, including the displayed percentage, or withhold the score.
function counts(metric: MatchMetric, hits: number) {
  const { value } = metric
  if (typeof value !== 'string') return
  const parsed = /^(0|[1-9]\d?|100)%（(0|[1-9]\d{0,13})／([1-9]\d{0,13})）$/.exec(value)
  if (!parsed || parsed[0] !== value) return
  const yes = Number(parsed[2])
  const n = Number(parsed[3])
  if (yes > n || !Number.isSafeInteger(hits) || n > hits || !Number.isSafeInteger(yes * 100)) return
  const percent = Math.round((yes * 100) / n)
  if (percent !== Number(parsed[1])) return
  return { yes, n, percent }
}

export function matchAbility(p: MatchPlayer, format: MatchFormat, retimed: boolean): AbilityRow[] {
  const metrics = Array.isArray(p.metrics) ? p.metrics : []
  return rules(format).map(({ source, ...rule }) => {
    const found = metrics.filter((metric) => metric?.label === source)
    const metric = found.length === 1 ? found[0] : undefined
    const sample = metric && counts(metric, p.hits)
    const row: AbilityRow = { ...rule, score: null, yes: sample?.yes ?? 0, n: sample?.n ?? 0 }
    if (sample && metric?.time !== undefined && Number.isFinite(metric.time) && metric.time >= 0)
      row.time = metric.time
    if (retimed) row.reason = '原速未確認，請使用原速影片重新分析。'
    else if (!Number.isSafeInteger(p.rallies) || p.rallies < 2 || p.rallies > p.hits)
      row.reason = '本人需參與至少 2 段可核對的交換。'
    else if (found.length > 1) row.reason = '同一指標重複出現，請重新分析。'
    else if (!metric || metric.value === '缺測')
      row.reason = '尚無本項可判拍次，至少需要 ' + rule.min + ' 拍。'
    else if (!sample) row.reason = '本項比例或拍數無法核對，請重新分析。'
    else if (sample.n < rule.min) row.reason = '本項可判 ' + sample.n + ' 拍，至少需要 ' + rule.min + ' 拍。'
    else row.score = sample.percent
    return row
  })
}

export function matchAbilityText(p: MatchPlayer, format: MatchFormat, retimed: boolean): string {
  const who = (p.id <= 2 ? 'A' : 'B') + (p.id % 2 ? '1' : '2')
  return [
    '能力分項 · ' + who + ' · ' + (format === 'doubles' ? '雙打' : '單打'),
    '各項顯示本片符合拍數占可判拍數的百分比，四捨五入至整數。須參與至少 2 段交換，各項分母不同，不能換算為等級或排名。',
    ...matchAbility(p, format, retimed).flatMap((row) => [
      '',
      row.label +
        ' · ' +
        (row.score === null ? '待觀察' : row.score + '%') +
        (row.n ? '（符合 ' + row.yes + '／可判 ' + row.n + ' 拍）' : '') +
        (row.time === undefined ? '' : ' · 回看 ' + row.time.toFixed(3) + ' 秒'),
      ...(row.reason ? [row.reason] : []),
      row.detail,
      '建議練習　' + row.drill,
    ]),
  ].join('\n')
}
