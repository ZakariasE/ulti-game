// Database access. Production (Railway) uses Postgres via DATABASE_URL; local
// development without DATABASE_URL falls back to an embedded Postgres (PGlite)
// stored in server/.data, so no database install is needed to run the app.
const path = require('path')
const { SCHEMA } = require('./schema')

let impl = null // { query(sql, params) → {rows}, kind }
let ready = null

async function _connect() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg')
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      // Railway's internal network needs no TLS; its public proxy does.
      ssl: /sslmode=require|proxy\.rlwy\.net/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : false,
    })
    impl = {
      kind: 'postgres',
      query: (sql, params) => pool.query(sql, params),
      exec: (sql) => pool.query(sql),
      tx: async (fn) => {
        const client = await pool.connect()
        try {
          await client.query('BEGIN')
          const out = await fn((sql, params) => client.query(sql, params))
          await client.query('COMMIT')
          return out
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {})
          throw err
        } finally {
          client.release()
        }
      },
    }
  } else {
    if (process.env.NODE_ENV === 'production') {
      console.warn('[db] DATABASE_URL not set — using embedded PGlite; data is lost on redeploy')
    }
    const { PGlite } = require('@electric-sql/pglite')
    const dir = process.env.PGLITE_DIR || path.join(__dirname, '../../.data/pglite')
    if (dir !== ':memory:') require('fs').mkdirSync(dir, { recursive: true })
    const db = new PGlite(dir === ':memory:' ? undefined : dir)
    impl = {
      kind: 'pglite',
      query: (sql, params) => db.query(sql, params),
      exec: (sql) => db.exec(sql),
      tx: (fn) => db.transaction((t) => fn((sql, params) => t.query(sql, params))),
    }
  }
  await impl.exec(SCHEMA) // multi-statement
  console.log(`[db] ready (${impl.kind})`)
}

// Idempotent; every query awaits it, so callers never race the schema setup.
function init() {
  if (!ready) ready = _connect().catch((err) => { ready = null; throw err })
  return ready
}

async function query(sql, params = []) {
  await init()
  return impl.query(sql, params)
}

// Run fn(q) inside a transaction; q(sql, params) is the transaction's query.
async function tx(fn) {
  await init()
  return impl.tx(fn)
}

module.exports = { init, query, tx }
