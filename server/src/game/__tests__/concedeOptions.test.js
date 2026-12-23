// Bedobás negotiation: what the defenders may demand.
//   csak százzal         — parti contract, play begun, the defenders announced a jelentés
//   csak csendes ultival — trump contract without a declared ulti, play begun,
//                          the trump 7 not yet played
const test = require('node:test')
const assert = require('node:assert')
const G = require('../GameState')

const P = () => ['a', 'b', 'c'].map((id, i) => ({ id, name: id, seatIndex: i }))
const cur = (s) => s.players.find((p) => p.seatIndex === s.bidding.currentBidderSeat).id

// A red (piros-trump, so the suit is known up front) contract in play, with play
// marked as begun but no card actually played yet — so the trump 7 is unplayed.
function inPlay(payload, { begun = true } = {}) {
  const s = G.createGameState('X', P(), {})
  s.phase = 'DEALING'
  G.applyDeal(s)
  const b = cur(s)
  const h = s.hands[b]
  G.applyBidDiscard(s, b, [h[0].id, h[1].id])
  G.applyDeclare(s, b, payload)
  while (s.phase !== 'PLAYING') G.applyBidPass(s, cur(s))
  s.play.openingLeadDone = begun
  return s
}
const row = (s, k) => s.roundResult.components.find((c) => c.key === k)
const red4010 = { type: 'trump', components: ['forty_hundred'], color: 'red' }
const redParti = { type: 'simple', color: 'red' }

test('40-100: csak csendes ultival is offered while the trump 7 is unplayed', () => {
  const s = inPlay(red4010)
  const r = G.startConcede(s, s.play.declarerId)
  assert.deepStrictEqual(r.options, { hundred: false, ellen: false, csendes: true })
  const [d1, d2] = s.play.defenderIds
  G.respondConcede(s, d1, 'csendes')
  const r2 = G.respondConcede(s, d2, 'ok')
  assert.deepStrictEqual(r2.demands, { hundred: false, ellen: false, csendes: true })
  G.decideConcede(s, s.play.declarerId, false)
  // Red csendes ulti in teljes kéz: 8 × 0.5 = 4, paid to the defense, not doubled.
  const cs = row(s, 'csendes_ulti')
  assert.ok(cs, 'csendes row present')
  assert.strictEqual(cs.won, false)
  assert.strictEqual(cs.delta, -4)
  assert.strictEqual(row(s, 'forty_hundred').won, false)
})

test('40-100: declarer may play on instead (lejátszom)', () => {
  const s = inPlay(red4010)
  G.startConcede(s, s.play.declarerId)
  const [d1, d2] = s.play.defenderIds
  G.respondConcede(s, d1, 'ok')
  G.respondConcede(s, d2, 'csendes')
  const r = G.decideConcede(s, s.play.declarerId, true)
  assert.ok(r.cancelled)
  assert.strictEqual(s.phase, 'PLAYING')
})

test('40-100: both rendben → plain concede, no csendes row', () => {
  const s = inPlay(red4010)
  G.startConcede(s, s.play.declarerId)
  const [d1, d2] = s.play.defenderIds
  G.respondConcede(s, d1, 'ok')
  G.respondConcede(s, d2, 'ok')
  assert.strictEqual(s.phase, 'SCORING')
  assert.strictEqual(row(s, 'csendes_ulti'), undefined)
})

test('40-100: once the trump 7 has been played there is nothing to demand → immediate', () => {
  const s = inPlay(red4010)
  const d1 = s.play.defenderIds[0]
  s.play.completedTricks.push({ winnerId: d1, cards: [{ playerId: d1, card: { id: 'piros_7', suit: 'piros', rank: '7' } }] })
  const r = G.startConcede(s, s.play.declarerId)
  assert.ok(r.resolved)
  assert.strictEqual(s.phase, 'SCORING')
})

test('parti without a defender jelentés: no csak százzal (only csendes)', () => {
  const s = inPlay(redParti)
  const r = G.startConcede(s, s.play.declarerId)
  assert.deepStrictEqual(r.options, { hundred: false, ellen: false, csendes: true })
})

test('parti with a defender jelentés: százzal és csendes ultival', () => {
  const s = inPlay(redParti)
  const [d1, d2] = s.play.defenderIds
  s.play.marriages[d1] = [{ suit: 'makk', value: 20 }]
  const r = G.startConcede(s, s.play.declarerId)
  assert.deepStrictEqual(r.options, { hundred: true, ellen: false, csendes: true })
  G.respondConcede(s, d1, 'hundred+csendes')
  const r2 = G.respondConcede(s, d2, 'ok')
  assert.deepStrictEqual(r2.demands, { hundred: true, ellen: false, csendes: true })
  G.decideConcede(s, s.play.declarerId, false)
  assert.strictEqual(row(s, 'parti').hundred, true)
  assert.ok(row(s, 'csendes_ulti'))
})

test('a declared ulti has no csendes ulti to demand', () => {
  const s = inPlay({ type: 'trump', components: ['forty_hundred', 'ulti'], color: 'red' })
  const r = G.startConcede(s, s.play.declarerId)
  assert.ok(r.resolved, 'nothing to negotiate')
})

test('betli: nothing to demand → immediate', () => {
  const s = inPlay({ type: 'notrump', contract: 'betli' })
  assert.ok(G.startConcede(s, s.play.declarerId).resolved)
})

test('before any card: still an immediate plain loss', () => {
  const s = inPlay(red4010, { begun: false })
  assert.ok(G.startConcede(s, s.play.declarerId).resolved)
})
