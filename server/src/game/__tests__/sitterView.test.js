// 4 players: the sitting-out dealer may watch the active hands (issue #9).
// This is a cheating surface, so these drive a real socket.io server with one
// client per seat and check every event each client receives: card ids reach
// only the player who holds them and — for hands that aren't hidden, at a table
// whose host left the sitter view on — the sitting-out dealer.
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const { Server } = require('socket.io')
const { io: ioClient } = require('socket.io-client')
const { registerHandlers } = require('../../socket/handlers')
const rooms = require('../../rooms/RoomManager')
const {
  createGameState, isHandHidden, sitterView, setHandHidden, prepareNextRound, applyDeal,
} = require('../GameState')

// ── Harness ──────────────────────────────────────────────────────────────────

let server, io, url
test.before(async () => {
  server = http.createServer()
  io = new Server(server)
  // Stand-in for the token handshake: a test client may claim an account.
  io.use((socket, next) => { socket.data.user = socket.handshake.auth.testUser || null; next() })
  io.on('connection', (socket) => registerHandlers(io, socket))
  await new Promise((r) => server.listen(0, r))
  url = `http://localhost:${server.address().port}`
})
test.after(() => {
  io.close()
  server.close()
  // Abandoned rooms are kept 30 min for rejoins — don't hold the test run open.
  for (const timer of rooms.emptyTimers.values()) clearTimeout(timer)
})

function connect(testUser = null) {
  const c = ioClient(url, { transports: ['websocket'], auth: { testUser }, forceNew: true })
  c.events = []
  c.onAny((ev, data) => c.events.push([ev, data]))
  return c
}

function waitFor(c, ev, pred = () => true, ms = 2000) {
  const seen = c.events.find(([e, d]) => e === ev && pred(d))
  if (seen) return Promise.resolve(seen[1])
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { c.off(ev, on); reject(new Error(`timeout waiting for ${ev}`)) }, ms)
    function on(d) { if (pred(d)) { clearTimeout(timer); c.off(ev, on); resolve(d) } }
    c.on(ev, on)
  })
}

// A short pause for events that must NOT arrive.
const settle = () => new Promise((r) => setTimeout(r, 80))

// Seat `n` clients (users[i] = account or null), start the game, wait for the deal.
async function table(n, options = {}, users = []) {
  const clients = Array.from({ length: n }, (_, i) => connect(users[i] || null))
  clients[0].emit('room:create', { playerName: 'P0', options })
  const { roomCode } = await waitFor(clients[0], 'room:created')
  for (let i = 1; i < n; i++) {
    clients[i].emit('room:join', { roomCode, playerName: `P${i}` })
    await waitFor(clients[i], 'room:joined')
  }
  clients[0].emit('game:start', { roomCode })
  await Promise.all(clients.map((c) => waitFor(c, 'bid:state')))
  await settle()
  const state = rooms.getRoom(roomCode)
  const pidOf = (c) => rooms.getRoomBySocket(c.id).pid
  const byPid = Object.fromEntries(clients.map((c) => [pidOf(c), c]))
  return { roomCode, state, clients, byPid, pidOf, close: () => clients.forEach((c) => c.close()) }
}

// Every card id anywhere in a payload.
function cardIds(x, out = new Set()) {
  if (Array.isArray(x)) x.forEach((v) => cardIds(v, out))
  else if (x && typeof x === 'object') {
    if (typeof x.id === 'string' && typeof x.suit === 'string' && typeof x.rank === 'string') out.add(x.id)
    Object.values(x).forEach((v) => cardIds(v, out))
  }
  return out
}
const seenBy = (c) => cardIds(c.events.map(([, d]) => d))
const idsOf = (cards) => new Set((cards || []).map((x) => x.id))
const lastSitterHand = (c, pid) => [...c.events].reverse().find(([e, d]) => e === 'sitter:hand' && d.playerId === pid)?.[1]

// ── Engine ───────────────────────────────────────────────────────────────────

test('engine: default, per-hand toggle override, reset on the next deal', () => {
  const players = [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `P${i}`, seatIndex: i }))
  const state = createGameState('T', players, {})
  applyDeal(state)
  const active = players.filter((p) => p.handSeat != null).map((p) => p.id)
  assert.equal(active.length, 3)
  assert.deepEqual(Object.keys(sitterView(state)).sort(), active.sort())
  assert.ok(!(state.sittingOutId in sitterView(state)))

  state.hideHandDefault[active[0]] = true
  assert.equal(isHandHidden(state, active[0]), true)
  assert.ok(!(active[0] in sitterView(state)))
  setHandHidden(state, active[0], false) // this hand only: show anyway
  assert.ok(active[0] in sitterView(state))
  setHandHidden(state, active[1], true)
  assert.ok(!(active[1] in sitterView(state)))
  assert.throws(() => setHandHidden(state, state.sittingOutId, true)) // the sitter has no hand to hide

  prepareNextRound(state)
  applyDeal(state)
  assert.deepEqual(state.hideHandThisHand, {})
  assert.equal(isHandHidden(state, active[0]), true) // back to the profile default
})

test('engine: table switch off → the sitter sees nothing; 3 players → no sitter', () => {
  const four = createGameState('T', [0, 1, 2, 3].map((i) => ({ id: `p${i}`, seatIndex: i })), { sitterView: false })
  applyDeal(four)
  assert.deepEqual(sitterView(four), {})
  assert.throws(() => setHandHidden(four, four.players.find((p) => p.handSeat != null).id, true))

  const three = createGameState('T', [0, 1, 2].map((i) => ({ id: `p${i}`, seatIndex: i })), {})
  applyDeal(three)
  assert.equal(three.sittingOutId, null)
  assert.deepEqual(sitterView(three), {})
})

// ── Over the wire ────────────────────────────────────────────────────────────

test('sitter gets the visible hands, only a count for a hidden one; players get only their own', async () => {
  // Seats 1 and 2 are signed in with "hide my hand" as their profile default
  // (seating is random, so at least one of them plays this hand).
  const hide = (id) => ({ id, username: `Hider${id}`, hideHand: true })
  const t = await table(4, {}, [null, hide(901), hide(902), null])
  try {
    const { state, byPid } = t
    const sitter = state.sittingOutId
    const hiders = new Set([t.pidOf(t.clients[1]), t.pidOf(t.clients[2])])
    const active = state.players.filter((p) => p.handSeat != null).map((p) => p.id)
    assert.ok(active.some((p) => hiders.has(p)))

    for (const pid of active) {
      const s = lastSitterHand(byPid[sitter], pid)
      if (hiders.has(pid)) assert.deepEqual(s, { playerId: pid, hand: null, hidden: true })
      else assert.deepEqual(idsOf(s.hand), idsOf(state.hands[pid]))
    }

    // What each client has ever seen.
    const visible = new Set(active.filter((p) => !hiders.has(p)).flatMap((p) => state.hands[p].map((x) => x.id)))
    for (const [pid, c] of Object.entries(byPid)) {
      const seen = seenBy(c)
      if (pid === sitter) {
        for (const id of seen) assert.ok(visible.has(id), `sitter saw ${id}, which is not in a visible hand`)
      } else {
        const own = idsOf(state.hands[pid])
        for (const id of seen) assert.ok(own.has(id), `${pid} saw someone else's card ${id}`)
        assert.ok(!c.events.some(([e]) => e === 'sitter:hand'), 'an active player got sitter:hand')
      }
    }

    // Each active player knows whether the dealer can see their hand.
    for (const pid of active) {
      const v = await waitFor(byPid[pid], 'hand:visibility')
      assert.deepEqual(v, { hidden: hiders.has(pid), byDefault: hiders.has(pid) })
    }
    assert.equal(await waitFor(byPid[sitter], 'hand:visibility'), null)
  } finally { t.close() }
})

test('per-hand toggle takes effect at once, both ways', async () => {
  const t = await table(4)
  try {
    const { state, byPid, roomCode } = t
    const sitter = byPid[state.sittingOutId]
    const pid = state.players.find((p) => p.handSeat === 1).id
    const me = byPid[pid]

    me.emit('hand:hide', { roomCode, hidden: true })
    assert.equal((await waitFor(sitter, 'sitter:hand', (d) => d.playerId === pid && d.hand === null)).hidden, true)
    assert.deepEqual(await waitFor(me, 'hand:visibility', (d) => d && d.hidden), { hidden: true, byDefault: false })
    assert.equal(state.hideHandThisHand[pid], true)

    // A rejoin of the sitter now carries the other two hands, not this one.
    const again = connect()
    again.emit('room:rejoin', { roomCode, token: state._seatTokens[state.sittingOutId] })
    const snap = await waitFor(again, 'room:rejoined')
    assert.deepEqual(Object.keys(snap.revealedHands).sort(),
      state.players.filter((p) => p.handSeat != null && p.id !== pid).map((p) => p.id).sort())
    assert.deepEqual(snap.sitterHidden, { [pid]: true })
    for (const id of seenBy(again)) assert.ok(!idsOf(state.hands[pid]).has(id))
    again.close()

    me.emit('hand:hide', { roomCode, hidden: false })
    const shown = await waitFor(byPid[state.sittingOutId], 'sitter:hand', (d) => d.playerId === pid && d.hand)
    assert.deepEqual(idsOf(shown.hand), idsOf(state.hands[pid]))
  } finally { t.close() }
})

test('the sitter cannot toggle; an active player rejoining gets no other hands', async () => {
  const t = await table(4)
  try {
    const { state, byPid, roomCode } = t
    byPid[state.sittingOutId].emit('hand:hide', { roomCode, hidden: true })
    await waitFor(byPid[state.sittingOutId], 'game:error')

    const pid = state.players.find((p) => p.handSeat === 0).id
    const again = connect()
    again.emit('room:rejoin', { roomCode, token: state._seatTokens[pid] })
    const snap = await waitFor(again, 'room:rejoined')
    assert.equal(snap.revealedHands, null)
    assert.deepEqual(snap.myHandVisibility, { hidden: false, byDefault: false })
    const own = idsOf(state.hands[pid])
    for (const id of seenBy(again)) assert.ok(own.has(id), `rejoining player saw ${id}`)
    again.close()
  } finally { t.close() }
})

test('host switched the sitter view off: no hands to anyone, no toggle', async () => {
  const t = await table(4, { sitterView: false })
  try {
    const { state, byPid, roomCode } = t
    assert.equal(state.options.sitterView, false)
    for (const [pid, c] of Object.entries(byPid)) {
      assert.ok(!c.events.some(([e]) => e === 'sitter:hand'), `${pid} got sitter:hand`)
      const own = idsOf(state.hands[pid])
      for (const id of seenBy(c)) assert.ok(own.has(id), `${pid} saw ${id}`)
      assert.equal(await waitFor(c, 'hand:visibility'), null)
    }
    const pid = state.players.find((p) => p.handSeat === 0).id
    byPid[pid].emit('hand:hide', { roomCode, hidden: false })
    await waitFor(byPid[pid], 'game:error')

    const again = connect()
    again.emit('room:rejoin', { roomCode, token: state._seatTokens[state.sittingOutId] })
    const snap = await waitFor(again, 'room:rejoined')
    assert.equal(snap.revealedHands, null)
    assert.equal(seenBy(again).size, 0)
    again.close()
  } finally { t.close() }
})

test('3 players: unaffected — no sitter, no sitter events', async () => {
  const t = await table(3)
  try {
    const { state, byPid } = t
    assert.equal(state.sittingOutId, null)
    for (const [pid, c] of Object.entries(byPid)) {
      assert.ok(!c.events.some(([e]) => e === 'sitter:hand'))
      assert.equal(await waitFor(c, 'hand:visibility'), null)
      const own = idsOf(state.hands[pid])
      for (const id of seenBy(c)) assert.ok(own.has(id), `${pid} saw ${id}`)
    }
  } finally { t.close() }
})
