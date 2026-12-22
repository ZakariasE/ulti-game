// Accounts (src/auth.js) against an in-memory database: registration, login,
// duplicate names, password storage, session tokens and their expiry.
const { db, resetDb } = require('./helpers/db') // in-memory PGlite first
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const auth = require('../auth')

test.beforeEach(() => resetDb())

const WRONG = /Hibás felhasználónév vagy jelszó/

test('register: returns the public user and a token — never the password or its hash', async () => {
  const res = await auth.register('Kiss Péter', 'titkos123')
  assert.deepEqual(Object.keys(res).sort(), ['token', 'user'])
  assert.ok(Number.isInteger(res.user.id))
  assert.ok(!('password_hash' in res.user) && !('password' in res.user))
  assert.equal(res.user.username, 'Kiss Péter')
  assert.ok(!JSON.stringify(res).includes('titkos123'))
  assert.ok(!JSON.stringify(res).includes('scrypt'))
  assert.equal(auth.verifyToken(res.token), res.user.id)
})

test('passwords are stored salted with scrypt, not in plain text', async () => {
  await auth.register('alpha', 'same-password')
  await auth.register('bravo', 'same-password')
  const { rows } = await db.query('SELECT username, password_hash FROM users ORDER BY id')
  for (const r of rows) {
    assert.match(r.password_hash, /^scrypt\$[\w-]+\$[\w-]+$/)
    assert.ok(!r.password_hash.includes('same-password'))
  }
  assert.notEqual(rows[0].password_hash, rows[1].password_hash, 'a per-user salt')
})

test('usernames: trimmed, spaces collapsed, unique case-insensitively', async () => {
  const { user } = await auth.register('  Nagy   Anna  ', 'jelszo1')
  assert.equal(user.username, 'Nagy Anna')
  for (const dup of ['nagy anna', 'NAGY ANNA', ' Nagy Anna ']) {
    await assert.rejects(auth.register(dup, 'jelszo1'), /már foglalt/)
  }
})

test('registration validation: name 3–20 letters/digits/space/_.-; password 6–200', async () => {
  for (const bad of ['ab', 'x'.repeat(21), 'bad<name>', 'semi;colon', '']) {
    await assert.rejects(auth.register(bad, 'jelszo1'), /felhasználónév/, bad)
  }
  await assert.rejects(auth.register('valid_name', '12345'), /legalább 6/)
  await assert.rejects(auth.register('valid_name', 'x'.repeat(201)), /Túl hosszú/)
  await assert.rejects(auth.register('valid_name', 123456), /legalább 6/)
  assert.ok(await auth.register('Ödön_2.0-x', '123456'))
})

test('login: right password → user + token; wrong password and unknown user look the same', async () => {
  const { user } = await auth.register('Login User', 'helyes-jelszo')
  const ok = await auth.login('login user', 'helyes-jelszo') // case-insensitive name
  assert.deepEqual(ok.user, user)
  assert.equal(auth.verifyToken(ok.token), user.id)
  await assert.rejects(auth.login('Login User', 'rossz-jelszo'), WRONG)
  await assert.rejects(auth.login('Nobody Here', 'helyes-jelszo'), WRONG)
  await assert.rejects(auth.login('Login User', ''), WRONG)
  await assert.rejects(auth.login(undefined, undefined), WRONG)
})

test('tokens: a forged signature, a swapped user id or garbage are rejected', async () => {
  const { user, token } = await auth.register('tok user', 'jelszo1')
  const [payload, sig] = token.split('.')
  assert.equal(auth.verifyToken(`${payload}.${sig.slice(0, -2)}xx`), null)
  const other = Buffer.from(JSON.stringify({ uid: user.id + 1, exp: Date.now() + 1e9 })).toString('base64url')
  assert.equal(auth.verifyToken(`${other}.${sig}`), null)
  // Signed with another secret.
  const forged = crypto.createHmac('sha256', 'not-the-secret').update(payload).digest('base64url')
  assert.equal(auth.verifyToken(`${payload}.${forged}`), null)
  for (const junk of [null, undefined, 42, '', 'abc', 'a.b.c', '.', `${payload}.`]) assert.equal(auth.verifyToken(junk), null)
})

test('tokens expire after 180 days', async (t) => {
  const { user, token } = await auth.register('old user', 'jelszo1')
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 179 * 86400e3)
  assert.equal(auth.verifyToken(token), user.id)
  t.mock.method(Date, 'now', () => now + 181 * 86400e3)
  assert.equal(auth.verifyToken(token), null)
  assert.equal(await auth.userFromToken(token), null)
})

test('userFromToken: the current account, or null once it is deleted', async () => {
  const { user, token } = await auth.register('gone user', 'jelszo1')
  assert.deepEqual(await auth.userFromToken(token), user)
  await db.query('DELETE FROM users WHERE id = $1', [user.id])
  assert.equal(await auth.userFromToken(token), null)
  assert.equal(await auth.userFromToken('nonsense'), null)
})
