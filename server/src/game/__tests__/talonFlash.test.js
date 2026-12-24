// When someone picks up the talon another player put down, that player (only)
// is shown which 2 cards it was — until bidding ends (resync keeps it).
const test = require('node:test')
const assert = require('node:assert/strict')
const G = require('../GameState')
const { resyncSnapshot } = require('../../socket/resync')

const P = () => ['a', 'b', 'c'].map((id, i) => ({ id, name: id, seatIndex: i }))
const cur = (s) => s.players.find((p) => p.handSeat === s.bidding.currentBidderSeat).id

function opened() {
  const s = G.createGameState('X', P(), {})
  s.phase = 'DEALING'
  G.applyDeal(s)
  const opener = cur(s)
  const two = s.hands[opener].slice(0, 2)
  G.applyBidDiscard(s, opener, two.map((c) => c.id))
  G.applyDeclare(s, opener, { type: 'simple', color: 'normal' })
  return { s, opener, two }
}

test('robbing someone else\'s talon shows it to them, and only them', () => {
  const { s, opener, two } = opened()
  const robber = cur(s)
  const { taken } = G.applyRob(s, robber)
  assert.deepEqual(taken, { forId: opener, byId: robber, cards: two })
  assert.deepEqual(resyncSnapshot(s, opener).talonTaken, { byId: robber, cards: two })
  for (const p of s.players.filter((x) => x.id !== opener)) {
    assert.equal(resyncSnapshot(s, p.id).talonTaken, null, `${p.id} must not see it`)
  }
})

test('picking your own talon back up shows nothing', () => {
  const { s, opener } = opened()
  while (cur(s) !== opener) G.applyBidPass(s, cur(s))
  assert.equal(G.applyRob(s, opener).taken, null)
})

test('gone once play starts', () => {
  const { s, opener } = opened()
  const robber = cur(s)
  G.applyRob(s, robber)
  G.applyBidDiscard(s, robber, s.hands[robber].slice(0, 2).map((c) => c.id))
  G.applyDeclare(s, robber, { type: 'notrump', contract: 'betli' })
  while (s.phase !== 'PLAYING') G.applyBidPass(s, cur(s))
  assert.equal(resyncSnapshot(s, opener).talonTaken ?? null, null)
})
