const { randomInt } = require('crypto')
const { normalizeCurrency } = require('./currency')
const { createDeck, shuffle, deal, dealFelkezes } = require('./deck')
const { getLegalPlays, determineTrickWinner, countTrickPoints } = require('./rules')
const {
  getInitialBidderSeat, getNextBidderSeat, fewerComponents,
  buildDeclaration, simpleDeclaration, noTrumpDeclaration, declarationLabel,
  expandDeclaration, effectiveRankValue, isIndividualKontra, canOutbidTeljes,
} = require('./bidding')
const { calculateRoundScore } = require('./scoring')

const MINOR_SUITS = ['makk', 'zold', 'tok']

// House-rule options, merged with any partial `options` supplied at room creation.
function normalizeOptions(options = {}) {
  const o = options || {}
  const buli = o.buli || {}
  const kotelezo = o.kotelezo || {}
  return {
    felkezes: !!o.felkezes,
    fourAces: o.fourAces !== false, // Négy ász bemondás available (default on)
    // 4 players: the sitting-out dealer may watch the active hands (default on).
    // Off = nobody's cards are ever sent to the sitter (host's table switch).
    sitterView: o.sitterView !== false,
    // Redeal multiplier series: true = dupla (×2, ×4, ×8, …), false = tripla —
    // odd primes (×3, ×5, ×7, ×11, …). Default dupla.
    redealDouble: o.redealDouble !== false,
    buli: {
      on: !!buli.on,
      // null = auto: 18 hands for 3 players, 24 for 4 (resolved at game:start).
      handsPerBuli: Number(buli.handsPerBuli) > 0 ? Math.floor(Number(buli.handsPerBuli)) : null,
      premium: Number.isFinite(Number(buli.premium)) ? Number(buli.premium) : 50,
    },
    kotelezo: {
      on: !!kotelezo.on,
      ultiPenalty: Number.isFinite(Number(kotelezo.ultiPenalty)) ? Number(kotelezo.ultiPenalty) : 220,
      betliPenalty: Number.isFinite(Number(kotelezo.betliPenalty)) ? Number(kotelezo.betliPenalty) : 110,
    },
    stake: Number.isFinite(Number(o.stake)) ? Number(o.stake) : 1,
    currency: normalizeCurrency(o.currency),
  }
}

function createGameState(roomCode, players = [], options = {}) {
  return {
    roomCode,
    phase: 'LOBBY',
    round: 0,
    players,
    dealerIndex: 0,
    hands: {},
    talon: [],
    reserve: [], // félkezes: cards held back for the second deal
    redealMultiplier: 1, // félkezes: all-pass redeal multiplier (see _redealMultiplierFor)
    redealCount: 0, // all-pass redeals so far this hand
    felkezesReveal: null, // { playerId, cards } — required-ulti 5-card reveal during bidding
    bidding: null,
    play: null,
    scores: {},
    declaredScores: {}, // buli: pid -> cumulative declarer-only points (+ premiums/penalties)
    sidePairs: {}, // buli: individual-kontra side-ledger — "a|b" -> amount a owes b (persists all game)
    buli: null, // buli: { index, handsPlayed, points, kotelezo, history }
    roundResult: null,
    history: [], // per-hand points log (+ buli settlements) for the clickable history
    talonInHand: null, // { playerId, cardIds } while a player holds the picked-up talon
    // Hiding your hand from the sitting-out dealer: the profile default per seat
    // (set when an account takes the seat) and this hand's toggle (reset each deal).
    hideHandDefault: {},
    hideHandThisHand: {},
    options: normalizeOptions(options),
  }
}

// Players actually in the current hand. With 4 players the dealer sits out, so
// each hand uses its own 3-seat order (`handSeat` 0..2, anticlockwise, skipping
// the dealer); with 3 players handSeat === seatIndex. All bidding / trick seat
// math uses handSeat and HAND_N.
const HAND_N = 3

function _seatToPlayer(state, seat) {
  return state.players.find((p) => p.handSeat === seat)
}

// Real table seat (drawInfo only).
function _atTableSeat(state, seat) {
  return state.players.find((p) => p.seatIndex === seat)
}

function _handPlayers(state) {
  return state.players.filter((p) => p.handSeat != null).sort((a, b) => a.handSeat - b.handSeat)
}

// Assign this hand's seats. 3 players: handSeat = seatIndex, dealer as usual.
// 4 players: the dealer sits out (`sittingOutId`); the other three get handSeat
// 0,1,2 starting with the player after the dealer, and a virtual dealer seat 2 so
// the first bidder is handSeat 0.
function _assignHandSeats(state) {
  const n = state.players.length
  if (n === 4) {
    const d = state.dealerIndex
    state.players.forEach((p) => {
      p.handSeat = p.seatIndex === d ? null : (p.seatIndex - d - 1 + n) % n
    })
    state.sittingOutId = _atTableSeat(state, d).id
    state.handDealerSeat = HAND_N - 1
  } else {
    state.players.forEach((p) => { p.handSeat = p.seatIndex })
    state.sittingOutId = null
    state.handDealerSeat = state.dealerIndex
  }
}

// ── Sitter view (4 players) ─────────────────────────────────────────────────
// The sitting-out dealer may watch the three active hands — unless the host
// switched it off for the table, or the player hides their hand (profile
// default, overridden by this hand's toggle). The talon is never shown.

// Is `pid`'s hand hidden from the sitter right now (ignoring the table switch)?
function isHandHidden(state, pid) {
  const o = (state.hideHandThisHand || {})[pid]
  if (o === true || o === false) return o
  return !!(state.hideHandDefault || {})[pid]
}

// Players whose cards the sitter may see this moment (none with 3 players).
function sitterVisibleIds(state) {
  if (!state.sittingOutId || !state.options.sitterView) return []
  return _handPlayers(state).map((p) => p.id).filter((id) => !isHandHidden(state, id))
}

// { pid → cards } for the sitter's view — only the visible active hands.
function sitterView(state) {
  const out = {}
  for (const id of sitterVisibleIds(state)) out[id] = (state.hands && state.hands[id]) || []
  return out
}

// What an active player is told about their own hand's visibility: null when
// nobody can watch it (3 players, the sitter themself, or the table switch off).
function handVisibilityFor(state, pid) {
  const p = state.players.find((x) => x.id === pid)
  if (!state.sittingOutId || !state.options.sitterView || !p || p.handSeat == null) return null
  return { hidden: isHandHidden(state, pid), byDefault: !!(state.hideHandDefault || {})[pid] }
}

// This hand's toggle (true = hide). Only an active player in a 4-player hand.
function setHandHidden(state, pid, hidden) {
  const p = state.players.find((x) => x.id === pid)
  if (!p || p.handSeat == null || !state.sittingOutId) throw new Error('Nincs, aki elől elrejtsd a lapjaidat')
  if (!state.options.sitterView) throw new Error('Ennél az asztalnál az osztó nem látja a lapokat')
  state.hideHandThisHand = { ...(state.hideHandThisHand || {}), [pid]: !!hidden }
  return isHandHidden(state, pid)
}

// Félkezes value multiplier: a bid made in the 5-card round is worth ×4; a bid
// made in the reopened (teljes kéz) round is a normal bid (×1).
function _felkezFactor(round) {
  return round === 'felkezes' ? 4 : 1
}

// The kontra "lanes" for a declaration: for individual-kontra contracts (betli /
// no-trump durchmars) each defender is their own lane (keyed by defender id);
// otherwise the lanes are the scoring components. Both `bidding.kontra` and
// `play.kontra` are keyed by lane, `{ [lane]: { level, step, lastParty } }`.
function _kontraLanes(declaration, defenderIds) {
  return isIndividualKontra(declaration) ? [...defenderIds] : [...declaration.scoring]
}

// Ellen mondások — defense-declared ellen ulti / ellen négy ász. They live in the
// same per-lane kontra maps (`bidding.kontra` / `play.kontra`) as ordinary kontra,
// marked with `ellen: true`, but are OWNED by the defense: a defender declares one
// (level 1, the 2× base is applied at scoring), then it escalates through the same
// negotiation/bidding ladder (declarer "kontra ellen …", defenders "rekontra …").
const ELLEN_LANES = new Set(['ellen_ulti', 'ellen_negy_asz'])

// Which ellen lanes a defender may still DECLARE for this standing declaration:
// trump contract only, and only for a component the declarer did NOT bid (if the
// declarer bid ulti, the defenders simply kontra it), not already declared.
// Ellen négy ász obeys the room's Négy ász option like the declarer's own bid.
function _availableEllenLanes(state, declaration, kontraMap) {
  if (!declaration || !declaration.trumpSuit) return []
  const out = []
  if (!declaration.scoring.includes('ulti') && !(kontraMap && kontraMap.ellen_ulti)) out.push('ellen_ulti')
  if (state.options.fourAces && !declaration.scoring.includes('four_aces') && !(kontraMap && kontraMap.ellen_negy_asz)) out.push('ellen_negy_asz')
  return out
}

// ── Table settings changed during the game ──────────────────────────────────
// The host may change the stake, the redeal multiplier (dupla / tripla) and
// Négy ász only between bulis: in the lobby (before the first buli), on the
// last hand's result and on the buli-over screen. A game without buli has no
// such boundary, so there it is between hands (the result screen).
function settingsEditable(state) {
  if (state.phase === 'LOBBY' || state.phase === 'BULI_OVER') return true
  if (state.phase !== 'SCORING') return false
  return state.options.buli.on ? !!(state.buli && state.buli.over) : true
}

// Validate a settings patch ({ stake?, currency?, redealDouble?, fourAces? })
// and apply it; returns the keys that changed. Throws (changing nothing) on a
// bad value or at the wrong time.
function applyTableSettings(state, patch = {}, currencies = null) {
  if (!settingsEditable(state)) throw new Error('A beállítások csak a buli elején vagy végén módosíthatók')
  const next = {}
  if (patch.stake != null) {
    const v = Number(patch.stake)
    if (!Number.isFinite(v) || v < 0 || v > 1e6) throw new Error('Érvénytelen tét')
    next.stake = v
  }
  if (patch.currency != null) {
    if (currencies && !currencies.includes(patch.currency)) throw new Error('Érvénytelen pénznem')
    next.currency = patch.currency
  }
  for (const key of ['redealDouble', 'fourAces']) {
    if (patch[key] == null) continue
    if (typeof patch[key] !== 'boolean') throw new Error('Érvénytelen beállítás')
    next[key] = patch[key]
  }
  const changed = Object.keys(next).filter((k) => state.options[k] !== next[k])
  for (const k of changed) state.options[k] = next[k]
  return changed
}

// ── Seating / first dealer ───────────────────────────────────────────────────

// Randomly permute the seat order (turn order) and pick a random first dealer.
// Done once, before the very first buli / first hand. Later bulis keep the same
// seating; their first dealer is the previous buli's winner (see handlers).
function randomizeSeating(state) {
  const n = state.players.length
  const seats = shuffle(state.players.map((_, i) => i)) // a permutation of 0..n-1
  state.players.forEach((p, i) => { p.seatIndex = seats[i] })
  state.dealerIndex = randomInt(n)
}

// The reveal payload for the "draw" screen: seat order + who deals / bids first.
function drawInfo(state) {
  const n = state.players.length
  const firstDealer = _atTableSeat(state, state.dealerIndex)
  const firstBidder = _atTableSeat(state, getInitialBidderSeat(state.dealerIndex, n))
  const order = [...state.players]
    .sort((a, b) => a.seatIndex - b.seatIndex)
    .map((p) => ({ id: p.id, name: p.name, seatIndex: p.seatIndex }))
  return { order, firstDealerId: firstDealer.id, firstBidderId: firstBidder.id }
}

// ── Dealing ────────────────────────────────────────────────────────────────

function applyDeal(state) {
  _assignHandSeats(state)
  const deck = shuffle(createDeck())
  const firstBidderSeat = getInitialBidderSeat(state.handDealerSeat, HAND_N)
  const firstBidder = _seatToPlayer(state, firstBidderSeat)

  state.hands = {}
  state.talonInHand = null
  state.talon = []
  state.reserve = []
  state.felkezesReveal = null

  if (state.options.felkezes) {
    // Deal 5 each; hold the other 17 for the second deal. No talon during bidding.
    const { hands, reserve } = dealFelkezes(deck)
    state.players.forEach((p) => { state.hands[p.id] = p.handSeat == null ? [] : hands[p.handSeat] })
    state.reserve = reserve
    state.bidding = {
      currentBidderSeat: firstBidderSeat,
      phase: 'BID', // félkezes: each turn is declare-or-pass (opener may pass)
      mode: 'felkezes', // 5-card round (vs 'normal' reopened round)
      consecutivePasses: 0,
      currentHighBid: null,
      kontra: {}, // per-component bidding kontra: { [comp]: { level, lastParty } }
      // Kötelező tracking (per hand): what each player currently commits to by
      // their latest own bid; `ultiLocked` = they picked their talon back up, so
      // their ulti credit is forfeit for this hand (see _recordKotelezoSaid).
      saidUlti: {}, saidBetli: {}, ultiLocked: {},
      history: [],
    }
  } else {
    const { hands, talon } = deal(deck)
    state.players.forEach((p) => { state.hands[p.id] = p.handSeat == null ? [] : hands[p.handSeat] })
    state.hands[firstBidder.id] = [...state.hands[firstBidder.id], ...talon]
    state.talonInHand = { playerId: firstBidder.id, cardIds: talon.map((c) => c.id) }
    state.bidding = {
      currentBidderSeat: firstBidderSeat,
      phase: 'DISCARD',
      mode: 'normal',
      consecutivePasses: 0,
      currentHighBid: null,
      kontra: {}, // per-component (unused during base-game bidding; seeded on declare)
      saidUlti: {}, saidBetli: {}, ultiLocked: {},
      history: [],
    }
  }

  state.players.forEach((p) => {
    if (state.scores[p.id] === undefined) state.scores[p.id] = 0
    if (state.declaredScores[p.id] === undefined) state.declaredScores[p.id] = 0
  })

  state.play = null
  state.roundResult = null
  state.phase = 'BIDDING'
  // Replay log: the hands as dealt (félkez: the 5-card hands).
  state.handLog = { dealt: _handSnapshot(state) }

  return { firstBidderId: firstBidder.id }
}

// ── Bidding ──────────────────────────────────────────────────────────────────

// Every bidding action needs a hand in its bidding phase; otherwise refuse with
// a message instead of tripping over a null `state.bidding`.
function _requireBidding(state) {
  if (state.phase !== 'BIDDING' || !state.bidding) throw new Error('Not in bidding')
}

function applyBidDiscard(state, playerId, cardIds, hozam, hozamOpen) {
  _requireBidding(state)
  const player = state.players.find((p) => p.id === playerId)
  if (!player) throw new Error('Player not in game')
  if (state.bidding.currentBidderSeat !== player.handSeat) throw new Error('Not your turn')
  const phase = state.bidding.phase
  if (phase !== 'DISCARD' && phase !== 'POST_DEAL_DISCARD') throw new Error('Not in discard phase')
  if (!Array.isArray(cardIds) || new Set(cardIds).size !== 2) throw new Error('Must discard exactly 2 cards')

  const hand = state.hands[playerId]
  for (const id of cardIds) {
    if (!hand.find((c) => c.id === id)) throw new Error(`Card ${id} not in hand`)
  }

  // Hozámondás: the winner may expand their félkez bid with add-ons (×2 each)
  // as they set the talon. Négy ász add-on obeys the room option. Validated
  // before anything moves, so a refused add-on leaves the hand untouched.
  let expanded = null
  if (phase === 'POST_DEAL_DISCARD' && hozam && hozam.length) {
    if (!state.options.fourAces && hozam.includes('four_aces')) {
      throw new Error('A Négy ász nincs engedélyezve ebben a szobában')
    }
    expanded = expandDeclaration(state.bidding.currentHighBid.declaration, hozam, { open: hozamOpen })
  }

  state.talon = hand.filter((c) => cardIds.includes(c.id))
  state.hands[playerId] = hand.filter((c) => !cardIds.includes(c.id))
  state.talonInHand = null // the talon is set aside again
  state.bidding.talonBy = playerId // who put it down (they are shown it if it is picked up)

  if (phase === 'POST_DEAL_DISCARD') {
    if (expanded) {
      state.bidding.currentHighBid.declaration = expanded
      // Said out loud like any other saying ("Hozzámondok egy ultit").
      state.bidding.history.push({ playerId, action: 'hozam', components: expanded.hozam, open: !!(hozamOpen && expanded.hozam.includes('durchmars')) })
      // (Kötelező credit is set in the 5-card round only — hozámondás is teljes kéz
      // and only adds, so it never changes the félkez ulti credit already recorded.)
      // Add-ons join the per-component kontra map (kontrázható in play, ×2).
      for (const c of expanded.scoring) {
        if (!state.bidding.kontra[c]) state.bidding.kontra[c] = { level: 1, step: 0, lastParty: null }
      }
    }
    // Félkezes: the winner has set their talon. REOPEN normal bidding — the
    // others (full 10-card hands) may rob the talon and outbid; the (possibly
    // expanded) félkezes bid stands as the value to beat.
    state.bidding.mode = 'normal'
    state.bidding.phase = 'ROB_OFFER'
    state.bidding.consecutivePasses = 0
    state.bidding.currentBidderSeat = getNextBidderSeat(player.handSeat, HAND_N)
    if (!_outbidPossible(state)) return _resolveBidding(state)
    return { reopened: true }
  }
  state.bidding.phase = 'DECLARE'
  return null
}

// payload: { type:'simple', color, trumpSuit? } | { type:'trump', components, color, trumpSuit? }
//        | { type:'notrump', contract }   (trumpSuit is the concrete suit in félkezes)
function _declarationFromPayload(payload) {
  if (payload.type === 'simple') return simpleDeclaration(payload.color, payload.trumpSuit)
  if (payload.type === 'notrump') return noTrumpDeclaration(payload.contract)
  if (payload.type === 'trump') return buildDeclaration(payload.components, payload.color, payload.trumpSuit, { open: payload.open })
  throw new Error('Invalid declaration')
}

function applyDeclare(state, playerId, payload) {
  _requireBidding(state)
  const player = state.players.find((p) => p.id === playerId)
  if (!player) throw new Error('Player not in game')
  if (state.bidding.currentBidderSeat !== player.handSeat) throw new Error('Not your turn')
  const felkezesRound = state.bidding.mode === 'felkezes' // 5-card round
  // 5-card round: single BID phase (declare-or-pass). Normal round: after discard/rob.
  const canDeclare = felkezesRound ? state.bidding.phase === 'BID' : state.bidding.phase === 'DECLARE'
  if (!canDeclare) throw new Error('Not in declare phase')

  // Only the 5-card félkezes round names its concrete trump at declaration. The
  // reopened (teljes kéz) round behaves like the base game: hidden trump, chosen
  // at the opening lead.
  if (felkezesRound && payload.type !== 'notrump' && !MINOR_SUITS.includes(payload.trumpSuit) && payload.trumpSuit !== 'piros') {
    throw new Error('Félkezesben meg kell mondani a színt')
  }

  const declaration = _declarationFromPayload(payload)
  // Négy ász is only biddable when the room enabled it.
  if (!state.options.fourAces && declaration.components?.includes('four_aces')) {
    throw new Error('A Négy ász nincs engedélyezve ebben a szobában')
  }
  const current = state.bidding.currentHighBid
  if (current) {
    // Effective value (incl. parti): components × the round's félkez factor (×4
    // in the 5-card round, ×1 in the reopened round), plus any hozámondott add-ons
    // ×2. On a tie, the bid with fewer components wins (pure count — NOT a raw
    // rankValue re-compare, which would be wrong across rounds). Kontra PROTECTS
    // the standing bid: its value-to-beat includes the kontra multiplier (a fresh
    // outbid carries no kontra yet, so the new bid is compared un-kontrázott).
    const curVal = effectiveRankValue(current.declaration, _felkezFactor(current.round), state.bidding.kontra)
    const newVal = effectiveRankValue(declaration, _felkezFactor(state.bidding.mode))
    const beats = newVal > curVal ||
      (newVal === curVal && fewerComponents(declaration, current.declaration))
    if (!beats) throw new Error('Declaration must out-rank the current bid')
  }

  state.bidding.currentHighBid = { playerId, declaration, round: state.bidding.mode }
  _recordKotelezoSaid(state, playerId, declaration) // kötelező: what this player now commits to
  // A fresh (out)bid clears any kontra: reset to this bid's kontra lanes ×1. For
  // individual-kontra contracts (betli / nt-durchmars) the lanes are the two
  // DEFENDERS (relative to this declarer); otherwise the scoring components.
  state.bidding.kontra = {}
  for (const lane of _kontraLanes(declaration, _handPlayers(state).filter((p) => p.id !== playerId).map((p) => p.id))) {
    state.bidding.kontra[lane] = { level: 1, step: 0, lastParty: null }
  }
  state.bidding.consecutivePasses = 0
  // Mandatory kontra: recomputed on every (out)bid — true iff this standing bid is
  // the betli that COMPLETES the declarer's kötelező betli/40-100 requirement.
  state.bidding.mandatoryBetli = _isMandatoryBetli(state, playerId, declaration)
  state.bidding.history.push({ playerId, action: 'declare', label: declarationLabel(declaration) })

  // Required ulti: reveal the announcer's 5-card hand until the second deal (only
  // in the 5-card round). Only a qualifying required ulti reveals — ≤3 trump cards
  // AND the player hasn't already satisfied their ulti requirement this buli; a
  // 4-5 trump ulti or a further ulti after the requirement is met shows nothing.
  let revealed = false
  if (felkezesRound && state.options.kotelezo.on && declaration.scoring.includes('ulti')) {
    const trumps = _felkezTrumpCount(state, playerId, declaration)
    if (trumps !== null && trumps <= 3 && !_ultiRequirementDone(state, playerId)) {
      state.felkezesReveal = { playerId, cards: state.hands[playerId].slice() }
      revealed = true
    }
  }

  state.bidding.currentBidderSeat = getNextBidderSeat(player.handSeat, HAND_N)
  state.bidding.phase = felkezesRound ? 'BID' : 'ROB_OFFER'
  // Teljes-kéz round: if nothing can out-rank this bid, skip the pass round.
  if (!felkezesRound && !_outbidPossible(state)) return { revealed, ..._resolveBidding(state) }
  return { revealed }
}

// Teljes-kéz (normal) round only — no bidding kontra there, so once no declaration
// can beat the standing bid, the remaining rob/pass turns (incl. the high bidder's
// own last turn) are pointless and bidding closes.
function _outbidPossible(state) {
  const cur = state.bidding.currentHighBid
  if (!cur) return true
  return canOutbidTeljes(cur.declaration, _felkezFactor(cur.round), state.bidding.kontra, state.options.fourAces)
}

function applyRob(state, playerId) {
  _requireBidding(state)
  const player = state.players.find((p) => p.id === playerId)
  if (!player) throw new Error('Player not in game')
  if (state.bidding.currentBidderSeat !== player.handSeat) throw new Error('Not your turn')
  if (state.bidding.phase !== 'ROB_OFFER') throw new Error('Cannot rob now')

  // Kötelező: picking your OWN talon back up (you are the standing high bidder)
  // forfeits your ulti credit for this hand, even if you re-declare an ulti.
  if (state.options.kotelezo.on && state.bidding.currentHighBid &&
      state.bidding.currentHighBid.playerId === playerId) {
    state.bidding.ultiLocked[playerId] = true
    state.bidding.saidUlti[playerId] = false
  }

  // Someone picks up the talon another player put down: that player (only) is
  // shown again which 2 cards it was, so they know what the robber now holds.
  const by = state.bidding.talonBy
  const taken = by && by !== playerId ? { forId: by, byId: playerId, cards: state.talon.slice() } : null
  if (taken) state.bidding.talonFlash = { ...(state.bidding.talonFlash || {}), [by]: { byId: playerId, cards: taken.cards } }

  state.talonInHand = { playerId, cardIds: state.talon.map((c) => c.id) }
  state.hands[playerId] = [...state.hands[playerId], ...state.talon]
  state.talon = []
  state.bidding.phase = 'DISCARD'
  state.bidding.history.push({ playerId, action: 'rob' })
  return { taken }
}

function applyBidPass(state, playerId) {
  _requireBidding(state)
  const player = state.players.find((p) => p.id === playerId)
  if (!player) throw new Error('Player not in game')
  if (state.bidding.currentBidderSeat !== player.handSeat) throw new Error('Not your turn')
  const felkezesRound = state.bidding.mode === 'felkezes'
  const passPhase = felkezesRound ? 'BID' : 'ROB_OFFER'
  if (state.bidding.phase !== passPhase) throw new Error('Cannot pass now')

  // Mandatory kontra: against the betli that completes the declarer's required
  // saying, each defender must kontra (their own line) or outbid — they may not
  // pass until their line is doubled. The declarer (high bidder) is exempt.
  if (felkezesRound && state.bidding.mandatoryBetli && state.bidding.currentHighBid &&
      playerId !== state.bidding.currentHighBid.playerId) {
    const myLane = state.bidding.kontra[playerId]
    if (!myLane || myLane.level <= 1) {
      throw new Error('Kötelező kontrázni vagy überelni ezt a betlit')
    }
  }

  state.bidding.consecutivePasses++
  state.bidding.history.push({ playerId, action: 'pass' })

  const n = HAND_N
  // Félkezes pre-bid: nobody has declared yet. Two full go-arounds of passes
  // (2n) → redeal and double the whole-hand value.
  if (felkezesRound && !state.bidding.currentHighBid) {
    if (state.bidding.consecutivePasses >= 2 * n) return _redealFelkezes(state)
    state.bidding.currentBidderSeat = getNextBidderSeat(player.handSeat, n)
    return { biddingComplete: false }
  }

  // Bidding closes when the current high bidder (declarer) passes on their own
  // turn — they always get the final say (can raise/rekontra their own bid), and
  // the turn only returns to them once everyone else has passed since the last
  // raise. This handles both the plain case (declare → pass → pass → declarer
  // passes) and the kontra case (declare → kontra → pass → declarer passes).
  if (state.bidding.currentHighBid && playerId === state.bidding.currentHighBid.playerId) {
    return felkezesRound ? _felkezesSecondDeal(state) : _resolveBidding(state)
  }

  state.bidding.currentBidderSeat = getNextBidderSeat(player.handSeat, n)
  return { biddingComplete: false }
}

// Which side may escalate a component next, from its last doubler.
function _biddingKontraNextParty(k) {
  return k.lastParty === 'defenders' ? 'declarer' : 'defenders'
}

// A defender may only escalate their OWN lane in an individual-kontra contract;
// the declarer may answer any lane. (For component lanes there is no such
// restriction — either defender may double a shared component.)
function _biddingLaneOk(current, playerId, lane, myParty) {
  if (!isIndividualKontra(current.declaration)) return true
  return myParty === 'defenders' ? lane === playerId : true
}

// Which kontra lanes the given player may kontra right now (their turn, 5-card
// round, a standing bid, and their side is the one to escalate that lane).
function biddingKontraOptions(state, playerId) {
  if (!state.options.felkezes || !state.bidding) return []
  if (state.bidding.mode !== 'felkezes' || state.bidding.phase !== 'BID') return []
  const player = state.players.find((p) => p.id === playerId)
  if (!player || state.bidding.currentBidderSeat !== player.handSeat) return []
  const current = state.bidding.currentHighBid
  if (!current) return []
  const myParty = playerId === current.playerId ? 'declarer' : 'defenders'
  const escalate = Object.entries(state.bidding.kontra)
    .filter(([lane, k]) => _biddingKontraNextParty(k) === myParty && _biddingLaneOk(current, playerId, lane, myParty))
    .map(([lane]) => lane)
  // Defenders may also DECLARE a fresh ellen mondás on their turn.
  if (myParty === 'defenders') {
    return [...escalate, ..._availableEllenLanes(state, current.declaration, state.bidding.kontra)]
  }
  return escalate
}

// Félkezes per-lane bidding-kontra: on your turn (5-card round) you may double any
// subset of lanes your side is due to escalate (components, or your own defender
// line for an individual-kontra betli/nt-durchmars). ×4 per level; alternates
// defenders → declarer → defenders. An outbid clears it (see applyDeclare). The
// chain carries into play (see _startPlay).
function applyBiddingKontra(state, playerId, lanes) {
  _requireBidding(state)
  const player = state.players.find((p) => p.id === playerId)
  if (!player) throw new Error('Player not in game')
  if (state.bidding.currentBidderSeat !== player.handSeat) throw new Error('Not your turn')
  if (!state.options.felkezes || state.bidding.mode !== 'felkezes' || state.bidding.phase !== 'BID') {
    throw new Error('Cannot kontra now')
  }
  const current = state.bidding.currentHighBid
  if (!current) throw new Error('Nothing to kontra')

  const myParty = playerId === current.playerId ? 'declarer' : 'defenders'
  const list = lanes && lanes.length ? lanes : []
  if (!list.length) throw new Error('Pick at least one component to kontra')
  const availEllen = myParty === 'defenders'
    ? new Set(_availableEllenLanes(state, current.declaration, state.bidding.kontra)) : new Set()

  // Check every lane first, then raise them all: a refused lane must not leave
  // the ones before it raised.
  const lanesToRaise = [...new Set(list)]
  for (const lane of lanesToRaise) {
    if (ELLEN_LANES.has(lane) && !state.bidding.kontra[lane]) {
      if (!availEllen.has(lane)) throw new Error('Ezt az ellen mondást most nem mondhatod')
      continue
    }
    const k = state.bidding.kontra[lane]
    if (!k) throw new Error(`Not part of this bid: ${lane}`)
    if (_biddingKontraNextParty(k) !== myParty) throw new Error('Not your side to double this now')
    if (!_biddingLaneOk(current, playerId, lane, myParty)) throw new Error('Csak a saját kontrádat léptetheted')
  }
  const raised = []
  for (const lane of lanesToRaise) {
    // Declaring a fresh ellen mondás (defense side): create at level 1 (the 2× base
    // is applied at scoring), owned by the defenders.
    if (ELLEN_LANES.has(lane) && !state.bidding.kontra[lane]) {
      state.bidding.kontra[lane] = { level: 1, step: 0, lastParty: 'defenders', ellen: true, by: playerId }
      raised.push(lane)
      continue
    }
    const k = state.bidding.kontra[lane]
    k.level *= 4 // 5-card félkezes round: a kontra quadruples
    k.step = (k.step || 0) + 1
    k.lastParty = myParty
    raised.push(lane)
  }
  state.bidding.consecutivePasses = 0
  state.bidding.history.push({ playerId, action: 'kontra', components: raised })
  state.bidding.currentBidderSeat = getNextBidderSeat(player.handSeat, HAND_N)

  // Kötelező betli: both defenders must kontra it anyway, so when one kontras
  // their own line the other's (still undoubled) line is kontra'd for them and
  // their turn is skipped — straight back to the declarer.
  const auto = _autoMandatoryKontra(state, playerId, myParty, raised)
  if (auto) {
    raised.push(auto.lane)
    const other = state.players.find((p) => p.id === auto.playerId)
    state.bidding.history.push({ playerId: auto.playerId, action: 'kontra', components: [auto.lane], auto: true })
    if (state.bidding.currentBidderSeat === other.handSeat) {
      state.bidding.currentBidderSeat = getNextBidderSeat(other.handSeat, HAND_N)
    }
  }
  return { kontra: state.bidding.kontra, raised }
}

// The other defender's line on a kötelező (mandatory-kontra) betli, kontra'd
// automatically when the first defender kontras theirs: { playerId, lane } or null.
function _autoMandatoryKontra(state, playerId, myParty, raised) {
  const b = state.bidding
  if (!b.mandatoryBetli || myParty !== 'defenders' || !raised.includes(playerId)) return null
  const otherId = Object.keys(b.kontra).find((lane) => lane !== playerId &&
    state.players.some((p) => p.id === lane) && lane !== b.currentHighBid.playerId)
  const k = otherId && b.kontra[otherId]
  if (!k || k.level > 1) return null
  k.level *= 4
  k.step = (k.step || 0) + 1
  k.lastParty = 'defenders'
  return { playerId: otherId, lane: otherId }
}

// Félkezes: everyone passed twice with no bid → redeal, whole-hand value ×2
// (compounds). The dealer/first bidder are unchanged.
function _redealFelkezes(state) {
  state.redealCount = (state.redealCount || 0) + 1
  state.redealMultiplier = _redealMultiplierFor(state.redealCount, state.options.redealDouble)
  applyDeal(state)
  return { redeal: true, multiplier: state.redealMultiplier }
}

// Félkezes: once the winning bid is set, deal the 17-card reserve — declarer +7
// (→12), each defender +5 (→10) — then have the declarer discard 2.
function _felkezesSecondDeal(state) {
  const { playerId: declarerId } = state.bidding.currentHighBid
  const declarer = state.players.find((p) => p.id === declarerId)
  const reserve = state.reserve
  // Snapshot every player's original 5-card hand — the final declarer (who may
  // change in the reopened round) needs theirs for the required-ulti trump count.
  state.felkezesFives = {}
  _handPlayers(state).forEach((p) => { state.felkezesFives[p.id] = state.hands[p.id].slice() })
  state.hands[declarerId] = [...state.hands[declarerId], ...reserve.slice(0, 7)]
  let idx = 7
  _handPlayers(state).filter((p) => p.id !== declarerId).forEach((p) => {
    state.hands[p.id] = [...state.hands[p.id], ...reserve.slice(idx, idx + 5)]
    idx += 5
  })
  state.reserve = []
  state.felkezesReveal = null // hide the 5-card reveal now the cards are dealt
  state.bidding.mandatoryBetli = false // no mandatory kontra in the reopened round
  state.bidding.phase = 'POST_DEAL_DISCARD'
  state.bidding.currentBidderSeat = declarer.handSeat
  return { secondDeal: true, declarerId }
}

function _resolveBidding(state) {
  const { playerId: declarerId, declaration } = state.bidding.currentHighBid
  return _startPlay(state, declarerId, declaration)
}

// Build the play state and enter PLAYING. Shared by normal resolution and the
// félkezes post-deal discard.
function _startPlay(state, declarerId, declaration) {
  const defenderIds = _handPlayers(state).filter((p) => p.id !== declarerId).map((p) => p.id)
  const declarer = state.players.find((p) => p.id === declarerId)

  // Per-lane kontra state — seeded from any kontra made during bidding (félkezes
  // 5-card round); the chain continues in play from there. Lanes are per-defender
  // for individual-kontra contracts, per-component otherwise.
  const kontra = {}
  for (const lane of _kontraLanes(declaration, defenderIds)) {
    const bk = state.bidding.kontra && state.bidding.kontra[lane]
    kontra[lane] = {
      level: bk ? bk.level : 1,
      step: bk ? (bk.step || 0) : 0,
      lastParty: bk ? bk.lastParty : null,
      fromBidding: !!(bk && (bk.step || 0) > 0), // kontrázott in the félkez bidding
    }
  }
  // Carry over any ellen mondás declared during the félkez 5-card round — the ladder
  // continues in play (post-trick-1 negotiation).
  for (const lane of ELLEN_LANES) {
    const bk = state.bidding.kontra && state.bidding.kontra[lane]
    if (bk) kontra[lane] = { level: bk.level, step: bk.step || 0, lastParty: bk.lastParty, ellen: true, felkez: true, by: bk.by, fromBidding: true }
  }

  const cardsPlayed = {}
  _handPlayers(state).forEach((p) => { cardsPlayed[p.id] = 0 })

  state.bidding.phase = 'DONE'
  if (state.handLog) state.handLog.start = _handSnapshot(state) // replay: hands as play begins
  state.play = {
    declarerId,
    defenderIds,
    declaration: { ...declaration, announcedMarriages: [] },
    openingLeadDone: false,
    currentTrick: { ledSuit: null, leaderSeat: declarer.handSeat, cards: [] },
    completedTricks: [],
    declarerPoints: 0,
    trickCount: 0,
    kontra,
    cardsPlayed,
    marriages: {}, // playerId -> [{ suit, value }] announced on that player's first card
    claim: null, // { responses } while a "nincs több ütés" claim is pending
    concede: null, // { stage, responses } while a parti bedobás negotiation is pending
    kontraNego: null, // { turn, acted } — post-trick-1 rekontra/szubkontra negotiation
    kontraLocked: false, // once the trick-1 negotiation resolves, kontra is fixed
    declarerFive: (state.felkezesFives && state.felkezesFives[declarerId]) || null, // félkezes 5-card hand
    // The winning bid gets the ×4 félkezes multiplier only if it was declared in
    // the 5-card round; a bid won in the reopened round is a normal (teljes) bid.
    felkezesBid: (state.bidding.currentHighBid && state.bidding.currentHighBid.round === 'felkezes'),
    events: [], // replay log: kontra / mehet / claim / bedobás, timed by trick + card
  }
  state.phase = 'PLAYING'
  return { biddingComplete: true, declarerId, declaration }
}

// ── Marriages ─────────────────────────────────────────────────────────────────

// Suits where the hand holds both King and Over.
function availableMarriages(hand) {
  return ['makk', 'zold', 'tok', 'piros'].filter((suit) => {
    const hasKing = hand.some((c) => c.suit === suit && c.rank === 'kiraly')
    const hasOver = hand.some((c) => c.suit === suit && c.rank === 'felso')
    return hasKing && hasOver
  })
}

// What the table may learn about announced marriages: only their values
// (20 / 40), never the suit — the suit would reveal the player's K+O.
function publicMarriages(list) {
  return (list || []).map((m) => ({ value: m.value }))
}

// Validate & record a player's announced marriages (called on their first card).
// Marriages (jelentés) only count in contracts that carry a Parti; otherwise
// there is nothing for them to contribute to, so they cannot be announced.
function _recordMarriages(state, playerId, announcedSuits) {
  if (!state.play.declaration.hasParti) {
    state.play.marriages[playerId] = []
    return []
  }
  const trumpSuit = state.play.declaration.trumpSuit
  const available = availableMarriages(state.hands[playerId])
  const marriages = []
  for (const suit of announcedSuits || []) {
    if (!available.includes(suit)) throw new Error('You do not hold that marriage')
    marriages.push({ suit, value: suit === trumpSuit ? 40 : 20 })
  }
  state.play.marriages[playerId] = marriages
  return marriages
}

// ── Card play ────────────────────────────────────────────────────────────────

function _trumpSuit(state) {
  return state.play.declaration.trumpSuit // null for no-trump / not-yet-chosen
}

function _getLegalCardIds(state, playerId) {
  const hand = state.hands[playerId]
  const { currentTrick } = state.play
  const trump = _trumpSuit(state)
  let legal = getLegalPlays(hand, currentTrick.cards, trump)
  // A declarer playing an Ulti must keep the trump 7 for the last trick: it is
  // playable only when it is their sole legal card (forced).
  if (_holdsBackUlti7(state, playerId) && legal.length > 1) {
    legal = legal.filter((c) => !(c.suit === trump && c.rank === '7'))
  }
  return legal.map((c) => c.id)
}

// Autoplay: the card the server should play on its own right now, or null.
// Only a player's LAST card, on their turn in a running trick, with nothing
// open that the play would cut short (opening lead, kontra negotiation, claim,
// bedobás). Re-checked when the delayed play fires, so it is idempotent.
function autoPlayCard(state) {
  const play = state.play
  if (state.phase !== 'PLAYING' || !play || !play.openingLeadDone) return null
  if (play.kontraNego || play.claim || play.concede || play.conceded) return null
  const turnSeat = (play.currentTrick.leaderSeat + play.currentTrick.cards.length) % HAND_N
  const player = state.players.find((p) => p.handSeat === turnSeat)
  const hand = player && state.hands[player.id]
  if (!hand || hand.length !== 1) return null
  if (!_getLegalCardIds(state, player.id).includes(hand[0].id)) return null
  return { playerId: player.id, cardId: hand[0].id }
}

function _holdsBackUlti7(state, playerId) {
  const decl = state.play.declaration
  return playerId === state.play.declarerId && !!decl.trumpSuit && decl.scoring.includes('ulti')
}

// The declarer's opening lead: pick trump (if a normal trump declaration),
// announce marriages, then play the first card.
// Refuse the opening lead if it can't be played, without changing anything. The
// card's legality depends on the trump being named with it (the ulti declarer's
// trump 7), so the trump is set only for the check and then put back.
function checkFirstLead(state, playerId, cardId, trumpSuit, announcedSuits = []) {
  _requirePlay(state)
  const decl = state.play.declaration
  if (playerId !== state.play.declarerId) throw new Error('Only the declarer leads first')
  if (state.play.openingLeadDone) throw new Error('Opening lead already played')
  const before = decl.trumpSuit
  // Hidden trump: the declarer names it now. In félkezes the suit was named at
  // declaration (decl.trumpSuit already set), so nothing to choose here.
  if (!decl.isNoTrump && !decl.trumpSuit) {
    if (!MINOR_SUITS.includes(trumpSuit)) throw new Error('Pick a trump suit (Makk, Zöld or Tök)')
    decl.trumpSuit = trumpSuit
  }
  try {
    _checkCardPlay(state, playerId, cardId)
    _checkMarriages(state, playerId, announcedSuits)
  } finally {
    decl.trumpSuit = before
  }
}

function applyFirstLead(state, playerId, cardId, trumpSuit, announcedSuits = []) {
  checkFirstLead(state, playerId, cardId, trumpSuit, announcedSuits)
  const decl = state.play.declaration
  if (!decl.isNoTrump && !decl.trumpSuit) decl.trumpSuit = trumpSuit

  // Trump is set above; record the declarer's announced marriages.
  const marriages = _recordMarriages(state, playerId, announcedSuits)
  decl.announcedMarriages = marriages // declarer's, for display
  // 40-100 / 20-100 imply the declarer's K+O even though it isn't a jelentés.
  _autoRecordContractMarriage(state)
  state.play.openingLeadDone = true

  return _playCardCore(state, playerId, cardId)
}

// For 40-100 / 20-100 the required 40 (trump K+O) or 20 (a non-trump K+O) is
// part of the contract, not an announcement — record it silently for scoring.
function _autoRecordContractMarriage(state) {
  const decl = state.play.declaration
  const declarerId = state.play.declarerId
  const trump = decl.trumpSuit
  const avail = availableMarriages(state.hands[declarerId])
  const list = state.play.marriages[declarerId] || []
  const has = (s) => list.some((m) => m.suit === s)
  if (decl.scoring.includes('forty_hundred') && trump && avail.includes(trump) && !has(trump)) {
    list.push({ suit: trump, value: 40 })
  }
  if (decl.scoring.includes('twenty_hundred')) {
    const nonTrump = avail.find((s) => s !== trump && !has(s))
    if (nonTrump) list.push({ suit: nonTrump, value: 20 })
  }
  state.play.marriages[declarerId] = list
}

// Refuse a (non-opening) card if it can't be played, without changing anything.
function checkPlayCard(state, playerId, cardId, announcedSuits) {
  _requirePlay(state)
  // The declarer's very first card must go through applyFirstLead.
  if (!state.play.openingLeadDone && playerId === state.play.declarerId) {
    throw new Error('Declarer must make the opening lead')
  }
  _checkCardPlay(state, playerId, cardId)
  if (state.play.cardsPlayed[playerId] === 0) _checkMarriages(state, playerId, announcedSuits)
}

function applyPlayCard(state, playerId, cardId, announcedSuits) {
  checkPlayCard(state, playerId, cardId, announcedSuits)
  // A player may announce marriages on their own first card.
  if (state.play.cardsPlayed[playerId] === 0 && announcedSuits && announcedSuits.length) {
    _recordMarriages(state, playerId, announcedSuits)
  }
  return _playCardCore(state, playerId, cardId)
}

function _requirePlay(state) {
  if (state.phase !== 'PLAYING' || !state.play) throw new Error('Not in play')
}

// Whether `playerId` may play `cardId` now (throws if not; changes nothing).
function _checkCardPlay(state, playerId, cardId) {
  _requirePlay(state)
  if (state.play.kontraNego) throw new Error('Kontra-egyeztetés folyamatban')
  if (state.play.claim) throw new Error('Döntés folyamatban (nincs több ütés / kimutattom)')
  if (state.play.concede) throw new Error('Döntés folyamatban (bedobás)')
  const player = state.players.find((p) => p.id === playerId)
  if (!player) throw new Error('Player not in game')

  const { currentTrick } = state.play
  const expectedSeat = (currentTrick.leaderSeat + currentTrick.cards.length) % HAND_N
  if (player.handSeat !== expectedSeat) throw new Error('Not your turn')

  const legalIds = _getLegalCardIds(state, playerId)
  if (!legalIds.includes(cardId)) throw new Error('Illegal card play')
}

// The marriages `announcedSuits` could be announced by this player (throws if
// not). Mirrors _recordMarriages, which ignores them in a parti-less contract.
function _checkMarriages(state, playerId, announcedSuits) {
  if (!announcedSuits || !announcedSuits.length || !state.play.declaration.hasParti) return
  const available = availableMarriages(state.hands[playerId])
  for (const suit of announcedSuits) {
    if (!available.includes(suit)) throw new Error('You do not hold that marriage')
  }
}

function _playCardCore(state, playerId, cardId) {
  _checkCardPlay(state, playerId, cardId)

  const { currentTrick } = state.play
  const card = state.hands[playerId].find((c) => c.id === cardId)
  state.hands[playerId] = state.hands[playerId].filter((c) => c.id !== cardId)
  state.play.cardsPlayed[playerId]++

  if (currentTrick.cards.length === 0) currentTrick.ledSuit = card.suit
  currentTrick.cards.push({ playerId, card })

  if (currentTrick.cards.length === HAND_N) {
    return { trickComplete: true, playedCard: card, ...applyTrickEnd(state) }
  }
  return { trickComplete: false, playedCard: card }
}

function applyTrickEnd(state) {
  const { currentTrick } = state.play
  const trumpSuit = _trumpSuit(state)
  const winner = determineTrickWinner(currentTrick.cards, trumpSuit)
  const points = countTrickPoints(currentTrick.cards, trumpSuit)

  state.play.completedTricks.push({ winnerId: winner.playerId, cards: currentTrick.cards, points })
  state.play.trickCount++

  if (winner.playerId === state.play.declarerId) {
    state.play.declarerPoints += points
    if (state.play.trickCount === 10) state.play.declarerPoints += 10 // last-trick bonus
  }

  const winnerPlayer = state.players.find((p) => p.id === winner.playerId)
  state.play.currentTrick = { ledSuit: null, leaderSeat: winnerPlayer.handSeat, cards: [] }

  if (state.play.trickCount === 10) {
    return { winnerId: winner.playerId, points, roundComplete: true, ...applyRoundEnd(state) }
  }
  // Quick félkez parti: a pure parti won in the 5-card round, un-kontrázott,
  // resolves after the FIRST trick — the declarer simply wins the parti and the
  // round ends. (If a defender kontrázott, k.level > 1 and it plays on normally.)
  if (state.play.trickCount === 1 && _isQuickPartiWin(state)) {
    state.play.quickPartiWin = true
    return { winnerId: winner.playerId, points, roundComplete: true, ...applyRoundEnd(state) }
  }
  // Pure Betli / Durchmars end the instant the goal becomes impossible.
  if (_goalFailed(state, winner.playerId)) {
    return { winnerId: winner.playerId, points, roundComplete: true, ...applyRoundEnd(state) }
  }
  // After trick 1, any kontra escalation is negotiated before trick 2 begins.
  if (state.play.trickCount === 1 && _openKontraNego(state)) {
    return { winnerId: winner.playerId, points, roundComplete: false, kontraNego: true }
  }
  return { winnerId: winner.playerId, points, roundComplete: false }
}

// A pure Parti (only the parti component) won in the félkez 5-card round, with no
// kontra on it, is conceded by the defenders: after the first trick the declarer
// just takes the parti. Any parti kontra (from bidding or the first trick's cards)
// makes it play out normally.
function _isQuickPartiWin(state) {
  if (!state.play.felkezesBid) return false
  const decl = state.play.declaration
  if (!(decl.scoring.length === 1 && decl.scoring[0] === 'parti')) return false
  // An ellen mondás must play out to resolve — never a quick one-trick parti.
  if (Object.values(state.play.kontra).some((k) => k.ellen)) return false
  const k = state.play.kontra.parti
  return !k || k.level === 1
}

const BETLI_KEYS = new Set(['betli', 'heart_betli', 'open_betli'])
const DURCHMARS_KEYS = new Set(['durchmars', 'durchmars_nt', 'open_durchmars'])

// True iff `declaration` (by `declarerId`, in the 5-card félkez round) is a literal
// Betli that COMPLETES that player's kötelező betli/40-100 requirement — i.e. they
// hadn't satisfied it yet this buli. Only a betli triggers this (not a 40-100,
// even though 40-100 also satisfies the requirement), and only the completing one
// (a further betli once already satisfied does not). When true, the two defenders
// must kontra (their own line) or outbid — they may not pass (see applyBidPass).
function _isMandatoryBetli(state, declarerId, declaration) {
  if (!state.options.kotelezo.on || !state.buli) return false
  if (!state.bidding || state.bidding.mode !== 'felkezes') return false
  if (!declaration.scoring.some((k) => BETLI_KEYS.has(k))) return false
  const k = state.buli.kotelezo[declarerId]
  return !(k && k.betli) // not yet satisfied ⇒ this betli completes it ⇒ mandatory
}

// A pure Betli fails the moment the declarer wins a trick; a pure Durchmars the
// moment a defender does. (Durchmars combined with other components plays on.)
function _goalFailed(state, trickWinnerId) {
  const scoring = state.play.declaration.scoring
  if (scoring.some((k) => BETLI_KEYS.has(k))) {
    return trickWinnerId === state.play.declarerId
  }
  if (scoring.every((k) => DURCHMARS_KEYS.has(k))) {
    return trickWinnerId !== state.play.declarerId
  }
  return false
}

function applyRoundEnd(state) {
  const conceded = !!state.play.conceded
  // Required-ulti bonus (lean-trump <3): a flat +10 (+20 red) declarer premium,
  // folded into the score as its own component so it shows in the breakdown and
  // flows into declarerRaw exactly once. It stands even on a concede — it rewards
  // the committed félkez ulti bid, not the play outcome. (The kötelező saying
  // credit likewise still stands: _markKotelezo runs at hand end regardless.)
  const ultiBonus = _requiredUltiBonus(state, state.play.declaration)
  const result = calculateRoundScore({
    declaration: state.play.declaration,
    declarerId: state.play.declarerId,
    defenderIds: state.play.defenderIds,
    completedTricks: state.play.completedTricks,
    talon: state.talon,
    declarerPoints: state.play.declarerPoints,
    kontra: state.play.kontra,
    marriages: state.play.marriages,
    // Per-component multiplier is computed inside calculateRoundScore: original
    // components ×4 (only if the bid was won in the 5-card round), hozámondott
    // add-ons ×2, normal teljes-kéz ×1; all × redeal doublings.
    felkezesBid: !!state.play.felkezesBid,
    redealMultiplier: state.redealMultiplier || 1,
    ultiBonus,
    // Concede (bedobás): every component scores as a loss, with whatever kontra
    // levels were reached before the declarer threw in. `conceded100` (bedobom
    // százzal) additionally pays the Parti as if the defenders reached 100.
    conceded,
    conceded100: !!state.play.conceded100,
    concededEllenUlti: !!state.play.concededEllenUlti,
    concededCsendes: !!state.play.concededCsendes,
    // Quick félkez parti: declarer auto-wins the parti after trick 1 (no kontra).
    forcePartiWon: !!state.play.quickPartiWin,
  })

  const declarerId = state.play.declarerId
  const buliOn = state.options.buli.on && state.buli
  // Kötelező credit before this hand — to mark which hand satisfied a saying.
  const kotBefore = buliOn ? JSON.parse(JSON.stringify(state.buli.kotelezo || {})) : null
  if (buliOn) {
    // Buli: track ONLY the declarer's own RAW points (one unit, not the pairwise
    // ×2 — the pairwise expansion is done at Elszámolás). declarerRaw already
    // includes the ulti bonus (added as a component above).
    const d = result.declarerRaw || 0
    state.declaredScores[declarerId] = (state.declaredScores[declarerId] || 0) + d
    state.buli.points[declarerId] = (state.buli.points[declarerId] || 0) + d
    // "Üres" hand: the declarer's net is 0 (e.g. a won Ulti cancelling a
    // kontrázott lost Parti). Nothing moved the ledger, so it does NOT count
    // toward the buli's hand count — only the dealer shifts and it is replayed.
    result.empty = d === 0
    if (!result.empty) state.buli.handsPlayed++
    // Individual-kontra extras (betli / nt-durchmars) go to the persistent side
    // ledger — they surface only at Elszámolás, never in the buli standing.
    if (result.sidePairs && !result.empty) {
      for (const [pair, amt] of Object.entries(result.sidePairs)) {
        if (amt) state.sidePairs[pair] = (state.sidePairs[pair] || 0) + amt
      }
    }
    _markKotelezo(state)
  } else {
    for (const [playerId, delta] of Object.entries(result.deltas)) {
      state.scores[playerId] = (state.scores[playerId] || 0) + delta
    }
  }

  state.roundResult = result
  state.phase = 'SCORING'
  _logHand(state, result, buliOn, kotBefore)

  // The buli ends when the planned hand count is reached, OR (kötelező games) as
  // soon as every player has satisfied BOTH required sayings — _markKotelezo above
  // has already folded this hand's sayings in, so the check is up to date.
  const kotelezoAllDone = buliOn && state.options.kotelezo.on &&
    state.players.every((p) => {
      const k = state.buli.kotelezo[p.id]
      return k && k.ulti && k.betli
    })
  if (buliOn && (state.buli.handsPlayed >= state.options.buli.handsPerBuli || kotelezoAllDone)) {
    _settleBuli(state) // marks buli.over; round:continue will show the buli result
  }
  return { roundResult: result }
}

// ── Buli (chain of hands with an end-of-buli premium) ──────────────────────────

const KOTELEZO_BETLI_KEYS = new Set(['betli', 'heart_betli', 'open_betli', 'forty_hundred'])

// (Re)start a buli — index++ and reset per-buli trackers, keeping declaredScores
// and history. Called at game start (buli on) and on "Következő buli".
function startBuli(state) {
  // Auto buli length: 18 hands for 3 players, 24 for 4.
  if (state.options.buli.handsPerBuli == null) {
    state.options.buli.handsPerBuli = state.players.length === 4 ? 24 : 18
  }
  const points = {}
  const kotelezo = {}
  state.players.forEach((p) => { points[p.id] = 0; kotelezo[p.id] = { ulti: false, betli: false } })
  state.round = 0 // hand counter restarts each buli
  state.buli = {
    index: state.buli ? state.buli.index + 1 : 1,
    handsPlayed: 0,
    points,
    kotelezo,
    over: false,
    result: null,
    history: state.buli ? state.buli.history : [],
    // Side-ledger at the start of this buli — what this buli added is the
    // difference at its end (recorded per buli in the stats).
    sideStart: { ...(state.sidePairs || {}) },
  }
}

// Cards of the trump suit held in the declarer's original 5-card hand, or null
// if unknown (non-félkezes / trump not chosen).
function _ultiTrumpCount(state, declaration) {
  const five = state.play.declarerFive
  if (!five || !declaration.trumpSuit) return null
  return five.filter((c) => c.suit === declaration.trumpSuit).length
}

// Trumps of the ulti's (named) suit in a player's CURRENT félkez 5-card hand —
// used during bidding to gate the required-ulti credit/reveal (a required ulti
// only counts with ≤3 trumps). Null if the ulti has no named trump suit.
function _felkezTrumpCount(state, playerId, declaration) {
  if (!declaration.trumpSuit) return null
  return (state.hands[playerId] || []).filter((c) => c.suit === declaration.trumpSuit).length
}

// Has this player already satisfied their required Ulti earlier in the buli?
// (Sticky across the buli's hands — once satisfied, later ultis don't re-trigger
// the credit/reveal.)
function _ultiRequirementDone(state, playerId) {
  return !!(state.buli && state.buli.kotelezo[playerId] && state.buli.kotelezo[playerId].ulti)
}

// A committed FÉLKEZ ulti with <3 trump cards in the 5-card hand pays +10 (+20 red)
// to the declarer who plays it. Only counts when the bid was won in the 5-card
// round and the ulti is original (not a hozámondott add-on) — so it never goes to
// someone who outbid a félkez ulti in teljes kéz.
function _requiredUltiBonus(state, declaration) {
  if (!state.options.kotelezo.on || !declaration.scoring.includes('ulti')) return 0
  if (!state.play.felkezesBid) return 0
  if ((declaration.hozam || []).includes('ulti')) return 0
  const count = _ultiTrumpCount(state, declaration)
  if (count === null || count >= 3) return 0
  return declaration.color === 'red' ? 20 : 10
}

// Kötelező mondások — record what a player commits to as they declare. Ulti
// credit requires *saying* it in félkez AND holding ≤3 trump cards (4-5 doesn't
// satisfy it); the tighter ≤2 gate is only for the +10/+20 premium on a played
// ulti (_requiredUltiBonus). A player's LATEST own bid defines their commitment,
// so switching your own bid to something without the ulti drops the ulti (félkez).
// Being outbid by ANOTHER player doesn't touch your flags → you keep credit.
// `ultiLocked` (set when you pick your own talon back up in teljes kéz) forfeits
// the ulti for the hand even if you re-declare one.
function _recordKotelezoSaid(state, playerId, declaration) {
  if (!state.options.kotelezo.on || !state.bidding) return
  // A required saying only counts if declared in the FÉLKEZ (5-card) round — a bid
  // (or hozámondás add-on) made in teljes kéz does NOT earn the acknowledgment, so
  // outbidding someone's félkez ulti in teljes kéz gives the outbidder no credit.
  if (state.bidding.mode !== 'felkezes') return
  const b = state.bidding
  if (!b.ultiLocked[playerId]) {
    // A required ulti only counts with ≤3 trump cards in the 5-card hand — 4 or 5
    // trumps does NOT satisfy the requirement.
    const trumps = _felkezTrumpCount(state, playerId, declaration)
    b.saidUlti[playerId] = declaration.scoring.includes('ulti') && trumps !== null && trumps <= 3
  }
  b.saidBetli[playerId] = declaration.scoring.some((s) => KOTELEZO_BETLI_KEYS.has(s))
}

// At hand end, fold each player's said-flags into the buli's sticky kötelező
// record (once true it stays true across the buli's hands).
function _markKotelezo(state) {
  const b = state.bidding || {}
  state.players.forEach((p) => {
    const k = state.buli.kotelezo[p.id] || (state.buli.kotelezo[p.id] = { ulti: false, betli: false })
    if (b.saidUlti && b.saidUlti[p.id]) k.ulti = true
    if (b.saidBetli && b.saidBetli[p.id]) k.betli = true
  })
}

// End of buli: kötelező penalties FIRST, then premium to 1st / −premium to last.
// The premium is ranked on the penalty-ADJUSTED score (points + penalties), so a
// player who leads on buli points but missed a required saying can drop to last
// and lose the premium accordingly. Ties split the premium: a 2-way tie for 1st
// (or last) splits +premium (−premium) between the two; a 3-way tie (everyone
// equal) pays no premium at all.
//
// This only COMPUTES the settlement and marks the buli over — the premiums/
// penalties are not folded into declaredScores yet (that happens at the buli-over
// screen via commitBuliSettlement), so the last hand's scoring view still shows
// pre-settlement totals.
function _settleBuli(state) {
  const points = state.buli.points

  const premiums = {}
  const penalties = {}
  state.players.forEach((p) => { premiums[p.id] = 0; penalties[p.id] = 0 })

  // Penalties first.
  if (state.options.kotelezo.on) {
    const { ultiPenalty, betliPenalty } = state.options.kotelezo
    state.players.forEach((p) => {
      const k = state.buli.kotelezo[p.id] || { ulti: false, betli: false }
      if (!k.ulti) penalties[p.id] -= ultiPenalty
      if (!k.betli) penalties[p.id] -= betliPenalty
    })
  }

  // Premium ranks by the penalty-adjusted score.
  const adjusted = {}
  state.players.forEach((p) => { adjusted[p.id] = points[p.id] + penalties[p.id] })
  const premium = state.options.buli.premium
  const vals = state.players.map((p) => adjusted[p.id])
  const max = Math.max(...vals)
  const min = Math.min(...vals)
  if (premium && max !== min) { // max === min ⇒ everyone tied ⇒ no premium
    const firstGroup = state.players.filter((p) => adjusted[p.id] === max)
    const lastGroup = state.players.filter((p) => adjusted[p.id] === min)
    // A group of all 3 only happens when everyone's tied (handled above); a
    // 2-way tie splits its premium evenly.
    if (firstGroup.length < state.players.length) {
      firstGroup.forEach((p) => { premiums[p.id] += premium / firstGroup.length })
    }
    if (lastGroup.length < state.players.length) {
      lastGroup.forEach((p) => { premiums[p.id] -= premium / lastGroup.length })
    }
  }

  // Projected final totals (for display); not applied to declaredScores yet.
  const projected = {}
  state.players.forEach((p) => {
    projected[p.id] = (state.declaredScores[p.id] || 0) + premiums[p.id] + penalties[p.id]
  })

  // The buli winner (1st on the penalty-adjusted score) deals first in the next
  // buli. Stable tie-break: the first player (seat order in the array) at the max.
  const winnerId = state.players.reduce(
    (best, p) => (adjusted[p.id] > adjusted[best.id] ? p : best), state.players[0]
  ).id

  const result = {
    index: state.buli.index,
    points: { ...points },
    premiums,
    penalties,
    kotelezo: JSON.parse(JSON.stringify(state.buli.kotelezo)),
    declaredScores: projected,
    winnerId,
  }
  state.buli.over = true
  state.buli.settled = false
  state.buli.result = result
  state.buli.history.push(result)
}

// Fold the computed premiums/penalties into declaredScores. Called when moving to
// the buli-over screen (idempotent). Kept separate from _settleBuli so the last
// hand's scoring view shows pre-settlement totals.
function commitBuliSettlement(state) {
  if (!state.buli || !state.buli.over || state.buli.settled) return
  const r = state.buli.result
  const changes = {}
  state.players.forEach((p) => {
    changes[p.id] = (r.premiums[p.id] || 0) + (r.penalties[p.id] || 0)
    state.declaredScores[p.id] = (state.declaredScores[p.id] || 0) + changes[p.id]
  })
  state.buli.settled = true
  if (!state.history) state.history = []
  state.history.push({
    type: 'settlement', buliIndex: state.buli.index,
    premiums: { ...r.premiums }, penalties: { ...r.penalties },
    changes, totals: { ...state.declaredScores },
  })
}

// Append this hand to the points history: contract, each saying's result, each
// player's point change and the running totals afterwards. Buli tracks only the
// declarer's raw points (the standing); otherwise the pairwise deltas.
function _logHand(state, result, buliOn, kotBefore) {
  if (!state.history) state.history = []
  // Required sayings first satisfied in this hand: { pid: 'U' | 'B' | 'UB' }.
  const kotelezo = {}
  if (buliOn && state.options.kotelezo.on && kotBefore) {
    for (const p of state.players) {
      const was = kotBefore[p.id] || {}
      const now = state.buli.kotelezo[p.id] || {}
      const mark = (now.ulti && !was.ulti ? 'U' : '') + (now.betli && !was.betli ? 'B' : '')
      if (mark) kotelezo[p.id] = mark
    }
  }
  const play = state.play
  const declarerId = play.declarerId
  const changes = buliOn ? { [declarerId]: result.declarerRaw || 0 } : { ...result.deltas }
  state.history.push({
    type: 'hand',
    n: state.history.filter((h) => h.type === 'hand').length + 1,
    buliIndex: buliOn ? state.buli.index : null,
    declarerId,
    sittingOutId: state.sittingOutId || null, // 4 players: not in this hand
    contract: declarationLabel(play.declaration),
    felkez: !!play.felkezesBid,
    redeal: (state.redealMultiplier || 1) > 1 ? state.redealMultiplier : null,
    conceded: !!play.conceded,
    empty: !!result.empty,
    sayings: result.components.map((c) => ({
      label: c.label + (c.hozam ? ' (hozám)' : ''),
      won: !!c.won, ellen: !!c.ellen, kontra: c.kontraLevel || 1, delta: c.delta,
    })),
    changes,
    kotelezo,
    totals: { ...(buliOn ? state.declaredScores : state.scores) },
  })
  // Full replay of the hand, kept off the broadcast history; the stats recorder
  // stores it with the hand. A replay bug must never break scoring.
  try {
    state._replays = state._replays || {}
    state._replays[state.history[state.history.length - 1].n] = _buildReplay(state)
  } catch (err) {
    console.error('[replay] build failed', err)
  }
}

// ── Replay log ─────────────────────────────────────────────────────────────────
// Trimmed, readable JSON (v1). Players are hand seats 0..2 (`seats` lists their
// ids once); cards keep their ids ("piros_kiraly"). Per-defender kontra lanes are
// written "S<seat>". About 0.9 KB stored per hand.

// A replay's hands at the start of play (stored, or rebuilt from the tricks).
function replayStartHands(r) {
  if (r.start) return r.start
  const hands = [[], [], []]
  for (const [lead, cards] of r.tricks || []) cards.forEach((c, i) => hands[(lead + i) % 3].push(c))
  return hands
}

function _handSnapshot(state) {
  const out = []
  for (const p of _handPlayers(state)) out[p.handSeat] = (state.hands[p.id] || []).map((c) => c.id)
  return out
}

function _logEvent(state, ev) {
  if (!state.play) return
  if (!state.play.events) state.play.events = []
  state.play.events.push({ t: state.play.trickCount, i: state.play.currentTrick.cards.length, ...ev })
}

function _buildReplay(state) {
  const play = state.play
  const seats = []
  for (const p of _handPlayers(state)) seats[p.handSeat] = p.id
  const seat = (pid) => seats.indexOf(pid)
  const lane = (l) => (seats.includes(l) ? `S${seat(l)}` : l)
  const log = state.handLog || {}
  const felkez = !!(state.bidding && state.felkezesFives)
  const decl = play.declaration
  return {
    v: 1,
    seats,
    felkez,
    five: felkez ? (log.dealt || null) : null, // félkez: the original 5-card hands
    // Each hand as play began (after the talon went down). Left out when all 10
    // tricks were played — then the tricks themselves hold every card
    // (replayStartHands rebuilds it).
    start: play.completedTricks.length === 10 ? null : (log.start || null),
    talon: (state.talon || []).map((c) => c.id),
    bids: (state.bidding ? state.bidding.history : []).map((e) => {
      const b = [seat(e.playerId), e.action]
      if (e.label) b.push(e.label)
      if (e.components) b.push(e.components.map(lane))
      return b
    }),
    decl: {
      components: decl.components, scoring: decl.scoring, color: decl.color, trump: decl.trumpSuit || null,
      open: !!decl.open, noTrump: !!decl.isNoTrump, hozam: decl.hozam || [],
    },
    tricks: play.completedTricks.map((t) => [seat(t.cards[0].playerId), t.cards.map((x) => x.card.id), seat(t.winnerId)]),
    kontra: Object.fromEntries(Object.entries(play.kontra || {}).map(([l, k]) => [lane(l), [k.level, k.step || 0]])),
    marriages: Object.fromEntries(Object.entries(play.marriages || {}).map(([pid, list]) => [seat(pid), list.map((m) => [m.suit, m.value])])),
    events: (play.events || []).map((e) => ({
      ...e, by: seats.includes(e.by) ? seat(e.by) : e.by, ...(e.k ? { k: e.k.map(lane) } : {}),
    })),
  }
}

function buliSnapshot(state) {
  if (!state.buli) return null
  return {
    index: state.buli.index,
    handsPlayed: state.buli.handsPlayed,
    handsPerBuli: state.options.buli.handsPerBuli,
    points: state.buli.points,
    kotelezo: state.buli.kotelezo,
    over: state.buli.over,
    result: state.buli.result,
  }
}

// ── Claim: "nincs több ütés" (declarer takes all remaining tricks) ─────────────

const BETLI_CONTRACTS = new Set(['betli', 'heart_betli', 'open_betli'])
function _isBetliContract(decl) {
  return decl.scoring.some((k) => BETLI_CONTRACTS.has(k))
}

// The declarer offers to end the hand between tricks; both defenders must agree.
//   • kind 'all'   — "nincs több ütés": the declarer takes every remaining trick.
//   • kind 'betli' — "kimutattom" (Betli): the declarer takes no further trick.
// Allowed any time between tricks after the first, even while the post-trick-1
// kontra negotiation is open (see _flushKontraNego).
function startClaim(state, playerId) {
  if (state.phase !== 'PLAYING') throw new Error('Not in play')
  if (playerId !== state.play.declarerId) throw new Error('Only the declarer can claim')
  if (!state.play.openingLeadDone) throw new Error('Play has not started')
  if (state.play.currentTrick.cards.length !== 0) throw new Error('Finish the current trick first')
  if (state.play.trickCount < 1) throw new Error('Play the first trick first')
  if (state.play.trickCount >= 10) throw new Error('No tricks left')
  if (state.play.claim) throw new Error('A claim is already pending')
  if (state.play.concede) throw new Error('Bedobás folyamatban')
  const kind = _isBetliContract(state.play.declaration) ? 'betli' : 'all'
  state.play.claim = { kind, responses: {} }
  return { kind, hand: state.hands[playerId], defenderIds: state.play.defenderIds }
}

// A claim accepted mid kontra-negotiation ends the hand with the kontra levels
// reached so far. Raises a defender already submitted this round (still waiting
// on the other defender) are committed — accepting the claim counts as the other
// defender's "mehet". Nothing is pending on the declarer's turn.
function _flushKontraNego(state) {
  const nego = state.play.kontraNego
  if (!nego) return
  if (nego.turn === 'defenders') {
    const union = []
    for (const id of state.play.defenderIds) {
      for (const l of (nego.acted[id] || [])) if (!union.includes(l)) union.push(l)
    }
    if (union.length) _applyNegoRaises(state, union, 'defenders')
  }
  _closeKontraNego(state)
}

function respondClaim(state, playerId, agree) {
  if (!state.play || !state.play.claim) throw new Error('No pending claim')
  if (!state.play.defenderIds.includes(playerId)) throw new Error('Only defenders may respond')
  state.play.claim.responses[playerId] = !!agree
  if (!agree) {
    state.play.claim = null
    return { rejected: true }
  }
  const allAgreed = state.play.defenderIds.every((id) => state.play.claim.responses[id] === true)
  if (!allAgreed) return { pending: true }
  const kind = state.play.claim.kind
  state.play.claim = null
  _logEvent(state, { by: state.play.declarerId, claim: kind })
  _flushKontraNego(state)
  return { accepted: true, kind, ...(kind === 'betli' ? applyShowBetli(state) : applyClaimAll(state)) }
}

// "Kimutattom" (Betli): the declarer shows they can take no more tricks. Every
// remaining card goes into synthetic tricks won by a defender, so the betli is
// won (declarer took no trick) and per-defender kontra scores as usual.
function applyShowBetli(state) {
  const declarerId = state.play.declarerId
  const winnerId = state.play.defenderIds[0]
  const order = [declarerId, ...state.play.defenderIds]
  const hands = order.map((id) => [...state.hands[id]])
  const n = Math.max(...hands.map((h) => h.length))
  for (let i = 0; i < n; i++) {
    const cards = []
    order.forEach((id, oi) => { if (hands[oi][i]) cards.push({ playerId: id, card: hands[oi][i] }) })
    state.play.completedTricks.push({ winnerId, cards, points: countTrickPoints(cards, null) })
  }
  state.play.trickCount = 10
  state.players.forEach((p) => { state.hands[p.id] = [] })
  state.play.currentTrick = { ledSuit: null, leaderSeat: 0, cards: [] }
  return applyRoundEnd(state)
}

// Award every remaining trick to the declarer and end the round. Remaining cards
// are folded into synthetic declarer-won tricks (the 7 of trump goes last so an
// announced Ulti still resolves correctly).
function applyClaimAll(state) {
  const declarerId = state.play.declarerId
  const trump = state.play.declaration.trumpSuit
  const declHand = [...state.hands[declarerId]]
  if (trump) {
    const i = declHand.findIndex((c) => c.suit === trump && c.rank === '7')
    if (i >= 0) declHand.push(declHand.splice(i, 1)[0])
  }
  const defHands = state.play.defenderIds.map((id) => [...state.hands[id]])
  let added = 0
  for (let i = 0; i < declHand.length; i++) {
    const cards = [{ playerId: declarerId, card: declHand[i] }]
    state.play.defenderIds.forEach((id, di) => {
      if (defHands[di][i]) cards.push({ playerId: id, card: defHands[di][i] })
    })
    const points = countTrickPoints(cards, trump)
    added += points
    state.play.completedTricks.push({ winnerId: declarerId, cards, points })
  }
  state.play.trickCount = 10
  state.play.declarerPoints += added + (trump ? 10 : 0) // + last-trick bonus (trump games)
  state.players.forEach((p) => { state.hands[p.id] = [] })
  state.play.currentTrick = { ledSuit: null, leaderSeat: 0, cards: [] }
  return applyRoundEnd(state)
}

// ── Concede (bedobás): the declarer gives up ───────────────────────────────────

// The declarer throws in the hand — it ends immediately, the defenders win, and
// every component is scored as a loss using whatever kontra levels were reached.
// Allowed any time once play has begun (the declarer is confirmed), even before
// the opening lead. `hundred` (bedobom százzal, offered only once tricks have
// begun) pays the Parti as if the defenders reached 100.
function applyConcede(state, playerId, hundred, ellenUlti = false, csendes = false) {
  if (state.phase !== 'PLAYING') throw new Error('Not in play')
  if (playerId !== state.play.declarerId) throw new Error('Only the declarer can concede')
  _logEvent(state, { by: playerId, concede: 1, hundred: hundred ? 1 : 0, ellen: ellenUlti ? 1 : 0, ...(csendes ? { csendes: 1 } : {}) })
  // Bedobás before any card is played counts as the defenders' NEXT kontra step —
  // but only on lanes where that step is theirs to say: un-kontrázott → kontra,
  // after a félkez rekontra (declarer last) → szubkontra, … A lane the defenders
  // raised last (the declarer is due) just loses at its current level. Ellen lanes
  // are the defense's own sayings and are left alone.
  if (!state.play.openingLeadDone) {
    for (const k of Object.values(state.play.kontra)) {
      if (k.ellen) continue
      if (k.lastParty === 'defenders') continue
      k.level *= 2
      k.step = (k.step || 0) + 1
      k.lastParty = 'defenders'
    }
  }
  state.play.conceded = true
  state.play.conceded100 = !!hundred
  // Ellen ulti on a concede is paid ONLY if a defender demanded it ("csak ellen
  // ultival") and the declarer accepted; a plain "rendben" concede voids it.
  state.play.concededEllenUlti = !!ellenUlti
  // Csendes ulti demanded ("csak csendes ultival") and accepted: the defense is
  // paid a successful csendes ulti.
  state.play.concededCsendes = !!csendes
  return applyRoundEnd(state)
}

// ── Bedobás negotiation (parti contracts only) ────────────────────────────────
//
// In a parti-bearing contract the declarer does not concede unilaterally. Pressing
// Bedobom opens a negotiation (no card is played):
//   1. each defender answers "rendben" (accept a plain concede) or "csak százzal"
//      (only accept if the parti is paid as if they reached 100).
//   2. if BOTH say rendben → plain concede.
//      if EITHER says csak százzal → the declarer chooses "rendben" (concede with
//      100) or "lejátszom" (cancel — play continues as if nothing happened).
// Parti-less contracts skip all of this and concede immediately via applyConcede.
// What the defenders may demand when the declarer throws in:
//   hundred — "csak százzal": a parti contract once play has begun;
//   ellen   — "csak ellen ultival": an ellen ulti has been declared.
// What the defenders may demand in a bedobás negotiation:
//   hundred — csak százzal: a parti contract once play has begun, and only if the
//             defenders announced a jelentés (without one they can't reach 100).
//   csendes — csak csendes ultival: a trump contract with no declared ulti (and no
//             ellen ulti, which supersedes it), once play has begun, while the
//             trump 7 is still unplayed (public info — shown even if the declarer
//             holds it; they just answer lejátszom / rendben).
//   ellen   — csak ellen ultival: a declared ellen ulti.
function _concedeOptions(state) {
  const play = state.play
  const decl = play.declaration
  const ellen = !!(play.kontra.ellen_ulti && play.kontra.ellen_ulti.ellen)
  const defMarriage = play.defenderIds.some((id) => (play.marriages[id] || []).length > 0)
  const trump = decl.trumpSuit
  const seen = [...play.completedTricks.flatMap((t) => t.cards), ...(play.currentTrick ? play.currentTrick.cards : [])]
  const sevenPlayed = seen.some((c) => c.card.suit === trump && c.card.rank === '7')
  return {
    hundred: !!decl.hasParti && !!play.openingLeadDone && defMarriage,
    ellen,
    csendes: !!trump && !decl.scoring.includes('ulti') && !ellen && !!play.openingLeadDone && !sevenPlayed,
  }
}

// A defender's answer: 'ok', or the demands joined by '+' ('hundred',
// 'hundred+csendes'…); 'both' = százzal és ellen ultival (older clients).
// Demands outside the offered options are ignored.
function _parseConcedeChoice(choice, options) {
  const parts = new Set(choice === 'both' ? ['hundred', 'ellen'] : String(choice || '').split('+'))
  return {
    hundred: !!options.hundred && parts.has('hundred'),
    ellen: !!options.ellen && parts.has('ellen'),
    csendes: !!options.csendes && parts.has('csendes'),
  }
}

// Any Bedobom goes through here. With nothing to demand it concedes at once
// (parti-less contract, or a parti contract before the first card, with no ellen
// ulti); otherwise the negotiation opens.
function startConcede(state, playerId) {
  if (state.phase !== 'PLAYING') throw new Error('Not in play')
  if (playerId !== state.play.declarerId) throw new Error('Only the declarer can concede')
  if (state.play.claim) throw new Error('Döntés folyamatban (nincs több ütés / kimutattom)')
  // A second request while one is open would wipe the defenders' answers.
  if (state.play.concede) throw new Error('Döntés folyamatban (bedobás)')
  const options = _concedeOptions(state)
  if (!options.hundred && !options.ellen && !options.csendes) {
    return { resolved: true, ...applyConcede(state, state.play.declarerId, false) }
  }
  state.play.concede = { stage: 'defenders', responses: {}, options, demands: null }
  return { stage: 'defenders', options }
}

// choice: 'ok' | 'hundred' | 'ellen' | 'both' — demands outside the offered
// options are ignored.
function respondConcede(state, playerId, choice) {
  const c = state.play && state.play.concede
  if (!c) throw new Error('No pending concede')
  if (c.stage !== 'defenders') throw new Error('Not awaiting defenders')
  if (!state.play.defenderIds.includes(playerId)) throw new Error('Only defenders may respond')
  c.responses[playerId] = _parseConcedeChoice(choice, c.options)
  const allResponded = state.play.defenderIds.every((id) => c.responses[id])
  if (!allResponded) return { pending: true }
  const any = (k) => state.play.defenderIds.some((id) => c.responses[id][k])
  const demands = { hundred: any('hundred'), ellen: any('ellen'), csendes: any('csendes') }
  if (!demands.hundred && !demands.ellen && !demands.csendes) {
    state.play.concede = null
    return { resolved: true, ...applyConcede(state, state.play.declarerId, false, false) }
  }
  c.stage = 'declarer'
  c.demands = demands
  return { stage: 'declarer', demands }
}

function decideConcede(state, playerId, playOn) {
  const c = state.play && state.play.concede
  if (!c) throw new Error('No pending concede')
  if (c.stage !== 'declarer') throw new Error('Not awaiting the declarer')
  if (playerId !== state.play.declarerId) throw new Error('Only the declarer can decide')
  state.play.concede = null
  if (playOn) return { cancelled: true }
  return { resolved: true, ...applyConcede(state, state.play.declarerId, c.demands.hundred, c.demands.ellen, !!c.demands.csendes) }
}

// ── Kontra (per component, tied to card-play timing) ───────────────────────────
// Each kontra state is { level (scoring multiplier), step (escalation count),
// lastParty, playRaised? }. `step` (not the multiplier) drives naming, since a
// 5-card kontra is ×4 and a teljes-kéz kontra is ×2 — level ≠ 2^step in general.

// In an individual-kontra contract a defender may only escalate their OWN lane;
// the declarer may answer any lane. Component lanes (uniform) have no such rule.
function _playLaneOk(state, playerId, lane, party) {
  if (!isIndividualKontra(state.play.declaration)) return true
  return party === 'defenders' ? lane === playerId : true
}

function applyKontra(state, playerId, lanes) {
  if (state.phase !== 'PLAYING') throw new Error('Not in play')
  if (state.play.kontraNego || state.play.kontraLocked) throw new Error('Kontra már nem léptethető')
  const player = state.players.find((p) => p.id === playerId)
  if (!player) throw new Error('Player not in game')

  // Kontra is declared at the player's own turn, as they are about to play.
  const { currentTrick } = state.play
  const expectedSeat = (currentTrick.leaderSeat + currentTrick.cards.length) % HAND_N
  if (player.handSeat !== expectedSeat) throw new Error('You can only kontra on your turn')

  const isDeclarer = playerId === state.play.declarerId
  const party = isDeclarer ? 'declarer' : 'defenders'
  const myCardNum = state.play.cardsPlayed[playerId] + 1 // the card they are about to play

  const list = lanes && lanes.length ? lanes : eligibleKontra(state, playerId)
  const ellenOK = new Set(eligibleEllen(state, playerId))
  // Check every lane first, then raise them all: a refused lane must not leave
  // the ones before it raised.
  const lanesToRaise = [...new Set(list)]
  for (const lane of lanesToRaise) {
    if (ELLEN_LANES.has(lane) && !state.play.kontra[lane]) {
      if (!ellenOK.has(lane)) throw new Error('Ezt az ellen mondást most nem mondhatod')
      continue
    }
    if (!state.play.kontra[lane]) throw new Error(`Not part of this declaration: ${lane}`)
    // Card-timed: only the lane's next step, on the due side's 1st card; further
    // escalation is the post-trick-1 negotiation.
    if (myCardNum !== 1) throw new Error('Not the right moment to double')
    if (!_cardKontraDue(state, playerId, lane, party)) throw new Error('Ezt most nem kontrázhatod')
  }
  const raised = []
  for (const lane of lanesToRaise) {
    // Declaring a fresh ellen mondás (defense side, on the defender's first card):
    // create at level 1 (2× base applied at scoring), owned by the defenders.
    if (ELLEN_LANES.has(lane) && !state.play.kontra[lane]) {
      // Declared in teljes kéz → no félkez ×4 at scoring (no `felkez` flag).
      state.play.kontra[lane] = { level: 1, step: 0, lastParty: 'defenders', ellen: true, playRaised: true, by: playerId }
      raised.push(lane)
      continue
    }
    const k = state.play.kontra[lane]
    k.level *= 2 // teljes kéz (10 cards): a play kontra doubles
    k.step = (k.step || 0) + 1
    k.lastParty = party
    k.playRaised = true
    raised.push(lane)
  }
  if (raised.length) _logEvent(state, { by: playerId, k: raised })
  return { raised, kontra: state.play.kontra }
}

// ── Post-trick-1 kontra negotiation ─────────────────────────────────────────────
// After the first trick (teljes kéz), all kontra ESCALATION is decided in a
// dedicated turn-based negotiation rather than by card timing: the declarer may
// rekontra or say "mehet", then the defenders may szubkontra or "mehet", and so on,
// alternating until a side declines — at which point kontra is locked for the hand
// and trick 2 begins. The defenders' INITIAL kontra still happens on their 1st card
// (see eligibleKontra); this negotiation only carries it further.

// The kontra lanes `party`/`playerId` is due to escalate now: a level>1 lane whose
// last raise came from the OTHER side. For an individual-kontra contract a defender
// may only escalate their own lane.
function _negoDueLanes(state, party, playerId) {
  const individual = isIndividualKontra(state.play.declaration)
  return Object.entries(state.play.kontra).filter(([lane, k]) => {
    if (!_negoActive(k)) return false
    if (party === 'declarer') return k.lastParty === 'defenders'
    if (k.lastParty !== 'declarer') return false
    if (individual && lane !== playerId) return false
    return true
  }).map(([lane]) => lane)
}

// Open the negotiation after trick 1 iff there is a kontra to escalate. Start with
// whichever side is due (declarer first when any lane awaits their rekontra).
function _openKontraNego(state) {
  const lanes = Object.values(state.play.kontra)
  const active = _negoActive
  if (!lanes.some(active)) return false
  const declarerDue = lanes.some((k) => active(k) && k.lastParty === 'defenders')
  const defendersDue = lanes.some((k) => active(k) && k.lastParty === 'declarer')
  const turn = declarerDue ? 'declarer' : (defendersDue ? 'defenders' : null)
  if (!turn) return false
  state.play.kontraNego = { turn, acted: {} }
  return true
}

// The lanes the given player may raise on their negotiation turn (empty if it is
// not their turn, or a defender who has already answered this round).
function kontraNegoOptions(state, playerId) {
  const nego = state.play && state.play.kontraNego
  if (!nego) return []
  const party = playerId === state.play.declarerId ? 'declarer' : 'defenders'
  if (nego.turn !== party) return []
  if (party === 'defenders' && nego.acted[playerId]) return []
  return _negoDueLanes(state, party, playerId)
}

// Who still needs to act: the declarer on a declarer turn, the not-yet-answered
// defenders on a defenders turn.
function kontraNegoPending(state) {
  const nego = state.play && state.play.kontraNego
  if (!nego) return []
  if (nego.turn === 'declarer') return [state.play.declarerId]
  return state.play.defenderIds.filter((id) => !nego.acted[id])
}

// A lane takes part in the post-trick-1 negotiation if it was raised (or an ellen
// declared) card-timed in this play, OR it carries a félkez-bidding kontra the
// declarer is due to answer: the declarer may rekontra on the opening lead or,
// failing that, here at the end of trick 1. (A carried chain the DEFENDERS let
// pass on their 1st card stays frozen.)
function _negoActive(k) {
  return !!k.playRaised || (!!k.fromBidding && k.lastParty === 'defenders')
}

function _applyNegoRaises(state, lanes, party) {
  const raised = []
  for (const lane of lanes) {
    const k = state.play.kontra[lane]
    if (!k) continue
    k.playRaised = true
    k.level *= 2 // teljes kéz play kontra doubles
    k.step = (k.step || 0) + 1
    k.lastParty = party
    raised.push(lane)
  }
  return raised
}

function _closeKontraNego(state) {
  state.play.kontraNego = null
  state.play.kontraLocked = true // kontra is fixed for the rest of the hand
  return { resolved: true, kontra: state.play.kontra }
}

// A player answers the negotiation: `lanes` are the lanes they raise (empty = mehet).
// Returns { resolved } when the negotiation ends (→ trick 2), { advanced, turn } when
// it flips to the other side, or { waiting } when the other defender still owes an
// answer.
function respondKontraNego(state, playerId, lanes) {
  const nego = state.play && state.play.kontraNego
  if (!nego) throw new Error('Nincs folyamatban kontra-egyeztetés')
  if (playerId !== state.play.declarerId && !state.play.defenderIds.includes(playerId)) {
    throw new Error('Player not in game')
  }
  const party = playerId === state.play.declarerId ? 'declarer' : 'defenders'
  if (nego.turn !== party) throw new Error('Nem a te köröd')
  if (party === 'defenders' && nego.acted[playerId]) throw new Error('Már válaszoltál')

  const allowed = new Set(_negoDueLanes(state, party, playerId))
  const list = (lanes || []).filter((l) => allowed.has(l))
  if ((lanes || []).some((l) => !allowed.has(l))) throw new Error('Ezt a kontrát most nem léptetheted')

  if (party === 'declarer') {
    const raised = _applyNegoRaises(state, list, 'declarer')
    _logEvent(state, raised.length ? { by: playerId, k: raised, nego: 1 } : { by: playerId, mehet: 1 })
    if (!raised.length) return _closeKontraNego(state) // mehet
    nego.turn = 'defenders'
    nego.acted = {}
    return { advanced: true, turn: 'defenders', raised, kontra: state.play.kontra }
  }

  // Defenders each answer independently; resolve once both have.
  nego.acted[playerId] = list
  _logEvent(state, list.length ? { by: playerId, k: list, nego: 1 } : { by: playerId, mehet: 1 })
  if (!state.play.defenderIds.every((id) => nego.acted[id])) {
    return { waiting: true, turn: 'defenders', kontra: state.play.kontra }
  }
  const union = []
  for (const id of state.play.defenderIds) {
    for (const l of nego.acted[id]) if (!union.includes(l)) union.push(l)
  }
  const raised = _applyNegoRaises(state, union, 'defenders')
  if (!raised.length) return _closeKontraNego(state) // both said mehet
  nego.turn = 'declarer'
  nego.acted = {}
  return { advanced: true, turn: 'declarer', raised, kontra: state.play.kontra }
}

// Marriages (jelentés) a player may announce right now: only on their own first
// card, and only in contracts that carry a Parti (otherwise they don't count).
function marriageOptionsFor(state, playerId) {
  if (!state.play || state.phase !== 'PLAYING') return []
  if (state.play.cardsPlayed[playerId] !== 0) return []
  if (!state.play.declaration.hasParti) return []
  return availableMarriages(state.hands[playerId])
}

// The kontra lanes the given player may double right now (component keys, or
// their own defender line for an individual-kontra contract).
function eligibleKontra(state, playerId) {
  if (!state.play || state.phase !== 'PLAYING') return []
  if (state.play.kontraNego || state.play.kontraLocked) return []
  const player = state.players.find((p) => p.id === playerId)
  const { currentTrick } = state.play
  const expectedSeat = (currentTrick.leaderSeat + currentTrick.cards.length) % HAND_N
  if (!player || player.handSeat !== expectedSeat) return []
  const party = playerId === state.play.declarerId ? 'declarer' : 'defenders'
  const myCardNum = state.play.cardsPlayed[playerId] + 1
  if (myCardNum !== 1) return []
  return Object.keys(state.play.kontra).filter((lane) => _cardKontraDue(state, playerId, lane, party))
}

// Teljes kéz: the NEXT kontra step of each lane (kontra, or — for a chain carried
// over from the félkez bidding — rekontra / szubkontra / …) is made card-timed, on
// the 1st card of whichever side is due (defenders on a fresh lane or after a
// declarer raise; the declarer — on the opening lead — after a defender raise).
// Only one card-timed step per lane (`playRaised`); everything after it is the
// post-trick-1 negotiation. A lane the due side lets pass stays frozen.
function _cardKontraDue(state, playerId, lane, party) {
  const k = state.play.kontra[lane]
  if (!k || k.playRaised) return false
  if (k.ellen && !k.lastParty) return false
  const due = k.lastParty === 'defenders' ? 'declarer' : 'defenders'
  return due === party && _playLaneOk(state, playerId, lane, party)
}

// Ellen mondások a defender may DECLARE right now during play: on their first card
// (the same window as their initial kontra), in a trump contract, for a component the
// declarer did not bid. Never offered to the declarer.
function eligibleEllen(state, playerId) {
  if (!state.play || state.phase !== 'PLAYING') return []
  if (state.play.kontraNego || state.play.kontraLocked) return []
  if (playerId === state.play.declarerId) return []
  if (state.play.cardsPlayed[playerId] !== 0) return [] // first card only
  const player = state.players.find((p) => p.id === playerId)
  const { currentTrick } = state.play
  const expectedSeat = (currentTrick.leaderSeat + currentTrick.cards.length) % HAND_N
  if (!player || player.handSeat !== expectedSeat) return []
  return _availableEllenLanes(state, state.play.declaration, state.play.kontra)
}

// k-th redeal multiplier: dupla → 2^k (2, 4, 8, …); tripla → k-th odd prime
// (3, 5, 7, 11, 13, …).
function _redealMultiplierFor(k, double) {
  if (k <= 0) return 1
  if (double) return 2 ** k
  let n = 1
  let found = 0
  while (found < k) {
    n += 2
    let prime = true
    for (let d = 3; d * d <= n; d += 2) if (n % d === 0) { prime = false; break }
    if (prime) found++
  }
  return n
}

function prepareNextRound(state) {
  state.round++
  state.dealerIndex = (state.dealerIndex + 1) % state.players.length
  state.talon = []
  state.reserve = []
  state.redealMultiplier = 1
  state.redealCount = 0
  state.felkezesReveal = null
  state.felkezesFives = null
  state.talonInHand = null
  state.hands = {}
  state.bidding = null
  state.play = null
  state.roundResult = null
  state.hideHandThisHand = {} // the per-hand toggle lasts one hand
  state.phase = 'DEALING'
}

// ── Snapshots ──────────────────────────────────────────────────────────────────

// Bidding info safe to broadcast — the concrete minor trump stays hidden.
function biddingSnapshot(state) {
  const b = state.bidding
  const currentBidder = _seatToPlayer(state, b.currentBidderSeat)
  return {
    currentBidderId: currentBidder ? currentBidder.id : null,
    phase: b.phase,
    mode: b.mode,
    redealMultiplier: state.redealMultiplier || 1,
    kontra: b.kontra || {}, // per-lane bidding kontra (client derives eligible options)
    mandatoryBetli: !!b.mandatoryBetli, // defenders must kontra/outbid this betli
    // Latest bidding action + a monotonic length so clients can flash a banner
    // for each declare/kontra exactly once (dedup on historyLen).
    historyLen: b.history.length,
    lastAction: b.history.length ? b.history[b.history.length - 1] : null,
    // The last few actions, for when one move adds several (a kötelező betli
    // kontra also kontras for the other defender): the client flashes each new one.
    recentActions: b.history.slice(-4),
    currentHighBid: b.currentHighBid
      ? { playerId: b.currentHighBid.playerId, round: b.currentHighBid.round, declaration: publicDeclaration(b.currentHighBid.declaration) }
      : null,
  }
}

// A declaration without the concrete minor trump (still hidden during bidding).
function publicDeclaration(decl) {
  return {
    components: decl.components,
    scoring: decl.scoring,
    hasParti: decl.hasParti,
    color: decl.color,
    isNoTrump: decl.isNoTrump,
    open: decl.open,
    // Concrete in félkezes (named at declaration); null while a minor trump is
    // still hidden in normal bidding; piros for red.
    trumpSuit: decl.trumpSuit,
    hozam: decl.hozam || [], // hozámondott add-ons (score ×2), for display/value
    label: declarationLabel(decl),
  }
}

function handCounts(state) {
  const counts = {}
  state.players.forEach((p) => { counts[p.id] = (state.hands[p.id] || []).length })
  return counts
}

module.exports = {
  publicMarriages,
  replayStartHands,
  isHandHidden, sitterVisibleIds, sitterView, setHandHidden, handVisibilityFor,
  createGameState,
  randomizeSeating,
  settingsEditable,
  applyTableSettings,
  checkFirstLead,
  checkPlayCard,
  drawInfo,
  applyDeal,
  applyBidDiscard,
  applyDeclare,
  applyRob,
  applyBidPass,
  applyFirstLead,
  applyKontra,
  respondKontraNego,
  kontraNegoOptions,
  kontraNegoPending,
  applyBiddingKontra,
  biddingKontraOptions,
  applyPlayCard,
  autoPlayCard,
  startClaim,
  respondClaim,
  applyConcede,
  startConcede,
  respondConcede,
  decideConcede,
  applyRoundEnd,
  startBuli,
  commitBuliSettlement,
  buliSnapshot,
  prepareNextRound,
  availableMarriages,
  marriageOptionsFor,
  eligibleKontra,
  eligibleEllen,
  biddingSnapshot,
  publicDeclaration,
  handCounts,
  _getLegalCardIds,
}
