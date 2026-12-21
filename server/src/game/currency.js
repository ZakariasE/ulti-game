// Stake currencies — every one has a daily ECB rate, so recorded money can be
// converted between them (stats/fx.js). Keep in sync with client/lib/currency.js.
const CURRENCIES = ['HUF', 'EUR', 'USD', 'GBP', 'CHF', 'CZK', 'PLN', 'RON', 'SEK', 'NOK', 'DKK', 'CAD', 'AUD']
const DEFAULT_CURRENCY = 'HUF'

const normalizeCurrency = (c) => (CURRENCIES.includes(String(c || '').toUpperCase()) ? String(c).toUpperCase() : DEFAULT_CURRENCY)

module.exports = { CURRENCIES, DEFAULT_CURRENCY, normalizeCurrency }
