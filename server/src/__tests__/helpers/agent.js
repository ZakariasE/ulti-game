// A random player for simulations: at every step it lists the moves the rules
// allow whoever is due (bids, kontra, cards, claims, bedobás, negotiation
// answers), picks one at random, and the simulation checks invariants.
//
// Moves are proposed loosely (e.g. a random declaration) and the ENGINE decides
// whether they are legal — a rejected move must leave the state untouched, which
// is itself checked (see tryMove).
const assert = require('node:assert/strict')
const G = require('../../game/GameState')
const { CHOOSABLE } = require('../../game/bidding')
const { pick, sample, subset } = require('./rng')
const { bidder, toPlay, ALL_IDS } = require('./table')

const SUITS = ['makk', 'zold', 'tok', 'piros']
const NT = ['betli', 'heart_betli', 'open_betli', 'durchmars_nt', 'open_durchmars']

// Every declaration payload. `named` = félkez 5-card round (trump suit named).
function allPayloads(named, fourAces = true) {
  const out = []
  const pool = CHOOSABLE.filter((c) => fourAces || c !== 'four_aces')
  const colors = named ? SUITS.map((s) => ({ color: s === 'piros' ? 'red' : 'normal', trumpSuit: s })) : [{ color: 'normal' }, { color: 'red' }]
  for (const c of colors) {
    out.push({ type: 'simple', ...c })
    for (let mask = 1; mask < (1 << pool.length); mask++) {
      const components = pool.filter((_, i) => mask & (1 << i))
      if (components.includes('forty_hundred') && components.includes('twenty_hundred')) continue
      out.push({ type: 'trump', components, ...c })
      if (components.includes('durchmars')) out.push({ type: 'trump', components, ...c, open: true })
    }
  }
  for (const contract of NT) out.push({ type: 'notrump', contract })
  return out
}
const PAYLOADS = { named: allPayloads(true), hidden: allPayloads(false) }

// A biased random declaration: mostly cheap ones, so hands get played out.
function randomPayload(rng, named) {
  const list = PAYLOADS[named ? 'named' : 'hidden']
  if (rng() < 0.45) return list.find((p) => p.type === 'simple' && (!named || p.trumpSuit === pick(rng, SUITS))) || list[0]
  return pick(rng, list)
}

// Moves available to the player(s) due now. Each move: { who, name, run }.
function moves(state, rng) {
  const out = []
  const add = (who, name, run) => out.push({ who, name, run })

  if (state.phase === 'BIDDING') {
    const b = state.bidding
    const who = bidder(state)
    const hand = state.hands[who].map((c) => c.id)
    if (b.phase === 'DISCARD') {
      for (let i = 0; i < 3; i++) {
        const two = sample(rng, hand, 2)
        add(who, 'discard', () => G.applyBidDiscard(state, who, two))
      }
    } else if (b.phase === 'POST_DEAL_DISCARD') {
      const two = sample(rng, hand, 2)
      add(who, 'discard', () => G.applyBidDiscard(state, who, two))
      // Hozám add-ons: only combinations the engine accepts are offered (a
      // rejected hozám discard is a known atomicity bug — see bugs.test.js).
      const decl = b.currentHighBid.declaration
      if (!decl.isNoTrump && rng() < 0.3) {
        const have = new Set(decl.components)
        const pool = CHOOSABLE.filter((c) => !have.has(c) && (state.options.fourAces || c !== 'four_aces'))
        let addOns = subset(rng, pool, 0.3)
        if (addOns.includes('forty_hundred') && addOns.includes('twenty_hundred')) addOns = addOns.filter((c) => c !== 'twenty_hundred')
        if ((have.has('forty_hundred') && addOns.includes('twenty_hundred')) || (have.has('twenty_hundred') && addOns.includes('forty_hundred'))) addOns = []
        const open = addOns.includes('durchmars') && rng() < 0.3
        if (addOns.length) add(who, 'hozam', () => G.applyBidDiscard(state, who, two, addOns, open))
      }
    } else if (b.phase === 'DECLARE') {
      // Must declare something that out-ranks the standing bid: offer them all.
      const list = sample(rng, PAYLOADS.hidden, PAYLOADS.hidden.length)
      if (rng() < 0.6) list.unshift(randomPayload(rng, false))
      for (const p of list) add(who, 'declare', () => G.applyDeclare(state, who, p))
    } else if (b.phase === 'ROB_OFFER') {
      add(who, 'pass', () => G.applyBidPass(state, who))
      if (rng() < 0.15) add(who, 'rob', () => G.applyRob(state, who))
    } else if (b.phase === 'BID') { // félkez 5-card round
      const kontra = G.biddingKontraOptions(state, who)
      if (kontra.length && rng() < 0.3) {
        const lanes = subset(rng, kontra, 0.5)
        add(who, 'bidKontra', () => G.applyBiddingKontra(state, who, lanes.length ? lanes : [kontra[0]]))
      }
      if (rng() < (b.currentHighBid ? 0.15 : 0.35)) {
        const p = randomPayload(rng, true)
        add(who, 'declare', () => G.applyDeclare(state, who, p))
      }
      add(who, 'pass', () => G.applyBidPass(state, who))
      // Mandatory betli kontra: a defender who may not pass must kontra their line.
      if (kontra.includes(who)) add(who, 'bidKontra', () => G.applyBiddingKontra(state, who, [who]))
    }
    return out
  }

  if (state.phase !== 'PLAYING') return out
  const play = state.play

  if (play.kontraNego) {
    for (const who of G.kontraNegoPending(state)) {
      const opts = G.kontraNegoOptions(state, who)
      const lanes = rng() < 0.3 ? subset(rng, opts, 0.6) : []
      add(who, 'nego', () => G.respondKontraNego(state, who, lanes))
    }
    // A claim may be made even while the negotiation is open.
    maybeClaim(state, rng, add)
    return out
  }
  if (play.claim) {
    for (const who of play.defenderIds.filter((d) => play.claim.responses[d] === undefined)) {
      const agree = rng() < 0.6
      add(who, 'claimRespond', () => G.respondClaim(state, who, agree))
    }
    return out
  }
  if (play.concede) {
    if (play.concede.stage === 'defenders') {
      for (const who of play.defenderIds.filter((d) => !play.concede.responses[d])) {
        const choice = pick(rng, ['ok', 'ok', 'hundred', 'ellen', 'both'])
        add(who, 'concedeRespond', () => G.respondConcede(state, who, choice))
      }
    } else {
      const playOn = rng() < 0.5
      add(play.declarerId, 'concedeDecide', () => G.decideConcede(state, play.declarerId, playOn))
    }
    return out
  }

  maybeClaim(state, rng, add)
  const who = toPlay(state)
  if (who === play.declarerId && rng() < 0.01) add(who, 'concede', () => G.startConcede(state, who))
  let legal = G._getLegalCardIds(state, who)
  const lead = !play.openingLeadDone && who === play.declarerId
  const trump = pick(rng, ['makk', 'zold', 'tok'])
  // Hidden-trump ulti: the legal list is computed before the trump is named, so
  // (like the client) keep the chosen trump's 7 off the opening lead. Leading it
  // is a known bug — see bugs.test.js.
  if (lead && !play.declaration.trumpSuit && play.declaration.scoring.includes('ulti')) {
    legal = legal.filter((id) => id !== `${trump}_7`)
  }
  const cardId = pick(rng, legal)
  const kontra = [...G.eligibleKontra(state, who), ...G.eligibleEllen(state, who)]
  const lanes = kontra.length && rng() < 0.3 ? subset(rng, kontra, 0.5) : []
  const marriages = subset(rng, G.marriageOptionsFor(state, who), 0.8)
  add(who, 'card', () => {
    if (lanes.length) G.applyKontra(state, who, lanes)
    if (lead) {
      return G.applyFirstLead(state, who, cardId, trump, marriages)
    }
    return G.applyPlayCard(state, who, cardId, marriages)
  })
  return out
}

function maybeClaim(state, rng, add) {
  const p = state.play
  if (p.trickCount >= 1 && p.trickCount < 10 && p.currentTrick.cards.length === 0 && !p.claim && !p.concede && rng() < 0.04) {
    add(p.declarerId, 'claim', () => G.startClaim(state, p.declarerId))
  }
}

// Serialise everything that matters. The append-only logs (points history,
// replays) only change at hand end and grow all session, so only their length
// is compared — keeps the check O(1) per move.
const LOGS = new Set(['history', '_replays'])
const snapshot = (state) => JSON.stringify(state, (k, v) => (LOGS.has(k) ? (v && Object.keys(v).length) : v))

// Try a move. A move the engine refuses must throw a plain Error (a TypeError
// etc. is a crash) and must leave the state exactly as it was.
function tryMove(state, move, { checkAtomic = true } = {}) {
  const before = checkAtomic ? snapshot(state) : null
  try {
    return { ok: true, result: move.run() }
  } catch (err) {
    if (err.constructor !== Error) throw err // a crash, not a refusal
    if (checkAtomic) {
      const after = snapshot(state)
      if (after !== before) {
        const e = new Error(`rejected move "${move.name}" by ${move.who} ("${err.message}") changed the state`)
        e.atomicity = true
        throw e
      }
    }
    return { ok: false, error: err }
  }
}

// ── Invariants ─────────────────────────────────────────────────────────────────

// Every card id currently anywhere in the game.
function cardsInPlay(state) {
  const seen = []
  for (const h of Object.values(state.hands || {})) seen.push(...h.map((c) => c.id))
  seen.push(...(state.talon || []).map((c) => c.id))
  seen.push(...(state.reserve || []).map((c) => c.id))
  if (state.play) {
    seen.push(...state.play.currentTrick.cards.map((x) => x.card.id))
    for (const t of state.play.completedTricks) seen.push(...t.cards.map((x) => x.card.id))
  }
  return seen
}

function checkInvariants(state) {
  // Card conservation: all 32, none duplicated or lost.
  const seen = cardsInPlay(state)
  assert.equal(seen.length, 32, `card count ${seen.length}`)
  assert.deepEqual([...seen].sort(), [...ALL_IDS].sort(), 'cards duplicated or lost')

  const active = state.players.filter((p) => p.handSeat != null)
  assert.equal(active.length, 3, 'exactly three players in the hand')
  assert.deepEqual(active.map((p) => p.handSeat).sort(), [0, 1, 2])
  if (state.players.length === 4) {
    assert.ok(state.sittingOutId, '4 players: someone sits out')
    assert.equal(state.hands[state.sittingOutId].length, 0, 'the sitter holds no cards')
  }

  if (state.phase === 'BIDDING') {
    const who = bidder(state)
    assert.ok(active.some((p) => p.id === who), 'the bidder is in the hand')
    return
  }
  if (state.phase === 'PLAYING') {
    const p = state.play
    assert.ok(!p.defenderIds.includes(p.declarerId))
    assert.equal(p.defenderIds.length, 2)
    if (state.sittingOutId) assert.ok(![p.declarerId, ...p.defenderIds].includes(state.sittingOutId))
    assert.equal(state.talon.length, 2, 'the talon is two cards during play')
    // Hand sizes follow the cards played.
    for (const pl of active) assert.equal(state.hands[pl.id].length, 10 - p.cardsPlayed[pl.id], `${pl.id} hand size`)
    assert.equal(p.completedTricks.length, p.trickCount)
    if (p.kontraNego) {
      assert.ok(G.kontraNegoPending(state).length > 0, 'an open negotiation waits on someone')
    } else if (p.claim) {
      assert.ok(p.defenderIds.some((d) => p.claim.responses[d] === undefined), 'a claim waits on a defender')
    } else if (!p.concede) {
      const who = toPlay(state)
      assert.ok(active.some((x) => x.id === who), 'the player to act is in the hand')
      const legal = G._getLegalCardIds(state, who)
      assert.ok(legal.length > 0, `${who} has no legal card`)
      const hand = new Set(state.hands[who].map((c) => c.id))
      assert.ok(legal.every((id) => hand.has(id)), 'legal cards come from the hand')
    }
    return
  }
  if (state.phase === 'SCORING') {
    const r = state.roundResult
    assert.ok(r, 'a scored hand has a result')
    const sum = Object.values(r.deltas).reduce((s, v) => s + v, 0)
    assert.ok(Math.abs(sum) < 1e-9, `hand deltas sum to ${sum}`)
    assert.deepEqual(Object.keys(r.deltas).sort(), [state.play.declarerId, ...state.play.defenderIds].sort())
    for (const c of r.components) assert.ok(Number.isFinite(c.delta), `${c.key} delta ${c.delta}`)
    const raw = r.components.reduce((s, c) => s + c.delta, 0)
    assert.ok(Math.abs(raw - r.declarerRaw) < 1e-9, 'declarerRaw = Σ component deltas')
    if (!state.options.buli.on) {
      const total = Object.values(state.scores).reduce((s, v) => s + v, 0)
      assert.ok(Math.abs(total) < 1e-9, `running scores sum to ${total}`)
    }
  }
}

// Play a whole session of random hands. Calls onStep(state) after every
// accepted move and onHandEnd(state) after each scored hand. Returns stats.
// Throws on a crash, a broken invariant, a rejected move that changed the
// state, or a hand that does not finish.
function runSession({ rng, players = 3, options = {}, hands = 10, newGame, dealSeeded, onStep, onHandEnd, maxSteps = 2000 }) {
  const state = newGame({ players, options })
  const stats = { hands: 0, steps: 0, rejected: 0, contracts: {}, ended: {} }
  dealSeeded(state, Math.floor(rng() * 1e9))
  while (stats.hands < hands) {
    let steps = 0
    while (state.phase === 'BIDDING' || state.phase === 'PLAYING') {
      checkInvariants(state)
      if (++steps > maxSteps) throw new Error(`hand ${stats.hands + 1} did not finish in ${maxSteps} moves`)
      const list = moves(state, rng)
      assert.ok(list.length > 0, `nobody can move (phase ${state.phase}/${state.bidding && state.bidding.phase})`)
      let done = false
      for (const m of sample(rng, list, list.length)) {
        if (tryMove(state, m).ok) { done = true; break }
        stats.rejected++
      }
      if (!done) throw new Error(`stuck: every move refused (phase ${state.phase}/${state.bidding && state.bidding.phase})`)
      stats.steps++
      if (onStep) onStep(state)
    }
    checkInvariants(state)
    stats.hands++
    const label = state.history[state.history.length - 1].contract.replace(/\s*\((Makk|Zöld|Tök|Piros|piros)\)$/, '')
    stats.contracts[label] = (stats.contracts[label] || 0) + 1
    const how = state.play.conceded ? 'conceded' : state.play.quickPartiWin ? 'quick parti' : state.play.completedTricks.length === 10 ? 'played out / claimed' : 'ended early'
    stats.ended[how] = (stats.ended[how] || 0) + 1
    if (onHandEnd) onHandEnd(state)
    if (state.buli && state.buli.over) {
      G.commitBuliSettlement(state)
      G.startBuli(state)
    }
    G.prepareNextRound(state)
    G.applyDeal(state)
  }
  return { state, stats }
}

module.exports = { runSession, allPayloads, PAYLOADS, randomPayload, moves, tryMove, snapshot, cardsInPlay, checkInvariants }
