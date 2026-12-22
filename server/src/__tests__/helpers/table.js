// Building and driving games through the real engine (game/GameState.js).
//
//   const s = newGame()                        // a, b, c; c deals, so a bids first
//   deal(s, { a: 'piros_7 piros_asz …', talon: 'makk_7 zold_7' })
//   declare(s, C.ulti({ red: true }))          // a keeps the 10 dealt cards, puts the talon back
//   play(s, 'piros_asz piros_8 piros_9', { trump: 'piros' })
//   playOut(s)                                 // first legal card until the hand ends
//
// Players are 'a', 'b', 'c' (and 'd') in seat order. By default the LAST seat
// deals, so with 3 players handSeat === seatIndex and 'a' bids/leads first, and
// with 4 players 'd' sits the first hand out.
const assert = require('node:assert/strict')
const G = require('../../game/GameState')
const { createDeck } = require('../../game/deck')
const { seededRandom, withRandom } = require('./rng')
const { ids } = require('./cards')

const NAMES = ['a', 'b', 'c', 'd']
const ALL_IDS = createDeck().map((c) => c.id)

// ── Games ──────────────────────────────────────────────────────────────────────

function newGame({ players = 3, options = {}, dealer } = {}) {
  const list = NAMES.slice(0, players).map((id, i) => ({ id, name: id.toUpperCase(), seatIndex: i, isConnected: true }))
  const state = G.createGameState('TEST01', list, options)
  state.dealerIndex = dealer == null ? players - 1 : dealer
  if (state.options.buli.on) G.startBuli(state)
  return state
}

// handSeat each player WILL get at the next deal (mirrors _assignHandSeats).
function handSeats(state) {
  const n = state.players.length
  const d = state.dealerIndex
  const out = {}
  for (const p of state.players) {
    out[p.id] = n === 4 ? (p.seatIndex === d ? null : (p.seatIndex - d - 1 + n) % n) : p.seatIndex
  }
  return out
}

// ── Stacked deals ──────────────────────────────────────────────────────────────

// An rng that makes deck.shuffle (Fisher–Yates from the top index down) produce
// exactly `order`, then continues with `fallback` (for later shuffles/seating).
function stackedRandom(order, fallback = seededRandom(1)) {
  const deck = [...ALL_IDS] // createDeck() order — what applyDeal shuffles
  const want = [...order]
  assert.equal(new Set(want).size, 32, 'a stacked deck needs all 32 cards once')
  const queue = []
  for (let i = deck.length - 1; i > 0; i--) {
    const j = deck.indexOf(want[i])
    assert.ok(j >= 0 && j <= i)
    queue.push((j + 0.5) / (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return () => (queue.length ? queue.shift() : fallback())
}

// The deck order applyDeal must see so the spec comes true. Spec keys:
//   base game:  { <pid>: 10 ids (the first bidder may list 12: the last 2 are the talon), talon: 2 ids }
//   félkezes:   { <pid>: 5 ids, reserve: up to 17 ids in deal order }
//              or { <pid>: 5 ids, declarer: pid, second: { <pid>: the 7 / 5 cards they get } }
// Unlisted slots are filled with the remaining cards, shuffled by `seed`.
function deckOrder(state, spec = {}, seed = 1) {
  const seats = handSeats(state)
  const felkez = state.options.felkezes
  const slots = new Array(32).fill(null)
  const put = (start, list, size, what) => {
    assert.ok(list.length <= size, `${what}: at most ${size} cards`)
    list.forEach((id, i) => { slots[start + i] = id })
  }
  const per = felkez ? 5 : 10
  for (const [key, value] of Object.entries(spec)) {
    if (['talon', 'reserve', 'declarer', 'second'].includes(key)) continue
    const seat = seats[key]
    assert.ok(seat != null, `${key} is not dealt in this hand`)
    const list = ids(value)
    if (!felkez && list.length > 10) {
      put(seat * 10, list.slice(0, 10), 10, key)
      put(30, list.slice(10), 2, `${key} (talon part)`)
    } else put(seat * per, list, per, key)
  }
  if (spec.talon) put(30, ids(spec.talon), 2, 'talon')
  if (spec.reserve) put(15, ids(spec.reserve), 17, 'reserve')
  if (spec.second) {
    assert.ok(felkez && spec.declarer, 'second needs félkezes and a declarer')
    const others = Object.keys(seats).filter((p) => seats[p] != null && p !== spec.declarer).sort((x, y) => seats[x] - seats[y])
    const at = { [spec.declarer]: 15 }
    others.forEach((p, i) => { at[p] = 22 + 5 * i })
    for (const [p, list] of Object.entries(spec.second)) put(at[p], ids(list), p === spec.declarer ? 7 : 5, `second.${p}`)
  }
  const used = slots.filter(Boolean)
  assert.equal(new Set(used).size, used.length, 'a card is listed twice in the deal')
  const rng = seededRandom(seed)
  const rest = ALL_IDS.filter((id) => !used.includes(id))
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j], rest[i]]
  }
  return slots.map((id) => id || rest.shift())
}

// Deal the next hand with a stacked deck (see deckOrder). Later shuffles in the
// same call (a félkez redeal) continue from `seed`.
function deal(state, spec = {}, seed = 1) {
  const order = deckOrder(state, spec, seed)
  return withRandom(stackedRandom(order, seededRandom(seed + 1)), () => G.applyDeal(state))
}

// A random but reproducible deal.
function dealSeeded(state, seed) {
  return withRandom(seededRandom(seed), () => G.applyDeal(state))
}

// ── Contracts (bid:declare payloads) ───────────────────────────────────────────

const color = (o) => (o.red || o.suit === 'piros' ? 'red' : 'normal')
const C = {
  parti: (o = {}) => ({ type: 'simple', color: color(o), trumpSuit: o.suit }),
  trump: (components, o = {}) => ({ type: 'trump', components, color: color(o), trumpSuit: o.suit, open: o.open }),
  ulti: (o) => C.trump(['ulti'], o),
  fourAces: (o) => C.trump(['four_aces'], o),
  fortyHundred: (o) => C.trump(['forty_hundred'], o),
  twentyHundred: (o) => C.trump(['twenty_hundred'], o),
  durchmars: (o) => C.trump(['durchmars'], o),
  nt: (contract) => ({ type: 'notrump', contract }),
  betli: () => C.nt('betli'),
  redBetli: () => C.nt('heart_betli'),
  openBetli: () => C.nt('open_betli'),
  ntDurchmars: () => C.nt('durchmars_nt'),
  openDurchmars: () => C.nt('open_durchmars'),
}

// ── Whose turn ─────────────────────────────────────────────────────────────────

const playerAt = (state, handSeat) => state.players.find((p) => p.handSeat === handSeat)
const bidder = (state) => playerAt(state, state.bidding.currentBidderSeat).id

// The player due to play a card (ignores open negotiations).
function toPlay(state) {
  const t = state.play.currentTrick
  return playerAt(state, (t.leaderSeat + t.cards.length) % 3).id
}

const holder = (state, id) => Object.keys(state.hands).find((p) => state.hands[p].some((c) => c.id === id))
const handIds = (state, pid) => state.hands[pid].map((c) => c.id)

// ── Bidding ────────────────────────────────────────────────────────────────────

// Run a script of bidding actions, each by whoever is due:
//   'pass' | 'rob' | ['discard', ids|'talon'] | ['declare', payload] | ['kontra', lanes]
//   | ['hozam', discardIds, addOns, open?]
function bid(state, ...actions) {
  let res
  for (const a of actions) {
    const who = bidder(state)
    const [kind, arg, extra, open] = Array.isArray(a) ? a : [a]
    if (kind === 'pass') res = G.applyBidPass(state, who)
    else if (kind === 'rob') res = G.applyRob(state, who)
    else if (kind === 'declare') res = G.applyDeclare(state, who, arg)
    else if (kind === 'kontra') res = G.applyBiddingKontra(state, who, arg)
    else if (kind === 'discard' || kind === 'hozam') {
      const list = arg === 'talon' || arg == null ? state.talonInHand.cardIds : ids(arg)
      res = G.applyBidDiscard(state, who, list, kind === 'hozam' ? extra : undefined, open)
    } else throw new Error(`unknown bid action ${kind}`)
  }
  return res
}

// Base game: the first bidder puts the talon straight back (keeping their 10
// dealt cards) and declares `payload`; everyone else passes until play starts.
function declare(state, payload, { discard = 'talon' } = {}) {
  bid(state, ['discard', discard], ['declare', payload])
  passUntilPlay(state)
  return state.play.declarerId
}

function passUntilPlay(state) {
  let guard = 20
  while (state.phase === 'BIDDING' && guard--) {
    if (state.bidding.phase === 'POST_DEAL_DISCARD') throw new Error('félkez: the declarer must discard first (felkezDeclare)')
    G.applyBidPass(state, bidder(state))
  }
  assert.equal(state.phase, 'PLAYING', 'bidding did not finish')
}

// Félkezes: the first bidder declares `payload` (with a named trump) in the
// 5-card round, everyone passes, the declarer discards `discard` (default: the
// last two cards they were dealt) plus optional hozám add-ons, and the reopened
// round is passed out.
function felkezDeclare(state, payload, { discard, hozam, hozamOpen } = {}) {
  const who = bidder(state)
  G.applyDeclare(state, who, payload)
  while (state.bidding.phase === 'BID') G.applyBidPass(state, bidder(state))
  assert.equal(state.bidding.phase, 'POST_DEAL_DISCARD')
  const decl = bidder(state)
  const list = discard ? ids(discard) : handIds(state, decl).slice(-2)
  G.applyBidDiscard(state, decl, list, hozam, hozamOpen)
  if (state.phase === 'BIDDING') passUntilPlay(state)
  return decl
}

// ── Play ───────────────────────────────────────────────────────────────────────

// Play cards by id, in order; each is played by whoever holds it. The declarer's
// first card goes through applyFirstLead (naming `trump` for a hidden-trump bid).
// Options: trump, marriages: { pid: [suits] }, kontra: { pid: [lanes] } (said
// right before that player's next card, like the socket handler does).
function play(state, cardSpec, { trump = 'makk', marriages = {}, kontra = {} } = {}) {
  let res
  const sayKontra = { ...kontra }
  for (const id of ids(cardSpec)) {
    const who = holder(state, id)
    if (!who) throw new Error(`nobody holds ${id}`)
    if (sayKontra[who]) { G.applyKontra(state, who, sayKontra[who]); delete sayKontra[who] }
    if (!state.play.openingLeadDone && who === state.play.declarerId) {
      const named = state.play.declaration.trumpSuit || state.play.declaration.isNoTrump ? null : trump
      res = G.applyFirstLead(state, who, id, named, marriages[who] || [])
    } else {
      res = G.applyPlayCard(state, who, id, state.play.cardsPlayed[who] === 0 ? marriages[who] : undefined)
    }
  }
  return res
}

// Everyone pending in the post-trick-1 negotiation says mehet.
function mehet(state) {
  let guard = 10
  while (state.play && state.play.kontraNego && guard--) {
    for (const id of G.kontraNegoPending(state)) G.respondKontraNego(state, id, [])
  }
}

const firstLegal = (state, pid) => G._getLegalCardIds(state, pid)[0]

// Play the rest of the hand: `choose(state, pid, legalIds)` picks each card
// (default: the first legal one); open negotiations are answered with mehet.
function playOut(state, choose = (s, pid, legal) => legal[0], { trump = 'makk' } = {}) {
  let guard = 200
  while (state.phase === 'PLAYING' && guard--) {
    if (state.play.kontraNego) { mehet(state); continue }
    const who = toPlay(state)
    const legal = G._getLegalCardIds(state, who)
    play(state, [choose(state, who, legal)], { trump })
  }
  assert.notEqual(state.phase, 'PLAYING', 'hand did not finish')
  return state.roundResult
}

// The next hand: rotate the dealer and deal (stacked or seeded).
function nextHand(state, spec, seed = 1) {
  G.prepareNextRound(state)
  return spec ? deal(state, spec, seed) : dealSeeded(state, seed)
}

module.exports = {
  G, NAMES, ALL_IDS, C,
  newGame, handSeats, stackedRandom, deckOrder, deal, dealSeeded, nextHand,
  bid, declare, passUntilPlay, felkezDeclare,
  playerAt, bidder, toPlay, holder, handIds,
  play, mehet, playOut, firstLegal,
}
