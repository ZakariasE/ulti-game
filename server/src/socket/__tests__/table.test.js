// Playing over the wire: whole hands through the real socket handlers for 3
// and 4 players, a buli session to settlement (Elszámolás stake, Lezárás), a
// reconnect in the middle of a hand, and players leaving.
const { resetDb } = require('../../__tests__/helpers/db')
const test = require('node:test')
const assert = require('node:assert/strict')
const S = require('../../__tests__/helpers/sockets')
const T = require('../../__tests__/helpers/table')
const { seedMathRandom } = require('../../__tests__/helpers/rng')
const { G, C } = T

let srv
test.before(async () => {
  seedMathRandom(7)
  srv = await S.startServer()
  await resetDb()
})
test.after(() => srv.close())

const last = (c, ev) => [...c.events].reverse().find(([e]) => e === ev)?.[1]
const sum = (o) => Object.values(o).reduce((s, v) => s + v, 0)

test('3 players: two hands over the sockets; every client gets the same result and scores', async () => {
  const t = await S.table(srv, 3)
  const draw = last(t.clients[0], 'game:started').draw
  assert.equal(draw.order.length, 3, 'the first deal shows the seat draw')
  for (const contract of [C.parti(), C.betli()]) {
    const r = await S.playHand(t, { contract })
    for (const c of t.clients) {
      const done = last(c, 'round:completed')
      assert.deepEqual(done.result.deltas, r.deltas)
      assert.deepEqual(done.scores, t.state.scores)
    }
    assert.equal(sum(t.state.scores), 0)
    await S.nextHand(t)
  }
  assert.equal(t.state.history.filter((h) => h.type === 'hand').length, 2)
})

test('3 players: each hand starts with 10/10/12 cards, and every client is told its own hand only', async () => {
  const t = await S.table(srv, 3)
  for (const [pid, c] of Object.entries(t.byPid)) {
    const dealt = last(c, 'hand:dealt').hand.map((x) => x.id)
    assert.deepEqual(dealt, T.handIds(t.state, pid))
  }
  const counts = last(t.clients[0], 'bid:state').handCounts
  assert.deepEqual(Object.values(counts).sort(), [10, 10, 12])
})

test('4 players: the dealer sits out and rotates over four hands', async () => {
  const t = await S.table(srv, 4)
  const sitters = []
  for (let h = 0; h < 4; h++) {
    sitters.push(t.state.sittingOutId)
    assert.equal(last(t.byPid[t.state.sittingOutId], 'hand:dealt').hand.length, 0)
    await S.playHand(t, { contract: C.parti() })
    if (h < 3) await S.nextHand(t)
  }
  assert.equal(new Set(sitters).size, 4, 'everyone sat out once')
  assert.equal(sum(t.state.scores), 0)
})

test('félkez hand over the sockets (named trump, second deal, reopened round)', async () => {
  const t = await S.table(srv, 3, { options: { felkezes: true } })
  assert.equal(last(t.clients[0], 'hand:dealt').hand.length, 5)
  const r = await S.playHand(t, { contract: C.parti({ suit: 'zold' }) })
  assert.ok(r)
  assert.equal(sum(r.deltas), 0)
})

test('buli session: hands → buli:completed → Elszámolás stake → Lezárás', async () => {
  const t = await S.table(srv, 3, { options: { buli: { on: true, handsPerBuli: 2, premium: 50 }, stake: 10 } })
  await S.playHand(t, { contract: C.parti() })
  await S.nextHand(t)
  await S.playHand(t, { contract: C.parti() })
  assert.equal(t.state.buli.over, true)
  await S.nextHand(t) // everyone continues → buli-over screen
  assert.equal(t.state.phase, 'BULI_OVER')
  const done = last(t.clients[1], 'buli:completed')
  assert.deepEqual(done.declaredScores, t.state.declaredScores)
  assert.equal(t.state.history.filter((h) => h.type === 'settlement').length, 1)

  // Elszámolás: any player may change the stake / currency for the table.
  await S.act(t, t.pid.b, 'buli:stake', { stake: 20, currency: 'EUR' })
  assert.deepEqual([t.state.options.stake, t.state.options.currency], [20, 'EUR'])
  assert.match(await S.refused(t, t.client('a'), 'buli:stake', { stake: -1 }), /Érvénytelen tét/)
  assert.match(await S.refused(t, t.client('a'), 'buli:stake', { stake: 5, currency: 'XYZ' }), /pénznem/)

  // Lezárás: c leaves for good; nobody can start another buli; c cannot come back.
  const token = t.state._seatTokens[t.pid.c]
  await S.act(t, t.pid.c, 'game:close')
  await S.waitFor(t.client('c'), 'game:left')
  assert.match(await S.refused(t, t.client('a'), 'buli:next'), /lezárták/)
  const again = srv.connect()
  again.emit('room:rejoin', { roomCode: t.roomCode, token })
  assert.match((await S.waitFor(again, 'room:rejoinFailed')).message, /lezártad/)
})

test('buli: the next buli needs every connected player; the previous winner deals', async () => {
  const t = await S.table(srv, 3, { options: { buli: { on: true, handsPerBuli: 1 } } })
  await S.playHand(t, { contract: C.parti() })
  await S.nextHand(t)
  const winner = t.state.buli.result.winnerId
  t.client('a').emit('buli:next', { roomCode: t.roomCode })
  await S.waitFor(t.client('a'), 'round:ready', { pred: (d) => d.readyCount === 1 })
  assert.equal(t.state.phase, 'BULI_OVER')
  t.client('b').emit('buli:next', { roomCode: t.roomCode })
  t.client('c').emit('buli:next', { roomCode: t.roomCode })
  await S.until(() => t.state.phase === 'BIDDING')
  assert.equal(t.state.buli.index, 2)
  assert.equal(t.state.players.find((p) => p.seatIndex === t.state.dealerIndex).id, winner)
})

test('a reconnect mid-hand restores the hand, the table and the turn; the game goes on', async () => {
  const t = await S.table(srv, 3)
  const s = t.state
  // Bid and play a few cards.
  while (s.phase === 'BIDDING') {
    const who = S.bidderId(s)
    if (s.bidding.phase === 'DISCARD') await S.act(t, who, 'bid:discard', { cardIds: s.talonInHand.cardIds })
    else if (s.bidding.phase === 'DECLARE') await S.act(t, who, 'bid:declare', C.parti())
    else await S.act(t, who, 'bid:pass')
  }
  for (let i = 0; i < 4; i++) {
    if (s.play.kontraNego) { for (const id of G.kontraNegoPending(s)) await S.act(t, id, 'kontra:nego', { lanes: [] }) }
    const who = T.toPlay(s)
    const cardId = G._getLegalCardIds(s, who)[0]
    if (!s.play.openingLeadDone) await S.act(t, who, 'play:firstLead', { cardId, trumpSuit: 'tok' })
    else await S.act(t, who, 'card:play', { cardId })
  }
  if (s.play.kontraNego) { for (const id of G.kontraNegoPending(s)) await S.act(t, id, 'kontra:nego', { lanes: [] }) }
  const who = T.toPlay(s)
  const token = s._seatTokens[who]
  t.byPid[who].close()
  await S.until(() => !s.players.find((p) => p.id === who).isConnected)

  const back = srv.connect()
  back.emit('room:rejoin', { roomCode: t.roomCode, token })
  const snap = await S.waitFor(back, 'room:rejoined')
  assert.equal(snap.phase, 'PLAYING')
  assert.deepEqual(snap.myHand.map((c) => c.id), T.handIds(s, who))
  assert.deepEqual(snap.currentTrick, s.play.currentTrick.cards)
  assert.equal(snap.completedTricks.length, s.play.completedTricks.length)
  assert.equal(snap.trumpSuit, 'tok')
  assert.deepEqual(snap.kontra, s.play.kontra)
  assert.deepEqual(snap.scores, s.scores)
  const turn = await S.waitFor(back, 'play:turnStart')
  assert.equal(turn.currentPlayerId, who)
  assert.deepEqual(turn.legalCardIds, G._getLegalCardIds(s, who))

  // The returning client plays on and the hand finishes.
  t.byPid[who] = back
  t.clients[t.clients.findIndex((c) => !c.connected)] = back
  await S.playHand(t, {})
  assert.equal(s.phase, 'SCORING')
})

test('leaving the lobby frees the seat and re-numbers the others', async () => {
  const t = await S.table(srv, 3, { start: false })
  const leaver = t.client('b')
  leaver.emit('room:create', { playerName: 'Elsewhere', options: {} }) // creating another room leaves this one
  await S.waitFor(leaver, 'room:created')
  await S.until(() => t.state.players.length === 2)
  assert.deepEqual(t.state.players.map((p) => p.seatIndex), [0, 1])
  assert.ok(!t.state.players.some((p) => p.id === t.pid.b))
})

test('a player who leaves mid-game keeps the seat (offline) and the others wait for them', async () => {
  const t = await S.table(srv, 3)
  await S.playHand(t, { contract: C.parti() })
  const gone = t.client('c')
  gone.close()
  await S.until(() => !t.state.players.find((p) => p.id === t.pid.c).isConnected)
  assert.equal(t.state.players.length, 3)
  // "Next hand" counts only connected players: the two remaining can go on.
  for (const c of [t.client('a'), t.client('b')]) c.emit('round:continue', { roomCode: t.roomCode })
  await S.until(() => t.state.phase === 'BIDDING')
  assert.equal(t.state.hands[t.pid.c].length >= 10, true, 'the absent player is still dealt in')
})
