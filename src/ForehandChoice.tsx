import { useState } from 'react'
import { formTips, type FormStroke } from './strokeReference'
import { stanceNames, type ForehandStance } from './forehandStance'
import './forehandChoice.css'

export function useForehandStance() {
  return useState<ForehandStance>('open')
}

export function forehandTip(
  stroke: FormStroke,
  stage: number,
  hand: 'left' | 'right',
  stance: ForehandStance,
) {
  if (stroke !== 'forehand' || stage === 0) return formTips[stroke][stage]
  const front = hand === 'right' ? '左' : '右'
  const paddle = hand === 'right' ? '右' : '左'
  if (stance === 'step') {
    if (stage === 1) return `轉肩拉拍，${front}肩朝向來球，準備用${front}腳往前跨。`
    if (stage === 2) return `${front}腳往前踏穩，重心往前移，在身體${paddle}前方擊球。`
    return '順著重心往前上方送拍，後腳自然跟上，再回到預備位置。'
  }
  if (stage === 1) return `雙腳左右分開，重心移到${paddle}腳，拉拍時肩膀和髖部一起轉。`
  if (stage === 2) return `雙腳保持間距，轉身迎球，在身體${paddle}前方擊球。`
  return '往前上方送拍，身體順勢轉回，保持平衡再回位。'
}

type Props = {
  value: ForehandStance
  onChange: (value: ForehandStance) => void
}
export function ForehandChoice({ value, onChange }: Props) {
  return (
    <div className="forehand-choice">
      <div className="fh-content">
        <div className="fh-switch" role="group" aria-label="正手站姿">
          <span>站姿示範</span>
          {(['open', 'step'] as const).map((stance) => (
            <button
              type="button"
              key={stance}
              aria-pressed={value === stance}
              onClick={() => {
                if (value !== stance) onChange(stance)
              }}
            >
              {stanceNames[stance]}
            </button>
          ))}
        </div>
        <p aria-live="polite">
          {value === 'open' ? '雙腳左右分開，轉身迎球。' : '沒拿拍那側的腳往前跨，重心向前移。'}
        </p>
      </div>
    </div>
  )
}
