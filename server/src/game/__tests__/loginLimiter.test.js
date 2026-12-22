// Failed-login limits (loginLimiter.js) and their use in auth.login.
process.env.PGLITE_DIR = ':memory:'
delete process.env.DATABASE_URL
const test = require('node:test')
const assert = require('node:assert/strict')
const { createLimiter, socketIp, BLOCKED_MSG, WINDOW_MS } = require('../../loginLimiter')

function clock() {
  let t = 1e12
  return { now: () => t, advance: (ms) => { t += ms } }
}
const blocked = (fn) => assert.throws(fn, { message: BLOCKED_MSG })

test('5 failures for one name from one address block it; others are unaffected', () => {
  const c = clock()
  const l = createLimiter({ now: c.now })
  for (let i = 0; i < 5; i++) { l.check('anna', '1.1.1.1'); l.fail('anna', '1.1.1.1') }
  blocked(() => l.check('anna', '1.1.1.1'))
  l.check('anna', '2.2.2.2') // the owner elsewhere can still log in
  l.check('bence', '1.1.1.1') // another account from that address too
})

test('the block lifts as failures age out of the 15-minute window', () => {
  const c = clock()
  const l = createLimiter({ now: c.now })
  for (let i = 0; i < 5; i++) l.fail('anna', 'ip')
  blocked(() => l.check('anna', 'ip'))
  c.advance(WINDOW_MS - 1)
  blocked(() => l.check('anna', 'ip'))
  c.advance(2)
  l.check('anna', 'ip')
})

test('a success clears that name + address; the per-name total spans addresses', () => {
  const c = clock()
  const l = createLimiter({ now: c.now })
  for (let i = 0; i < 4; i++) l.fail('anna', 'home')
  l.succeed('anna', 'home')
  for (let i = 0; i < 4; i++) l.fail('anna', 'home')
  l.check('anna', 'home') // 4 since the success: still allowed

  const d = createLimiter({ now: c.now })
  for (let i = 0; i < 20; i++) d.fail('anna', `10.0.0.${i}`) // 1 each from 20 addresses
  blocked(() => d.check('anna', '10.0.0.99'))
})

test('one address trying many names is capped at 30', () => {
  const l = createLimiter({ now: clock().now })
  for (let i = 0; i < 30; i++) l.fail(`user${i}`, 'evil')
  blocked(() => l.check('someone', 'evil'))
})

test('socketIp takes the proxy-added (last) x-forwarded-for entry', () => {
  assert.equal(socketIp({ handshake: { headers: { 'x-forwarded-for': '6.6.6.6, 9.9.9.9' }, address: '::1' } }), '9.9.9.9')
  assert.equal(socketIp({ handshake: { headers: {}, address: '::1' } }), '::1')
})

test('auth.login: wrong passwords get blocked, even with the right one after', async () => {
  const auth = require('../../auth')
  await auth.register('Limiter', 'secret1')
  for (let i = 0; i < 5; i++) {
    await assert.rejects(auth.login('Limiter', 'wrong', '7.7.7.7'), /Hibás/)
  }
  await assert.rejects(auth.login('limiter', 'secret1', '7.7.7.7'), { message: BLOCKED_MSG })
  const ok = await auth.login('Limiter', 'secret1', '8.8.8.8') // another address still works
  assert.equal(ok.user.username, 'Limiter')
})
