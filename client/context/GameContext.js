import { createContext, useContext, useReducer } from 'react'
import { declarationLabel, componentLabel, kontraLevelName, isIndividualKontra, hozamSaying, hozamLabels } from '../lib/bids'
import { SUIT_NAMES } from '../lib/cards'
import { tr } from '../lib/i18n'
import { DEFAULT_CURRENCY, fmtMoney } from '../lib/currency'

const GameContext = createContext(null)

// Resolve a player's display name from state ("Te" for the local player).
function nameOf(state, id) {
  if (id === state.myPlayerId) return tr('Te')
  return state.players.find((p) => p.id === id)?.name || tr('Valaki')
}

// "<Name> <third-person verb>" — or, for me, the second-person form on its own
// ("Passzoltál", not "Te passzolt").
function said(state, id, third, second) {
  return id === state.myPlayerId ? tr(second) : `${nameOf(state, id)} ${tr(third)}`
}

const ELLEN_LANE_LABELS = { ellen_ulti: 'Ellen ulti', ellen_negy_asz: 'Ellen négy ász' }

// Individual-kontra lanes (betli / nt-durchmars) are defender ids, but a kontra on
// them reads like a normal kontra of the contract — no per-defender names.
function laneLabels(decl, lanes) {
  if (decl && isIndividualKontra(decl)) return componentLabel(decl.scoring[0])
  return lanes.map((l) => componentLabel(l)).join(', ')
}

// Public jelentés text hides the suit — only the value (20/40) is announced.
function marriageText(marriages) {
  return (marriages || []).map((m) => `${m.value}`).join(', ')
}

// Append a transient toast to the announcement queue. Returns the fields to
// merge into the next state (keeps `announceSeq` monotonic for stable keys).
// `playerId` + `bubble`: shown as a short speech bubble at that player's seat
// instead of the central plaque.
function announce(state, text, kind, playerId = null, bubble = null) {
  const id = state.announceSeq + 1
  // A seat's saying during play (kontra, jelentés, mehet…) stays up until the
  // trick it belongs to has been swept off (see PLAY_TURN_START), instead of
  // the usual few seconds. Between tricks that is the next trick.
  const untilTrick = playerId && bubble && kind !== 'chat' && state.phase === 'PLAYING' ? state.completedTricks.length : null
  return { announceSeq: id, announcements: [...state.announcements, { id, text, kind, playerId, bubble, untilTrick }] }
}

// Drop trick-bound bubbles whose trick is over.
const pruneTrickBubbles = (list, tricksDone) =>
  list.some((a) => a.untilTrick != null && a.untilTrick < tricksDone)
    ? list.filter((a) => a.untilTrick == null || a.untilTrick >= tricksDone)
    : list

const initialState = {
  roomCode: null,
  chat: [], // table chat [{ id, playerId, name, text, ts }] (server keeps the last 100)
  chatOpen: false,
  chatUnread: 0,
  myPlayerId: null,
  mySeat: null,
  myHand: [],
  players: [],
  phase: 'LOBBY',
  dealerIndex: null,
  draw: null, // { order:[{id,name,seatIndex}], firstDealerId, firstBidderId } — first-hand seat/dealer reveal
  handCounts: {},
  talonCardIds: [], // ids of the two cards I just picked up from the talon
  // House rules
  options: null, // { felkezes, buli:{on,handsPerBuli,premium}, kotelezo:{on,ultiPenalty,betliPenalty}, stake }
  buli: null, // buli progress/standings (buli mode)
  declaredScores: {}, // pid -> declarer-only cumulative points (buli mode)
  sidePairs: {}, // individual-kontra side-ledger "a|b" -> amount a owes b (buli mode)
  // Bidding
  currentTurnId: null,
  biddingPhase: null, // 'BID' | 'DISCARD' | 'DECLARE' | 'ROB_OFFER' | 'POST_DEAL_DISCARD' | 'DONE'
  biddingMode: null, // 'felkezes' | 'normal'
  currentHighBid: null, // { playerId, declaration }
  redealMultiplier: 1, // félkezes: ×2 per all-pass redeal
  biddingKontra: {}, // félkezes per-lane bidding kontra: { [lane]: { level, lastParty } }
  pendingBidKontra: [], // lanes staged to kontra on my bidding turn
  mandatoryBetli: false, // félkez: defenders must kontra/outbid the standing betli
  // Play
  declaration: null, // public declaration once bidding resolves
  declarerId: null,
  trumpSuit: null, // revealed at the opening lead
  pendingTrump: null, // declarer's chosen minor trump before leading (normal contracts)
  announcedMarriages: [],
  felkezesBid: false, // was the winning bid made in the 5-card round (×4)? drives info-bar stake
  kontra: {}, // component -> { level, lastParty }
  kontraOptions: [], // components I may double right now
  ellenOptions: [], // ellen mondások I (a defender) may declare with my first card
  talonTaken: null, // { byId, cards } — someone picked up the talon I put down (bidding only)
  pendingKontra: [], // components I've staged to double / ellen lanes to declare with my next card
  kontraNego: null, // { turn:'declarer'|'defenders', pending:[ids] } post-trick-1 negotiation
  kontraNegoStaged: [], // lanes I've toggled to raise on my negotiation turn
  pendingDiscard: [], // cards staged to discard (combined discard+declare)
  pendingHozam: [], // félkez winner's hozámondás add-on components (POST_DEAL_DISCARD)
  marriageOptions: [], // suits I may announce right now (my first card)
  pendingMarriages: [], // suits I've toggled to announce with my next card
  marriagesByPlayer: {}, // playerId -> [{suit,value}]
  needsOpeningLead: false,
  revealedHand: null,
  history: [], // points history: hands + buli settlements (server-built)
  myTalon: null, // declarer only: the 2 talon cards they put down (viewable in play)
  revealedHands: null, // terített: { playerId -> [cards] } all hands, updated as cards are played
  sittingOutId: null, // 4 players: who sits this hand out (the dealer)
  sitterHidden: {}, // I sit out: { playerId: true } for hands hidden from me (card backs only)
  myHandVisibility: null, // I play in a 4-player hand: { hidden, byDefault } — can the sitter see my cards?
  felkezesReveal: null, // { playerId, cards } — required-ulti 5-card reveal
  claim: null, // { declarerId } while a "nincs több ütés" claim awaits defender votes
  claimVote: null, // this player's own vote ('yes' | 'no') on a pending claim
  concede: null, // { stage:'defenders'|'declarer', declarerId } during a parti bedobás negotiation
  concedeVote: null, // this defender's own choice ('ok' | 'hundred')
  currentTrick: [],
  completedTricks: [], // [{ winnerId, cards }]
  lastTrickWinnerId: null,
  legalCardIds: [],
  scores: {},
  roundResult: null,
  readyState: null,
  announcements: [], // transient toasts: [{ id, text, kind, playerId?, bubble? }]
  lastBids: {}, // bidding: each player's latest action, shown at their seat
  announceSeq: 0,
  lastBidSeq: 0, // bidding.history length already flashed (dedup for per-bid banners)
  closedIds: [], // players who closed the game from Elszámolás (no further buli)
  error: null,
}

// Build the toast fields for a single bidding-history action. Every action gets a
// banner (declare / pass / rob / kontra), in both the félkez and normal rounds.
// `decl` is the standing declaration, needed to label individual-kontra lanes.
function bidActionToast(state, entry, decl, kontra) {
  if (!entry) return null
  const who = nameOf(state, entry.playerId)
  if (entry.action === 'declare') {
    return { text: `${said(state, entry.playerId, 'bemondta', 'Bemondtad')}: ${entry.label}`, kind: 'contract', bubble: entry.label }
  }
  if (entry.action === 'pass') {
    return { text: said(state, entry.playerId, 'passzolt', 'Passzoltál'), kind: 'pass', bubble: tr('Passz') }
  }
  if (entry.action === 'hozam' && entry.components?.length) {
    return hozamToast(state, entry)
  }
  if (entry.action === 'rob') {
    return { text: said(state, entry.playerId, 'felvette a talont', 'Felvetted a talont'), kind: 'contract', bubble: 'Felveszem a talont' }
  }
  if (entry.action === 'kontra' && entry.components?.length) {
    // A fresh ellen mondás is a saying ("bemondta"), not a kontra.
    const kmap = kontra || {} // the UPDATED bidding kontra map (after this action)
    const isNewEllen = (l) => ELLEN_LANE_LABELS[l] && !((kmap[l]?.step || 0) > 0)
    const ellen = entry.components.filter(isNewEllen)
    const rest = entry.components.filter((l) => !isNewEllen(l))
    const parts = []
    if (ellen.length) parts.push(`${said(state, entry.playerId, 'bemondta', 'Bemondtad')}: ${ellen.map((l) => ELLEN_LANE_LABELS[l]).join(', ')}`)
    if (rest.length) parts.push(`${who} — Kontra: ${laneLabels(decl, rest)}`)
    const bubble = [
      ellen.length ? `${tr('Bemondom')}: ${ellen.map((l) => ELLEN_LANE_LABELS[l]).join(', ')}` : '',
      rest.length ? `Kontra: ${laneLabels(decl, rest)}` : '',
    ].filter(Boolean).join(' · ')
    return { text: parts.join(' · '), kind: 'kontra', bubble }
  }
  return null
}

// The félkez winner added sayings as they set their talon (hozámondás).
function hozamToast(state, entry) {
  return {
    text: `${said(state, entry.playerId, 'hozzámondott', 'Hozzámondtál')}: ${hozamLabels(entry.components, entry.open)}`,
    kind: 'contract',
    bubble: hozamSaying(entry.components, entry.open),
  }
}

function resetForNewRound(state) {
  return {
    ...state,
    phase: 'BIDDING',
    currentTrick: [],
    completedTricks: [],
    lastTrickWinnerId: null,
    roundResult: null,
    legalCardIds: [],
    currentTurnId: null,
    biddingPhase: null,
    currentHighBid: null,
    declaration: null,
    declarerId: null,
    felkezesBid: false,
    trumpSuit: null,
    pendingTrump: null,
    announcedMarriages: [],
    kontra: {},
    kontraOptions: [],
    ellenOptions: [],
    talonTaken: null,
    pendingKontra: [],
    kontraNego: null,
    kontraNegoStaged: [],
    lastBidSeq: 0,
    lastBids: {},
    biddingKontra: {},
    pendingBidKontra: [],
    pendingDiscard: [],
    pendingHozam: [],
    marriageOptions: [],
    pendingMarriages: [],
    marriagesByPlayer: {},
    needsOpeningLead: false,
    revealedHand: null,
    myTalon: null,
    handOver: false,
    revealedHands: null,
    sitterHidden: {},
    myHandVisibility: null,
    felkezesReveal: null,
    claim: null,
    claimVote: null,
    concede: null,
    concedeVote: null,
    readyState: null,
    announcements: [],
    talonCardIds: [],
  }
}

function gameReducer(state, action) {
  switch (action.type) {
    case 'ROOM_CREATED':
    case 'ROOM_JOINED':
      return {
        ...state,
        roomCode: action.roomCode,
        myPlayerId: action.playerId,
        mySeat: action.seat,
        players: action.players,
        options: action.options || state.options,
        phase: 'LOBBY',
      }

    case 'RESYNC':
      // Back in a room after a refresh / reconnect: the server's snapshot
      // replaces everything (field names match this state).
      return {
        ...resetForNewRound(initialState),
        ...action.snapshot,
        announcements: [],
        announceSeq: state.announceSeq,
        draw: null,
        error: null,
        chat: action.snapshot.chat || [],
        chatOpen: state.chatOpen,
        chatUnread: 0,
      }

    case 'CHAT_MESSAGE': {
      const m = action.message
      if (state.chat.some((x) => x.id === m.id)) return state
      const mine = m.playerId === state.myPlayerId
      return {
        ...state,
        chat: [...state.chat, m].slice(-100),
        // Unread only counts where the log isn't on screen (the lobby shows it inline).
        chatUnread: state.chatOpen || mine || state.phase === 'LOBBY' ? state.chatUnread : state.chatUnread + 1,
        // Also a speech bubble at the sender's seat (timed, never trick-bound).
        ...announce(state, `${m.name}: ${m.text}`, 'chat', m.playerId, m.text.length > 60 ? m.text.slice(0, 58) + '…' : m.text),
      }
    }

    case 'CHAT_TOGGLE': {
      const open = action.open ?? !state.chatOpen
      return { ...state, chatOpen: open, chatUnread: open ? 0 : state.chatUnread }
    }

    case 'ROOM_PLAYER_JOINED':
      return { ...state, players: action.players }

    case 'SITTER_HAND': {
      // 4 players: I'm sitting out and watch the active hands. `hand: null` =
      // the player hides it from me (the server sends no cards then).
      const revealedHands = { ...(state.revealedHands || {}) }
      const sitterHidden = { ...state.sitterHidden }
      if (action.hand) { revealedHands[action.playerId] = action.hand; delete sitterHidden[action.playerId] }
      else { delete revealedHands[action.playerId]; sitterHidden[action.playerId] = true }
      return { ...state, revealedHands, sitterHidden }
    }

    case 'HAND_VISIBILITY':
      return { ...state, myHandVisibility: action.visibility || null }

    case 'GAME_STARTED':
      return {
        ...resetForNewRound(state),
        sittingOutId: action.sittingOutId || null,
        history: action.history || state.history,
        dealerIndex: action.dealerIndex,
        draw: action.draw || null, // set only on the first deal; null on later deals
        players: action.players || state.players,
        options: action.options || state.options,
        buli: action.buli !== undefined ? action.buli : state.buli,
        declaredScores: action.declaredScores || state.declaredScores,
        sidePairs: action.sidePairs || state.sidePairs,
      }

    case 'DRAW_DISMISS':
      return { ...state, draw: null }

    case 'HAND_DEALT':
      return { ...state, myHand: action.hand }

    case 'TALON_TAKEN':
      return { ...state, talonTaken: { byId: action.byId, cards: action.cards || [] } }

    case 'TALON_TAKEN_DISMISS':
      return { ...state, talonTaken: null }

    case 'TALON_HELD':
      return { ...state, talonCardIds: action.cardIds || [] }

    case 'BID_STATE': {
      // Flash a banner for each new bidding action (declare/kontra) exactly once.
      // One move can add several (a kötelező betli kontra also kontras for the
      // other defender), so walk the recent ones past what was already shown.
      let toasted = state
      const recent = action.recentActions || (action.lastAction ? [action.lastAction] : [])
      const firstIdx = (action.historyLen || 0) - recent.length // history index of recent[0]
      recent.forEach((a, i) => {
        if (firstIdx + i < state.lastBidSeq) return
        const t = bidActionToast(toasted, a, action.currentHighBid?.declaration, action.kontra)
        if (!t) return
        toasted = {
          ...toasted,
          ...announce(toasted, t.text, t.kind, a.playerId, t.bubble),
          lastBids: { ...(toasted.lastBids || {}), [a.playerId]: { text: t.bubble, kind: t.kind } },
        }
      })
      const bidToast = toasted === state ? {} : {
        announceSeq: toasted.announceSeq, announcements: toasted.announcements, lastBids: toasted.lastBids,
      }
      // Kötelező betli: as a defender whose own line is still ×1 I must kontra
      // (or outbid), so my kontra comes pre-selected — one press of Kontrázok.
      const myLane = action.kontra && action.kontra[state.myPlayerId]
      const mustKontraMine = !!action.mandatoryBetli && action.phase === 'BID' &&
        action.currentBidderId === state.myPlayerId && action.currentHighBid &&
        action.currentHighBid.playerId !== state.myPlayerId && myLane && myLane.level <= 1
      return {
        ...state,
        ...bidToast,
        lastBidSeq: action.historyLen ?? state.lastBidSeq,
        currentTurnId: action.currentBidderId,
        biddingPhase: action.phase,
        biddingMode: action.mode || state.biddingMode,
        currentHighBid: action.currentHighBid,
        redealMultiplier: action.redealMultiplier || 1,
        biddingKontra: action.kontra || {}, // per-lane: { [lane]: { level, lastParty } }
        mandatoryBetli: !!action.mandatoryBetli,
        pendingBidKontra: mustKontraMine ? [state.myPlayerId] : [], // reset staged picks on any state change
        // Keep the discard selection only while a discard is in progress.
        pendingDiscard: (action.phase === 'DISCARD' || action.phase === 'POST_DEAL_DISCARD') ? state.pendingDiscard : [],
        pendingHozam: action.phase === 'POST_DEAL_DISCARD' ? state.pendingHozam : [],
        handCounts: action.handCounts || state.handCounts,
      }
    }

    case 'FELKEZES_REDEAL':
      return { ...state, felkezesReveal: null, ...announce(state, tr('Új osztás — a leosztás értéke most ×{n}', { n: action.multiplier }), 'contract') }

    case 'BID_RESOLVED': {
      // A hozámondás made with the closing discard is announced first.
      const h = action.hozam && action.hozam.components?.length ? hozamToast(state, action.hozam) : null
      const withHozam = h ? { ...state, ...announce(state, h.text, h.kind, action.hozam.playerId, h.bubble) } : state
      return {
        ...withHozam,
        talonTaken: null, // bidding is over
        phase: 'PLAYING',
        biddingPhase: 'DONE',
        declaration: action.declaration,
        declarerId: action.declarerId,
        felkezesBid: !!action.felkezesBid,
        trumpSuit: action.declaration?.trumpSuit || null,
        ...announce(
          withHozam,
          `${said(state, action.declarerId, 'bemondta', 'Bemondtad')}: ${declarationLabel(action.declaration)}`,
          'contract',
        ),
      }
    }

    case 'DECLARER_TRUMP': {
      // Trump was hidden during a normal declaration; announce when it's revealed.
      const reveal = action.trumpSuit && !state.trumpSuit
      return {
        ...state,
        trumpSuit: action.trumpSuit,
        ...(reveal ? announce(state, `${tr('Adu')}: ${SUIT_NAMES[action.trumpSuit]}`, 'trump') : {}),
      }
    }

    case 'DECLARER_MARRIAGES':
      return {
        ...state,
        announcedMarriages: action.announcedMarriages,
        marriagesByPlayer: { ...state.marriagesByPlayer, [state.declarerId]: action.announcedMarriages },
        ...(action.announcedMarriages?.length
          ? announce(state, `${said(state, state.declarerId, 'jelentett', 'Jelentettél')}: ${marriageText(action.announcedMarriages)}`, 'marriage', state.declarerId, `${tr('Jelentés')}: ${marriageText(action.announcedMarriages)}`)
          : {}),
      }

    case 'MARRIAGE_ANNOUNCED':
      return {
        ...state,
        marriagesByPlayer: { ...state.marriagesByPlayer, [action.playerId]: action.marriages },
        ...(action.marriages?.length
          ? announce(state, `${said(state, action.playerId, 'jelentett', 'Jelentettél')}: ${marriageText(action.marriages)}`, 'marriage', action.playerId, `${tr('Jelentés')}: ${marriageText(action.marriages)}`)
          : {}),
      }

    case 'TOGGLE_MARRIAGE':
      return {
        ...state,
        pendingMarriages: state.pendingMarriages.includes(action.suit)
          ? state.pendingMarriages.filter((s) => s !== action.suit)
          : [...state.pendingMarriages, action.suit],
      }

    case 'SET_TRUMP_CHOICE':
      return { ...state, pendingTrump: action.suit }

    case 'TOGGLE_KONTRA':
      return {
        ...state,
        pendingKontra: state.pendingKontra.includes(action.component)
          ? state.pendingKontra.filter((c) => c !== action.component)
          : [...state.pendingKontra, action.component],
      }

    case 'TOGGLE_BID_KONTRA':
      return {
        ...state,
        pendingBidKontra: state.pendingBidKontra.includes(action.component)
          ? state.pendingBidKontra.filter((c) => c !== action.component)
          : [...state.pendingBidKontra, action.component],
      }

    case 'TOGGLE_DISCARD':
      return {
        ...state,
        pendingDiscard: state.pendingDiscard.includes(action.cardId)
          ? state.pendingDiscard.filter((id) => id !== action.cardId)
          : state.pendingDiscard.length < 2 ? [...state.pendingDiscard, action.cardId] : state.pendingDiscard,
      }

    case 'TOGGLE_HOZAM':
      return {
        ...state,
        pendingHozam: state.pendingHozam.includes(action.component)
          ? state.pendingHozam.filter((c) => c !== action.component)
          : [...state.pendingHozam, action.component],
      }

    case 'KONTRA_UPDATED': {
      const raised = action.raised || []
      let toast = {}
      if (raised.length) {
        // Name by step (Kontra/Rekontra/…), not the multiplier.
        const step = action.kontra?.[raised[0]]?.step || 1
        // A freshly declared ellen mondás (step 0) reads as a saying, not a kontra.
        const isNewEllen = (l) => ELLEN_LANE_LABELS[l] && !((action.kontra?.[l]?.step || 0) > 0)
        const ellen = raised.filter(isNewEllen)
        const rest = raised.filter((l) => !isNewEllen(l))
        const parts = []
        const bubble = []
        if (ellen.length) {
          parts.push(`${said(state, action.byId, 'bemondta', 'Bemondtad')}: ${ellen.map((l) => ELLEN_LANE_LABELS[l]).join(', ')}`)
          bubble.push(`${tr('Bemondom')}: ${ellen.map((l) => ELLEN_LANE_LABELS[l]).join(', ')}`)
        }
        if (rest.length) {
          const restStep = action.kontra?.[rest[0]]?.step || 1
          parts.push(`${nameOf(state, action.byId)} — ${kontraLevelName(2 ** restStep)}: ${laneLabels(state.declaration, rest)}`)
          bubble.push(`${kontraLevelName(2 ** restStep)}: ${laneLabels(state.declaration, rest)}`)
        }
        toast = announce(state, parts.join(' · '), 'kontra', action.byId || null, action.byId ? bubble.join(' · ') : null)
      }
      return { ...state, kontra: action.kontra, ...toast }
    }

    case 'KONTRA_NEGO':
      // Post-trick-1 negotiation state; turn=null means it resolved (→ trick 2).
      return {
        ...state,
        kontraNego: action.turn ? { turn: action.turn, pending: action.pending || [] } : null,
        kontra: action.kontra || state.kontra,
        kontraNegoStaged: [], // clear staged picks whenever the negotiation state changes
      }

    case 'KONTRA_MEHET':
      // Post-trick-1 negotiation: a player let the kontra stand.
      return { ...state, ...announce(state, `${said(state, action.byId, 'azt mondta: mehet', 'Mehet')}`, 'pass', action.byId, 'Mehet') }

    case 'TOGGLE_KONTRA_NEGO':
      return {
        ...state,
        kontraNegoStaged: state.kontraNegoStaged.includes(action.lane)
          ? state.kontraNegoStaged.filter((l) => l !== action.lane)
          : [...state.kontraNegoStaged, action.lane],
      }

    case 'DISMISS_ANNOUNCEMENT':
      return { ...state, announcements: state.announcements.filter((a) => a.id !== action.id) }

    case 'PLAY_TURN_START':
      return {
        ...state,
        currentTurnId: action.currentPlayerId,
        lastTrickWinnerId: null,
        // A finished trick has already swept off the table: clear it now. Kept,
        // it would pop back in (the sweep animation is tied to lastTrickWinnerId)
        // until the next card replaced it.
        currentTrick: state.currentTrick.length >= 3 ? [] : state.currentTrick,
        announcements: pruneTrickBubbles(state.announcements, state.completedTricks.length),
        needsOpeningLead: action.currentPlayerId === state.myPlayerId ? !!action.needsOpeningLead : false,
        kontraOptions: action.currentPlayerId === state.myPlayerId ? (action.kontraOptions || []) : [],
        ellenOptions: action.currentPlayerId === state.myPlayerId ? (action.ellenOptions || []) : [],
        pendingKontra: [],
        marriageOptions: action.currentPlayerId === state.myPlayerId ? (action.marriageOptions || []) : [],
        // Marriages are announced by default; the player opts out per suit.
        pendingMarriages: action.currentPlayerId === state.myPlayerId ? (action.marriageOptions || []) : [],
        kontra: action.kontra || state.kontra,
        trumpSuit: action.trumpSuit ?? state.trumpSuit,
        legalCardIds: action.currentPlayerId === state.myPlayerId ? action.legalCardIds : [],
      }

    case 'CARD_PLAYED':
      return {
        ...state,
        currentTrick: action.trickSoFar,
        handCounts: action.handCounts || state.handCounts,
        myHand:
          action.playerId === state.myPlayerId
            ? state.myHand.filter((c) => c.id !== action.card.id)
            : state.myHand,
        legalCardIds: [],
        kontraOptions: [],
        ellenOptions: [],
        pendingKontra: [],
        marriageOptions: [],
        pendingMarriages: [],
        needsOpeningLead: false,
        // Terített reveal: drop the just-played card from the shown hand.
        revealedHands: state.revealedHands
          ? {
              ...state.revealedHands,
              [action.playerId]: (state.revealedHands[action.playerId] || []).filter((c) => c.id !== action.card.id),
            }
          : state.revealedHands,
      }

    case 'TRICK_COMPLETED':
      return {
        ...state,
        completedTricks: [...state.completedTricks, { winnerId: action.winnerId, cards: action.cards || [] }],
        lastTrickWinnerId: action.winnerId,
        handOver: !!action.handOver,
      }

    case 'DECLARER_REVEALED':
      return { ...state, revealedHand: action.hand }

    case 'TALON_INFO':
      return { ...state, myTalon: action.cards || null }

    case 'HANDS_REVEALED':
      return { ...state, revealedHands: action.hands || null }

    case 'FELKEZES_REVEAL':
      return { ...state, felkezesReveal: action.cards ? { playerId: action.playerId, cards: action.cards } : null }

    case 'CLAIM_PENDING':
      return { ...state, claim: { declarerId: action.declarerId, kind: action.kind || 'all' }, claimVote: null }

    case 'SET_CLAIM_VOTE':
      return { ...state, claimVote: action.vote }

    case 'CONCEDE_PENDING':
      return {
        ...state,
        concede: {
          stage: action.stage, declarerId: action.declarerId,
          options: action.options || { hundred: true, ellen: false }, // what defenders may demand
          demands: action.demands || null, // declarer stage: what was demanded
        },
        // reset my vote when a fresh defender round opens; keep it once we move on
        concedeVote: action.stage === 'defenders' ? null : state.concedeVote,
      }

    case 'SET_CONCEDE_VOTE':
      return { ...state, concedeVote: action.vote }

    case 'CONCEDE_CANCELLED':
      // Declarer chose "lejátszom" — drop the negotiation, play continues.
      return {
        ...state,
        concede: null,
        concedeVote: null,
        ...announce(state, tr('A felvevő mégis lejátssza a leosztást'), 'kontra'),
      }

    case 'CLAIM_RESULT':
      // Accepted → round:completed follows. Rejected → drop the claim; the
      // reveal is withdrawn and play continues.
      return action.accepted
        ? { ...state, claim: null, claimVote: null }
        : {
            ...state,
            claim: null,
            claimVote: null,
            revealedHand: null,
            ...announce(state, tr('A felvevő kérését elutasították'), 'kontra'),
          }

    case 'ROUND_COMPLETED':
      return {
        ...state,
        phase: 'SCORING',
        announcements: state.announcements.filter((a) => a.untilTrick == null),
        roundResult: action.result,
        scores: action.scores,
        history: action.history || state.history,
        declaredScores: action.declaredScores || state.declaredScores,
        sidePairs: action.sidePairs || state.sidePairs,
        buli: action.buli || state.buli,
        claim: null,
        concede: null,
        concedeVote: null,
        kontraNego: null,
        kontraNegoStaged: [],
        currentTrick: [],
        revealedHands: null,
        readyState: null,
      }

    case 'BULI_COMPLETED':
      return {
        ...state,
        phase: 'BULI_OVER',
        buli: action.buli,
        history: action.history || state.history,
        declaredScores: action.declaredScores || state.declaredScores,
        sidePairs: action.sidePairs || state.sidePairs,
        readyState: null,
      }

    case 'TABLE_SETTINGS': {
      // The host changed the table settings (stake, dupla / tripla, Négy ász).
      const o = action.options || state.options
      const changed = action.changed || []
      const parts = []
      if (changed.includes('stake') || changed.includes('currency')) parts.push(`${tr('Tét')}: ${fmtMoney(o.stake, o.currency || DEFAULT_CURRENCY)} ${tr('/ pont')}`)
      if (changed.includes('redealDouble')) parts.push(o.redealDouble === false ? tr('Újraosztás: tripla (×3, ×5, ×7…)') : tr('Újraosztás: dupla (×2, ×4, ×8…)'))
      if (changed.includes('fourAces')) parts.push(o.fourAces === false ? tr('Négy ász kikapcsolva') : tr('Négy ász bemondható'))
      const next = { ...state, options: o }
      return parts.length ? { ...next, ...announce(next, `${tr('Új beállítások')}: ${parts.join(' · ')}`, 'settings') } : next
    }

    case 'GAME_CLOSED':
      return { ...state, closedIds: action.closedIds || [], players: action.players || state.players, readyState: null }

    case 'LEFT_GAME':
      // The host closed the table — back to a clean slate for the start screen.
      return { ...initialState }

    case 'ROUND_READY':
      return { ...state, readyState: { readyCount: action.readyCount, total: action.total } }

    case 'ERROR':
      return { ...state, error: action.message }

    case 'CLEAR_ERROR':
      return { ...state, error: null }

    default:
      return state
  }
}

export function GameProvider({ children }) {
  const [state, dispatch] = useReducer(gameReducer, initialState)
  return <GameContext.Provider value={{ state, dispatch }}>{children}</GameContext.Provider>
}

export function useGame() {
  return useContext(GameContext)
}
