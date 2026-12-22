// Accounts: username + password. Passwords are hashed with scrypt (Node's
// built-in crypto); sessions are stateless signed tokens (HMAC-SHA256) that the
// client keeps in localStorage and sends in the socket handshake.
const crypto = require('crypto')
const db = require('./db')
const { createLimiter } = require('./loginLimiter')

const limiter = createLimiter()

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 180 // 180 days

let SECRET = process.env.AUTH_SECRET
if (!SECRET) {
  if (process.env.NODE_ENV === 'production') {
    // Without a fixed secret every redeploy logs everyone out.
    console.warn('[auth] AUTH_SECRET not set — using a random secret; sessions end on restart')
    SECRET = crypto.randomBytes(32).toString('hex')
  } else {
    SECRET = 'ulti-dev-secret'
  }
}

const b64 = (buf) => Buffer.from(buf).toString('base64url')

function signToken(userId) {
  const payload = b64(JSON.stringify({ uid: userId, exp: Date.now() + TOKEN_TTL_MS }))
  const sig = b64(crypto.createHmac('sha256', SECRET).update(payload).digest())
  return `${payload}.${sig}`
}

// → userId, or null for a missing / forged / expired token.
function verifyToken(token) {
  if (typeof token !== 'string') return null
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return null
  const expected = b64(crypto.createHmac('sha256', SECRET).update(payload).digest())
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString())
    return Number.isInteger(uid) && exp > Date.now() ? uid : null
  } catch {
    return null
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const hash = crypto.scryptSync(password, salt, 64)
  return `scrypt$${b64(salt)}$${b64(hash)}`
}

function checkPassword(password, stored) {
  const [, salt, hash] = String(stored).split('$')
  if (!salt || !hash) return false
  const want = Buffer.from(hash, 'base64url')
  const got = crypto.scryptSync(password, Buffer.from(salt, 'base64url'), want.length)
  return crypto.timingSafeEqual(want, got)
}

const USERNAME_RE = /^[\p{L}\p{N}_.\- ]{3,20}$/u

function validate(username, password) {
  const name = String(username || '').trim().replace(/\s+/g, ' ')
  if (!USERNAME_RE.test(name)) throw new Error('A felhasználónév 3–20 karakter (betű, szám, szóköz, _ . -)')
  if (typeof password !== 'string' || password.length < 6) throw new Error('A jelszó legalább 6 karakter')
  if (password.length > 200) throw new Error('Túl hosszú jelszó')
  return name
}

const publicUser = (row) => ({ id: row.id, username: row.username, hideHand: !!row.hide_hand })

async function register(username, password) {
  const name = validate(username, password)
  const existing = await db.query('SELECT 1 FROM users WHERE username_lc = $1', [name.toLowerCase()])
  if (existing.rows.length) throw new Error('Ez a felhasználónév már foglalt')
  const { rows } = await db.query(
    'INSERT INTO users (username, username_lc, password_hash) VALUES ($1, $2, $3) RETURNING id, username, hide_hand',
    [name, name.toLowerCase(), hashPassword(password)],
  )
  const user = publicUser(rows[0])
  return { user, token: signToken(user.id) }
}

// `ip` = the client's address, for the failed-login limits (loginLimiter.js).
async function login(username, password, ip = 'unknown') {
  const name = String(username || '').trim().replace(/\s+/g, ' ')
  const nameLc = name.toLowerCase()
  limiter.check(nameLc, ip)
  const { rows } = await db.query('SELECT * FROM users WHERE username_lc = $1', [nameLc])
  if (!rows.length || !checkPassword(String(password || ''), rows[0].password_hash)) {
    limiter.fail(nameLc, ip)
    throw new Error('Hibás felhasználónév vagy jelszó')
  }
  limiter.succeed(nameLc, ip)
  const user = publicUser(rows[0])
  return { user, token: signToken(user.id) }
}

// Token → { id, username } or null.
async function userFromToken(token) {
  const uid = verifyToken(token)
  if (uid == null) return null
  const { rows } = await db.query('SELECT id, username, hide_hand FROM users WHERE id = $1', [uid])
  return rows.length ? publicUser(rows[0]) : null
}

// Profile settings. hideHand: hide my cards from the sitting-out dealer by default.
async function updateSettings(userId, { hideHand } = {}) {
  const { rows } = await db.query(
    'UPDATE users SET hide_hand = $2 WHERE id = $1 RETURNING id, username, hide_hand',
    [userId, !!hideHand],
  )
  if (!rows.length) throw new Error('Nincs ilyen felhasználó')
  return publicUser(rows[0])
}

module.exports = { register, login, userFromToken, updateSettings, signToken, verifyToken }
