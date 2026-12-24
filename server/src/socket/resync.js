// Full client-state snapshot for a player returning to a room (refresh,
// reconnect, another device). Field names match the client GameContext state,
// which merges it in with the RESYNC action. Only what this player may see.
const {
  buliSnapshot, biddingSnapshot, publicDeclaration, publicMarriages, handCounts, sitterView,
  handVisibilityFor, isHandHidden,
  kontraNegoPending,
} = require('../game/GameState')

function resyncSnapshot(state, pid) {
  const me = state.players.find((p) => p.id === pid)
  const snap = {
    roomCode: state.roomCode,
    chat: state.chat || [], // table chat history (see game/chat.js)
    myPlayerId: pid,
    mySeat: me ? me.seatIndex : null,
    players: state.players,
    options: state.options,
    phase: state.phase,
    dealerIndex: state.dealerIndex,
    sittingOutId: state.sittingOutId || null,
    buli: buliSnapshot(state),
    declaredScores: state.declaredScores,
    sidePairs: state.sidePairs,
    scores: state.scores,
    history: state.history || [],
    closedIds: state.closedIds || [],
  }
  if (state.phase === 'LOBBY') return snap

  snap.myHand = (state.hands && state.hands[pid]) || []
  snap.handCounts = handCounts(state)
  snap.talonCardIds = state.talonInHand && state.talonInHand.playerId === pid ? state.talonInHand.cardIds : []
  snap.felkezesReveal = state.felkezesReveal || null
  snap.redealMultiplier = state.redealMultiplier || 1

  // 4 players: the sitter sees the active hands that aren't hidden (none if the
  // host switched the sitter view off); hidden ones are listed, cards withheld.
  let revealed = null
  snap.sitterHidden = {}
  if (state.sittingOutId === pid && state.options.sitterView) {
    revealed = sitterView(state)
    for (const p of state.players) {
      if (p.handSeat != null && isHandHidden(state, p.id)) snap.sitterHidden[p.id] = true
    }
  }
  snap.myHandVisibility = handVisibilityFor(state, pid)

  if (state.bidding) {
    const b = biddingSnapshot(state)
    Object.assign(snap, {
      biddingPhase: b.phase,
      biddingMode: b.mode,
      currentHighBid: b.currentHighBid,
      biddingKontra: b.kontra,
      mandatoryBetli: b.mandatoryBetli,
      lastBidSeq: b.historyLen, // don't re-flash old bidding banners
      currentTurnId: state.phase === 'BIDDING' ? b.currentBidderId : null,
    })
    // My talon was picked up by someone else (shown to me until bidding ends).
    const flash = state.phase === 'BIDDING' && state.bidding.talonFlash && state.bidding.talonFlash[pid]
    snap.talonTaken = flash ? { byId: flash.byId, cards: flash.cards } : null
  }

  const play = state.play
  if (play && (state.phase === 'PLAYING' || state.phase === 'SCORING')) {
    const decl = play.declaration
    Object.assign(snap, {
      declaration: publicDeclaration(decl),
      declarerId: play.declarerId,
      felkezesBid: !!play.felkezesBid,
      trumpSuit: decl.trumpSuit || null,
      announcedMarriages: publicMarriages(decl.announcedMarriages),
      // Values only (20 / 40) — the suits would reveal each player's K+O.
      marriagesByPlayer: Object.fromEntries(Object.entries({ ...(play.marriages || {}), [play.declarerId]: decl.announcedMarriages || [] })
        .map(([id, list]) => [id, publicMarriages(list)])),
      kontra: play.kontra,
      kontraNego: play.kontraNego ? { turn: play.kontraNego.turn, pending: kontraNegoPending(state) } : null,
      currentTrick: play.currentTrick.cards,
      completedTricks: play.completedTricks.map((t) => ({ winnerId: t.winnerId, cards: t.cards })),
      myTalon: play.declarerId === pid ? state.talon : null,
    })
    // Terített: every hand is open once trick 1 and its kontra talk are done.
    if (decl.open && play.trickCount >= 1 && !play.kontraNego) {
      revealed = {}
      for (const p of state.players) if (p.handSeat != null) revealed[p.id] = state.hands[p.id] || []
    }
    if (play.claim) {
      snap.claim = { declarerId: play.declarerId, kind: play.claim.kind }
      snap.revealedHand = state.hands[play.declarerId]
      const r = play.claim.responses[pid]
      snap.claimVote = r === true ? 'yes' : r === false ? 'no' : null
    }
    if (play.concede) {
      const c = play.concede
      snap.concede = { stage: c.stage, declarerId: play.declarerId, options: c.options, demands: c.demands || null }
      const r = c.responses[pid]
      // Same encoding the client sends: 'ok' or the demands joined by '+'.
      const picked = r ? ['hundred', 'ellen', 'csendes'].filter((k) => r[k]) : []
      snap.concedeVote = r ? (picked.length ? picked.join('+') : 'ok') : null
    }
  }
  snap.revealedHands = revealed

  if (state.phase === 'SCORING') {
    snap.roundResult = state.roundResult
    snap.currentTrick = []
    const ready = state._readyForNext
    if (ready) snap.readyState = { readyCount: ready.size, total: state.players.filter((p) => p.isConnected).length }
  }
  if (state.phase === 'BULI_OVER' && state._readyForBuli) {
    snap.readyState = { readyCount: state._readyForBuli.size, total: state.players.filter((p) => p.isConnected).length }
  }
  return snap
}

module.exports = { resyncSnapshot }
