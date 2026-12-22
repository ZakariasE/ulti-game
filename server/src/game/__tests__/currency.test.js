// Stake currencies: normalisation, and the server list matching the client's
// (client/lib/currency.js says "keep in sync").
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { CURRENCIES, DEFAULT_CURRENCY, normalizeCurrency } = require('../currency')
const { createGameState } = require('../GameState')

test('normalizeCurrency: known codes in any case; anything else → HUF', () => {
  assert.equal(normalizeCurrency('eur'), 'EUR')
  assert.equal(normalizeCurrency('Usd'), 'USD')
  for (const bad of [undefined, null, '', 'XYZ', 42, {}]) assert.equal(normalizeCurrency(bad), DEFAULT_CURRENCY)
  assert.equal(DEFAULT_CURRENCY, 'HUF')
})

test('13 ECB currencies, HUF first', () => {
  assert.equal(CURRENCIES.length, 13)
  assert.equal(CURRENCIES[0], 'HUF')
  assert.equal(new Set(CURRENCIES).size, 13)
})

test('room options: stake and currency are normalised at room creation', () => {
  const s = createGameState('X', [], { stake: '25', currency: 'gbp' })
  assert.deepEqual([s.options.stake, s.options.currency], [25, 'GBP'])
  const d = createGameState('X', [], { stake: 'lots', currency: 'monopoly' })
  assert.deepEqual([d.options.stake, d.options.currency], [1, 'HUF'])
})

test('the client offers exactly the server\'s currencies', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../../../client/lib/currency.js'), 'utf8')
  const list = src.match(/CURRENCIES\s*=\s*\[([^\]]*)\]/)
  assert.ok(list, 'client/lib/currency.js defines CURRENCIES')
  const client = [...list[1].matchAll(/'([A-Z]{3})'/g)].map((m) => m[1])
  assert.deepEqual(client, CURRENCIES)
})
