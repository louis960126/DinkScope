import { TurnPlane } from './StrokeGuide'
import type { Comparison } from './formComparison'
import type { Hand } from './motion'
import type { SwingReport } from './strokeReference'
import type { TurnView } from './torsoTurn'
import './turnComparison.css'

type Props = {
  hand: Hand
  report: SwingReport
  reference?: Comparison
  at?: number
  onTurn?: (time: number) => void
}

// The depth component is normalized to unit length. Positive means
// non-paddle side nearer, the reverse of the illustrated athlete's turn.
// Both rows use the current player's hand for a consistent screen direction.
function Diagram({ view, hand }: { view: TurnView; hand: Hand }) {
  const angle = (s: number) => -Math.asin(Math.max(-1, Math.min(1, s)))
  const leading =
    Math.abs(view.shoulder) < 0.4 ? '' : view.shoulder > 0 ? '沒拿拍的肩膀靠前' : '拿拍的肩膀靠前'
  return (
    <svg
      viewBox="-39 -39 78 78"
      role="img"
      aria-label={view.phase + '肩髖估計' + (leading ? '，' + leading : '')}
    >
      <TurnPlane turn={angle(view.shoulder)} pelvis={angle(view.hip)} left={hand === 'left'} />
    </svg>
  )
}
export function TurnComparison({ hand, report, reference, at, onTurn }: Props) {
  const current = report.turn?.views
  const other = reference?.report.turn?.views
  if (!current) return reference ? <small>這拍沒有完整的肩髖資料，僅對照手腕。</small> : null
  return (
    <section className="tc" aria-label="肩髖俯視對照">
      <div className="tc-key">
        <b>俯視估計</b>
        <span>肩線</span>
        <span>髖線</span>
      </div>
      <div className="tc-pair">
        <strong>這一拍</strong>
        {current.map((view) =>
          onTurn ? (
            <button
              type="button"
              key={view.phase}
              aria-label={'看' + view.phase + '時的肩髖'}
              aria-current={at !== undefined && Math.abs(at - view.t) < 0.001 ? 'true' : undefined}
              onClick={() => onTurn(view.t)}
            >
              <Diagram hand={hand} view={view} />
              <span>
                {view.phase} <time>{view.t.toFixed(2)} 秒</time>
              </span>
            </button>
          ) : (
            <div key={view.phase}>
              <Diagram hand={hand} view={view} />
              <span>{view.phase}</span>
            </div>
          ),
        )}
      </div>
      {reference &&
        (other ? (
          <div className="tc-pair tc-other">
            <strong>
              對照
              <br />第 {reference.number} 拍
            </strong>
            {other.map((view) => (
              <div key={view.phase}>
                <Diagram hand={hand} view={view} />
                <span>{view.phase}</span>
              </div>
            ))}
          </div>
        ) : (
          <small>對照拍沒有完整的肩髖資料，僅對照手腕。</small>
        ))}
      <small>下方朝向鏡頭。白圈標出較靠前的肩膀。{onTurn && '點上方動作可回看片段。'}</small>
      {reference && other && (
        <small>
          兩拍各取同階段較穩定的畫面。{reference.hand !== hand ? '已依這拍的持拍手翻轉對照圖。' : ''}
          角度僅供參考。
        </small>
      )}
    </section>
  )
}
