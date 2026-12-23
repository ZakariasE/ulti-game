// A refused action must change nothing. These used to leave part of themselves
// applied: the trump fixed by a refused opening lead, talon cards moved by a
// refused hozámondás, some lanes raised by a partly invalid kontra, marriages
// recorded with a refused card, and a kontra committed with a refused card.
// Actions sent in the wrong phase must be refused with a message, not a TypeError.
// (Reported in PR #14.)
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const { Server } = require('socket.io')
const { io: ioClient } = require('socket.io-client')
const G = require('../GameState')
const { createDeck } = require('../deck')
const { registerHandlers } = require('../../socket/handlers')
const rooms = require('../../rooms/RoomManager')

const P = () => ['a', 'b', 'c'].map((id, i) => ({ id, name: id, seatIndex: i }))
const cur = (s) => s.players.find((p) => p.handSeat === s.bidding.currentBidderSeat).id
const onTurn = (s) => {
  const t = s.play.currentTrick
  const seat = (t.leaderSeat + t.cards.length) % 3
  return s.players.find((p) => p.handSeat === seat).id
}

// What a refused action must leave exactly as it was.
const snap = (s) => JSON.stringify({
  phase: s.phase, hands: s.hands, talon: s.talon, talonInHand: s.talonInHand,
  bidding: s.bidding, play: s.play,
})
function refusedCleanly(s, fn, message) {
  const before = snap(s)
  assert.throws(fn, message)
  assert.equal(snap(s), before, 'the refused action changed the state')
}

// Base game: the first bidder takes `payload`, everyone passes, play starts.
function inPlay(payload, options = {}) {
  const s = G.createGameState('X', P(), options)
  s.phase = 'DEALING'
  G.applyDeal(s)
  const b = cur(s)
  const h = s.hands[b]
  G.applyBidDiscard(s, b, [h[0].id, h[1].id])
  G.applyDeclare(s, b, payload)
  while (s.phase !== 'PLAYING') G.applyBidPass(s, cur(s))
  return s
}

// Re-deal the hands at play start: `spec` fixes some players' cards, the rest
// of the deck fills the other hands and the talon.
function setHands(s, spec) {
  const fixed = new Set(Object.values(spec).flat())
  const rest = createDeck().filter((c) => !fixed.has(c.id))
  const byId = Object.fromEntries(createDeck().map((c) => [c.id, c]))
  for (const p of s.players) {
    s.hands[p.id] = spec[p.id] ? spec[p.id].map((id) => byId[id]) : rest.splice(0, 10)
  }
  s.talon = rest.splice(0, 2)
}

// Félkezes: the first bidder declares in the 5-card round, all pass, and the
// second deal lands — the declarer is now setting their talon.
function felkezAtTalon(payload, options = {}) {
  const s = G.createGameState('X', P(), { felkezes: true, ...options })
  s.phase = 'DEALING'
  G.applyDeal(s)
  const d = cur(s)
  G.applyDeclare(s, d, payload)
  while (s.bidding.phase === 'BID') G.applyBidPass(s, cur(s))
  assert.equal(s.bidding.phase, 'POST_DEAL_DISCARD')
  return { s, d }
}

const ulti = { type: 'trump', components: ['ulti'], color: 'normal' }
const parti = { type: 'simple', color: 'normal' }

test('a refused opening lead fixes neither the trump nor the lead', () => {
  const s = inPlay(ulti)
  const d = s.play.declarerId
  setHands(s, { [d]: ['tok_7', 'tok_9', 'zold_asz', 'zold_10', 'zold_kiraly', 'makk_asz', 'makk_10', 'makk_kiraly', 'piros_asz', 'piros_10'] })
  // Before the trump is named the 7 looks playable; naming tök makes it the ulti 7.
  assert.ok(G._getLegalCardIds(s, d).includes('tok_7'))
  refusedCleanly(s, () => G.applyFirstLead(s, d, 'tok_7', 'tok', []), /Illegal card/)
  G.applyFirstLead(s, d, 'zold_asz', 'zold', [])
  assert.equal(s.play.declaration.trumpSuit, 'zold')
  assert.equal(s.play.openingLeadDone, true)
})

test('an opening lead with a marriage the declarer lacks is refused cleanly', () => {
  const s = inPlay(parti)
  const d = s.play.declarerId
  setHands(s, { [d]: ['tok_7', 'tok_9', 'zold_asz', 'zold_10', 'zold_kiraly', 'makk_asz', 'makk_10', 'makk_kiraly', 'piros_asz', 'piros_10'] })
  refusedCleanly(s, () => G.applyFirstLead(s, d, 'zold_asz', 'tok', ['piros']), /do not hold/)
  G.applyFirstLead(s, d, 'zold_asz', 'makk', [])
  assert.equal(s.play.declaration.trumpSuit, 'makk')
})

test('a refused hozámondás leaves the talon cards in the hand', () => {
  const { s, d } = felkezAtTalon({ ...ulti, trumpSuit: 'makk' })
  const two = s.hands[d].slice(-2).map((c) => c.id)
  refusedCleanly(s, () => G.applyBidDiscard(s, d, two, ['ulti']), /Már benne van/)
  G.applyBidDiscard(s, d, two)
  assert.equal(s.hands[d].length, 10)
  assert.deepEqual(s.talon.map((c) => c.id), two)
})

test('a refused Négy ász hozámondás (option off) leaves the talon cards in the hand', () => {
  const { s, d } = felkezAtTalon({ ...parti, trumpSuit: 'makk' }, { fourAces: false })
  const two = s.hands[d].slice(-2).map((c) => c.id)
  refusedCleanly(s, () => G.applyBidDiscard(s, d, two, ['four_aces']), /Négy ász/)
})

test('discarding the same card twice is refused', () => {
  const s = G.createGameState('X', P(), {})
  s.phase = 'DEALING'
  G.applyDeal(s)
  const b = cur(s)
  const id = s.hands[b][0].id
  refusedCleanly(s, () => G.applyBidDiscard(s, b, [id, id]), /exactly 2/)
})

test('a play kontra with one invalid lane raises none of them', () => {
  const s = inPlay(parti)
  const d = s.play.declarerId
  G.applyFirstLead(s, d, G._getLegalCardIds(s, d)[0], 'makk', [])
  const def = onTurn(s)
  refusedCleanly(s, () => G.applyKontra(s, def, ['parti', 'durchmars']), /Not part of this declaration/)
  G.applyKontra(s, def, ['parti'])
  assert.equal(s.play.kontra.parti.level, 2)
})

test('a félkez bidding kontra with one invalid lane raises none of them', () => {
  const s = G.createGameState('X', P(), { felkezes: true })
  s.phase = 'DEALING'
  G.applyDeal(s)
  G.applyDeclare(s, cur(s), { ...ulti, trumpSuit: 'zold' })
  const def = cur(s)
  refusedCleanly(s, () => G.applyBiddingKontra(s, def, ['ulti', 'four_aces']), /Not part of this bid/)
  G.applyBiddingKontra(s, def, ['ulti'])
  assert.equal(s.bidding.kontra.ulti.level, 4)
})

test('marriages sent with a refused card are not recorded', () => {
  const s = inPlay(parti)
  const d = s.play.declarerId
  const [x, y] = s.play.defenderIds
  setHands(s, { [y]: ['makk_kiraly', 'makk_felso', 'zold_7', 'zold_8', 'zold_9', 'piros_7', 'piros_8', 'piros_9', 'tok_7', 'tok_8'] })
  G.applyFirstLead(s, d, G._getLegalCardIds(s, d)[0], 'tok', [])
  const notDue = onTurn(s) === x ? y : x
  const holder = y
  if (notDue === holder) {
    refusedCleanly(s, () => G.applyPlayCard(s, holder, 'makk_kiraly', ['makk']), /Not your turn/)
  } else {
    // The holder is due: send a card that is not in their hand.
    refusedCleanly(s, () => G.applyPlayCard(s, holder, 'makk_asz', ['makk']), /Illegal card/)
  }
  assert.equal(s.play.marriages[holder], undefined)
})

test('cards and bids sent in the wrong phase get a plain error', () => {
  const s = G.createGameState('X', P(), {})
  s.phase = 'DEALING'
  G.applyDeal(s) // bidding
  const b = cur(s)
  const id = s.hands[b][0].id
  for (const fn of [() => G.applyPlayCard(s, b, id), () => G.applyFirstLead(s, b, id, 'makk')]) {
    assert.throws(fn, (err) => err.constructor === Error && /Not in play/.test(err.message))
  }
  const lobby = G.createGameState('Y', P(), {})
  for (const fn of [() => G.applyBidPass(lobby, 'a'), () => G.applyDeclare(lobby, 'a', parti),
    () => G.applyRob(lobby, 'a'), () => G.applyBidDiscard(lobby, 'a', ['x', 'y']),
    () => G.applyBiddingKontra(lobby, 'a', ['parti'])]) {
    assert.throws(fn, (err) => err.constructor === Error && /Not in bidding/.test(err.message))
  }
})

test('no card can be played while a bedobás is being negotiated', () => {
  const s = inPlay(parti)
  const d = s.play.declarerId
  G.applyFirstLead(s, d, G._getLegalCardIds(s, d)[0], 'makk', [])
  s.play.concede = { stage: 'defenders', responses: {}, options: { hundred: true, ellen: false, csendes: false } }
  const def = onTurn(s)
  refusedCleanly(s, () => G.applyPlayCard(s, def, G._getLegalCardIds(s, def)[0]), /bedobás/)
})

// ── Over the socket: a kontra sent with a refused card stays unsaid ─────────

test('a kontra riding on a refused card is not applied', async () => {
  const server = http.createServer()
  const io = new Server(server)
  io.on('connection', (socket) => registerHandlers(io, socket))
  await new Promise((r) => server.listen(0, r))
  const url = `http://localhost:${server.address().port}`
  const clients = []
  try {
    const connect = () => {
      const c = ioClient(url, { transports: ['websocket'], forceNew: true })
      c.events = []
      c.onAny((ev, data) => c.events.push([ev, data]))
      clients.push(c)
      return c
    }
    const waitFor = (c, ev) => new Promise((resolve, reject) => {
      const seen = c.events.find(([e]) => e === ev)
      if (seen) return resolve(seen[1])
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${ev}`)), 2000)
      c.once(ev, (d) => { clearTimeout(timer); resolve(d) })
    })
    const [c0, c1, c2] = [connect(), connect(), connect()]
    c0.emit('room:create', { playerName: 'P0', options: {} })
    const { roomCode } = await waitFor(c0, 'room:created')
    c1.emit('room:join', { roomCode, playerName: 'P1' })
    await waitFor(c1, 'room:joined')
    c2.emit('room:join', { roomCode, playerName: 'P2' })
    await waitFor(c2, 'room:joined')
    c0.emit('game:start', { roomCode })
    await Promise.all([c0, c1, c2].map((c) => waitFor(c, 'bid:state')))

    // Drive the bidding on the server state: a plain parti, opening lead made.
    const s = rooms.getRoom(roomCode)
    const b = cur(s)
    G.applyBidDiscard(s, b, s.hands[b].slice(0, 2).map((c) => c.id))
    G.applyDeclare(s, b, parti)
    while (s.phase !== 'PLAYING') G.applyBidPass(s, cur(s))
    const d = s.play.declarerId
    G.applyFirstLead(s, d, G._getLegalCardIds(s, d)[0], 'makk', [])

    const def = onTurn(s)
    const client = [c0, c1, c2].find((c) => rooms.getRoomBySocket(c.id).pid === def)
    const illegal = s.hands[def].find((c) => !G._getLegalCardIds(s, def).includes(c.id))
    const notMine = s.hands[d][0].id
    client.events.length = 0
    client.emit('card:play', { roomCode, cardId: illegal ? illegal.id : notMine, kontra: ['parti'] })
    const err = await waitFor(client, 'game:error')
    assert.match(err.message, /Illegal card/)
    assert.equal(s.play.kontra.parti.level, 1, 'the kontra was applied with a refused card')
    assert.ok(!client.events.some(([e]) => e === 'kontra:updated'))
  } finally {
    clients.forEach((c) => c.close())
    io.close()
    server.close()
    for (const timer of rooms.emptyTimers.values()) clearTimeout(timer)
  }
})

test('a second bedobás request does not reset an open negotiation', () => {
  const s = inPlay({ type: 'trump', components: ['forty_hundred'], color: 'red' })
  s.play.openingLeadDone = true // play begun, trump 7 unplayed → csendes may be demanded
  const d = s.play.declarerId
  assert.equal(G.startConcede(s, d).stage, 'defenders')
  G.respondConcede(s, s.play.defenderIds[0], 'csendes')
  refusedCleanly(s, () => G.startConcede(s, d), /bedobás/)
})

test('the old play:concede event opens the negotiation too', async () => {
  const server = http.createServer()
  const io = new Server(server)
  io.on('connection', (socket) => registerHandlers(io, socket))
  await new Promise((r) => server.listen(0, r))
  const url = `http://localhost:${server.address().port}`
  const clients = []
  try {
    const connect = () => {
      const c = ioClient(url, { transports: ['websocket'], forceNew: true })
      c.events = []
      c.onAny((ev, data) => c.events.push([ev, data]))
      clients.push(c)
      return c
    }
    const waitFor = (c, ev) => new Promise((resolve, reject) => {
      const seen = c.events.find(([e]) => e === ev)
      if (seen) return resolve(seen[1])
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${ev}`)), 2000)
      c.once(ev, (x) => { clearTimeout(timer); resolve(x) })
    })
    const [c0, c1, c2] = [connect(), connect(), connect()]
    c0.emit('room:create', { playerName: 'P0', options: {} })
    const { roomCode } = await waitFor(c0, 'room:created')
    c1.emit('room:join', { roomCode, playerName: 'P1' })
    await waitFor(c1, 'room:joined')
    c2.emit('room:join', { roomCode, playerName: 'P2' })
    await waitFor(c2, 'room:joined')
    c0.emit('game:start', { roomCode })
    await Promise.all([c0, c1, c2].map((c) => waitFor(c, 'bid:state')))

    const s = rooms.getRoom(roomCode)
    const b = cur(s)
    G.applyBidDiscard(s, b, s.hands[b].slice(0, 2).map((c) => c.id))
    G.applyDeclare(s, b, { type: 'trump', components: ['forty_hundred'], color: 'red' })
    while (s.phase !== 'PLAYING') G.applyBidPass(s, cur(s))
    s.play.openingLeadDone = true
    const d = s.play.declarerId
    const client = [c0, c1, c2].find((c) => rooms.getRoomBySocket(c.id).pid === d)
    client.emit('play:concede', { roomCode, hundred: false })
    const pending = await waitFor(client, 'concede:pending')
    assert.equal(pending.stage, 'defenders')
    assert.equal(s.phase, 'PLAYING', 'the declarer skipped the defenders')
  } finally {
    clients.forEach((c) => c.close())
    io.close()
    server.close()
    for (const timer of rooms.emptyTimers.values()) clearTimeout(timer)
  }
})
