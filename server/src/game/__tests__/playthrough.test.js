// Whole hands through the real engine, deal → bidding → play → score, for each
// main contract type, plus claims, bedobás, early ends, 4 players and buli
// sessions (standing, settlement, receipt history). Decks are stacked so the
// outcome is known in advance.
const test = require('node:test')
const assert = require('node:assert/strict')
const T = require('../../__tests__/helpers/table')
const { suit } = require('../../__tests__/helpers/cards')
const { G, C } = T

const row = (s, key) => s.roundResult.components.find((c) => c.key === key)
const zeroSum = (s) => assert.equal(Object.values(s.roundResult.deltas).reduce((x, v) => x + v, 0), 0)

function stacked(spec, contract, opts) {
  const s = T.newGame(opts)
  T.deal(s, spec)
  T.declare(s, contract)
  return s
}

// a holds every trump plus makk A/10: wins every trick; the 7 is held back to the end.
const ALL_PIROS = { a: [...suit('piros'), 'makk_asz', 'makk_10'], talon: 'zold_7 zold_8' }

test('piros ulti, played out: the 7 wins the last trick → ulti 8 + parti 2 per defender', () => {
  const s = stacked(ALL_PIROS, C.ulti({ red: true }))
  T.playOut(s)
  assert.equal(s.phase, 'SCORING')
  const last = s.play.completedTricks[9]
  assert.equal(last.winnerId, 'a')
  assert.ok(last.cards.some((x) => x.playerId === 'a' && x.card.id === 'piros_7'), 'the 7 was kept for the last trick')
  assert.deepEqual([row(s, 'ulti').delta, row(s, 'parti').delta], [8, 2])
  assert.deepEqual(s.scores, { a: 20, b: -10, c: -10 })
  zeroSum(s)
})

test('piros parti (no ulti) with the 7 winning the last trick: a csendes ulti too', () => {
  const s = stacked(ALL_PIROS, C.parti({ red: true }))
  // Lead the 7 last on purpose: everything else first.
  T.playOut(s, (st, pid, legal) => (pid === 'a' ? legal.filter((id) => id !== 'piros_7')[0] || legal[0] : legal[0]))
  assert.equal(row(s, 'csendes_ulti').delta, 4) // red 8 × ½ (teljes)
})

test('durchmars (trump) won: every trick → 6', () => {
  const s = stacked(ALL_PIROS, C.durchmars({ red: true }))
  T.playOut(s)
  assert.equal(row(s, 'durchmars').delta, 12) // red
})

test('betli lost: ends the moment the declarer takes a trick', () => {
  const s = stacked({ a: 'makk_asz zold_asz piros_asz tok_asz makk_7 zold_7 piros_7 tok_7 makk_8 zold_8' }, C.betli())
  T.play(s, 'makk_asz')
  T.playOut(s)
  assert.equal(s.play.trickCount, 1)
  assert.equal(row(s, 'betli').delta, -5)
  zeroSum(s)
})

test('betli won: the declarer ducks every trick', () => {
  // a: the four 7s, 8s and two 9s — b and c hold everything above in each suit.
  const s = stacked({
    a: 'makk_7 makk_8 zold_7 zold_8 piros_7 piros_8 tok_7 tok_8 makk_9 zold_9',
    b: 'makk_asz makk_kiraly makk_felso zold_asz zold_kiraly zold_felso piros_asz piros_kiraly tok_asz tok_kiraly',
  }, C.betli())
  T.playOut(s, (st, pid, legal) => (pid === 'a' ? legal[legal.length - 1] : legal[0]))
  assert.equal(s.play.trickCount, 10)
  assert.ok(s.play.completedTricks.every((t) => t.winnerId !== 'a'))
  assert.equal(row(s, 'betli').delta, 5)
})

test('no-trump durchmars lost: ends at the first trick a defender takes', () => {
  const s = stacked({ a: 'makk_7 makk_8 zold_7 zold_8 piros_7 piros_8 tok_7 tok_8 makk_9 zold_9', b: 'makk_asz' }, C.ntDurchmars())
  T.play(s, 'makk_7')
  T.playOut(s)
  assert.equal(s.play.trickCount, 1)
  assert.equal(row(s, 'durchmars_nt').delta, -12)
})

// a: tök A,10,K,O + the other aces and tens; leads the tök ász (nobody beats it).
const STRONG = { a: 'tok_asz tok_10 tok_kiraly tok_felso makk_asz makk_10 zold_asz zold_10 piros_asz piros_10', talon: 'zold_7 zold_8' }

test('40-100 via claim (nincs több ütés): every remaining trick to the declarer; 90 + implied 40 → won', () => {
  const s = stacked(STRONG, C.fortyHundred())
  T.play(s, 'tok_asz', { trump: 'tok' })
  T.play(s, [T.firstLegal(s, 'b')])
  T.play(s, [T.firstLegal(s, 'c')])
  T.mehet(s)
  assert.equal(s.play.completedTricks[0].winnerId, 'a')
  const res = G.startClaim(s, 'a')
  assert.equal(res.kind, 'all')
  assert.throws(() => G.respondClaim(s, 'a', true), /Only defenders/)
  assert.throws(() => T.play(s, [T.firstLegal(s, 'a')]), /Döntés folyamatban/)
  G.respondClaim(s, 'b', true)
  assert.equal(s.phase, 'PLAYING')
  G.respondClaim(s, 'c', true)
  assert.equal(s.phase, 'SCORING')
  assert.equal(s.play.completedTricks.length, 10)
  assert.ok(s.play.completedTricks.slice(1).every((t) => t.winnerId === 'a'))
  assert.equal(s.play.declarerPoints, 90)
  assert.deepEqual(s.play.marriages.a, [{ suit: 'tok', value: 40 }])
  assert.equal(row(s, 'forty_hundred').delta, 4)
  zeroSum(s)
})

test('claim: refused by one defender → play continues; claims only between tricks after trick 1', () => {
  const s = stacked(STRONG, C.parti())
  assert.throws(() => G.startClaim(s, 'a'), /not started/)
  T.play(s, 'tok_asz', { trump: 'tok' })
  assert.throws(() => G.startClaim(s, 'a'), /current trick/)
  T.play(s, [T.firstLegal(s, 'b')])
  T.play(s, [T.firstLegal(s, 'c')])
  T.mehet(s)
  assert.throws(() => G.startClaim(s, 'b'), /Only the declarer/)
  G.startClaim(s, 'a')
  G.respondClaim(s, 'b', true)
  assert.deepEqual(G.respondClaim(s, 'c', false), { rejected: true })
  assert.equal(s.play.claim, null)
  T.playOut(s)
  assert.equal(s.play.trickCount, 10)
})

test('kimutattom (betli claim): accepted → the betli is won', () => {
  const s = stacked({ a: 'makk_7 makk_8 zold_7 zold_8 piros_7 piros_8 tok_7 tok_8 makk_9 zold_9', b: 'makk_asz' }, C.betli())
  T.play(s, 'makk_7')
  T.play(s, [T.firstLegal(s, 'b')])
  T.play(s, [T.firstLegal(s, 'c')])
  assert.equal(G.startClaim(s, 'a').kind, 'betli')
  G.respondClaim(s, 'b', true)
  G.respondClaim(s, 'c', true)
  assert.equal(row(s, 'betli').delta, 5)
  assert.ok(s.play.completedTricks.every((t) => t.winnerId !== 'a'))
})

test('bedobás before any card, parti-less contract: immediate loss at the defenders\' next kontra step', () => {
  const s = stacked(STRONG, C.betli())
  const r = G.startConcede(s, 'a')
  assert.equal(r.resolved, true)
  assert.equal(s.phase, 'SCORING')
  assert.deepEqual(s.roundResult.deltas, { a: -20, b: 10, c: 10 }) // each line kontrázott ×2
})

test('bedobás before any card, parti contract: plain loss with a kontra, no negotiation', () => {
  const s = stacked(STRONG, C.parti())
  assert.equal(G.startConcede(s, 'a').resolved, true)
  assert.equal(row(s, 'parti').delta, -2)
})

test('bedobás after play began (parti): negotiation — csak százzal, then lejátszom / rendben', () => {
  const s = stacked(STRONG, C.parti())
  T.play(s, 'tok_asz', { trump: 'tok' })
  assert.deepEqual(G.startConcede(s, 'a'), { stage: 'defenders', options: { hundred: true, ellen: false } })
  assert.throws(() => G.respondConcede(s, 'a', 'ok'), /Only defenders/)
  G.respondConcede(s, 'b', 'ok')
  assert.deepEqual(G.respondConcede(s, 'c', 'hundred'), { stage: 'declarer', demands: { hundred: true, ellen: false } })
  assert.throws(() => G.decideConcede(s, 'b', false), /Only the declarer/)
  assert.deepEqual(G.decideConcede(s, 'a', true), { cancelled: true }) // lejátszom
  assert.equal(s.phase, 'PLAYING')
  T.play(s, [T.firstLegal(s, 'b')]) // play goes on
  G.startConcede(s, 'a')
  G.respondConcede(s, 'b', 'hundred')
  G.respondConcede(s, 'c', 'hundred')
  G.decideConcede(s, 'a', false) // rendben: concede with 100
  assert.equal(s.play.conceded100, true)
  assert.equal(row(s, 'parti').delta, -2)
})

test('bedobás: both defenders "rendben" → plain concede', () => {
  const s = stacked(STRONG, C.parti())
  T.play(s, 'tok_asz', { trump: 'tok' })
  G.startConcede(s, 'a')
  G.respondConcede(s, 'b', 'ok')
  G.respondConcede(s, 'c', 'ok')
  assert.equal(s.phase, 'SCORING')
  assert.equal(row(s, 'parti').delta, -1)
})

test('quick félkez parti: un-kontrázott pure félkez parti ends after trick 1 → 4', () => {
  const s = T.newGame({ options: { felkezes: true } })
  T.dealSeeded(s, 21)
  T.felkezDeclare(s, C.parti({ suit: 'zold' }))
  T.play(s, [T.firstLegal(s, 'a')])
  T.play(s, [T.firstLegal(s, 'b')])
  T.play(s, [T.firstLegal(s, 'c')])
  assert.equal(s.phase, 'SCORING')
  assert.equal(s.play.quickPartiWin, true)
  assert.equal(row(s, 'parti').delta, 4)
})

test('quick félkez parti does not apply once a defender kontras it', () => {
  const s = T.newGame({ options: { felkezes: true } })
  T.dealSeeded(s, 22)
  T.felkezDeclare(s, C.parti({ suit: 'zold' }))
  T.play(s, [T.firstLegal(s, 'a')])
  T.play(s, [T.firstLegal(s, 'b')], { kontra: { b: ['parti'] } })
  T.play(s, [T.firstLegal(s, 'c')])
  assert.equal(s.phase, 'PLAYING')
})

test('félkez ulti with hozám 40-100, played out: parti drops, components ×4 / ×2', () => {
  const s = T.newGame({ options: { felkezes: true } })
  T.dealSeeded(s, 23)
  T.felkezDeclare(s, C.ulti({ suit: 'makk' }), { hozam: ['forty_hundred'] })
  assert.deepEqual(s.play.declaration.scoring, ['ulti', 'forty_hundred'])
  T.playOut(s)
  assert.equal(row(s, 'ulti').mult, 4)
  assert.equal(row(s, 'forty_hundred').mult, 2)
  zeroSum(s)
})

test('every main contract can be played to the end from a random deal', () => {
  const contracts = [C.parti(), C.ulti(), C.fourAces(), C.fortyHundred(), C.twentyHundred(), C.durchmars(), C.durchmars({ open: true }),
    C.trump(['ulti', 'four_aces', 'forty_hundred']), C.betli(), C.redBetli(), C.openBetli(), C.ntDurchmars(), C.openDurchmars()]
  for (const [i, contract] of contracts.entries()) {
    for (const seed of [1, 2, 3]) {
      const s = T.newGame()
      T.dealSeeded(s, seed * 100 + i)
      T.declare(s, contract)
      T.playOut(s)
      assert.equal(s.phase, 'SCORING', JSON.stringify(contract))
      zeroSum(s)
    }
  }
})

// ── 4 players ──────────────────────────────────────────────────────────────────

test('4 players: the dealer sits out, rotates, and is never part of the hand\'s scoring', () => {
  const s = T.newGame({ players: 4 })
  const sitters = []
  for (let h = 0; h < 4; h++) {
    if (h) G.prepareNextRound(s)
    T.dealSeeded(s, 40 + h)
    sitters.push(s.sittingOutId)
    assert.equal(s.hands[s.sittingOutId].length, 0)
    const before = s.scores[s.sittingOutId]
    T.declare(s, C.parti())
    assert.ok(![s.play.declarerId, ...s.play.defenderIds].includes(s.sittingOutId))
    T.playOut(s)
    assert.equal(s.scores[s.sittingOutId], before)
    assert.ok(!(s.sittingOutId in s.roundResult.deltas))
  }
  assert.deepEqual(sitters, ['d', 'a', 'b', 'c'])
  assert.equal(Object.values(s.scores).reduce((x, v) => x + v, 0), 0)
})

// Today's rule. PR #12 replaces it (the sitter watches every hand not hidden by its
// owner, via sitterView) and should update this test with it.
test('4 players: the sitter\'s neighbours are the two seats next to them', () => {
  const s = T.newGame({ players: 4, dealer: 1 })
  T.dealSeeded(s, 5)
  assert.equal(s.sittingOutId, 'b')
  assert.deepEqual(G.sitterNeighborIds(s).sort(), ['a', 'c'])
})

// ── Buli sessions ──────────────────────────────────────────────────────────────

// A hand whose result is known: the first bidder declares and throws in at once.
function concedeHand(s, contract = C.betli()) {
  T.declare(s, contract)
  G.startConcede(s, s.play.declarerId)
  return s.play.declarerId
}

test('buli: only the declarer\'s RAW result enters the standing; history = the receipt', () => {
  const s = T.newGame({ options: { buli: { on: true, handsPerBuli: 3, premium: 50 } } })
  T.dealSeeded(s, 1)
  const d1 = concedeHand(s) // betli conceded: −5 ×2 (kontra step) = −10
  assert.equal(s.roundResult.declarerRaw, -10)
  assert.deepEqual(s.declaredScores, { a: -10, b: 0, c: 0 })
  assert.equal(d1, 'a')
  assert.deepEqual(s.scores, { a: 0, b: 0, c: 0 }, 'non-buli scores untouched')
  const h = s.history[0]
  assert.deepEqual([h.type, h.n, h.declarerId, h.changes, h.totals], ['hand', 1, 'a', { a: -10 }, { a: -10, b: 0, c: 0 }])
  assert.equal(s.buli.handsPlayed, 1)
  T.nextHand(s, null, 2)
  concedeHand(s, C.parti()) // b: parti conceded before a card → −2
  assert.deepEqual(s.declaredScores, { a: -10, b: -2, c: 0 })
})

test('buli end: +premium to 1st, −premium to last; a 2-way tie splits it; settlement is deferred', () => {
  const s = T.newGame({ options: { buli: { on: true, handsPerBuli: 1, premium: 50 } } })
  T.dealSeeded(s, 3)
  concedeHand(s) // a −10; b and c tie for first on 0
  assert.equal(s.buli.over, true)
  assert.deepEqual(s.buli.result.premiums, { a: -50, b: 25, c: 25 })
  assert.deepEqual(s.declaredScores, { a: -10, b: 0, c: 0 }, 'not folded in yet')
  G.commitBuliSettlement(s)
  assert.deepEqual(s.declaredScores, { a: -60, b: 25, c: 25 })
  G.commitBuliSettlement(s) // idempotent
  assert.deepEqual(s.declaredScores, { a: -60, b: 25, c: 25 })
  const settle = s.history.find((x) => x.type === 'settlement')
  assert.deepEqual(settle.changes, { a: -50, b: 25, c: 25 })
  assert.deepEqual(settle.totals, s.declaredScores)
})

test('buli end: a 3-way tie pays no premium; the next buli keeps the totals', () => {
  const s = T.newGame({ options: { buli: { on: true, handsPerBuli: 3, premium: 50 } } })
  for (let h = 0; h < 3; h++) {
    if (h) T.nextHand(s, null, h)
    else T.dealSeeded(s, h)
    concedeHand(s)
  }
  assert.deepEqual(s.buli.points, { a: -10, b: -10, c: -10 })
  assert.deepEqual(s.buli.result.premiums, { a: 0, b: 0, c: 0 })
  G.commitBuliSettlement(s)
  G.startBuli(s)
  assert.equal(s.buli.index, 2)
  assert.deepEqual(s.declaredScores, { a: -10, b: -10, c: -10 })
  assert.deepEqual(s.buli.points, { a: 0, b: 0, c: 0 })
})

test('buli auto length: 18 hands with 3 players, 24 with 4', () => {
  assert.equal(T.newGame({ options: { buli: { on: true } } }).options.buli.handsPerBuli, 18)
  assert.equal(T.newGame({ players: 4, options: { buli: { on: true } } }).options.buli.handsPerBuli, 24)
})

test('kötelező: missing sayings cost −220 (ulti) / −110 (betli) at buli end, before the premium', () => {
  const s = T.newGame({ options: { felkezes: true, buli: { on: true, handsPerBuli: 1, premium: 50 }, kotelezo: { on: true } } })
  T.dealSeeded(s, 7)
  // a says a félkez betli (completes a's betli requirement); defenders must kontra it.
  T.bid(s, ['declare', C.betli()], ['kontra', ['b']], ['kontra', ['c']], 'pass')
  G.applyBidDiscard(s, 'a', T.handIds(s, 'a').slice(-2))
  T.passUntilPlay(s)
  G.startConcede(s, 'a') // parti-less: immediate
  const r = s.buli.result
  assert.deepEqual(r.kotelezo.a, { ulti: false, betli: true })
  assert.deepEqual(r.penalties, { a: -220, b: -330, c: -330 })
  // Premium ranked on the penalty-adjusted score: a is first despite losing the hand.
  assert.ok(r.premiums.a > 0)
  assert.equal(s.history[0].kotelezo.a, 'B', 'the receipt marks where the saying was met')
})

test('an "üres" hand (declarer net 0) does not count toward the buli length', () => {
  const s = T.newGame({ options: { buli: { on: true, handsPerBuli: 2 } } })
  T.dealSeeded(s, 9)
  T.declare(s, C.ulti())
  // Score a hand where the ulti is won (+4) and the parti, kontrázott ×4, is lost (−4).
  const card = (id) => ({ id, suit: id.split('_')[0], rank: id.split('_')[1] })
  const blank = (w) => ({ winnerId: w, cards: ['a', 'b', 'c'].map((p) => ({ playerId: p, card: card('zold_9') })) })
  s.play.declaration.trumpSuit = 'tok'
  s.play.completedTricks = [...new Array(9).fill(0).map(() => blank('b')), {
    winnerId: 'a', cards: [{ playerId: 'a', card: card('tok_7') }, { playerId: 'b', card: card('zold_9') }, { playerId: 'c', card: card('zold_9') }],
  }]
  s.play.declarerPoints = 10
  s.play.kontra.parti.level = 4
  G.applyRoundEnd(s)
  assert.equal(s.roundResult.declarerRaw, 0)
  assert.equal(s.roundResult.empty, true)
  assert.equal(s.buli.handsPlayed, 0)
  assert.equal(s.history[0].empty, true)
})
