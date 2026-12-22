// Kötelező betli (the félkez betli that completes the declarer's required
// saying): both defenders must kontra it, so when the first kontras their line
// the second's is kontra'd automatically and their turn is skipped.
const test = require('node:test')
const assert = require('node:assert/strict')
const G = require('../GameState')

const KOTELEZO = { felkezes: true, buli: { on: true, handsPerBuli: 18, premium: 50 }, kotelezo: { on: true } }
const BETLI = { type: 'notrump', contract: 'betli' }

function setup(options = KOTELEZO) {
  const players = ['a', 'b', 'c'].map((id, seatIndex) => ({ id, name: id.toUpperCase(), seatIndex }))
  const state = G.createGameState('T', players, options)
  if (options.buli?.on) G.startBuli(state)
  G.applyDeal(state)
  const at = (seat) => state.players.find((p) => p.handSeat === seat).id
  const s0 = state.bidding.currentBidderSeat
  return { state, decl: at(s0), d1: at((s0 + 1) % 3), d2: at((s0 + 2) % 3) }
}
const turn = (state) => state.players.find((p) => p.handSeat === state.bidding.currentBidderSeat).id

test('first defender kontras → the second is kontra\'d for them; back to the declarer', () => {
  const { state, decl, d1, d2 } = setup()
  G.applyDeclare(state, decl, BETLI)
  assert.equal(state.bidding.mandatoryBetli, true)
  assert.equal(turn(state), d1)

  const res = G.applyBiddingKontra(state, d1, [d1])
  assert.deepEqual(res.raised.sort(), [d1, d2].sort())
  assert.equal(state.bidding.kontra[d1].level, 4)
  assert.equal(state.bidding.kontra[d2].level, 4)
  assert.equal(state.bidding.kontra[d2].lastParty, 'defenders')
  assert.equal(turn(state), decl, 'the second defender\'s turn is skipped')

  const hist = state.bidding.history.slice(-2)
  assert.deepEqual(hist.map((h) => [h.playerId, h.action, h.auto || false]), [[d1, 'kontra', false], [d2, 'kontra', true]])
  // The snapshot carries both, so clients can announce each.
  assert.deepEqual(G.biddingSnapshot(state).recentActions.slice(-2).map((h) => h.playerId), [d1, d2])

  // The declarer may pass (bidding closes) — or rekontra; the chain continues normally.
  G.applyBidPass(state, decl)
  assert.equal(state.bidding.phase, 'POST_DEAL_DISCARD') // second deal: the declarer sets the talon
})

test('the declarer can still rekontra both lines after the automatic kontra', () => {
  const { state, decl, d1, d2 } = setup()
  G.applyDeclare(state, decl, BETLI)
  G.applyBiddingKontra(state, d1, [d1])
  G.applyBiddingKontra(state, decl, [d1, d2])
  assert.equal(state.bidding.kontra[d1].level, 16)
  assert.equal(state.bidding.kontra[d2].level, 16)
  assert.equal(turn(state), d1)
})

test('a betli that is not kötelező: no automatic kontra', () => {
  // Kötelező off → never mandatory.
  const { state, decl, d1, d2 } = setup({ felkezes: true })
  G.applyDeclare(state, decl, BETLI)
  assert.equal(state.bidding.mandatoryBetli, false)
  G.applyBiddingKontra(state, d1, [d1])
  assert.equal(state.bidding.kontra[d2].level, 1)
  assert.equal(turn(state), d2)
})

test('already-satisfied betli requirement: not mandatory, no automatic kontra', () => {
  const { state, decl, d1, d2 } = setup()
  state.buli.kotelezo[decl].betli = true
  G.applyDeclare(state, decl, BETLI)
  assert.equal(state.bidding.mandatoryBetli, false)
  G.applyBiddingKontra(state, d1, [d1])
  assert.equal(state.bidding.kontra[d2].level, 1)
})
