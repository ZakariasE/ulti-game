// A real socket.io server (the production wiring from src/index.js: handshake
// auth, account and game handlers) with fake clients, one per seat.
//
//   const srv = await startServer()            // in test.before
//   const t = await table(srv, 3)              // 3 clients seated, game started
//   await act(t, 'a', 'bid:pass')              // emit as a seat, wait for the effect
//   await playHand(t, { contract: C.parti() }) // a whole hand over the wire
//   await srv.close()                          // in test.after
//
// Seats are named 'a', 'b', 'c', 'd' in client order (t.pid.a is that client's
// real player id). The server shuffles with Math.random, so call
// seedMathRandom(seed) once per file for reproducible deals.
require('./db') // in-memory database, before src/db is loaded
const assert = require('node:assert/strict')
const { io: ioClient } = require('socket.io-client')
const G = require('../../game/GameState')

// The server holds each finished trick on the table for 2 s; tests run that
// pause at once (nothing else in the server or socket.io uses a 2000 ms delay).
// PR #8's 0.7 s last-card autoplay is left alone: the test clients always play
// well within it, so the server finds nothing left to auto-play.
function fastTimers() {
  const real = global.setTimeout
  if (real.__fast) return
  const fast = (fn, ms, ...args) => real(fn, ms === 2000 ? 0 : ms, ...args)
  fast.__fast = true
  global.setTimeout = fast
}

async function startServer({ quiet = true } = {}) {
  fastTimers()
  const restoreLog = quiet ? silenceLogs() : () => {}
  const { server, io } = require('../../index')
  const rooms = require('../../rooms/RoomManager')
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}`
  const clients = []
  return {
    url, io, rooms, clients,
    connect: (opts) => { const c = connect(url, opts); clients.push(c); return c },
    async close() {
      clients.forEach((c) => c.close())
      await new Promise((resolve) => io.close(() => resolve()))
      // Disconnects arm a 30-min "abandoned room" timer — don't hold the run open.
      for (const timer of rooms.emptyTimers.values()) clearTimeout(timer)
      rooms.emptyTimers.clear()
      restoreLog()
    },
  }
}

// The server logs every connect / disconnect; keep test output readable.
function silenceLogs() {
  const { log, warn } = console
  console.log = () => {}
  console.warn = () => {}
  return () => { console.log = log; console.warn = warn }
}

// A client that records every event it receives in `c.events` ([name, data]).
function connect(url, { token } = {}) {
  const c = ioClient(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: token ? { token } : {} })
  c.events = []
  c.onAny((ev, data) => c.events.push([ev, data]))
  return c
}

// Wait for an event (already received after index `since`, or future).
function waitFor(c, ev, { pred = () => true, since = 0, ms = 3000 } = {}) {
  const seen = c.events.slice(since).find(([e, d]) => e === ev && pred(d))
  if (seen) return Promise.resolve(seen[1])
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { c.off(ev, on); reject(new Error(`timeout waiting for ${ev}`)) }, ms)
    function on(d) { if (pred(d)) { clearTimeout(timer); c.off(ev, on); resolve(d) } }
    c.on(ev, on)
  })
}

// An ack-style request (auth:*, profile:*).
const request = (c, ev, payload) => c.timeout(3000).emitWithAck(ev, payload)

// Poll until fn() is truthy (the server handles events asynchronously).
async function until(fn, ms = 3000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = fn()
    if (v) return v
    await new Promise((r) => setImmediate(r))
  }
  throw new Error('condition not reached in time')
}

const pause = (ms = 50) => new Promise((r) => setTimeout(r, ms))

// Seat n clients in one room and (unless start:false) start the game. `users`
// are session tokens per seat (null = guest).
async function table(srv, n, { options = {}, tokens = [], start = true } = {}) {
  const clients = Array.from({ length: n }, (_, i) => srv.connect({ token: tokens[i] }))
  await Promise.all(clients.map((c) => waitFor(c, 'auth:state')))
  clients[0].emit('room:create', { playerName: 'A', options })
  const { roomCode } = await waitFor(clients[0], 'room:created')
  for (let i = 1; i < n; i++) {
    clients[i].emit('room:join', { roomCode, playerName: 'ABCD'[i] })
    await waitFor(clients[i], 'room:joined')
  }
  const state = srv.rooms.getRoom(roomCode)
  const names = ['a', 'b', 'c', 'd']
  const pid = {}
  const byPid = {}
  clients.forEach((c, i) => {
    pid[names[i]] = srv.rooms.getRoomBySocket(c.id).pid
    byPid[pid[names[i]]] = c
  })
  const t = { srv, roomCode, state, clients, pid, byPid, client: (name) => clients[names.indexOf(name)] }
  if (start) {
    clients[0].emit('game:start', { roomCode })
    await Promise.all(clients.map((c) => waitFor(c, 'bid:state')))
  }
  return t
}

// JSON of the room state (Sets as arrays), to notice that an event took effect.
const stateKey = (state) => JSON.stringify(state, (k, v) => (v instanceof Set ? [...v] : v))

// Emit `ev` from the seat with player id `pid` (with the room code added) and
// wait until the server state changes. A game:error back to that client throws.
async function act(t, pid, ev, payload = {}) {
  const c = t.byPid[pid] || t.client(pid)
  const before = stateKey(t.state)
  const mark = c.events.length
  c.emit(ev, { roomCode: t.roomCode, ...payload })
  const errorBack = () => c.events.slice(mark).find(([e]) => e === 'game:error' || e === 'room:error')
  await until(() => errorBack() || stateKey(t.state) !== before)
  const err = errorBack()
  if (err) throw new Error(err[1].message)
}

// Emit and expect a game:error (and no state change).
async function refused(t, client, ev, payload = {}) {
  const before = stateKey(t.state)
  const mark = client.events.length
  client.emit(ev, { roomCode: t.roomCode, ...payload })
  const err = await waitFor(client, 'game:error', { since: mark })
  assert.equal(stateKey(t.state), before, `${ev} was refused but changed the state`)
  return err.message
}

const bidderId = (state) => state.players.find((p) => p.handSeat === state.bidding.currentBidderSeat).id

// Play one whole hand over the sockets: the first bidder declares `contract`
// (félkez: needs a named trump), the others pass, and every card is chosen from
// the legalCardIds the server sent THAT player in play:turnStart.
async function playHand(t, { contract, trump = 'makk', choose = (legal) => legal[0] } = {}) {
  const s = t.state
  let declared = false
  while (s.phase === 'BIDDING') {
    const who = bidderId(s)
    const b = s.bidding
    if (b.phase === 'DISCARD') await act(t, who, 'bid:discard', { cardIds: s.talonInHand.cardIds })
    else if (b.phase === 'POST_DEAL_DISCARD') await act(t, who, 'bid:discard', { cardIds: s.hands[who].slice(-2).map((c) => c.id) })
    else if (!declared && (b.phase === 'DECLARE' || b.phase === 'BID')) { declared = true; await act(t, who, 'bid:declare', contract) }
    else await act(t, who, 'bid:pass')
  }
  while (s.phase === 'PLAYING') {
    if (s.play.kontraNego) {
      for (const id of G.kontraNegoPending(s)) await act(t, id, 'kontra:nego', { lanes: [] })
      continue
    }
    const tr = s.play.currentTrick
    const who = s.players.find((p) => p.handSeat === (tr.leaderSeat + tr.cards.length) % 3).id
    const c = t.byPid[who]
    // The prompt for THIS turn: same player, and exactly the server's legal list.
    const want = JSON.stringify(G._getLegalCardIds(s, who))
    const turn = await waitFor(c, 'play:turnStart', {
      pred: (d) => d.currentPlayerId === who && JSON.stringify(d.legalCardIds) === want,
      since: c._turnMark || 0,
    })
    c._turnMark = c.events.length
    const cardId = choose(turn.legalCardIds)
    if (turn.needsOpeningLead) await act(t, who, 'play:firstLead', { cardId, trumpSuit: trump, announcedMarriages: [] })
    else await act(t, who, 'card:play', { cardId })
  }
  await Promise.all(t.clients.filter((c) => c.connected).map((c) => waitFor(c, 'round:completed', { since: c._roundMark || 0 })))
  t.clients.forEach((c) => { c._roundMark = c.events.length })
  return s.roundResult
}

// Everyone connected says "next hand".
async function nextHand(t) {
  for (const c of t.clients.filter((x) => x.connected)) c.emit('round:continue', { roomCode: t.roomCode })
  await until(() => t.state.phase === 'BIDDING' || t.state.phase === 'BULI_OVER')
  await pause(20)
}

module.exports = {
  fastTimers, startServer, connect, waitFor, request, until, pause, table, act, refused, playHand, nextHand, bidderId, stateKey,
}
