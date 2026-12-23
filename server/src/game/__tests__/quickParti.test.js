const test = require('node:test')
const assert = require('node:assert')
const { calculateRoundScore } = require('../scoring')
const { simpleDeclaration } = require('../bidding')

// One completed trick (the quick félkez parti ends after trick 1).
const trick = {
  winnerId: 'D',
  cards: [
    { playerId: 'D', card: { id: 'makk_asz', suit: 'makk', rank: 'asz' } },
    { playerId: 'A', card: { id: 'makk_7', suit: 'makk', rank: '7' } },
    { playerId: 'B', card: { id: 'makk_8', suit: 'makk', rank: '8' } },
  ],
}
const base = {
  declaration: simpleDeclaration('normal', 'makk'),
  declarerId: 'D', defenderIds: ['A', 'B'],
  completedTricks: [trick], talon: [], declarerPoints: 10,
  felkezesBid: true,
}

test('quick félkez parti: parti won, no card-race breakdown, flagged', () => {
  const r = calculateRoundScore({ ...base, forcePartiWon: true })
  assert.strictEqual(r.partiDetail, null)
  assert.strictEqual(r.quickParti, true)
  assert.strictEqual(r.components.find((c) => c.key === 'parti').won, true)
})

test('a parti that is played out keeps its breakdown', () => {
  const r = calculateRoundScore(base)
  assert.ok(r.partiDetail && r.partiDetail.declarer)
  assert.strictEqual(r.quickParti, false)
})
