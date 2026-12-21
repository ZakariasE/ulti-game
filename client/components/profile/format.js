import { getLang } from '../../lib/i18n'

const locale = () => (getLang() === 'en' ? 'en-GB' : 'hu-HU')

// +12 / −3,5 style numbers (at most 2 decimals).
export function fmtSigned(v) {
  const n = Number(Number(v || 0).toFixed(2))
  const s = Math.abs(n).toLocaleString(locale())
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : '0'
}

export function signClass(v, styles) {
  return v > 0 ? styles.pos : v < 0 ? styles.neg : ''
}

export function fmtDate(d) {
  return new Date(d).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })
}
