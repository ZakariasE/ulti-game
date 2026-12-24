// A hozámondás is announced like any other saying: it goes into the bidding
// history (so bid:state's recentActions carries it to every client).
const test = require('node:test')
const assert = require('node:assert/strict')
const G = require('../GameState')

const P = () => ['a', 'b', 'c'].map((id, i) => ({ id, name: id, seatIndex: i }))
const cur = (s) => s.players.find((p) => p.handSeat === s.bidding.currentBidderSeat).id

function atTalon() {
  const s = G.createGameState('X', P(), { felkezes: true, fourAces: true })
  s.phase = 'DEALING'
  G.applyDeal(s)
  const d = cur(s)
  G.applyDeclare(s, d, { type: 'trump', components: ['ulti'], color: 'normal', trumpSuit: 'zold' })
  while (s.bidding.phase === 'BID') G.applyBidPass(s, cur(s))
  return { s, d, two: s.hands[d].slice(-2).map((c) => c.id) }
}

test('a hozámondás is logged as its own bidding action', () => {
  const { s, d, two } = atTalon()
  G.applyBidDiscard(s, d, two, ['forty_hundred', 'durchmars'], true)
  const last = s.bidding.history[s.bidding.history.length - 1]
  assert.deepEqual(last, { playerId: d, action: 'hozam', components: ['forty_hundred', 'durchmars'], open: true })
  assert.deepEqual(G.biddingSnapshot(s).recentActions.at(-1), last)
})

test('setting the talon without adding anything logs nothing', () => {
  const { s, d, two } = atTalon()
  const n = s.bidding.history.length
  G.applyBidDiscard(s, d, two)
  assert.equal(s.bidding.history.length, n)
})
