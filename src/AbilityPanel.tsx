import { ChevronDown, Plus, Timer, PencilLine } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatLabels, formatOf, minimumHits, type SkillId } from './grading'
import { previousAbility, skillProfile } from './ability'
import { dateLabel, timeLabel, type Evaluation } from './data'
import type { Actions } from './ui'
import { matchAbility } from './matchAbility'
import type { MatchPlayer } from './matchSkill'
import type { MatchFormat } from './matchTypes'
import './ability.css'

type Add = Actions['add']
function Item({
  label,
  score,
  max,
  delta,
  detail,
  children,
}: {
  label: string
  score: number | null
  max: 5 | 100
  delta?: number | null
  detail?: string
  children: ReactNode
}) {
  return (
    <details className="ab-row">
      <summary>
        <span className="ab-info">
          <b>{label}</b>
          {detail && <small>{detail}</small>}
        </span>
        <span className="ab-track" aria-hidden="true">
          {score !== null && <i style={{ width: (score / max) * 100 + '%' }} />}
        </span>
        <span className="ab-score">
          <span className={'ab-value' + (score === null ? ' pending' : '')}>
            {score === null ? '待觀察' : max === 5 ? score.toFixed(1) : score + ' 分'}
          </span>
          {delta != null && (
            <small className={delta > 0 ? 'up' : delta < 0 ? 'down' : ''} aria-label="與上次差異">
              {delta === 0 ? '持平' : (delta > 0 ? '+' : '') + delta.toFixed(1)}
            </small>
          )}
        </span>
        <ChevronDown size={15} aria-hidden />
      </summary>
      <div className="ab-detail">{children}</div>
    </details>
  )
}

export function AssessmentAbilities({
  a,
  records,
  add,
  edit,
}: {
  a: Evaluation
  records: readonly Evaluation[]
  add: Add
  edit: (id: SkillId) => void
}) {
  const prev = previousAbility(a, records)
  const rows = skillProfile(a, prev)
  const mode = formatOf(a)
  return (
    <section id="ability-panel" className="ab-block ab-manual" tabIndex={-1} aria-label="八項技能分項評分">
      <h3>綜合能力分項評分</h3>
      <small>
        {a.observer === 'coach' ? '教練觀察' : '球員自評'}　{formatLabels[mode]}　2.0 至 5.0 級
      </small>
      <small>
        {prev
          ? '對照 ' + dateLabel(prev.date) + ' 同賽制、同評估方式的上一筆。'
          : '展開各項可查看評分依據和下次目標。'}
      </small>
      {rows.map((row) => (
        <Item key={row.id} label={row.label} score={row.level} max={5} delta={row.change}>
          <p>
            <b>{row.level === null ? '觀察重點' : '目前表現'}</b>　{row.basis}
          </p>
          {row.next !== null ? (
            <p>
              <b>下次目標 {row.next.toFixed(1)}</b>　{row.target}
            </p>
          ) : row.level === 5 ? (
            <p>已達量表上限，請換對手或情境再驗證。</p>
          ) : null}
          {row.tests.map((test) => (
            <p key={test.label}>
              <b>{test.label}十球測試</b>　{test.hits === null ? '未測' : test.hits + '/10'}
              {test.below && row.level !== null && (
                <span className="ab-caution">　低於觀察等級門檻 {minimumHits[row.level]}/10，請複測。</span>
              )}
            </p>
          ))}
          <p>
            <b>練習</b>　{row.drill}
          </p>
          <div className="between wrap">
            <button className="link" onClick={() => edit(row.id)}>
              <PencilLine />
              回到評分
            </button>
            <button
              className="link"
              onClick={() =>
                add((mode === 'unspecified' ? '' : formatLabels[mode] + ' ') + row.label, row.drill)
              }
            >
              <Plus />
              加入訓練計畫
            </button>
          </div>
        </Item>
      ))}
      <small>各項顯示觀察等級。整體估級另考慮站位、弱項與十球測試。待觀察項目不計為零。</small>
    </section>
  )
}

export function VideoAbilities({
  p,
  format,
  retimed,
  name,
  add,
  seek,
}: {
  p: MatchPlayer
  format: MatchFormat
  retimed: boolean
  name: string
  add: Add
  seek: (t: number) => void
}) {
  const rows = matchAbility(p, format, retimed)
  return (
    <section className="ab-block ab-match" aria-label={name + ' 影片分項評分'}>
      <div className="between wrap">
        <h3>實戰分項評分</h3>
        <small>{rows.filter((r) => r.score !== null).length} / 4 項</small>
      </div>
      <small>
        {retimed
          ? '原速未確認，暫停分項評分。'
          : '每項以符合條件的比例換算為百分制。展開查看依據及建議練習。'}
      </small>
      {rows.map((row) => (
        <Item
          key={row.id}
          label={row.label}
          score={row.score}
          max={100}
          detail={!retimed && row.n ? '符合 ' + row.yes + ' / ' + row.n + ' 拍' : undefined}
        >
          <p>
            <b>判讀方式</b>　{row.detail}
          </p>
          {row.reason && <p className="ab-caution">{row.reason}</p>}
          <p>
            <b>練習</b>　{row.drill}
          </p>
          <div className="between wrap">
            {row.time !== undefined && (
              <button className="link" onClick={() => seek(row.time!)}>
                <Timer />
                回看 {timeLabel(row.time)}
              </button>
            )}
            <button className="link" onClick={() => add(name + ' ' + row.label, row.drill)}>
              <Plus />
              加入訓練計畫
            </button>
          </div>
        </Item>
      ))}
      <small>僅反映本段可判的表現。每項樣本不同，請連同拍數判讀，勿直接平均為球員等級。</small>
    </section>
  )
}
