// +12 / −3,5 style numbers (hu locale, at most 2 decimals).
export function fmtSigned(v) {
  const n = Number(Number(v || 0).toFixed(2))
  const s = Math.abs(n).toLocaleString('hu-HU')
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : '0'
}

export function signClass(v, styles) {
  return v > 0 ? styles.pos : v < 0 ? styles.neg : ''
}

export function fmtDate(d) {
  return new Date(d).toLocaleString('hu-HU', { dateStyle: 'medium', timeStyle: 'short' })
}
