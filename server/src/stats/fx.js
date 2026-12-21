// Exchange rates for converting recorded money between currencies. Daily
// reference rates from the European Central Bank (free, no key), stored per
// day in fx_rates as { CUR: units per 1 EUR }. A buli's money is recorded with
// the rate day current when it ended, so its converted value never drifts.
const db = require('../db')

const { CURRENCIES, DEFAULT_CURRENCY, normalizeCurrency } = require('../game/currency')
const ECB_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'
const MAX_AGE_MS = 12 * 3600 * 1000

let latest = null // { day: 'YYYY-MM-DD', rates }
let fetchedAt = 0
let inflight = null

function _parseEcb(xml) {
  const day = (xml.match(/time=['"](\d{4}-\d{2}-\d{2})['"]/) || [])[1]
  const rates = { EUR: 1 }
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) rates[m[1]] = Number(m[2])
  if (!day || Object.keys(rates).length < 5) throw new Error('unexpected ECB response')
  return { day, rates }
}

async function _fetchLatest() {
  const res = await fetch(ECB_URL, { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`ECB ${res.status}`)
  const parsed = _parseEcb(await res.text())
  await db.query(
    'INSERT INTO fx_rates (day, rates) VALUES ($1, $2) ON CONFLICT (day) DO UPDATE SET rates = EXCLUDED.rates',
    [parsed.day, JSON.stringify(parsed.rates)])
  return parsed
}

// The current rate table (refreshed at most every 12 h; on a failed fetch the
// newest stored day is used). Null only if no rate was ever stored.
async function currentRates() {
  if (latest && Date.now() - fetchedAt < MAX_AGE_MS) return latest
  if (!inflight) {
    inflight = (async () => {
      try {
        latest = await _fetchLatest()
      } catch (err) {
        console.warn('[fx] rate fetch failed:', err.message)
        const { rows } = await db.query('SELECT day, rates FROM fx_rates ORDER BY day DESC LIMIT 1')
        if (rows.length) latest = { day: _dayStr(rows[0].day), rates: rows[0].rates }
      }
      fetchedAt = Date.now()
      return latest
    })().finally(() => { inflight = null })
  }
  return inflight
}

const _dayStr = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10))

// Rate tables for the given days (null days use the newest table).
async function tablesFor(days) {
  const want = [...new Set(days.filter(Boolean).map(_dayStr))]
  const tables = {}
  if (want.length) {
    const { rows } = await db.query('SELECT day, rates FROM fx_rates WHERE day = ANY($1::date[])', [want])
    for (const r of rows) tables[_dayStr(r.day)] = r.rates
  }
  const cur = await currentRates()
  return { tables, fallback: cur ? cur.rates : null }
}

// Converter: convert(amount, fromCurrency, day) → amount in `to`, using that
// day's rates (or the newest ones); null if no rate is known.
function converter({ tables, fallback }, to) {
  return (amount, from, day) => {
    from = normalizeCurrency(from)
    if (from === to) return Number(amount) || 0
    const rates = (day && tables[_dayStr(day)]) || fallback
    if (!rates || !rates[from] || !rates[to]) return null
    return ((Number(amount) || 0) / rates[from]) * rates[to]
  }
}

module.exports = { CURRENCIES, DEFAULT_CURRENCY, normalizeCurrency, currentRates, tablesFor, converter, _parseEcb }
