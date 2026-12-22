// Known bugs, found while writing this suite (by reading the code and by the
// "wild" fuzzing described in TESTING.md). Each test asserts the CORRECT
// behaviour and is marked `todo`, so it is reported but does not fail the run.
// When a bug is fixed, its test starts passing — then drop the `todo`.
//
// Common cause of 1–5: the engine changes state before it has finished
// validating the action, so a refused action leaves part of itself applied.
const test = require('node:test')
const assert = require('node:assert/strict')
const T = require('../../__tests__/helpers/table')
const { snapshot } = require('../../__tests__/helpers/agent')
const { G, C } = T

// Assert `fn` is refused and the state is exactly as before.
function refusedCleanly(state, fn, message) {
  const before = snapshot(state)
  assert.throws(fn, message)
  assert.equal(snapshot(state), before, 'the refused action changed the state')
}

test('BUG 1: a refused opening lead must not fix the trump or mark the lead as done', {
  todo: 'applyFirstLead sets declaration.trumpSuit and openingLeadDone before _playCardCore validates the card; the client then keeps sending play:firstLead and gets "Opening lead already played" (stuck until a reload), and the trump stays the first one named',
}, () => {
  const s = T.newGame()
  T.deal(s, { a: 'tok_7 tok_9 zold_asz zold_10 zold_kiraly makk_asz makk_10 makk_kiraly piros_asz piros_10' })
  T.declare(s, C.ulti()) // hidden trump: the legal list is computed before tök is named
  assert.ok(G._getLegalCardIds(s, 'a').includes('tok_7'))
  refusedCleanly(s, () => G.applyFirstLead(s, 'a', 'tok_7', 'tok', []), /Illegal card/)
  G.applyFirstLead(s, 'a', 'zold_asz', 'zold', [])
  assert.equal(s.play.declaration.trumpSuit, 'zold')
})

test('BUG 2: a refused hozám discard must not move the two cards into the talon', {
  todo: 'applyBidDiscard sets state.talon and removes the cards from the hand before expandDeclaration (or the Négy ász option check) can throw; a retry then fails with "Card … not in hand", or discards two more cards (a 8-card hand, 4 cards gone)',
}, () => {
  const s = T.newGame({ options: { felkezes: true } })
  T.dealSeeded(s, 1)
  G.applyDeclare(s, 'a', C.ulti({ suit: 'makk' }))
  while (s.bidding.phase === 'BID') G.applyBidPass(s, T.bidder(s))
  const two = T.handIds(s, 'a').slice(-2)
  refusedCleanly(s, () => G.applyBidDiscard(s, 'a', two, ['ulti']), /Már benne van/)
  G.applyBidDiscard(s, 'a', two)
  assert.equal(s.hands.a.length, 10)
})

test('BUG 2b: same with the Négy ász room option off', {
  todo: 'the fourAces check in applyBidDiscard also runs after the talon has been set aside',
}, () => {
  const s = T.newGame({ options: { felkezes: true, fourAces: false } })
  T.dealSeeded(s, 2)
  G.applyDeclare(s, 'a', C.parti({ suit: 'makk' }))
  while (s.bidding.phase === 'BID') G.applyBidPass(s, T.bidder(s))
  refusedCleanly(s, () => G.applyBidDiscard(s, 'a', T.handIds(s, 'a').slice(-2), ['four_aces']), /Négy ász/)
})

test('BUG 3: a play kontra with one invalid lane must not raise the valid ones', {
  todo: 'applyKontra raises lane by lane and throws on the first bad one; the lanes before it stay raised (needs a crafted message — the client only sends eligible lanes)',
}, () => {
  const s = T.newGame()
  T.dealSeeded(s, 3)
  T.declare(s, C.parti())
  T.play(s, [T.firstLegal(s, 'a')])
  refusedCleanly(s, () => G.applyKontra(s, 'b', ['parti', 'durchmars']), /Not part of this declaration/)
})

test('BUG 4: a félkez bidding kontra with one invalid lane must not raise the valid ones', {
  todo: 'applyBiddingKontra has the same lane-by-lane partial update as applyKontra (crafted message)',
}, () => {
  const s = T.newGame({ options: { felkezes: true } })
  T.dealSeeded(s, 4)
  G.applyDeclare(s, 'a', C.ulti({ suit: 'zold' }))
  refusedCleanly(s, () => G.applyBiddingKontra(s, 'b', ['ulti', 'four_aces']), /Not part of this bid/)
})

test('BUG 5: marriages sent with a refused card must not be recorded', {
  todo: 'applyPlayCard records the announced marriages before checking whose turn it is / that the card is legal (crafted message; harmless today because the same player could announce them on their real first card)',
}, () => {
  const s = T.newGame()
  T.deal(s, { c: 'makk_kiraly makk_felso zold_7 zold_8 zold_9 piros_7 piros_8 piros_9 tok_7 tok_8' })
  T.declare(s, C.parti())
  T.play(s, [T.firstLegal(s, 'a')])
  refusedCleanly(s, () => G.applyPlayCard(s, 'c', 'makk_kiraly', ['makk']), /Not your turn/)
})

test('BUG 6: a card sent during bidding is refused with a message, not a TypeError', {
  todo: 'applyPlayCard / applyFirstLead read state.play without checking the phase; over the socket the player sees "Cannot read properties of null (reading \'openingLeadDone\')"',
}, () => {
  const s = T.newGame()
  T.dealSeeded(s, 6)
  const id = T.handIds(s, 'a')[0]
  for (const fn of [() => G.applyPlayCard(s, 'a', id), () => G.applyFirstLead(s, 'a', id, 'makk')]) {
    assert.throws(fn, (err) => err.constructor === Error)
  }
})
