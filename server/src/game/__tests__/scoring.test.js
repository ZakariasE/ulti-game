// Scoring (game/scoring.js): every contract won and lost, kontra multipliers,
// félkez ×4 / hozám ×2 / redeal, silent (csendes) and ellen ulti, concede, the
// per-defender betli kontra side-ledger — table-driven, with the expected
// numbers taken from the rules text (CLAUDE.md "Payout", "Kontra", "Félkezes").
//
// Amounts are "per defender": on a win each defender pays `amount`, on a loss
// the declarer pays each defender. So deltas = { a: ±2·amount, b: ∓amount, c: ∓amount }.
const test = require('node:test')
const assert = require('node:assert/strict')
const { calculateRoundScore } = require('../scoring')
const B = require('../bidding')
const { card } = require('../../__tests__/helpers/cards')
const { C } = require('../../__tests__/helpers/table')

const DEF = ['b', 'c']

function decl(payload, extra = {}) {
  let d
  if (payload.type === 'simple') d = B.simpleDeclaration(payload.color, payload.trumpSuit || (payload.color === 'red' ? 'piros' : 'tok'))
  else if (payload.type === 'notrump') d = B.noTrumpDeclaration(payload.contract)
  else d = B.buildDeclaration(payload.components, payload.color, payload.trumpSuit || (payload.color === 'red' ? 'piros' : 'tok'), { open: payload.open })
  return { ...d, ...extra }
}

// Ten tricks. `winners`: 10 winner ids (or one id for all). `special`: { index:
// { a: id, b: id, c: id } } for tricks whose cards matter (aces, the trump 7).
// Every other trick is three blank 9s (no points, no aces, no 7s).
function tricks(winners, special = {}) {
  const w = Array.isArray(winners) ? winners : new Array(10).fill(winners)
  return w.map((winnerId, i) => {
    const s = special[i] || {}
    const cards = ['a', 'b', 'c'].map((p) => ({ playerId: p, card: card(s[p] || 'zold_9') }))
    return { winnerId, cards }
  })
}
const last = (special) => ({ 9: special })

function score({ contract, winners = 'a', special, points = 0, talon = [], kontra = {}, marriages = {}, ...opts }) {
  return calculateRoundScore({
    declaration: contract.scoring ? contract : decl(contract),
    declarerId: 'a', defenderIds: DEF,
    completedTricks: tricks(winners, special),
    talon: talon.map(card), declarerPoints: points, kontra, marriages, ...opts,
  })
}

const row = (r, key) => r.components.find((c) => c.key === key)
const zeroSum = (r) => assert.equal(Object.values(r.deltas).reduce((s, v) => s + v, 0), 0, 'deltas sum to zero')
const perDefender = (r) => -r.deltas.b // what each defender paid (both equal for uniform contracts)

// ── Each contract, won and lost ────────────────────────────────────────────────

const ALL_A = 'a'
const ALL_B = 'b'
const ULTI_WON = last({ a: 'tok_7', b: 'zold_9', c: 'zold_9' })
const ULTI_LOST = last({ a: 'tok_7', b: 'tok_8', c: 'zold_9' })
const LAST_B = [...new Array(9).fill('a'), 'b'] // a defender beats the 7 in the last trick
const ACES_A = { 0: { a: 'makk_asz', b: 'zold_asz', c: 'piros_asz' }, 1: { a: 'tok_asz' } }

const CASES = [
  // [label, args, expected per-defender amount (+ = declarer wins)]
  ['Parti won (exceeds the defenders)', { contract: C.parti(), points: 50 }, 1],
  ['Parti lost (45–45 is not "exceeds")', { contract: C.parti(), points: 45 }, -1],
  ['Parti won with 100 → doubled', { contract: C.parti(), points: 80, marriages: { a: [{ value: 20 }] } }, 2],
  ['Parti lost, defenders reach 100 → doubled', { contract: C.parti(), points: 0, winners: ['a', ...new Array(9).fill('b')], marriages: { b: [{ value: 20 }] } }, -2],
  ['Piros parti won', { contract: C.parti({ red: true }), points: 50 }, 2],
  ['Ulti won (+ parti)', { contract: C.ulti(), points: 60, special: ULTI_WON }, 4 + 1],
  ['Ulti lost: doubled (−8) + parti won', { contract: C.ulti(), points: 60, winners: LAST_B, special: ULTI_LOST }, -8 + 1],
  ['Piros ulti lost (−16) and parti lost (−2)', { contract: C.ulti({ red: true }), points: 10, winners: LAST_B, special: last({ a: 'piros_7', b: 'piros_8', c: 'zold_9' }) }, -16 - 2],
  ['Négy ász won (+ parti)', { contract: C.fourAces(), points: 60, special: ACES_A }, 4 + 1],
  ['Négy ász lost (one ace short)', { contract: C.fourAces(), points: 60, special: { 0: { a: 'makk_asz', b: 'zold_asz', c: 'piros_asz' } } }, -4 + 1],
  ['40-100 won: 40 + 60 points', { contract: C.fortyHundred(), points: 60, marriages: { a: [{ suit: 'tok', value: 40 }] } }, 4],
  ['40-100 lost: 40 + 50 points', { contract: C.fortyHundred(), points: 50, marriages: { a: [{ suit: 'tok', value: 40 }] } }, -4],
  ['40-100 lost: no 40 held (allowed, confirmed by tamas)', { contract: C.fortyHundred(), points: 90 }, -4],
  ['20-100 won', { contract: C.twentyHundred(), points: 80, marriages: { a: [{ suit: 'zold', value: 20 }] } }, 8],
  ['20-100 lost', { contract: C.twentyHundred(), points: 70, marriages: { a: [{ suit: 'zold', value: 20 }] } }, -8],
  ['Durchmars won (all 10 tricks)', { contract: C.durchmars(), points: 90 }, 6],
  ['Durchmars lost (one trick to a defender)', { contract: C.durchmars(), winners: ['b', ...new Array(9).fill('a')] }, -6],
  ['Terített durchmars won', { contract: C.durchmars({ open: true }), points: 90 }, 12],
  ['Piros terített durchmars won', { contract: C.durchmars({ open: true, red: true }), points: 90 }, 24],
  ['Ulti + terített durchmars: only the durchmars doubles', { contract: C.trump(['ulti', 'durchmars'], { open: true }), points: 90, special: ULTI_WON }, 4 + 12],
  ['Betli won (no trick)', { contract: C.betli(), winners: ALL_B }, 5],
  ['Betli lost (one trick)', { contract: C.betli(), winners: ['a', ...new Array(9).fill('b')] }, -5],
  ['Piros betli won', { contract: C.redBetli(), winners: ALL_B }, 10],
  ['Terített betli lost', { contract: C.openBetli(), winners: ALL_A }, -20],
  ['Durchmars (no trump) won', { contract: C.ntDurchmars(), winners: ALL_A }, 12],
  ['Terített durchmars (no trump) lost', { contract: C.openDurchmars(), winners: ['c', ...new Array(9).fill('a')] }, -24],
]

for (const [label, args, amount] of CASES) {
  test(`score: ${label} → ${amount > 0 ? '+' : ''}${amount}`, () => {
    const r = score(args)
    assert.equal(perDefender(r), amount)
    assert.deepEqual(r.deltas, { a: 2 * amount, b: -amount, c: -amount })
    assert.equal(r.declarerRaw, amount)
    zeroSum(r)
  })
}

// ── Multipliers ────────────────────────────────────────────────────────────────

const MULTS = [
  ['kontra ×2 on the parti', { contract: C.parti(), points: 50, kontra: { parti: { level: 2 } } }, 2],
  ['rekontra ×4 on a lost ulti → −32 (+1 parti)', { contract: C.ulti(), points: 60, winners: LAST_B, special: ULTI_LOST, kontra: { ulti: { level: 4 } } }, -32 + 1],
  ['per component: kontra on the ulti only', { contract: C.ulti(), points: 60, special: ULTI_WON, kontra: { ulti: { level: 2 } } }, 8 + 1],
  ['félkez ×4: zöld parti won = 4', { contract: C.parti({ suit: 'zold' }), points: 50, felkezesBid: true }, 4],
  ['félkez ×4: piros parti won = 8', { contract: C.parti({ red: true }), points: 50, felkezesBid: true }, 8],
  ['félkez + 5-card kontra (×4) = ×16', { contract: C.parti(), points: 50, felkezesBid: true, kontra: { parti: { level: 4 } } }, 16],
  ['redeal dupla ×2', { contract: C.parti(), points: 50, redealMultiplier: 2 }, 2],
  ['redeal ×4 on a félkez lost ulti: 4·4·2·4 = 128 (+parti 16)', { contract: C.ulti(), points: 60, winners: LAST_B, special: ULTI_LOST, felkezesBid: true, redealMultiplier: 4 }, -128 + 16],
]

for (const [label, args, amount] of MULTS) {
  test(`multiplier: ${label}`, () => {
    const r = score(args)
    assert.equal(perDefender(r), amount)
    zeroSum(r)
  })
}

test('multiplier: hozám add-on ×2 next to the ×4 félkez parti (rules: piros parti + piros ulti = 8 + 16)', () => {
  const expanded = B.expandDeclaration(B.simpleDeclaration('red', 'piros'), ['ulti'])
  const r = score({ contract: expanded, points: 50, special: last({ a: 'piros_7', b: 'zold_9', c: 'zold_9' }), felkezesBid: true })
  assert.equal(row(r, 'parti').delta, 8)
  assert.equal(row(r, 'ulti').delta, 16)
  assert.equal(row(r, 'ulti').hozam, true)
  assert.equal(r.declarerRaw, 24)
})

test('the redeal multiplier is shown as its own factor, not folded into mult', () => {
  const r = score({ contract: C.parti(), points: 50, felkezesBid: true, redealMultiplier: 2 })
  assert.deepEqual([row(r, 'parti').mult, row(r, 'parti').redealMult, row(r, 'parti').delta], [4, 2, 8])
})

// ── Parti details ──────────────────────────────────────────────────────────────

test('marriages count only for a side that took a trick', () => {
  // The defenders announce 40 but take no trick: it does not count.
  const r = score({ contract: C.parti(), points: 40, winners: ALL_A, marriages: { b: [{ value: 40 }] } })
  assert.equal(r.partiDetail.defenders.announcements, 0)
  assert.equal(row(r, 'parti').won, false) // 40 vs 50
  // Declarer 20 with no trick: not counted.
  const r2 = score({ contract: C.parti(), points: 0, winners: ALL_B, marriages: { a: [{ value: 20 }] } })
  assert.equal(r2.partiDetail.declarer.announcements, 0)
})

test('the talon\'s aces and tens belong to the defenders (confirmed by tamas)', () => {
  const r = score({ contract: C.parti(), points: 50, talon: ['makk_asz', 'makk_10'] })
  assert.equal(r.partiDetail.defenders.talon, 20)
  assert.equal(r.partiDetail.defenders.total, 40) // 90 − 50, talon included
  assert.equal(row(r, 'parti').won, true)
})

// ── Csendes (silent) ulti ──────────────────────────────────────────────────────
// Value = ulti base 4 (8 red) × ½ in teljes / ×1 in félkez; defeated attempt ×2.

const CSENDES = [
  ['declarer\'s 7 wins the last trick (teljes)', { a: 'tok_7' }, 'a', {}, 2],
  ['declarer\'s 7 is beaten → −2×', { a: 'tok_7', b: 'tok_8' }, 'b', {}, -4],
  ['a defender\'s 7 wins it', { b: 'tok_7', a: 'zold_9' }, 'b', {}, -2],
  ['a defender\'s 7 is beaten', { b: 'tok_7', a: 'tok_8' }, 'a', {}, 4],
  ['félkez: full value', { a: 'tok_7' }, 'a', { felkezesBid: true }, 4],
  ['red, teljes', { a: 'piros_7' }, 'a', { red: true }, 4],
]

for (const [label, cards, winner, o, value] of CSENDES) {
  test(`csendes ulti: ${label} → ${value}`, () => {
    const contract = o.red ? C.parti({ red: true }) : C.parti()
    const w = new Array(9).fill('a').concat(winner)
    const r = score({ contract, points: 60, winners: w, special: last({ a: 'zold_9', b: 'zold_9', c: 'zold_9', ...cards }), felkezesBid: o.felkezesBid })
    assert.equal(row(r, 'csendes_ulti').delta, value)
    zeroSum(r)
  })
}

test('csendes ulti: not when ulti was declared, not in no-trump, not before the 10th trick', () => {
  assert.equal(row(score({ contract: C.ulti(), points: 60, special: ULTI_WON }), 'csendes_ulti'), undefined)
  assert.equal(row(score({ contract: C.betli(), winners: ALL_B, special: last({ a: 'tok_7' }) }), 'csendes_ulti'), undefined)
  const nine = tricks('a', ULTI_WON).slice(0, 9)
  const r = calculateRoundScore({ declaration: decl(C.durchmars()), declarerId: 'a', defenderIds: DEF, completedTricks: nine, talon: [], declarerPoints: 0 })
  assert.equal(row(r, 'csendes_ulti'), undefined)
})

// ── Ellen mondások ─────────────────────────────────────────────────────────────
// 2× the component (8 for ulti / négy ász, red 16); ×4 said in félkez, ×2 in teljes vs a félkez bid.

const ELLEN = { ellen: true, level: 1, lastParty: 'defenders' }

test('ellen ulti won by the defense: declarer pays 8 each; supersedes csendes ulti', () => {
  const r = score({ contract: C.parti(), points: 60, winners: [...new Array(9).fill('a'), 'b'], special: last({ b: 'tok_7' }), kontra: { ellen_ulti: ELLEN } })
  assert.equal(row(r, 'ellen_ulti').delta, -8)
  assert.equal(row(r, 'csendes_ulti'), undefined)
  zeroSum(r)
})

test('ellen ulti failed: the defense pays double (16 each)', () => {
  const r = score({ contract: C.parti(), points: 60, kontra: { ellen_ulti: ELLEN } })
  assert.equal(row(r, 'ellen_ulti').delta, 16)
})

test('ellen négy ász: the defenders together take all four aces → 8; failing is not doubled', () => {
  const aces = { 0: { a: 'zold_9', b: 'makk_asz', c: 'zold_asz' }, 1: { b: 'piros_asz', c: 'tok_asz' } }
  const won = score({ contract: C.parti(), points: 60, winners: ['b', 'c', ...new Array(8).fill('a')], special: aces, kontra: { ellen_negy_asz: ELLEN } })
  assert.equal(row(won, 'ellen_negy_asz').delta, -8)
  const lost = score({ contract: C.parti(), points: 60, kontra: { ellen_negy_asz: ELLEN } })
  assert.equal(row(lost, 'ellen_negy_asz').delta, 8)
})

test('ellen ulti value by timing: félkez 5-card round ×4 (32), teljes vs a félkez bid ×2 (16)', () => {
  const won = { points: 60, winners: [...new Array(9).fill('a'), 'b'], special: last({ b: 'tok_7' }), felkezesBid: true }
  assert.equal(row(score({ contract: C.parti(), ...won, kontra: { ellen_ulti: { ...ELLEN, felkez: true } } }), 'ellen_ulti').delta, -32)
  assert.equal(row(score({ contract: C.parti(), ...won, kontra: { ellen_ulti: ELLEN } }), 'ellen_ulti').delta, -16)
})

// ── Concede & bonuses ──────────────────────────────────────────────────────────

test('concede: every component lost at its kontra level; a lost ulti still doubles', () => {
  const r = score({ contract: C.ulti(), winners: [], conceded: true, kontra: { ulti: { level: 2 } } })
  assert.deepEqual(r.components.map((c) => [c.key, c.delta]), [['ulti', -16], ['parti', -1]])
})

test('concede "százzal": the parti is paid as if the defenders reached 100', () => {
  const r = score({ contract: C.parti(), winners: [], conceded: true, conceded100: true })
  assert.equal(row(r, 'parti').delta, -2)
})

test('concede: ellen négy ász paid to the defense; ellen ulti only when demanded', () => {
  const k = { ellen_ulti: ELLEN, ellen_negy_asz: ELLEN }
  const plain = score({ contract: C.parti(), winners: [], conceded: true, kontra: k })
  assert.equal(row(plain, 'ellen_ulti'), undefined)
  assert.equal(row(plain, 'ellen_negy_asz').delta, -8)
  const demanded = score({ contract: C.parti(), winners: [], conceded: true, concededEllenUlti: true, kontra: k })
  assert.equal(row(demanded, 'ellen_ulti').delta, -8)
})

test('ulti bonus (kötelező, lean trumps): flat, in declarerRaw but not in the pairwise deltas', () => {
  const r = score({ contract: C.ulti(), points: 60, special: ULTI_WON, felkezesBid: true, ultiBonus: 10 })
  assert.equal(row(r, 'ulti_bonus').delta, 10)
  assert.equal(r.declarerRaw, 16 + 4 + 10)
  assert.equal(r.deltas.a, 2 * (16 + 4))
})

test('quick félkez parti (forcePartiWon): the parti counts as won, no 100 doubling', () => {
  const r = calculateRoundScore({
    declaration: decl(C.parti()), declarerId: 'a', defenderIds: DEF,
    completedTricks: tricks(['b']).slice(0, 1), talon: [], declarerPoints: 0, felkezesBid: true, forcePartiWon: true,
  })
  assert.equal(row(r, 'parti').delta, 4)
})

// ── Individual betli kontra & the side-ledger ──────────────────────────────────

test('betli, b kontrázott and c not: deltas differ per defender; the excess goes to the side-ledger', () => {
  const r = score({ contract: C.betli(), winners: ALL_B, kontra: { b: { level: 2 }, c: { level: 1 } } })
  assert.deepEqual(r.deltas, { a: 15, b: -10, c: -5 })
  assert.equal(r.declarerRaw, 5) // the common level (1) → the buli standing
  assert.deepEqual(r.sidePairs, { 'a|b': -5 }) // "a owes b −5" = b owes a 5
  zeroSum(r)
})

test('betli, both defenders kontra equally: behaves like a normal kontra, no side-ledger', () => {
  const r = score({ contract: C.betli(), winners: ['a', ...new Array(9).fill('b')], kontra: { b: { level: 2 }, c: { level: 2 } } })
  assert.deepEqual(r.deltas, { a: -20, b: 10, c: 10 })
  assert.equal(r.declarerRaw, -10)
  assert.deepEqual(r.sidePairs, {})
})
