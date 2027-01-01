import type { LiveFrame } from './liveCamera'
import { Check, ArrowUpRight, Info } from 'lucide-react'
import { coachCues } from './coachCues'
import { turnLessons } from './torsoTurn'
import {
  formRules,
  readyBand,
  stanceBand,
  isDink,
  type Arm,
  type FormStroke,
  type SwingReport,
  pct,
} from './strokeReference'
import type { FormStats, StrokeGuidance } from './strokeCoach'
import './formReview.css'

export const formSetup = '正面拍一人，雙肩、手肘、手腕和髖部入鏡。'
export const fullSetup = '正面拍一人，從肩膀到雙腳都要入鏡。'
const widthBand = stanceBand.low.toFixed(2) + '–' + stanceBand.high.toFixed(2)
export function StanceChoice({
  value,
  disabled,
  onChange,
}: {
  value: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="fr-stance">
      <input
        type="checkbox"
        aria-label="檢查預備站距"
        checked={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        檢查預備站距
        <small>{value ? '雙腳比肩膀略寬。預備和回位時才檢查。' : '全身入鏡時可開啟，近拍可略過。'}</small>
      </span>
      <svg viewBox="0 0 60 70" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 15V58M46 15V58" opacity=".45" strokeDasharray="3 3" />
          <path
            d="M30 15V35M15 15H45M21 35H39M15 15L9 29L24 24M45 15L51 29L36 24"
            strokeWidth="5"
            opacity=".6"
          />
          <path d="M21 35L15 47L10 58H6M39 35L45 47L50 58H54" strokeWidth="4" />
          <path d="M10 65H50M10 63V67M50 63V67" strokeWidth="2" />
        </g>
        <circle fill="currentColor" cx="30" cy="6" r="5" />
      </svg>
    </label>
  )
}
const phases = { setup: '預備檢查', ready: '準備就緒', load: '拉拍中', send: '送拍中', recover: '回位中' }
export function formPrompt(g: StrokeGuidance) {
  if (g.action) return coachCues[g.action]
  const { form: f } = g
  if (f.count) return coachCues[f.count]
  if (f.feedback) return coachCues[f.feedback]
  if (!f.started) return '手放身前，停穩等口令'
  if (g.cue) return coachCues[g.cue]
  if (f.waitingForCount) return '手回到身前，等下一拍口令'
  if (f.stage === 'ready') return '準備好了，可以揮拍'
  if (f.stage === 'recover') return '回到身前，準備下一拍'
  return phases[f.stage]
}

export function ReferenceOverlay({ arm, form }: { arm: Arm; form: FormStats }) {
  const { origin, scale, sign } = arm
  const x = (v: number) => origin.x + sign * v * scale
  const y = (v: number) => origin.y - v * scale
  const showing = form.stage !== 'send' && form.stage !== 'load'
  const legs = showing && arm.stance?.legs
  return (
    <>
      {showing && (
        <rect
          x={origin.x - readyBand.side * scale}
          y={y(readyBand.high)}
          width={scale * readyBand.side * 2}
          height={(readyBand.high - readyBand.low) * scale}
          rx="6"
          fill="#87ffe5"
          fillOpacity=".11"
          stroke="#87ffe5"
          strokeWidth="2"
          strokeDasharray="5 4"
        />
      )}
      {arm.axes &&
        (['shoulders', 'hips'] as const).map((key) => {
          const [a, b] = arm.axes![key]
          const color = key === 'shoulders' ? '#64e8e0' : '#ffc171'
          return (
            <g key={key} data-axis={key} strokeLinecap="round">
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#071912" opacity=".65" strokeWidth="5" />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth="2.5" />
              {[a, b].map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r="3.5" fill={color} stroke="#0b2526" />
              ))}
            </g>
          )
        })}
      {legs && (
        <g
          stroke={arm.stance?.fault ? '#ffc975' : '#87ffe5'}
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
        >
          {legs.map((leg, i) => (
            <g key={i}>
              <polyline points={leg.map((p) => p.x + ',' + p.y).join(' ')} />
              {leg.map((p, j) => (
                <circle key={j} cx={p.x} cy={p.y} r="4" fill="#102626" />
              ))}
            </g>
          ))}
          <line
            x1={legs[0][2].x}
            x2={legs[1][2].x}
            y1={legs[0][2].y}
            y2={legs[1][2].y}
            strokeDasharray="4 6"
            strokeWidth="2"
          />
        </g>
      )}
      {form.trail.length > 1 && (
        <polyline
          points={form.trail.map((p) => x(p.x) + ',' + y(p.y)).join(' ')}
          fill="none"
          stroke="#ffd37f"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
    </>
  )
}

export function Tracking({
  frame,
}: {
  frame: Pick<LiveFrame, 'width' | 'height' | 'reading' | 'guidance' | 'form'>
}) {
  if (!('points' in frame.reading)) return null
  const { points } = frame.reading
  const color = frame.guidance.status === 'correct' ? '#ffc975' : '#c0f65a'
  return (
    <svg viewBox={'0 0 ' + frame.width + ' ' + frame.height} aria-hidden="true">
      {frame.form && <ReferenceOverlay arm={frame.reading as Arm} form={frame.form} />}
      <polyline
        stroke="#091d1c"
        strokeWidth="6"
        opacity=".62"
        fill="none"
        points={points.map((p) => p.x + ',' + p.y).join(' ')}
      />
      <polyline
        stroke={color}
        strokeWidth="3"
        fill="none"
        points={points.map((p) => p.x + ',' + p.y).join(' ')}
      />
      {points.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={5} fill={color} stroke="#0e2c25" strokeWidth="2" />
      ))}
    </svg>
  )
}
export function reportTitle(report: SwingReport) {
  if (report.fix) return coachCues[report.fix]
  if (!report.turn || report.turn.kind === 'unknown') return '這一拍手腕符合參考'
  return '這一拍符合本組觀察項目'
}
export function TurnNote({ report }: { report: SwingReport }) {
  const turn = report.turn
  if (!turn) return null
  return (
    <div className="fr-turn" data-turn={turn.kind}>
      <strong>{turn.title}</strong>
      <p>{turn.detail}</p>
    </div>
  )
}
export function FormTable({ report }: { report: SwingReport }) {
  return (
    <div className="fr-checks">
      <div>
        <small>比對項目</small>
        <small>本次</small>
        <small>教學參考</small>
      </div>
      {report.stanceRatio !== undefined && (
        <div>
          <span>
            <Check />
            站距／肩寬
          </span>
          <b>{report.stanceRatio.toFixed(2)}</b>
          <span>{widthBand}</span>
        </div>
      )}
      {report.checks.map((c) => (
        <div key={c.label} className={c.fix ? 'fr-fix' : ''}>
          <span>
            {c.fix ? <ArrowUpRight /> : <Check />}
            {c.label}
          </span>
          <b>{c.observed}</b>
          <span>{c.target}</span>
        </div>
      ))}
    </div>
  )
}
export function FormStatsPanel({ data, done }: { data?: FormStats; done: boolean }) {
  return (
    <div className="lc-numbers">
      <div>
        <small>{done ? '未列入' : '階段'}</small>
        <strong>{done ? (data?.missed ?? 0) + ' 段' : phases[data?.stage ?? 'setup']}</strong>
      </div>
      <div>
        <small>已比對</small>
        <strong>{data?.attempts ?? 0} 次</strong>
      </div>
      <div>
        <small>無修正提示</small>
        <strong>{data?.clean ?? 0} 次</strong>
      </div>
    </div>
  )
}
export function FormResults({ data }: { data?: FormStats }) {
  const last = data?.latest
  return (
    <div className="fr-details">
      {last ? (
        <>
          <small>最近一次完整揮拍</small>
          <h3 className={last.fix ? 'fr-fix' : ''}>{reportTitle(last)}</h3>
          <TurnNote report={last} />
          <FormTable report={last} />
          <small>肩到髖為 100%，髖部為高度零點。數字描述手腕位置與移動幅度，並非得分。</small>
        </>
      ) : (
        <p>先把持拍手放進青色框，等口令或畫面提示再揮拍。每次送拍後回到框內，稍停再練下一拍。</p>
      )}
      {data?.missed ? <small>另有 {data.missed} 段動作未列入比對。</small> : null}
    </div>
  )
}
export function FormCriteria({ stroke }: { stroke: FormStroke }) {
  const { drive, serve, dink } = formRules
  return (
    <details className="fr-info">
      <summary>
        <Info size={16} />
        怎麼比對標準動作？
      </summary>
      <p>
        <strong>身體要轉多少？</strong> {turnLessons[stroke]}
      </p>
      <p>
        藍綠線連接兩肩，橘線連接兩側髖部。單鏡頭以左右深度與畫面寬度的變化估計轉身，無法精準量到角度。站得太側、身體被遮住或畫面不穩，這一項就先不判讀。
      </p>
      <p>
        以肩膀中點到髖部中點的距離當作 100%。髖部為高度零點，手腕高於髖部為正值。預備時手腕高度在{' '}
        {pct(readyBand.low)} 至 {pct(readyBand.high)} 之間，左右離身體中線不超過 {pct(readyBand.side)}
        。不論第一個姿勢如何，這些範圍都相同。
      </p>
      <p>
        {stroke === 'serve'
          ? '本組練正手下手發球，採截擊式發球，球不落地就打。從身前或持拍側拉拍。起手高度在髖部上方 ' +
            pct(serve.maxStart) +
            ' 以內或更低，手腕上揮至少 ' +
            pct(serve.lift) +
            '。不適用於先落地再擊球的發球方式。'
          : stroke === 'dink' || stroke === 'backDink'
            ? (stroke === 'backDink'
                ? '單手反手直線短推練習。從身前或非持拍側開始，'
                : '正手直線短推練習。從身前或持拍側開始，') +
              '側向拉拍離身體中線不超過 ' +
              pct(dink.width) +
              '，手腕上提至少 ' +
              pct(dink.lift) +
              '，收拍高度不超過 ' +
              pct(dink.finish) +
              '。'
            : '低球抽球練習。拉拍到' +
              (stroke === 'forehand' ? '持拍側' : '非持拍側') +
              '，離身體中線至少 ' +
              pct(drive.side) +
              '，拉拍低點不高於 ' +
              pct(drive.maxStart) +
              '，手腕再上提至少 ' +
              pct(drive.lift) +
              '。'}
      </p>
      {isDink(stroke) && (
        <p>
          選用「檢查預備站距」時，請固定手機、原地慢練。用正面畫面中的兩腳踝水平距離除以肩寬，預備和回位以{' '}
          {widthBand} 倍為試練範圍。大幅橫移的片段可能不列入比對。
        </p>
      )}
      <p>
        方向參照 USA Pickleball 的基礎擊球與強力發球教學。數字是 DinkScope
        為正面慢練設定的試用範圍，未經教練群校準。系統比對手腕路徑並觀察肩髖，無法確認拍面、觸球、發球是否合法或整套動作是否正確。
      </p>
    </details>
  )
}
