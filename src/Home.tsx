import { useState } from 'react'
import {
  Upload,
  ScanLine,
  LockKeyhole,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  Video,
  BookOpen,
  Trophy,
  History,
  Film,
  UsersRound,
  PersonStanding,
  ArrowRight,
  Headphones,
} from 'lucide-react'
import { strokeLabels, type Stroke } from './motion'
import { grade, formatOf, formatLabels } from './grading'
import { ClipRow, Radar } from './Pages'
import type { Actions } from './ui'
const shots: Record<Stroke, [string, string, string, string, string]> = {
  serve: [
    'SERVE',
    '#85ef9f',
    'M37 89 Q82 -4 145 27',
    '145,27',
    '站在底線後方發球。從預備姿勢開始錄，拍到揮拍和回位。',
  ],
  drive: [
    'DRIVE',
    '#76c8ff',
    'M21 72 Q96 22 161 33',
    '161,33',
    '在底線側面架好相機，讓持拍手靠鏡頭，拍到拉拍、向前揮拍及收拍。',
  ],
  dink: [
    'DINK',
    '#ffc174',
    'M62 63 Q98 -9 137 53',
    '137,53',
    '在非截擊區外，從側面錄下連續兩三次低球，保留手腕、膝蓋和腳步。',
  ],
  volley: [
    'VOLLEY',
    '#bba0ff',
    'M46 39 Q106 6 163 46',
    '163,46',
    '在網前拍攝分腿墊步、擋球與回位。請把雙手及拍面留在畫面內。',
  ],
  drop: [
    'DROP',
    '#68dddd',
    'M24 83 Q78 -23 141 54',
    '141,54',
    '從底線練習第三拍放小球，拍到揮拍和擊球後是否跟進。',
  ],
  overhead: [
    'OVERHEAD',
    '#ff8e85',
    'M42 11 L163 64',
    '42,11',
    '讓鏡頭保留頭頂空間，直到完成揮拍並回穩為止。',
  ],
  footwork: [
    'FOOTWORK',
    '#c0ed70',
    'M40 78 L82 42 L128 69 L155 38',
    '128,69',
    '從正面或背面錄下左右移動和回位，保留場地邊線與雙腳。',
  ],
}
export function tip(s: Stroke) {
  return shots[s][4]
}
function Court({ stroke }: { stroke: Stroke }) {
  const [, color, path, pos] = shots[stroke]
  const [x, y] = pos.split(',')
  const id = 'court' + stroke
  return (
    <svg className="court" aria-hidden="true" viewBox="0 0 185 110">
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2=".8" y2=".1">
          <stop stopColor={color} stopOpacity=".04" />
          <stop offset="1" stopColor={color} stopOpacity=".38" />
        </linearGradient>
        <pattern id={id + 'net'} width="3" height="3" patternUnits="userSpaceOnUse">
          <path d="M0 3V0H3" fill="none" stroke={color} strokeWidth=".6" />
        </pattern>
        <radialGradient id={id + 'ball'} cx=".32" cy=".24" r=".8">
          <stop stopColor="#fff" />
          <stop offset=".36" stopColor={color} />
          <stop offset="1" stopColor={color} stopOpacity=".52" />
        </radialGradient>
      </defs>
      <g transform="matrix(.76 -.24 .7 .38 -18 62)" stroke={color} strokeWidth="1.6" strokeLinejoin="round">
        <rect width="196" height="107" fill={'url(#' + id + ')'} strokeOpacity=".77" />
        <path d="M68 0H128V107H68Z" fill={color} fillOpacity=".18" strokeOpacity=".7" />
        <path d="M0 53.5H68M128 53.5H196" strokeOpacity=".65" />
      </g>
      <path d="M52 35L136 80V59L52 14Z" fill="#0b141b" opacity=".92" />
      <path d="M52 35L136 80V59L52 14Z" fill={'url(#' + id + 'net)'} stroke={color} strokeOpacity=".5" />
      <path d="M52 37V13L136 58V82" stroke={color} strokeWidth="1.8" fill="none" />
      <path d={path} fill="none" stroke={color} strokeWidth="2" strokeDasharray="4 4" strokeLinecap="round" />
      <g transform={'translate(' + x + ' ' + y + ')'}>
        <circle r="15" fill={color} opacity=".1" />
        <circle r="8" fill={'url(#' + id + 'ball)'} />
        {[
          [0, 0],
          [5, -2],
          [-4, -3],
          [-3, 4],
          [3, 4],
          [1, -5],
        ].map(([a, b]) => (
          <circle key={a} cx={a} cy={b} r="1.3" fill="#081817" opacity=".7" />
        ))}
      </g>
    </svg>
  )
}
function HeroArt() {
  const points = [
    [1402, 251],
    [1284, 344],
    [1194, 399],
    [1619, 417],
    [1377, 423],
    [1202, 635],
    [1783, 509],
    [1892, 603],
    [1683, 134],
    [1790, 158],
    [1867, 204],
  ]
  return (
    <div className="heroart" aria-hidden="true">
      <img src="./player.webp" alt="" />
      <svg viewBox="0 0 2022 778" fill="none">
        <g stroke="#c0f65a" strokeWidth="4" strokeLinejoin="round">
          <path
            d="M1194 399L1284 344L1402 251L1619 417L1377 423L1202 635M1619 417L1783 509L1892 603M1402 251L1683 134L1790 158L1867 204"
            opacity=".84"
          />
          <path d="M1683 134L1619 417" opacity=".65" strokeDasharray="10 9" />
          <path d="M1304 517Q1348 555 1474 540" strokeDasharray="8 10" opacity=".8" />
          {points.map(([x, y]) => (
            <g key={x}>
              <circle cx={x} cy={y} r="18" fill="#152500" opacity=".4" />
              <circle cx={x} cy={y} r="9" fill="#c0f65a" stroke="white" strokeWidth="3" />
            </g>
          ))}
        </g>
      </svg>
    </div>
  )
}
export function Home({
  actions,
  choose,
  pick,
  guide,
  record,
}: {
  actions: Actions
  choose: (s: Stroke) => void
  pick: () => void
  guide: () => void
  record?: () => void
}) {
  const [offset, setOffset] = useState(0)
  const { data, evaluate, go } = actions
  const latest = data.grades.find((a) => grade(a).level !== null) ?? data.grades[0]
  const g = latest && grade(latest)
  const all = Object.keys(shots) as Stroke[]
  return (
    <div className="home">
      <section className="hero">
        <HeroArt />
        <div className="herotext">
          <div className="eyebrow">
            <ScanLine size={18} /> AI 影像教練
          </div>
          <h1>匹克球動作分析</h1>
          <p>從影片看懂揮拍與步法，找到下一次練習的重點。</p>
          <div className="row wrap">
            <button className="btn primary big" onClick={pick}>
              <Upload />
              匯入影片
            </button>
            {record ? (
              <button className="btn glass big" onClick={record}>
                <Video />
                錄影
              </button>
            ) : (
              <button className="btn glass big" onClick={guide}>
                <BookOpen />
                拍攝指南
              </button>
            )}
          </div>
          <div className="privacy">
            <LockKeyhole size={14} />
            影片在本機分析，無需上傳
          </div>
        </div>
      </section>
      <button className="live-link" aria-label="動作練習" onClick={() => actions.go('live')}>
        <span className="live-link-icon">
          <Headphones />
        </span>
        <span>
          <b>動作練習</b>
          <small>四拍跟練 · 動作示範 · 練習影片比對</small>
        </span>
        <svg className="live-bars" viewBox="0 0 90 34" aria-hidden="true">
          {[3, 9, 14, 6, 20, 31, 16, 8, 14, 22, 12, 5, 8, 4, 2].map((h, i) => (
            <path key={i} d={`M${3 + 6 * i} ${17 - h / 2}v${h}`} />
          ))}
        </svg>
        <ArrowRight />
      </button>
      <button className="match-entry" onClick={() => actions.match()}>
        <svg viewBox="0 0 128 64" fill="none" aria-hidden="true">
          <path d="M10 9H118V55H10Z" fill="#1f5852" stroke="#b1d4cf" strokeWidth="1.5" />
          <path d="M47 9H81V55H47Z" fill="#26726a" stroke="#b1d4cf" />
          <path d="M10 32H47 M81 32H118 M64 4V60" stroke="#b1d4cf" strokeWidth="1.5" />
          <path d="M21 46Q26 8 91 20" stroke="#dcffa2" strokeDasharray="3 3" strokeWidth="2" />
          <g fill="#c0f65a">
            <circle cx="39" cy="20" r="4" />
            <circle cx="21" cy="46" r="4" />
          </g>
          <g fill="#70ceff">
            <circle cx="89" cy="16" r="4" />
            <circle cx="89" cy="44" r="4" />
          </g>
          <circle cx="60" cy="18" r="3" fill="white" />
        </svg>
        <span>
          <b>整場比賽分析</b>
          <small>底線後方拍到雙方和四角 · 看球路、落點、戰術與分項評分</small>
        </span>
        <ArrowRight />
      </button>
      <div className="view-paths" role="group" aria-label="依影片角度選擇分析方式">
        <button aria-label="側拍動作" onClick={() => actions.pickView('side')}>
          <PersonStanding />
          <span>
            <b>側拍動作</b>
            <small>看一人的揮拍與屈膝</small>
          </span>
          <ChevronRight />
        </button>
        <button aria-label="半場雙人" onClick={() => actions.pickView('pair')}>
          <UsersRound />
          <span>
            <b>半場雙人</b>
            <small>只拍同側搭檔，分開看步法</small>
          </span>
          <ChevronRight />
        </button>
      </div>
      <section>
        <div className="between sectiontitle">
          <h2>專項分析</h2>
          <div className="row">
            <small className="mono">{offset === 0 ? '01 — 04' : '04 — 07'} / 07</small>
            <button
              className="icon outline"
              disabled={!offset}
              aria-label="上一組"
              onClick={() => setOffset(0)}
            >
              <ChevronLeft />
            </button>
            <button
              className="icon outline"
              disabled={!!offset}
              aria-label="下一組"
              onClick={() => setOffset(3)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
        <div className="cards">
          {all.slice(offset, offset + 4).map((s) => (
            <button
              key={s}
              className="shot"
              style={{ '--tone': shots[s][1] } as React.CSSProperties}
              onClick={() => choose(s)}
            >
              <span className="shottitle">
                <strong>{strokeLabels[s]}</strong>
                <small>{shots[s][0]}</small>
              </span>
              <Court stroke={s} />
              <ArrowUpRight className="up" />
            </button>
          ))}
        </div>
      </section>
      <div className="dashgrid">
        <section className="panel stack">
          <div className="between">
            <h2 className="row">
              <History />
              最近分析
            </h2>
            <button className="link" onClick={() => go('history')}>
              全部紀錄 <ChevronRight />
            </button>
          </div>
          {data.clips.length ? (
            data.clips.slice(0, 3).map((c) => <ClipRow actions={actions} clip={c} key={c.id} />)
          ) : (
            <div className="empty">
              <div className="film">
                <Film />
              </div>
              <div>
                <b>尚無分析紀錄</b>
                <p>匯入第一段練習影片，儲存後就能在這裡回看。</p>
              </div>
            </div>
          )}
        </section>
        <section className="panel skillcard">
          <h2 className="row">
            <Trophy />
            球員分級
          </h2>
          <div className="rating row">
            <div className="grow">
              <h3>
                {g?.level
                  ? g.level.toFixed(1) + ' ' + g.label
                  : g
                    ? '已評 ' + g.covered + ' / 8 項'
                    : '尚未評估'}
              </h3>
              <p>
                {latest && formatOf(latest) !== 'unspecified' ? formatLabels[formatOf(latest)] + ' · ' : ''}
                依八項技能估計程度
              </p>
              <button className="link" onClick={() => evaluate(undefined, latest)}>
                {g ? '查看評估' : '開始評估'} <ArrowRight />
              </button>
            </div>
            <Radar a={latest} />
          </div>
        </section>
      </div>
    </div>
  )
}
