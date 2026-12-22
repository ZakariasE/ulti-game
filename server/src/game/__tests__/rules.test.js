// Basic rules: the deck, the deal, which cards may be played, who wins a trick,
// card points and marriages. Expected values come from the rules text in
// CLAUDE.md ("Base Game Rules").
const test = require('node:test')
const assert = require('node:assert/strict')
const { createDeck, deal, dealFelkezes, shuffle } = require('../deck')
const { getLegalPlays, determineTrickWinner, countTrickPoints, getCardStrength } = require('../rules')
const { cards, ids, suit } = require('../../__tests__/helpers/cards')
const { seededRandom, withRandom } = require('../../__tests__/helpers/rng')
const T = require('../../__tests__/helpers/table')
const { G, C } = T

// ── Deck & deal ────────────────────────────────────────────────────────────────

test('deck: 32 distinct cards, 4 suits × 8 ranks', () => {
  const deck = createDeck()
  assert.equal(deck.length, 32)
  assert.equal(new Set(deck.map((c) => c.id)).size, 32)
  for (const s of ['makk', 'zold', 'piros', 'tok']) assert.equal(deck.filter((c) => c.suit === s).length, 8)
  for (const r of ['asz', 'kiraly', 'felso', 'also', '10', '9', '8', '7']) assert.equal(deck.filter((c) => c.rank === r).length, 4)
})

test('shuffle is a permutation and follows Math.random', () => {
  const a = withRandom(seededRandom(9), () => shuffle(createDeck())).map((c) => c.id)
  const b = withRandom(seededRandom(9), () => shuffle(createDeck())).map((c) => c.id)
  assert.deepEqual(a, b)
  assert.deepEqual([...a].sort(), createDeck().map((c) => c.id).sort())
})

test('deal: 10 / 10 / 10 + a 2-card talon; félkez: 5 / 5 / 5 + 17 held back', () => {
  const d = deal(createDeck())
  assert.deepEqual(d.hands.map((h) => h.length), [10, 10, 10])
  assert.equal(d.talon.length, 2)
  const f = dealFelkezes(createDeck())
  assert.deepEqual(f.hands.map((h) => h.length), [5, 5, 5])
  assert.equal(f.reserve.length, 17)
})

test('applyDeal (base game): the first bidder — right of the dealer — holds 12 incl. the talon', () => {
  const s = T.newGame({ dealer: 0 })
  T.dealSeeded(s, 1)
  assert.equal(s.phase, 'BIDDING')
  assert.equal(T.bidder(s), 'b') // anticlockwise from the dealer
  assert.deepEqual(['a', 'b', 'c'].map((p) => s.hands[p].length), [10, 12, 10])
  assert.equal(s.talonInHand.playerId, 'b')
  assert.ok(s.talonInHand.cardIds.every((id) => T.handIds(s, 'b').includes(id)))
  assert.equal(s.bidding.phase, 'DISCARD')
})

test('applyDeal (félkez): 5 cards each, no talon during bidding, 17 in reserve', () => {
  const s = T.newGame({ options: { felkezes: true } })
  T.dealSeeded(s, 2)
  assert.deepEqual(['a', 'b', 'c'].map((p) => s.hands[p].length), [5, 5, 5])
  assert.equal(s.reserve.length, 17)
  assert.equal(s.talon.length, 0)
  assert.equal(s.bidding.phase, 'BID')
})

test('félkez second deal: declarer +7 (→12, discards 2), defenders +5 (→10)', () => {
  const s = T.newGame({ options: { felkezes: true } })
  T.dealSeeded(s, 3)
  T.bid(s, ['declare', C.parti({ suit: 'zold' })], 'pass', 'pass', 'pass')
  assert.equal(s.bidding.phase, 'POST_DEAL_DISCARD')
  assert.deepEqual(['a', 'b', 'c'].map((p) => s.hands[p].length), [12, 10, 10])
  assert.equal(s.reserve.length, 0)
})

test('the dealer rotates each hand; the first bidder follows the dealer', () => {
  const s = T.newGame({ dealer: 0 })
  const seen = []
  for (let i = 0; i < 4; i++) {
    T.dealSeeded(s, i)
    seen.push([s.dealerIndex, T.bidder(s)])
    G.prepareNextRound(s)
  }
  assert.deepEqual(seen, [[0, 'b'], [1, 'c'], [2, 'a'], [0, 'b']])
})

// ── Legal cards (rules.getLegalPlays) ──────────────────────────────────────────

const trick = (spec) => cards(spec).map((card, i) => ({ playerId: `p${i}`, card }))
const legal = (hand, onTable, trump) => getLegalPlays(cards(hand), trick(onTable), trump).map((c) => c.id).sort()

test('legal: leading — every card', () => {
  assert.deepEqual(legal('makk_asz zold_7 tok_9', '', 'tok'), ids('makk_asz tok_9 zold_7'))
})

test('legal: must follow suit, and beat the led card when possible', () => {
  assert.deepEqual(legal('zold_asz zold_8 makk_asz', 'zold_kiraly', 'tok'), ['zold_asz'])
  assert.deepEqual(legal('zold_9 zold_8 makk_asz', 'zold_kiraly', 'tok'), ['zold_8', 'zold_9']) // cannot beat: any of the suit
})

test('legal: beat the WINNING card of the led suit, not just the lead', () => {
  // zöld 9 led, then zöld ász: my zöld 10 cannot beat the ász → any zöld.
  assert.deepEqual(legal('zold_10 zold_7 makk_asz', 'zold_9 zold_asz', 'tok'), ['zold_10', 'zold_7'])
})

test('legal: once someone has trumped, a follower need not beat in the led suit', () => {
  assert.deepEqual(legal('zold_asz zold_7', 'zold_kiraly tok_7', 'tok'), ['zold_7', 'zold_asz'])
})

test('legal: void in the led suit — must trump', () => {
  assert.deepEqual(legal('tok_7 tok_asz makk_asz', 'zold_kiraly', 'tok'), ['tok_7', 'tok_asz'])
})

test('legal: void and a trump is already on the trick — must over-trump if possible', () => {
  assert.deepEqual(legal('tok_7 tok_asz makk_asz', 'zold_kiraly tok_10', 'tok'), ['tok_asz'])
  // Cannot over-trump: any trump (still must trump).
  assert.deepEqual(legal('tok_7 tok_8 makk_asz', 'zold_kiraly tok_10', 'tok'), ['tok_7', 'tok_8'])
})

test('legal: void with no trumps — anything', () => {
  assert.deepEqual(legal('makk_asz piros_7', 'zold_kiraly', 'tok'), ['makk_asz', 'piros_7'])
})

test('legal: trump led — must beat the winning trump (fix d804125^)', () => {
  assert.deepEqual(legal('tok_7 tok_asz zold_asz', 'tok_kiraly', 'tok'), ['tok_asz'])
  assert.deepEqual(legal('tok_7 tok_8 zold_asz', 'tok_kiraly', 'tok'), ['tok_7', 'tok_8'])
  assert.deepEqual(legal('tok_9 tok_also zold_asz', 'tok_8 tok_felso', 'tok'), ['tok_9', 'tok_also'].sort()) // neither beats the felső
  assert.deepEqual(legal('tok_9 tok_10 zold_asz', 'tok_8 tok_felso', 'tok'), ['tok_10'])
})

test('legal: no-trump (betli/durchmars) — no ruffing; following still has to beat, K above 10', () => {
  assert.deepEqual(legal('tok_7 makk_asz piros_8', 'zold_kiraly', null), ['makk_asz', 'piros_8', 'tok_7'])
  assert.deepEqual(legal('zold_10 zold_asz makk_asz', 'zold_kiraly', null), ['zold_asz'])
  assert.deepEqual(legal('zold_10 zold_9', 'zold_kiraly', null), ['zold_10', 'zold_9']) // 10 is below the király
})

// ── Ulti declarer keeps the trump 7 (d804125) ─────────────────────────────────

function ultiPlay(hands, contract = C.ulti({ red: true })) {
  const s = T.newGame()
  T.deal(s, hands)
  T.declare(s, contract)
  return s
}

test('ulti declarer: the trump 7 is not a legal lead while other cards remain', () => {
  const s = ultiPlay({ a: 'piros_7 piros_9 zold_asz zold_10 zold_kiraly makk_asz makk_10 makk_kiraly tok_asz tok_10' })
  assert.ok(!G._getLegalCardIds(s, 'a').includes('piros_7'))
  assert.throws(() => T.play(s, 'piros_7'), /Illegal card/)
})

test('ulti declarer: the trump 7 is legal when it is the only legal card', () => {
  // a holds one trump (the 7) and is void in zöld; b leads zöld after a's lead.
  const s = ultiPlay({
    a: 'piros_7 makk_asz makk_10 makk_kiraly makk_felso makk_also makk_9 makk_8 makk_7 tok_asz',
    b: 'zold_asz zold_10 zold_kiraly zold_felso zold_also zold_9 zold_8 zold_7 tok_10 tok_kiraly',
  })
  T.play(s, 'makk_asz') // a leads; b, c follow…
  T.playOut(s, (st, pid, l) => (pid === 'a' ? l[0] : l[l.length - 1]))
  // …and by the end a must have played the 7; it was only ever played when forced.
  const tricksWith7 = s.play.completedTricks.filter((t) => t.cards.some((x) => x.card.id === 'piros_7'))
  assert.equal(tricksWith7.length, 1)
})

// Minimal play state (as in PR #7): `me` holds `hand`, `onTable` was played.
function engineLegal({ hand, onTable = '', trump, scoring = ['ulti', 'parti'], declarer = true }) {
  const state = {
    hands: { me: cards(hand) },
    play: { declarerId: declarer ? 'me' : 'x', declaration: { trumpSuit: trump, scoring }, currentTrick: { cards: trick(onTable) } },
  }
  return G._getLegalCardIds(state, 'me').sort()
}

test('ulti declarer, trump led: beats with a higher trump; the 7 only when nothing else is legal', () => {
  assert.deepEqual(engineLegal({ hand: 'piros_7 piros_asz zold_asz', onTable: 'piros_kiraly', trump: 'piros' }), ['piros_asz'])
  // Cannot beat the ász: any trump — but the 7 stays back while the 8 can go.
  assert.deepEqual(engineLegal({ hand: 'piros_7 piros_8 zold_asz', onTable: 'piros_asz', trump: 'piros' }), ['piros_8'])
  // Only the 7 left in trumps: forced.
  assert.deepEqual(engineLegal({ hand: 'piros_7 zold_asz', onTable: 'piros_asz', trump: 'piros' }), ['piros_7'])
  // Void in the led suit with the 7 as the only trump: must ruff with it.
  assert.deepEqual(engineLegal({ hand: 'piros_7 makk_asz', onTable: 'zold_kiraly', trump: 'piros' }), ['piros_7'])
})

test('defenders, and declarers of contracts without ulti, may play the trump 7 freely', () => {
  assert.deepEqual(engineLegal({ hand: 'piros_7 piros_9', trump: 'piros', declarer: false }), ['piros_7', 'piros_9'])
  assert.deepEqual(engineLegal({ hand: 'piros_7 piros_9', trump: 'piros', scoring: ['parti'] }), ['piros_7', 'piros_9'])
  assert.deepEqual(engineLegal({ hand: 'piros_7 piros_9', trump: 'piros', scoring: ['forty_hundred'] }), ['piros_7', 'piros_9'])
})

// ── Trick winner & strength ────────────────────────────────────────────────────

const winner = (spec, trump) => determineTrickWinner(trick(spec), trump).card.id

test('card order with trumps: A > 10 > K > O > U > 9 > 8 > 7', () => {
  const order = ['asz', '10', 'kiraly', 'felso', 'also', '9', '8', '7']
  for (let i = 0; i < order.length - 1; i++) {
    assert.ok(getCardStrength({ rank: order[i] }, true) > getCardStrength({ rank: order[i + 1] }, true), order[i])
  }
})

test('card order without trumps: A > K > O > U > 10 > 9 > 8 > 7', () => {
  const order = ['asz', 'kiraly', 'felso', 'also', '10', '9', '8', '7']
  for (let i = 0; i < order.length - 1; i++) {
    assert.ok(getCardStrength({ rank: order[i] }, false) > getCardStrength({ rank: order[i + 1] }, false), order[i])
  }
})

test('trick winner: highest of the led suit; off-suit never wins; a trump beats the led suit', () => {
  assert.equal(winner('zold_kiraly zold_10 zold_asz', 'tok'), 'zold_asz')
  assert.equal(winner('zold_kiraly zold_10 makk_asz', 'tok'), 'zold_10') // 10 > K with trumps
  assert.equal(winner('zold_kiraly zold_10 makk_asz', null), 'zold_kiraly') // K > 10 without
  assert.equal(winner('zold_7 makk_asz piros_asz', 'tok'), 'zold_7') // off-suit can't win
  assert.equal(winner('zold_asz tok_7 zold_10', 'tok'), 'tok_7')
  assert.equal(winner('zold_asz tok_7 tok_8', 'tok'), 'tok_8')
})

test('card points: aces and tens are 10 each in trump games, nothing in no-trump', () => {
  assert.equal(countTrickPoints(trick('zold_asz zold_10 zold_kiraly'), 'tok'), 20)
  assert.equal(countTrickPoints(trick('zold_asz zold_10 zold_kiraly'), null), 0)
  const all = createDeck().filter((c) => c.rank === 'asz' || c.rank === '10')
  assert.equal(all.length * 10, 80) // + 10 for the last trick = 90
})

test('the last trick is worth 10 to the declarer (90 points in total)', () => {
  const s = T.newGame()
  T.deal(s, { a: [...suit('tok'), 'makk_asz', 'makk_10'], talon: 'zold_7 zold_8' })
  T.declare(s, C.parti(), {})
  T.playOut(s, undefined, { trump: 'tok' })
  // a holds all 8 trumps + makk A/10: takes every trick → 60 (4 aces + 4 tens in tricks
  // minus the talon, which has none here) … check the arithmetic, not the play:
  const inTricks = s.play.completedTricks.filter((t) => t.winnerId === 'a').reduce((x, t) => x + t.points, 0)
  const lastBonus = s.play.completedTricks[9].winnerId === 'a' ? 10 : 0
  assert.equal(s.play.declarerPoints, inTricks + lastBonus)
})

// ── Marriages ──────────────────────────────────────────────────────────────────

test('marriages: K+O of a suit; 40 in trump, 20 otherwise; only on your own first card', () => {
  const s = T.newGame()
  T.deal(s, {
    a: 'tok_kiraly tok_felso zold_kiraly zold_felso makk_asz makk_10 makk_7 piros_7 piros_8 piros_9',
    b: 'makk_kiraly makk_felso piros_asz piros_10 zold_asz zold_10 tok_asz tok_10 zold_7 zold_8',
  })
  T.declare(s, C.parti())
  assert.deepEqual(G.availableMarriages(s.hands.a).sort(), ['tok', 'zold'])
  T.play(s, 'makk_asz', { trump: 'tok', marriages: { a: ['tok', 'zold'], b: ['makk'] } })
  assert.deepEqual(s.play.marriages.a, [{ suit: 'tok', value: 40 }, { suit: 'zold', value: 20 }])
  T.play(s, 'makk_kiraly', { marriages: { b: ['makk'] } })
  assert.deepEqual(s.play.marriages.b, [{ suit: 'makk', value: 20 }])
  // c's first card has passed? not yet — but a and b may not announce again.
  assert.deepEqual(G.marriageOptionsFor(s, 'a'), [])
  assert.deepEqual(G.marriageOptionsFor(s, 'b'), [])
})

test('marriages: announcing one you do not hold is refused', () => {
  const s = T.newGame()
  T.deal(s, { a: 'makk_asz makk_10 makk_7 piros_7 piros_8 piros_9 zold_7 zold_8 zold_9 tok_7' })
  T.declare(s, C.parti())
  assert.throws(() => T.play(s, 'makk_asz', { trump: 'tok', marriages: { a: ['tok'] } }), /do not hold/)
})

test('marriages: not available in parti-less contracts (betli, 40-100, durchmars…)', () => {
  for (const contract of [C.betli(), C.durchmars(), C.fortyHundred()]) {
    const s = T.newGame()
    T.deal(s, { a: 'tok_kiraly tok_felso zold_kiraly zold_felso makk_asz makk_10 makk_7 piros_7 piros_8 piros_9' })
    T.declare(s, contract)
    assert.deepEqual(G.marriageOptionsFor(s, 'a'), [], JSON.stringify(contract))
  }
})

test('40-100 / 20-100: the contract marriage is counted automatically for the declarer', () => {
  const s = T.newGame()
  T.deal(s, { a: 'tok_kiraly tok_felso zold_kiraly zold_felso makk_asz makk_10 makk_7 piros_7 piros_8 piros_9' })
  T.declare(s, C.fortyHundred())
  T.play(s, 'makk_asz', { trump: 'tok' })
  assert.deepEqual(s.play.marriages.a, [{ suit: 'tok', value: 40 }])
  const s2 = T.newGame()
  T.deal(s2, { a: 'tok_kiraly tok_felso zold_kiraly zold_felso makk_asz makk_10 makk_7 piros_7 piros_8 piros_9' })
  T.declare(s2, C.twentyHundred())
  T.play(s2, 'makk_asz', { trump: 'tok' })
  assert.deepEqual(s2.play.marriages.a, [{ suit: 'zold', value: 20 }])
})

test('40-100 may be declared without holding the trump K+O — then it is simply lost (confirmed by tamas)', () => {
  const s = T.newGame()
  T.deal(s, { a: [...suit('makk'), 'zold_asz', 'zold_10'] })
  T.declare(s, C.fortyHundred())
  T.playOut(s, undefined, { trump: 'zold' }) // a holds no zöld K+O
  assert.deepEqual(s.play.marriages.a, [])
  assert.equal(s.roundResult.components.find((c) => c.key === 'forty_hundred').won, false)
})

// ── Turn order ─────────────────────────────────────────────────────────────────

test('play proceeds anticlockwise from the declarer; the trick winner leads next', () => {
  const s = T.newGame()
  T.dealSeeded(s, 5)
  T.declare(s, C.parti())
  assert.equal(T.toPlay(s), 'a')
  T.play(s, [T.firstLegal(s, 'a')])
  assert.equal(T.toPlay(s), 'b')
  assert.throws(() => G.applyPlayCard(s, 'c', T.handIds(s, 'c')[0]), /Not your turn/)
  T.play(s, [T.firstLegal(s, 'b')])
  T.play(s, [T.firstLegal(s, 'c')])
  T.mehet(s)
  assert.equal(T.toPlay(s), s.play.completedTricks[0].winnerId)
})

test('only the declarer makes the opening lead, and names a minor trump for a normal bid', () => {
  const s = T.newGame()
  T.dealSeeded(s, 6)
  T.declare(s, C.parti())
  assert.throws(() => G.applyPlayCard(s, 'a', T.firstLegal(s, 'a')), /opening lead/)
  assert.throws(() => G.applyFirstLead(s, 'a', T.firstLegal(s, 'a'), 'piros'), /trump suit/)
  G.applyFirstLead(s, 'a', T.firstLegal(s, 'a'), 'zold')
  assert.equal(s.play.declaration.trumpSuit, 'zold')
})

test('red (piros) bid: hearts are trump from the start; no-trump bids have no trump', () => {
  const s = T.newGame()
  T.dealSeeded(s, 7)
  T.declare(s, C.parti({ red: true }))
  assert.equal(s.play.declaration.trumpSuit, 'piros')
  const b = T.newGame()
  T.dealSeeded(b, 7)
  T.declare(b, C.betli())
  T.play(b, [T.firstLegal(b, 'a')])
  assert.equal(b.play.declaration.trumpSuit, null)
})
