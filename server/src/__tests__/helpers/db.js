// An in-memory database and a fake network for tests.
//
// Require this BEFORE anything that requires src/db: it points the embedded
// PGlite at memory (db/index.js already supports PGLITE_DIR=':memory:'), so
// every test file gets a fresh, empty database and nothing touches disk.
if (!process.env.DATABASE_URL) process.env.PGLITE_DIR = ':memory:'
delete process.env.DATABASE_URL // never a real Postgres from a test

const db = require('../../db')

const TABLES = ['pair_results', 'results', 'hands', 'game_players', 'games', 'fx_rates', 'users']

// Empty every table (keeps the schema). Use between tests that share a file.
async function resetDb() {
  await db.init()
  await db.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`)
}

// The ECB daily XML for one day: rates are units per 1 EUR.
function ecbXml(day, rates) {
  const cubes = Object.entries(rates).filter(([c]) => c !== 'EUR')
    .map(([c, r]) => `<Cube currency='${c}' rate='${r}'/>`).join('')
  return `<?xml version="1.0"?><gesmes:Envelope><Cube><Cube time='${day}'>${cubes}</Cube></Cube></gesmes:Envelope>`
}

// No test may reach the network: replace global fetch. `ecb` (optional)
// { day, rates } is served for the ECB URL; anything else rejects. Returns a
// restore function and records the URLs asked for in `.calls`.
function fakeNetwork({ ecb = null } = {}) {
  const real = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url) => {
    calls.push(String(url))
    if (ecb && /ecb\.europa\.eu/.test(String(url))) {
      return { ok: true, status: 200, text: async () => ecbXml(ecb.day, ecb.rates) }
    }
    throw new Error(`network disabled in tests (${url})`)
  }
  const restore = () => { globalThis.fetch = real }
  restore.calls = calls
  return restore
}

// Typical rates (units per EUR) for fixtures.
const RATES = { EUR: 1, HUF: 400, USD: 1.1, GBP: 0.85, CHF: 0.95, CZK: 25, PLN: 4.3, RON: 5, SEK: 11, NOK: 11.5, DKK: 7.46, CAD: 1.5, AUD: 1.65 }

module.exports = { db, resetDb, ecbXml, fakeNetwork, RATES }
