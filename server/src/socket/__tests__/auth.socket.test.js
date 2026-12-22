// Authentication and authorisation over the real socket server (src/index.js
// wiring): the handshake token, account events, what a guest may not do, that
// every action acts for the sender's own seat only, room capacity, and
// reconnect identity (seat token / account).
const { resetDb } = require('../../__tests__/helpers/db')
const test = require('node:test')
const assert = require('node:assert/strict')
const S = require('../../__tests__/helpers/sockets')
const { seedMathRandom } = require('../../__tests__/helpers/rng')
const auth = require('../../auth')

let srv
test.before(async () => {
  seedMathRandom(11)
  srv = await S.startServer()
  await resetDb()
})
test.after(() => srv.close())

const connected = async (token) => {
  const c = srv.connect({ token })
  await S.waitFor(c, 'auth:state')
  return c
}

// ── Accounts over the socket ───────────────────────────────────────────────────

test('handshake: a valid token signs the socket in; a bad or expired one connects as a guest', async (t) => {
  const { user, token } = await auth.register('Handshake', 'jelszo1')
  const ok = await connected(token)
  assert.deepEqual((await S.waitFor(ok, 'auth:state')).user, user)
  const bad = await connected(token.slice(0, -3) + 'abc')
  assert.equal((await S.waitFor(bad, 'auth:state')).user, null)
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 200 * 86400e3)
  const old = await connected(token)
  assert.equal((await S.waitFor(old, 'auth:state')).user, null)
})

test('auth:register / auth:login / auth:logout over the socket', async () => {
  const c = await connected()
  const reg = await S.request(c, 'auth:register', { username: 'Socket User', password: 'jelszo1' })
  assert.equal(reg.user.username, 'Socket User')
  assert.ok(reg.token)
  assert.ok(!JSON.stringify(reg).includes('jelszo1'))
  assert.match((await S.request(c, 'auth:register', { username: 'socket user', password: 'jelszo1' })).error, /foglalt/)
  assert.match((await S.request(c, 'auth:login', { username: 'Socket User', password: 'nope!!' })).error, /Hibás/)
  const prof = await S.request(c, 'profile:get', {})
  assert.equal(prof.user.username, 'Socket User')
  assert.deepEqual(await S.request(c, 'auth:logout', {}), { ok: true })
  assert.match((await S.request(c, 'profile:get', {})).error, /Jelentkezz be/)
  const login = await S.request(c, 'auth:login', { username: 'SOCKET USER', password: 'jelszo1' })
  assert.equal(login.user.id, reg.user.id)
})

test('account actions need a signed-in socket', async () => {
  const c = await connected()
  for (const ev of ['profile:get', 'profile:game', 'profile:advanced']) {
    assert.match((await S.request(c, ev, { gameId: 1 })).error, /Jelentkezz be/, ev)
  }
})

test('profile:game: only for a game you were in', async () => {
  const { token } = await auth.register('Snoop', 'jelszo1')
  const c = await connected(token)
  assert.match((await S.request(c, 'profile:game', { gameId: 999 })).error, /Nincs ilyen játszma/)
})

test('a signed-in player sits under their account name (the typed name is ignored)', async () => {
  const { user, token } = await auth.register('Fiókos', 'jelszo1')
  const c = await connected(token)
  c.emit('room:create', { playerName: 'Álnév', options: {} })
  const created = await S.waitFor(c, 'room:created')
  assert.equal(created.players[0].name, 'Fiókos')
  assert.equal(created.players[0].userId, user.id)
})

// ── Rooms ──────────────────────────────────────────────────────────────────────

test('rooms: unknown code, a fifth player, joining after the start, starting with 2 players', async () => {
  const lone = await connected()
  lone.emit('room:join', { roomCode: 'NOPE00', playerName: 'X' })
  assert.match((await S.waitFor(lone, 'room:error')).message, /Room not found/)

  const t = await S.table(srv, 4, { start: false })
  const fifth = await connected()
  fifth.emit('room:join', { roomCode: t.roomCode, playerName: 'E' })
  assert.match((await S.waitFor(fifth, 'room:error')).message, /full/)

  const two = await S.table(srv, 2, { start: false })
  two.clients[0].emit('game:start', { roomCode: two.roomCode })
  assert.match((await S.waitFor(two.clients[0], 'game:error')).message, /3 vagy 4/)

  const t3 = await S.table(srv, 3)
  const late = await connected()
  late.emit('room:join', { roomCode: t3.roomCode, playerName: 'Late' })
  assert.match((await S.waitFor(late, 'room:error')).message, /already in progress/)
})

test('a guest needs a name', async () => {
  const c = await connected()
  c.emit('room:create', { playerName: '   ', options: {} })
  assert.match((await S.waitFor(c, 'room:error')).message, /add meg a neved/)
})

// ── Acting for a seat ──────────────────────────────────────────────────────────

test('a socket that is not seated in the room cannot act in it', async () => {
  const t = await S.table(srv, 3)
  const outsider = await connected()
  for (const ev of ['bid:pass', 'bid:discard', 'card:play', 'game:start', 'round:continue']) {
    const msg = await S.refused(t, outsider, ev, { cardIds: [], cardId: 'makk_7' })
    assert.match(msg, /Nem vagy ebben a szobában/, ev)
  }
})

test('every action acts as the sender\'s own seat: naming another player does nothing', async () => {
  const t = await S.table(srv, 3)
  const bidder = S.bidderId(t.state)
  const other = Object.keys(t.byPid).find((p) => p !== bidder)
  // The non-bidder tries to discard "as" the bidder — refused as not their turn.
  const msg = await S.refused(t, t.byPid[other], 'bid:discard', { playerId: bidder, cardIds: t.state.talonInHand.cardIds })
  assert.match(msg, /Not your turn/)
})

test('a seated player cannot act in a different room with its code', async () => {
  const t1 = await S.table(srv, 3)
  const t2 = await S.table(srv, 3)
  const intruder = t1.clients[0]
  intruder.emit('bid:pass', { roomCode: t2.roomCode })
  assert.match((await S.waitFor(intruder, 'game:error', { since: intruder.events.length - 1 })).message, /Nem vagy ebben a szobában/)
})

// ── Reconnect identity ─────────────────────────────────────────────────────────

test('rejoin by seat token: same seat back; the old connection is replaced and can no longer act', async () => {
  const t = await S.table(srv, 3)
  const pid = t.pid.b
  const old = t.byPid[pid]
  const fresh = await connected()
  fresh.emit('room:rejoin', { roomCode: t.roomCode, token: t.state._seatTokens[pid] })
  const snap = await S.waitFor(fresh, 'room:rejoined')
  assert.equal(snap.myPlayerId, pid)
  await S.waitFor(old, 'room:replaced')
  const msg = await S.refused(t, old, 'bid:pass')
  assert.match(msg, /Nem vagy ebben a szobában/)
})

test('rejoin: a wrong seat token, or no token as a guest, is refused', async () => {
  const t = await S.table(srv, 3)
  const c = await connected()
  c.emit('room:rejoin', { roomCode: t.roomCode, token: 'f'.repeat(32) })
  assert.match((await S.waitFor(c, 'room:rejoinFailed')).message, /Not a player/)
  const d = await connected()
  d.emit('room:rejoin', { roomCode: t.roomCode })
  assert.match((await S.waitFor(d, 'room:rejoinFailed')).message, /Not a player/)
})

test('rejoin by account: the same user on another device gets the seat; another user does not', async () => {
  const owner = await auth.register('Owner', 'jelszo1')
  const thief = await auth.register('Thief', 'jelszo1')
  const t = await S.table(srv, 3, { tokens: [owner.token] })
  const pid = t.pid.a
  const phone = await connected(owner.token)
  phone.emit('room:rejoin', { roomCode: t.roomCode })
  assert.equal((await S.waitFor(phone, 'room:rejoined')).myPlayerId, pid)
  const other = await connected(thief.token)
  other.emit('room:rejoin', { roomCode: t.roomCode })
  assert.match((await S.waitFor(other, 'room:rejoinFailed')).message, /Not a player/)
  // Joining with the room code as the owner also just takes the seat back.
  const tablet = await connected(owner.token)
  tablet.emit('room:join', { roomCode: t.roomCode, playerName: 'whatever' })
  assert.equal((await S.waitFor(tablet, 'room:rejoined')).myPlayerId, pid)
})

test('a disconnect keeps the seat (marked offline) for a rejoin', async () => {
  const t = await S.table(srv, 3)
  const pid = t.pid.c
  const token = t.state._seatTokens[pid]
  t.byPid[pid].close()
  await S.until(() => !t.state.players.find((p) => p.id === pid).isConnected)
  const back = await connected()
  back.emit('room:rejoin', { roomCode: t.roomCode, token })
  await S.waitFor(back, 'room:rejoined')
  assert.equal(t.state.players.find((p) => p.id === pid).isConnected, true)
})
