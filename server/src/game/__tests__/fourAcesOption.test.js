// Issue #3: with the room's "Négy ász bemondás" option OFF, négy ász must never be
// offered or accepted — neither as the declarer's bid nor as the defenders'
// ellen négy ász, at any timing.
const test = require('node:test')
const assert = require('node:assert/strict')
const G = require('../GameState')

const PLAYERS = ['a', 'b', 'c'].map((id, seatIndex) => ({ id, name: id.toUpperCase(), seatIndex }))

function newGame(options) {
  const state = G.createGameState('ROOM01', PLAYERS.map((p) => ({ ...p })), options)
  G.applyDeal(state)
  return state
}

const bidderId = (state) => state.players.find((p) => p.handSeat === state.bidding.currentBidderSeat).id

// Base game: the opener discards two and declares `payload`; everyone else passes.
function playBaseHand(options, payload) {
  const state = newGame(options)
  const opener = bidderId(state)
  G.applyBidDiscard(state, opener, state.hands[opener].slice(0, 2).map((c) => c.id))
  G.applyDeclare(state, opener, payload)
  while (state.phase !== 'PLAYING') G.applyBidPass(state, bidderId(state))
  return state
}

// Félkezes: the opener declares `payload` in the 5-card round; returns the state
// with the turn at the first defender.
function felkezBid(options, payload) {
  const state = newGame({ felkezes: true, ...options })
  G.applyDeclare(state, bidderId(state), payload)
  return state
}

const NO_FOUR_ACES = { fourAces: false }
const PARTI = { type: 'simple', color: 'normal' }
const ULTI = { type: 'trump', components: ['ulti'], color: 'normal' }

// Opening lead by the declarer, so the next player is the first defender.
function openingLead(state) {
  const decl = state.play.declarerId
  const legal = G._getLegalCardIds(state, decl)
  const card = legal.length ? legal[0] : state.hands[decl][0].id
  G.applyFirstLead(state, decl, card, 'makk', [])
  return bidderTurn(state)
}

function bidderTurn(state) {
  const { currentTrick } = state.play
  const seat = (currentTrick.leaderSeat + currentTrick.cards.length) % 3
  return state.players.find((p) => p.handSeat === seat).id
}

test('control: with négy ász ON the ellen négy ász is offered (teljes + félkez)', () => {
  const s = playBaseHand({}, PARTI)
  assert.ok(G.eligibleEllen(s, openingLead(s)).includes('ellen_negy_asz'))
  const f = felkezBid({}, { ...PARTI, trumpSuit: 'makk' })
  assert.ok(G.biddingKontraOptions(f, bidderId(f)).includes('ellen_negy_asz'))
})

test('declarer: négy ász bid is rejected alone or combined, in both rounds', () => {
  for (const components of [['four_aces'], ['four_aces', 'ulti'], ['four_aces', 'durchmars']]) {
    const s = newGame(NO_FOUR_ACES)
    const opener = bidderId(s)
    G.applyBidDiscard(s, opener, s.hands[opener].slice(0, 2).map((c) => c.id))
    assert.throws(() => G.applyDeclare(s, opener, { type: 'trump', components, color: 'normal' }), /Négy ász/)
    const f = newGame({ felkezes: true, ...NO_FOUR_ACES })
    assert.throws(() => G.applyDeclare(f, bidderId(f), { type: 'trump', components, color: 'normal', trumpSuit: 'zold' }), /Négy ász/)
  }
})

test('declarer: négy ász hozám add-on is rejected', () => {
  const f = felkezBid(NO_FOUR_ACES, { ...PARTI, trumpSuit: 'makk' })
  while (f.bidding.phase === 'BID') G.applyBidPass(f, bidderId(f))
  assert.equal(f.bidding.phase, 'POST_DEAL_DISCARD')
  const decl = f.bidding.currentHighBid.playerId
  assert.throws(() => G.applyBidDiscard(f, decl, f.hands[decl].slice(0, 2).map((c) => c.id), ['four_aces']), /Négy ász/)
})

test('ellen négy ász (teljes kéz, defender 1st card): not offered, crafted kontra rejected', () => {
  for (const payload of [PARTI, ULTI, { type: 'trump', components: ['forty_hundred'], color: 'normal' }]) {
    const s = playBaseHand(NO_FOUR_ACES, payload)
    const def = openingLead(s)
    assert.ok(!G.eligibleEllen(s, def).includes('ellen_negy_asz'))
    assert.throws(() => G.applyKontra(s, def, ['ellen_negy_asz']), /ellen mondást/)
    // Combined with a legitimate kontra in the same message: still rejected.
    assert.throws(() => G.applyKontra(s, def, [s.play.declaration.scoring[0], 'ellen_negy_asz']), /ellen mondást/)
    assert.equal(s.play.kontra.ellen_negy_asz, undefined)
  }
})

test('ellen négy ász (teljes kéz): ellen ulti alone still works', () => {
  const s = playBaseHand(NO_FOUR_ACES, PARTI)
  const def = openingLead(s)
  assert.deepEqual(G.eligibleEllen(s, def), ['ellen_ulti'])
  G.applyKontra(s, def, ['ellen_ulti'])
  assert.ok(s.play.kontra.ellen_ulti)
})

test('ellen négy ász (félkez 5-card bidding kontra): not offered, crafted kontra rejected', () => {
  for (const payload of [{ ...PARTI, trumpSuit: 'makk' }, { ...ULTI, trumpSuit: 'piros', color: 'red' }]) {
    const f = felkezBid(NO_FOUR_ACES, payload)
    const def = bidderId(f)
    assert.ok(!G.biddingKontraOptions(f, def).includes('ellen_negy_asz'))
    assert.throws(() => G.applyBiddingKontra(f, def, ['ellen_negy_asz']), /ellen mondást/)
    assert.throws(() => G.applyBiddingKontra(f, def, [f.bidding.currentHighBid.declaration.scoring[0], 'ellen_negy_asz']), /ellen mondást/)
    assert.equal(f.bidding.kontra.ellen_negy_asz, undefined)
  }
})

test('ellen négy ász: still unavailable after the félkez round, in the reopened 10-card play', () => {
  const f = felkezBid(NO_FOUR_ACES, { ...PARTI, trumpSuit: 'makk' })
  while (f.bidding.phase === 'BID') G.applyBidPass(f, bidderId(f))
  const decl = f.bidding.currentHighBid.playerId
  G.applyBidDiscard(f, decl, f.hands[decl].slice(0, 2).map((c) => c.id))
  while (f.phase !== 'PLAYING') G.applyBidPass(f, bidderId(f))
  const def = openingLead(f)
  assert.ok(!G.eligibleEllen(f, def).includes('ellen_negy_asz'))
  assert.throws(() => G.applyKontra(f, def, ['ellen_negy_asz']), /ellen mondást/)
})
