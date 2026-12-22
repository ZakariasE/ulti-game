// The legal-card list sent with play:turnStart (legalCardIds) is what the
// client uses to dim unplayable cards — these pin down the cases it covers.
const test = require('node:test')
const assert = require('node:assert/strict')
const { _getLegalCardIds } = require('../GameState')

const c = (id) => {
  const [suit, rank] = id.split('_')
  return { id, suit, rank }
}

// Minimal play state: `me` (a defender unless declarer) holds `hand`; `trick`
// is the cards already on the table, in play order.
function legal({ hand, trick = [], trumpSuit = null, scoring = ['parti'], declarer = false }) {
  const state = {
    hands: { me: hand.map(c) },
    play: {
      declarerId: declarer ? 'me' : 'other',
      declaration: { trumpSuit, scoring, isNoTrump: !trumpSuit },
      currentTrick: { cards: trick.map((id, i) => ({ playerId: `p${i}`, card: c(id) })) },
    },
  }
  return _getLegalCardIds(state, 'me').sort()
}

test('leading: every card is legal', () => {
  assert.deepEqual(legal({ hand: ['makk_asz', 'zold_7', 'tok_9'], trumpSuit: 'tok' }),
    ['makk_asz', 'tok_9', 'zold_7'])
})

test('must follow suit and beat the led card if possible', () => {
  assert.deepEqual(
    legal({ hand: ['zold_asz', 'zold_8', 'makk_asz'], trick: ['zold_kiraly'], trumpSuit: 'tok' }),
    ['zold_asz'])
  // Cannot beat: any card of the led suit.
  assert.deepEqual(
    legal({ hand: ['zold_9', 'zold_8', 'makk_asz'], trick: ['zold_kiraly'], trumpSuit: 'tok' }),
    ['zold_8', 'zold_9'])
})

test('void in the led suit: must trump, and beat a trump already played', () => {
  assert.deepEqual(
    legal({ hand: ['tok_7', 'tok_asz', 'makk_asz'], trick: ['zold_kiraly'], trumpSuit: 'tok' }),
    ['tok_7', 'tok_asz'])
  assert.deepEqual(
    legal({ hand: ['tok_7', 'tok_asz', 'makk_asz'], trick: ['zold_kiraly', 'tok_10'], trumpSuit: 'tok' }),
    ['tok_asz'])
})

test('trump led: must beat the winning trump', () => {
  assert.deepEqual(
    legal({ hand: ['tok_7', 'tok_asz', 'zold_asz'], trick: ['tok_kiraly'], trumpSuit: 'tok' }),
    ['tok_asz'])
})

test('no-trump (betli / durchmars): no ruffing — a void player may discard anything', () => {
  const hand = ['tok_7', 'makk_asz', 'piros_8']
  assert.deepEqual(legal({ hand, trick: ['zold_kiraly'], scoring: ['betli'] }), ['makk_asz', 'piros_8', 'tok_7'])
  // Following suit still has to beat, with the no-trump ranking (K > 10).
  assert.deepEqual(
    legal({ hand: ['zold_10', 'zold_asz', 'makk_asz'], trick: ['zold_kiraly'], scoring: ['betli'] }),
    ['zold_asz'])
})

test('ulti declarer keeps the trump 7 unless it is the only legal card', () => {
  const ulti = { trumpSuit: 'tok', scoring: ['ulti', 'parti'], declarer: true }
  assert.deepEqual(legal({ ...ulti, hand: ['tok_7', 'tok_9', 'zold_asz'] }), ['tok_9', 'zold_asz'])
  assert.deepEqual(legal({ ...ulti, hand: ['tok_7', 'makk_asz'], trick: ['zold_kiraly'] }), ['tok_7'])
  // A defender may play it freely.
  assert.deepEqual(legal({ ...ulti, declarer: false, hand: ['tok_7', 'tok_9'] }), ['tok_7', 'tok_9'])
})
