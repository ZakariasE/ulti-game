// Kontra during play (teljes kéz): who may say it, when, and how it escalates —
// card-timed first step, then the post-trick-1 negotiation; ellen mondások;
// per-defender lanes for betli / no-trump durchmars. Rules: CLAUDE.md "Kontra".
const test = require('node:test')
const assert = require('node:assert/strict')
const T = require('../../__tests__/helpers/table')
const { G, C } = T

function hand(contract, seed = 1, spec) {
  const s = T.newGame()
  if (spec) T.deal(s, spec, seed)
  else T.dealSeeded(s, seed)
  T.declare(s, contract)
  return s
}
const lead = (s, trump = 'makk') => T.play(s, [T.firstLegal(s, s.play.declarerId)], { trump })
const playNext = (s) => T.play(s, [T.firstLegal(s, T.toPlay(s))])

test('a fresh lane: the defenders kontra on their own first card; ×2', () => {
  const s = hand(C.ulti())
  assert.deepEqual(G.eligibleKontra(s, 'a'), [], 'the declarer cannot kontra their own fresh bid')
  lead(s)
  assert.deepEqual(G.eligibleKontra(s, 'b').sort(), ['parti', 'ulti'])
  G.applyKontra(s, 'b', ['ulti'])
  assert.deepEqual(
    { level: s.play.kontra.ulti.level, step: s.play.kontra.ulti.step, lastParty: s.play.kontra.ulti.lastParty },
    { level: 2, step: 1, lastParty: 'defenders' })
  assert.equal(s.play.kontra.parti.level, 1, 'per component: the parti is untouched')
})

test('kontra only on your turn, and only on your first card', () => {
  const s = hand(C.parti())
  lead(s)
  assert.throws(() => G.applyKontra(s, 'c', ['parti']), /on your turn/)
  playNext(s) // b plays without kontra
  playNext(s) // c
  T.mehet(s)
  // Trick 2: b is no longer on their first card.
  while (T.toPlay(s) !== 'b') playNext(s)
  assert.deepEqual(G.eligibleKontra(s, 'b'), [])
  assert.throws(() => G.applyKontra(s, 'b', ['parti']), /right moment|kontrázhatod|nem léptethető/)
})

test('each defender may kontra on their own first card (the second defender too)', () => {
  const s = hand(C.trump(['ulti', 'four_aces']))
  lead(s)
  G.applyKontra(s, 'b', ['ulti'])
  playNext(s)
  assert.deepEqual(G.eligibleKontra(s, 'c').sort(), ['four_aces', 'parti'])
  G.applyKontra(s, 'c', ['four_aces'])
  assert.equal(s.play.kontra.four_aces.level, 2)
})

test('after trick 1 a negotiation runs: declarer rekontra / mehet, then defenders szubkontra / mehet', () => {
  const s = hand(C.ulti(), 2)
  lead(s)
  G.applyKontra(s, 'b', ['ulti'])
  playNext(s)
  playNext(s)
  assert.deepEqual(s.play.kontraNego, { turn: 'declarer', acted: {} })
  assert.throws(() => playNext(s), /Kontra-egyeztetés/, 'no card play while it is open')
  assert.deepEqual(G.kontraNegoPending(s), ['a'])
  assert.deepEqual(G.kontraNegoOptions(s, 'a'), ['ulti'])
  assert.throws(() => G.respondKontraNego(s, 'b', []), /Nem a te köröd/)
  G.respondKontraNego(s, 'a', ['ulti']) // rekontra
  assert.equal(s.play.kontra.ulti.level, 4)
  assert.equal(s.play.kontraNego.turn, 'defenders')
  assert.deepEqual(G.kontraNegoPending(s).sort(), ['b', 'c'])
  G.respondKontraNego(s, 'b', [])
  assert.throws(() => G.respondKontraNego(s, 'b', []), /Már válaszoltál/)
  G.respondKontraNego(s, 'c', ['ulti']) // szubkontra by c alone is enough
  assert.equal(s.play.kontra.ulti.level, 8)
  assert.equal(s.play.kontra.ulti.step, 3)
  G.respondKontraNego(s, 'a', []) // mehet → locked
  assert.equal(s.play.kontraNego, null)
  assert.equal(s.play.kontraLocked, true)
  assert.deepEqual(G.eligibleKontra(s, T.toPlay(s)), [])
})

test('no negotiation when nobody kontrázott in trick 1', () => {
  const s = hand(C.ulti(), 3)
  lead(s)
  playNext(s)
  playNext(s)
  assert.equal(s.play.kontraNego, null)
})

test('a raise that is not due is refused in the negotiation', () => {
  const s = hand(C.ulti(), 4)
  lead(s)
  G.applyKontra(s, 'b', ['ulti'])
  playNext(s)
  playNext(s)
  assert.throws(() => G.respondKontraNego(s, 'a', ['parti']), /nem léptetheted/)
})

test('ellen ulti / ellen négy ász: defenders only, trump contracts only, not for a component the declarer bid', () => {
  const p = hand(C.parti(), 5)
  lead(p)
  assert.deepEqual(G.eligibleEllen(p, 'b').sort(), ['ellen_negy_asz', 'ellen_ulti'])
  assert.deepEqual(G.eligibleEllen(p, 'a'), [])
  const u = hand(C.ulti(), 5)
  lead(u)
  assert.deepEqual(G.eligibleEllen(u, 'b'), ['ellen_negy_asz'])
  assert.throws(() => G.applyKontra(u, 'b', ['ellen_ulti']), /ellen mondást/)
  const b = hand(C.betli(), 5)
  lead(b, null)
  assert.deepEqual(G.eligibleEllen(b, 'b'), [])
})

test('ellen ulti: declared at level 1 by the defense, escalated by the declarer in the negotiation', () => {
  const s = hand(C.parti(), 6)
  lead(s)
  G.applyKontra(s, 'b', ['ellen_ulti'])
  assert.deepEqual(
    { level: s.play.kontra.ellen_ulti.level, ellen: s.play.kontra.ellen_ulti.ellen, lastParty: s.play.kontra.ellen_ulti.lastParty },
    { level: 1, ellen: true, lastParty: 'defenders' })
  assert.deepEqual(G.eligibleEllen(s, 'b'), ['ellen_negy_asz'], 'not twice')
  playNext(s)
  playNext(s)
  assert.deepEqual(G.kontraNegoOptions(s, 'a'), ['ellen_ulti'])
  G.respondKontraNego(s, 'a', ['ellen_ulti'])
  assert.equal(s.play.kontra.ellen_ulti.level, 2)
})

test('betli: individual kontra lanes — each defender kontras only their own line', () => {
  const s = hand(C.betli(), 7)
  assert.deepEqual(Object.keys(s.play.kontra).sort(), ['b', 'c'])
  lead(s, null)
  assert.deepEqual(G.eligibleKontra(s, 'b'), ['b'])
  assert.throws(() => G.applyKontra(s, 'b', ['c']), /kontrázhatod/)
  G.applyKontra(s, 'b', ['b'])
  assert.equal(s.play.kontra.b.level, 2)
  assert.equal(s.play.kontra.c.level, 1)
})

test('trump durchmars has component lanes; no-trump durchmars has per-defender lanes', () => {
  assert.deepEqual(Object.keys(hand(C.durchmars(), 8).play.kontra), ['durchmars'])
  assert.deepEqual(Object.keys(hand(C.ntDurchmars(), 8).play.kontra).sort(), ['b', 'c'])
})

test('félkez-carried kontra: the declarer may rekontra on the opening lead (×2 in play)', () => {
  const s = T.newGame({ options: { felkezes: true } })
  T.dealSeeded(s, 9)
  T.bid(s, ['declare', C.parti({ suit: 'makk' })], ['kontra', ['parti']], 'pass', 'pass')
  G.applyBidDiscard(s, 'a', T.handIds(s, 'a').slice(-2))
  T.passUntilPlay(s)
  assert.equal(s.play.kontra.parti.level, 4)
  assert.deepEqual(G.eligibleKontra(s, 'a'), ['parti'])
  G.applyKontra(s, 'a', ['parti'])
  assert.equal(s.play.kontra.parti.level, 8)
  assert.equal(s.play.kontra.parti.lastParty, 'declarer')
})

test('félkez-carried kontra the declarer skipped on the lead: a second chance after trick 1', () => {
  const s = T.newGame({ options: { felkezes: true } })
  T.dealSeeded(s, 10)
  T.bid(s, ['declare', C.ulti({ suit: 'makk' })], ['kontra', ['ulti']], 'pass', 'pass')
  G.applyBidDiscard(s, 'a', T.handIds(s, 'a').slice(-2))
  T.passUntilPlay(s)
  lead(s)
  playNext(s)
  playNext(s)
  assert.equal(s.play.kontraNego && s.play.kontraNego.turn, 'declarer')
  assert.deepEqual(G.kontraNegoOptions(s, 'a'), ['ulti'])
})

test('a claim may be started during the negotiation; on acceptance raises already sent count', () => {
  const s = hand(C.parti(), 11)
  lead(s)
  G.applyKontra(s, 'b', ['parti'])
  playNext(s)
  playNext(s)
  G.respondKontraNego(s, 'a', ['parti']) // rekontra ×4
  G.respondKontraNego(s, 'b', ['parti']) // b asks szubkontra, c has not answered
  G.startClaim(s, 'a')
  G.respondClaim(s, 'b', true)
  G.respondClaim(s, 'c', true)
  assert.equal(s.phase, 'SCORING')
  assert.equal(s.play.kontra.parti.level, 8, 'b\'s szubkontra was committed')
})
