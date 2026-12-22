// Bidding: declaration values, the ranking ladder, discard / rob / pass, the
// félkezes rounds (named trump, redeal, bidding kontra, hozámondás) and the
// room options that switch declarations on or off. Expected values are taken
// from the rules text (CLAUDE.md "Declarations", "Bid ranking", "Félkezes").
const test = require('node:test')
const assert = require('node:assert/strict')
const B = require('../bidding')
const T = require('../../__tests__/helpers/table')
const { G, C } = T

const decl = (payload) => {
  if (payload.type === 'simple') return B.simpleDeclaration(payload.color, payload.trumpSuit)
  if (payload.type === 'notrump') return B.noTrumpDeclaration(payload.contract)
  return B.buildDeclaration(payload.components, payload.color, payload.trumpSuit, { open: payload.open })
}

// ── Declaration values ─────────────────────────────────────────────────────────

const VALUES = [
  // [label, payload, scoring components, value]
  ['Parti', C.parti(), ['parti'], 1],
  ['Piros parti', C.parti({ red: true }), ['parti'], 2],
  ['Ulti (+ parti)', C.ulti(), ['ulti', 'parti'], 5],
  ['Négy ász (+ parti)', C.fourAces(), ['four_aces', 'parti'], 5],
  ['Ulti + Négy ász (+ parti)', C.trump(['ulti', 'four_aces']), ['ulti', 'four_aces', 'parti'], 9],
  ['40-100 (no parti)', C.fortyHundred(), ['forty_hundred'], 4],
  ['20-100', C.twentyHundred(), ['twenty_hundred'], 8],
  ['40-100 + Ulti: parti drops', C.trump(['forty_hundred', 'ulti']), ['forty_hundred', 'ulti'], 8],
  ['Durchmars (trump)', C.durchmars(), ['durchmars'], 6],
  ['Terített durchmars', C.durchmars({ open: true }), ['durchmars'], 12],
  ['Piros terített durchmars', C.durchmars({ open: true, red: true }), ['durchmars'], 24],
  ['Ulti + terített durchmars: only the durchmars doubles', C.trump(['ulti', 'durchmars'], { open: true }), ['ulti', 'durchmars'], 16],
  ['Piros ulti', C.ulti({ red: true }), ['ulti', 'parti'], 10],
  ['Betli', C.betli(), ['betli'], 5],
  ['Piros betli', C.redBetli(), ['heart_betli'], 10],
  ['Terített betli', C.openBetli(), ['open_betli'], 20],
  ['Durchmars (no trump)', C.ntDurchmars(), ['durchmars_nt'], 12],
  ['Terített durchmars (no trump)', C.openDurchmars(), ['open_durchmars'], 24],
]

for (const [label, payload, scoring, value] of VALUES) {
  test(`value: ${label} = ${value}`, () => {
    const d = decl(payload)
    assert.deepEqual(d.scoring, scoring)
    assert.equal(B.declarationValue(d), value)
    assert.equal(B.rankValue(d), value)
  })
}

test('declarations that cannot be built', () => {
  assert.throws(() => B.buildDeclaration([], 'normal'), /at least one/)
  assert.throws(() => B.buildDeclaration(['forty_hundred', 'twenty_hundred'], 'normal'), /both 40-100 and 20-100/)
  assert.throws(() => B.buildDeclaration(['parti'], 'normal'), /Cannot choose/)
  assert.throws(() => B.buildDeclaration(['ulti'], 'normal', null, { open: true }), /durchmars/)
  assert.throws(() => B.noTrumpDeclaration('nonsense'), /Unknown contract/)
  assert.throws(() => B.buildDeclaration(['ulti'], 'normal', 'clubs'), /Invalid trump suit/)
})

test('no-trump contracts have no colour and no trump; open ones are terített', () => {
  for (const key of Object.keys(B.NO_TRUMP_CONTRACTS)) {
    const d = B.noTrumpDeclaration(key)
    assert.equal(d.trumpSuit, null)
    assert.equal(d.isNoTrump, true)
    assert.equal(d.open, key.startsWith('open_'))
  }
})

test('kontra is per defender for every betli and the no-trump durchmars, not for trump durchmars', () => {
  for (const key of ['betli', 'heart_betli', 'open_betli', 'durchmars_nt', 'open_durchmars']) assert.ok(B.isIndividualKontra(B.noTrumpDeclaration(key)))
  assert.ok(!B.isIndividualKontra(decl(C.durchmars())))
  assert.ok(!B.isIndividualKontra(decl(C.ulti())))
})

// ── Ranking ────────────────────────────────────────────────────────────────────

const RANKING = [
  // [higher, lower, why]
  [C.ulti(), C.fortyHundred(), 'Ulti 5 > 40-100 4'],
  [C.betli(), C.ulti(), 'equal value 5: fewer components wins (betli 1 vs ulti+parti 2)'],
  [C.redBetli(), C.ulti({ red: true }), 'piros betli 10 vs piros ulti 8+2: fewer components'],
  [C.parti({ red: true }), C.parti(), 'red doubles'],
  [C.twentyHundred(), C.betli(), '8 > 5'],
  [C.durchmars(), C.betli(), '6 > 5'],
  [C.ntDurchmars(), C.durchmars({ red: true }), 'both 12, both one component: neither — see next test'],
]

for (const [hi, lo, why] of RANKING.slice(0, -1)) {
  test(`ranking: ${why}`, () => {
    assert.equal(B.isHigherDeclaration(decl(hi), decl(lo)), true)
    assert.equal(B.isHigherDeclaration(decl(lo), decl(hi)), false)
  })
}

test('ranking: equal value and equal component count — neither out-ranks the other', () => {
  for (const [x, y] of [[C.ulti(), C.fourAces()], [C.ntDurchmars(), C.durchmars({ red: true })], [C.ulti(), C.ulti()]]) {
    assert.equal(B.isHigherDeclaration(decl(x), decl(y)), false)
    assert.equal(B.isHigherDeclaration(decl(y), decl(x)), false)
  }
})

test('effective value: félkez ×4, hozám add-ons ×2, kontra protects the standing bid', () => {
  const parti = decl(C.parti({ suit: 'zold' }))
  assert.equal(B.effectiveRankValue(parti, 4), 4)
  assert.equal(B.effectiveRankValue(decl(C.ulti({ suit: 'zold' })), 4), 20)
  const redParti = decl(C.parti({ suit: 'piros' }))
  assert.equal(B.effectiveRankValue(redParti, 4, { parti: { level: 4 } }), 32) // 2 × ×4 félkez × ×4 kontra
  // Betli: the common (lowest) defender level counts.
  const betli = decl(C.betli())
  assert.equal(B.effectiveRankValue(betli, 1, { b: { level: 2 }, c: { level: 4 } }), 10)
})

test('hozámondás values (rules text): piros parti 8 + ulti = 24; + 40-100 = 16; + both = 32', () => {
  const base = decl(C.parti({ suit: 'piros' }))
  assert.equal(B.effectiveRankValue(B.expandDeclaration(base, ['ulti']), 4), 24)
  assert.equal(B.effectiveRankValue(B.expandDeclaration(base, ['forty_hundred']), 4), 16)
  assert.equal(B.effectiveRankValue(B.expandDeclaration(base, ['ulti', 'forty_hundred']), 4), 32)
  assert.throws(() => B.expandDeclaration(decl(C.ulti({ suit: 'piros' })), ['ulti']), /Már benne van/)
  assert.throws(() => B.expandDeclaration(decl(C.betli()), ['ulti']), /Adu nélküli/)
  assert.equal(B.expandDeclaration(base, ['durchmars'], { open: true }).open, true)
})

test('canOutbidTeljes: nothing beats a piros terített durchmars bundle; a parti can be beaten', () => {
  const top = decl(C.trump(['ulti', 'four_aces', 'twenty_hundred', 'durchmars'], { red: true, open: true }))
  assert.equal(B.canOutbidTeljes(top, 1, {}, true), false)
  assert.equal(B.canOutbidTeljes(decl(C.parti()), 1, {}, true), true)
})

// ── Base-game bidding flow ─────────────────────────────────────────────────────

function fresh(seed = 1, opts = {}) {
  const s = T.newGame(opts)
  T.dealSeeded(s, seed)
  return s
}

test('the opener must discard exactly two of their own cards, then declare', () => {
  const s = fresh()
  assert.throws(() => G.applyDeclare(s, 'a', C.parti()), /declare phase/)
  assert.throws(() => G.applyBidDiscard(s, 'a', [T.handIds(s, 'a')[0]]), /exactly 2/)
  assert.throws(() => G.applyBidDiscard(s, 'a', [T.handIds(s, 'b')[0], T.handIds(s, 'a')[0]]), /not in hand/)
  assert.throws(() => G.applyBidDiscard(s, 'b', T.handIds(s, 'b').slice(0, 2)), /Not your turn/)
  T.bid(s, ['discard', 'talon'])
  assert.equal(s.talon.length, 2)
  assert.equal(s.hands.a.length, 10)
  assert.equal(s.bidding.phase, 'DECLARE')
})

test('pass, pass, and the high bidder passes their final turn → play; the bidder is declarer', () => {
  const s = fresh()
  T.bid(s, ['discard', 'talon'], ['declare', C.parti()])
  assert.equal(s.bidding.phase, 'ROB_OFFER')
  T.bid(s, 'pass', 'pass')
  assert.equal(s.phase, 'BIDDING', 'the high bidder still has a last turn')
  assert.equal(T.bidder(s), 'a')
  T.bid(s, 'pass')
  assert.equal(s.phase, 'PLAYING')
  assert.equal(s.play.declarerId, 'a')
  assert.deepEqual(s.play.defenderIds, ['b', 'c'])
})

test('rob: pick up the talon (12 cards), then discard two and out-bid', () => {
  const s = fresh(2)
  T.bid(s, ['discard', 'talon'], ['declare', C.parti()])
  const talon = s.talon.map((c) => c.id)
  T.bid(s, 'rob')
  assert.equal(s.hands.b.length, 12)
  assert.ok(talon.every((id) => T.handIds(s, 'b').includes(id)))
  assert.deepEqual(s.talonInHand, { playerId: 'b', cardIds: talon })
  T.bid(s, ['discard', 'talon'])
  assert.throws(() => G.applyDeclare(s, 'b', C.parti()), /out-rank/) // equal is not enough
  T.bid(s, ['declare', C.parti({ red: true })])
  T.bid(s, 'pass', 'pass', 'pass') // c, a, b (b holds the high bid → final turn)
  assert.equal(s.play.declarerId, 'b')
})

test('the high bidder may rob their own talon on their final turn and raise', () => {
  const s = fresh(3)
  T.bid(s, ['discard', 'talon'], ['declare', C.parti()], 'pass', 'pass', 'rob', ['discard', 'talon'], ['declare', C.ulti()])
  T.bid(s, 'pass', 'pass', 'pass')
  assert.equal(s.play.declarerId, 'a')
  assert.deepEqual(s.play.declaration.scoring, ['ulti', 'parti'])
})

test('a pass or rob outside your turn / phase is refused', () => {
  const s = fresh(4)
  assert.throws(() => G.applyBidPass(s, 'a'), /Cannot pass now/) // the opener must declare
  assert.throws(() => G.applyRob(s, 'a'), /Cannot rob now/)
  T.bid(s, ['discard', 'talon'], ['declare', C.parti()])
  assert.throws(() => G.applyBidPass(s, 'c'), /Not your turn/)
  assert.throws(() => G.applyBidPass(s, 'zz'), /not in game/)
})

test('bidding closes at once when nothing can out-rank the standing bid', () => {
  const s = fresh(5)
  T.bid(s, ['discard', 'talon'], ['declare', C.trump(['ulti', 'four_aces', 'twenty_hundred', 'durchmars'], { red: true, open: true })])
  assert.equal(s.phase, 'PLAYING')
})

test('room option fourAces:false — négy ász cannot be bid (more in fourAcesOption tests of PR #6)', () => {
  const s = fresh(6, { options: { fourAces: false } })
  T.bid(s, ['discard', 'talon'])
  assert.throws(() => G.applyDeclare(s, 'a', C.fourAces()), /Négy ász/)
  T.bid(s, ['declare', C.ulti()]) // other declarations still work
})

test('history records every bidding action in order', () => {
  const s = fresh(7)
  T.bid(s, ['discard', 'talon'], ['declare', C.parti()], 'rob', ['discard', 'talon'], ['declare', C.betli()], 'pass', 'pass', 'pass')
  assert.deepEqual(s.bidding.history.map((h) => [h.playerId, h.action]), [
    ['a', 'declare'], ['b', 'rob'], ['b', 'declare'], ['c', 'pass'], ['a', 'pass'], ['b', 'pass'],
  ])
})

// ── Félkezes ───────────────────────────────────────────────────────────────────

const FELKEZ = { felkezes: true }

test('félkez: the trump suit must be named; no-trump needs none', () => {
  const s = fresh(1, { options: FELKEZ })
  assert.throws(() => G.applyDeclare(s, 'a', C.parti()), /meg kell mondani/)
  G.applyDeclare(s, 'a', C.parti({ suit: 'tok' }))
  assert.equal(s.bidding.currentHighBid.declaration.trumpSuit, 'tok')
  G.applyDeclare(s, 'b', C.betli())
})

test('félkez: the opener may pass; two full rounds of passes redeal at ×2, ×4 (dupla)', () => {
  const s = fresh(2, { options: FELKEZ })
  const first = T.handIds(s, 'a')
  for (let i = 0; i < 5; i++) T.bid(s, 'pass')
  assert.equal(s.redealMultiplier, 1)
  T.bid(s, 'pass')
  assert.equal(s.redealMultiplier, 2)
  assert.notDeepEqual(T.handIds(s, 'a'), first)
  for (let i = 0; i < 6; i++) T.bid(s, 'pass')
  assert.equal(s.redealMultiplier, 4)
  assert.equal(T.bidder(s), 'a', 'same first bidder after a redeal')
})

test('félkez tripla (redealDouble:false): ×3, ×5, ×7, ×11', () => {
  const s = fresh(3, { options: { ...FELKEZ, redealDouble: false } })
  const seen = []
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 6; i++) T.bid(s, 'pass')
    seen.push(s.redealMultiplier)
  }
  assert.deepEqual(seen, [3, 5, 7, 11])
})

test('félkez: the redeal multiplier resets on the next hand', () => {
  const s = fresh(4, { options: FELKEZ })
  for (let i = 0; i < 6; i++) T.bid(s, 'pass')
  assert.equal(s.redealMultiplier, 2)
  G.prepareNextRound(s)
  assert.equal(s.redealMultiplier, 1)
})

test('félkez: bidding closes when the high bidder passes on their own turn → second deal', () => {
  const s = fresh(5, { options: FELKEZ })
  T.bid(s, ['declare', C.parti({ suit: 'makk' })], 'pass', 'pass')
  assert.equal(s.bidding.phase, 'BID')
  T.bid(s, 'pass')
  assert.equal(s.bidding.phase, 'POST_DEAL_DISCARD')
  assert.equal(T.bidder(s), 'a')
})

test('félkez bidding kontra: ×4 per step, defenders then declarer, carried into play', () => {
  const s = fresh(6, { options: FELKEZ })
  T.bid(s, ['declare', C.ulti({ suit: 'zold' })])
  assert.deepEqual(G.biddingKontraOptions(s, 'b').sort(), ['ellen_negy_asz', 'parti', 'ulti'])
  T.bid(s, ['kontra', ['ulti']])
  assert.deepEqual(s.bidding.kontra.ulti, { level: 4, step: 1, lastParty: 'defenders' })
  assert.deepEqual(G.biddingKontraOptions(s, 'c').filter((l) => l === 'ulti'), [], 'defenders cannot raise their own kontra')
  T.bid(s, 'pass', ['kontra', ['ulti']]) // c passes; a (declarer) rekontras
  assert.deepEqual(s.bidding.kontra.ulti, { level: 16, step: 2, lastParty: 'declarer' })
  T.bid(s, 'pass', 'pass', 'pass')
  const decl = T.bidder(s)
  G.applyBidDiscard(s, decl, T.handIds(s, decl).slice(-2))
  T.passUntilPlay(s)
  assert.equal(s.play.kontra.ulti.level, 16)
  assert.equal(s.play.kontra.ulti.fromBidding, true)
})

test('félkez: kontra protects the standing bid; an outbid clears the kontra', () => {
  const s = fresh(7, { options: FELKEZ })
  T.bid(s, ['declare', C.parti({ suit: 'piros' })], ['kontra', ['parti']])
  // A zöld ulti (5×4 = 20) does not beat 32 …
  assert.throws(() => G.applyDeclare(s, 'c', C.ulti({ suit: 'zold' })), /out-rank/)
  // … a piros ulti ((8+2)×4 = 40) does, and wipes the kontra.
  T.bid(s, ['declare', C.ulti({ suit: 'piros' })])
  assert.equal(s.bidding.kontra.parti.level, 1)
  assert.equal(s.bidding.currentHighBid.playerId, 'c')
})

test('félkez betli kontra is per defender: each kontras only their own line', () => {
  const s = fresh(8, { options: FELKEZ })
  T.bid(s, ['declare', C.betli()])
  assert.deepEqual(G.biddingKontraOptions(s, 'b'), ['b'])
  assert.throws(() => G.applyBiddingKontra(s, 'b', ['c']), /saját/)
  T.bid(s, ['kontra', ['b']])
  assert.deepEqual(G.biddingKontraOptions(s, 'c'), ['c'])
})

test('reopened round: hidden trump, ×1 bids that must beat the effective value', () => {
  // A teljes piros 40-100 (8) beats a félkez parti (4) but not a félkez ulti (20).
  const s = fresh(9, { options: FELKEZ })
  T.bid(s, ['declare', C.parti({ suit: 'zold' })], 'pass', 'pass', 'pass')
  T.bid(s, ['discard', T.handIds(s, 'a').slice(-2)])
  assert.equal(s.bidding.mode, 'normal')
  assert.equal(s.bidding.phase, 'ROB_OFFER')
  T.bid(s, 'rob', ['discard', 'talon'])
  assert.throws(() => G.applyDeclare(s, 'b', C.fortyHundred()), /out-rank/) // 4 vs félkez parti 4, one component each: a tie (rules text)
  T.bid(s, ['declare', C.fortyHundred({ red: true })])
  assert.equal(s.bidding.currentHighBid.round, 'normal')
  assert.equal(s.bidding.currentHighBid.declaration.trumpSuit, 'piros')
  T.bid(s, 'pass', 'pass', 'pass')
  assert.equal(s.play.declarerId, 'b')
  assert.equal(s.play.felkezesBid, false, 'won in the reopened round: a normal ×1 bid')

  const u = fresh(9, { options: FELKEZ })
  T.bid(u, ['declare', C.ulti({ suit: 'zold' })], 'pass', 'pass', 'pass')
  T.bid(u, ['discard', T.handIds(u, 'a').slice(-2)])
  T.bid(u, 'rob', ['discard', 'talon'])
  assert.throws(() => G.applyDeclare(u, 'b', C.fortyHundred({ red: true })), /out-rank/)
})

test('reopened round: a bid there names no suit (trump picked at the opening lead)', () => {
  const s = fresh(10, { options: FELKEZ })
  T.bid(s, ['declare', C.parti({ suit: 'zold' })], 'pass', 'pass', 'pass', ['discard', T.handIds(s, 'a').slice(-2)])
  T.bid(s, 'rob', ['discard', 'talon'], ['declare', C.ulti()], 'pass', 'pass', 'pass')
  assert.equal(s.play.declaration.trumpSuit, null)
  T.play(s, [T.firstLegal(s, 'b')], { trump: 'tok' })
  assert.equal(s.play.declaration.trumpSuit, 'tok')
})

test('hozámondás at the post-deal discard expands the bid (×2 add-ons) on the same trump', () => {
  const s = fresh(11, { options: FELKEZ })
  T.bid(s, ['declare', C.parti({ suit: 'piros' })], 'pass', 'pass', 'pass')
  T.bid(s, ['hozam', T.handIds(s, 'a').slice(-2), ['ulti']])
  const d = s.bidding.currentHighBid.declaration
  assert.deepEqual(d.hozam, ['ulti'])
  assert.equal(d.trumpSuit, 'piros')
  assert.ok(s.bidding.kontra.ulti, 'the add-on gets its own kontra lane')
})

test('félkez won bid: play.felkezesBid is set (scores ×4)', () => {
  const s = fresh(12, { options: FELKEZ })
  T.felkezDeclare(s, C.ulti({ suit: 'makk' }))
  assert.equal(s.play.felkezesBid, true)
})

// ── Kötelező: mandatory kontra on the completing betli ─────────────────────────

test('kötelező: defenders may not pass the betli that completes the declarer\'s requirement', () => {
  const s = T.newGame({ options: { felkezes: true, buli: { on: true }, kotelezo: { on: true } } })
  T.dealSeeded(s, 13)
  T.bid(s, ['declare', C.betli()])
  assert.equal(s.bidding.mandatoryBetli, true)
  assert.throws(() => G.applyBidPass(s, 'b'), /Kötelező kontrázni/)
  T.bid(s, ['kontra', ['b']])
  assert.throws(() => G.applyBidPass(s, 'c'), /Kötelező kontrázni/)
  T.bid(s, ['kontra', ['c']], 'pass')
  assert.equal(s.bidding.phase, 'POST_DEAL_DISCARD')
})
