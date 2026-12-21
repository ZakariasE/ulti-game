// Full client-state snapshot for a player returning to a room (refresh,
// reconnect, another device). Field names match the client GameContext state,
// which merges it in with the RESYNC action. Only what this player may see.
const {
  buliSnapshot, biddingSnapshot, publicDeclaration, handCounts, sitterNeighborIds,
  kontraNegoPending,
} = require('../game/GameState')

function resyncSnapshot(state, pid) {
  const me = state.players.find((p) => p.id === pid)
  const snap = {
    roomCode: state.roomCode,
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

  // 4 players: the sitter watches both neighbours' hands.
  let revealed = null
  if (state.sittingOutId === pid) {
    revealed = {}
    for (const id of sitterNeighborIds(state)) revealed[id] = state.hands[id] || []
  }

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
  }

  const play = state.play
  if (play && (state.phase === 'PLAYING' || state.phase === 'SCORING')) {
    const decl = play.declaration
    Object.assign(snap, {
      declaration: publicDeclaration(decl),
      declarerId: play.declarerId,
      felkezesBid: !!play.felkezesBid,
      trumpSuit: decl.trumpSuit || null,
      announcedMarriages: decl.announcedMarriages || [],
      marriagesByPlayer: { ...(play.marriages || {}), [play.declarerId]: decl.announcedMarriages || [] },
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
      snap.concedeVote = r ? (r.hundred && r.ellen ? 'both' : r.hundred ? 'hundred' : r.ellen ? 'ellen' : 'ok') : null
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
