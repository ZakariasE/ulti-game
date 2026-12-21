import { getLang } from './i18n'

// Currencies a stake can be in — every one has a daily European Central Bank
// rate, so the server can convert between them. Keep in sync with
// server/src/stats/fx.js.
export const CURRENCIES = ['HUF', 'EUR', 'USD', 'GBP', 'CHF', 'CZK', 'PLN', 'RON', 'SEK', 'NOK', 'DKK', 'CAD', 'AUD']
export const DEFAULT_CURRENCY = 'HUF'

const locale = () => (getLang() === 'en' ? 'en-GB' : 'hu-HU')

// 1 234,5 Ft / €12.50 — `signed` adds an explicit +/− (zero stays unsigned).
export function fmtMoney(v, currency = DEFAULT_CURRENCY, { signed = false } = {}) {
  const n = Number(Number(v || 0).toFixed(2))
  try {
    return new Intl.NumberFormat(locale(), {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
      signDisplay: signed ? 'exceptZero' : 'auto',
    }).format(n)
  } catch {
    return `${signed && n > 0 ? '+' : ''}${n} ${currency}`
  }
}
