import { useState } from 'react'
import styles from '../../styles/Profile.module.css'
import { fmtSigned } from './format'
import { fmtMoney } from '../../lib/currency'
import { getLang } from '../../lib/i18n'
import { useT } from '../../lib/i18n'

// Running balance after each recorded hand / buli. One series → no legend; a
// zero baseline, recessive grid, and a crosshair + tooltip on hover.
const W = 880
const H = 220
const PAD = { l: 56, r: 16, t: 14, b: 26 }

export default function MoneyChart({ timeline, currency }) {
  const t = useT()
  const [hover, setHover] = useState(null)
  if (!timeline.length) return null
  const pts = [{ money: 0, at: null }, ...timeline]
  const vals = pts.map((p) => p.money)
  let lo = Math.min(0, ...vals)
  let hi = Math.max(0, ...vals)
  if (lo === hi) { lo -= 1; hi += 1 }
  const span = hi - lo
  lo -= span * 0.06
  hi += span * 0.06
  const x = (i) => PAD.l + (i / Math.max(1, pts.length - 1)) * (W - PAD.l - PAD.r)
  const y = (v) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b)
  const ticks = niceTicks(lo, hi, 4)
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.money).toFixed(1)}`).join(' ')

  function onMove(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * W
    const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (pts.length - 1))
    setHover(Math.max(0, Math.min(pts.length - 1, i)))
  }

  const hp = hover != null ? pts[hover] : null
  return (
    <div className={styles.chartWrap}>
      <svg viewBox={`0 0 ${W} ${H}`} className={styles.chart} onMouseMove={onMove} onMouseLeave={() => setHover(null)}
        role="img" aria-label={t('Egyenleg alakulása')}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className={t === 0 ? styles.zero : styles.grid} />
            <text x={PAD.l - 8} y={y(t)} className={styles.axis} textAnchor="end" dominantBaseline="middle">{fmtNum(t)}</text>
          </g>
        ))}
        <text x={PAD.l} y={H - 6} className={styles.axis}>{t('kezdet')}</text>
        <text x={W - PAD.r} y={H - 6} className={styles.axis} textAnchor="end">{t('most')}</text>
        <path d={path} className={styles.line} />
        {hp && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} className={styles.crosshair} />
            <circle cx={x(hover)} cy={y(hp.money)} r={5} className={styles.dot} />
          </g>
        )}
      </svg>
      {hp && (
        <div className={styles.tooltip} style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(hp.money) / H) * 100}%` }}>
          <strong>{currency ? fmtMoney(hp.money, currency, { signed: true }) : fmtSigned(hp.money)}</strong>
          <span>{hp.at ? new Date(hp.at).toLocaleString(getLang() === 'en' ? 'en-GB' : 'hu-HU', { dateStyle: 'short', timeStyle: 'short' }) : t('kezdet')}</span>
        </div>
      )}
    </div>
  )
}

function fmtNum(v) {
  return Number(v.toFixed(2)).toLocaleString(getLang() === 'en' ? 'en-GB' : 'hu-HU')
}

function niceTicks(lo, hi, n) {
  const raw = (hi - lo) / n
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw
  const out = []
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(Math.round(t * 1e6) / 1e6)
  return out
}
