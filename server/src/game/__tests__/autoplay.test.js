const test = require('node:test')
const assert = require('node:assert')
const {
  createGameState, applyDeal, applyBidDiscard, applyDeclare, applyBidPass,
  applyFirstLead, applyPlayCard, startClaim, respondClaim, autoPlayCard,
  _getLegalCardIds,
} = require('../GameState')

// A base-game hand (no house rules): the first bidder declares a plain Parti,
// everyone passes, and play begins.
function startHand() {
  const players = ['A', 'B', 'C'].map((name, i) => ({ id: `p${i}`, name, seatIndex: i }))
  const state = createGameState('TEST', players, {})
  applyDeal(state)
  const bidder = () => state.players.find((p) => p.handSeat === state.bidding.currentBidderSeat).id
  let declared = false
  while (state.phase === 'BIDDING') {
    const id = bidder()
    if (state.bidding.phase === 'DISCARD') applyBidDiscard(state, id, state.hands[id].slice(0, 2).map((c) => c.id))
    else if (state.bidding.phase === 'DECLARE' && !declared) {
      applyDeclare(state, id, { type: 'simple', color: 'normal' })
      declared = true
    } else applyBidPass(state, id)
  }
  return state
}

function turnPlayer(state) {
  const t = state.play.currentTrick
  return state.players.find((p) => p.handSeat === (t.leaderSeat + t.cards.length) % 3).id
}

function playOne(state) {
  const id = turnPlayer(state)
  const cardId = _getLegalCardIds(state, id)[0]
  if (!state.play.openingLeadDone) return applyFirstLead(state, id, cardId, 'makk', [])
  return applyPlayCard(state, id, cardId)
}

test('autoplay fires only for the last card, on that player\'s turn', () => {
  const state = startHand()
  assert.strictEqual(state.phase, 'PLAYING')
  assert.strictEqual(autoPlayCard(state), null, 'not before the opening lead')

  while (state.play.trickCount < 9) {
    assert.strictEqual(autoPlayCard(state), null)
    playOne(state)
  }
  // Trick 10: every player has one card left; each is auto-played in turn.
  for (let i = 0; i < 3; i++) {
    const id = turnPlayer(state)
    const due = autoPlayCard(state)
    assert.deepStrictEqual(due, { playerId: id, cardId: state.hands[id][0].id })
    applyPlayCard(state, due.playerId, due.cardId)
    // Already played (e.g. the player clicked first): nothing more for them.
    assert.ok(!autoPlayCard(state) || autoPlayCard(state).playerId !== id)
  }
  assert.strictEqual(autoPlayCard(state), null, 'hand over')
  assert.strictEqual(state.phase, 'SCORING')
})

test('autoplay holds while a claim is pending, and resumes once it is refused', () => {
  // A claim needs the declarer on lead for trick 10: deal until that happens.
  let state
  for (let i = 0; i < 200; i++) {
    state = startHand()
    while (state.play.trickCount < 9) playOne(state)
    if (turnPlayer(state) === state.play.declarerId) break
  }
  const declarer = state.play.declarerId
  assert.strictEqual(turnPlayer(state), declarer)
  startClaim(state, declarer)
  assert.strictEqual(autoPlayCard(state), null)
  respondClaim(state, state.play.defenderIds[0], false) // one refusal is enough
  assert.strictEqual(autoPlayCard(state).playerId, declarer)
})

test('autoplay holds during the post-trick-1 kontra negotiation and a bedobás', () => {
  const state = startHand()
  while (state.play.trickCount < 9) playOne(state)
  assert.ok(autoPlayCard(state))
  state.play.kontraNego = { turn: 'declarer', acted: {} }
  assert.strictEqual(autoPlayCard(state), null)
  state.play.kontraNego = null
  state.play.concede = { stage: 'defenders', responses: {} }
  assert.strictEqual(autoPlayCard(state), null)
})
