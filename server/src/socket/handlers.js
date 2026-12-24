const { CURRENCIES } = require('../game/currency')
const rooms = require('../rooms/RoomManager')
const {
  applyDeal, applyBidDiscard, applyDeclare, applyRob, applyBidPass,
  applyTableSettings, applyFirstLead, checkFirstLead, checkPlayCard, applyKontra, applyBiddingKontra,
  respondKontraNego, kontraNegoPending,
  applyPlayCard, autoPlayCard, startClaim, respondClaim,
  startConcede, respondConcede, decideConcede, prepareNextRound,
  startBuli, commitBuliSettlement, buliSnapshot, randomizeSeating, drawInfo,
  availableMarriages, marriageOptionsFor, eligibleKontra, eligibleEllen, biddingSnapshot,
  publicDeclaration, publicMarriages, handCounts, _getLegalCardIds,
  isHandHidden, setHandHidden, handVisibilityFor,
} = require('../game/GameState')
const { resyncSnapshot } = require('./resync')
const { addChatMessage } = require('../game/chat')
const { recordRoundEnd, updateStake } = require('../stats/recorder')

function registerHandlers(io, socket) {
  // ── Lobby ──────────────────────────────────────────────────────────────────

  socket.on('room:create', ({ playerName, options }) => {
    try {
      _leaveCurrentRoom(io, socket)
      const { roomCode, state, player, seatToken } = rooms.createRoom(socket, playerName, options, socket.data.user)
      socket.emit('room:created', {
        roomCode, playerId: player.id, seatToken, seat: 0, players: state.players, options: state.options,
      })
    } catch (err) {
      socket.emit('room:error', { message: err.message })
    }
  })

  socket.on('room:join', ({ roomCode, playerName }) => {
    try {
      _leaveCurrentRoom(io, socket)
      const res = rooms.joinRoom(socket, roomCode, playerName, socket.data.user)
      if (res.rejoined) return _afterRejoin(io, socket, res)
      const { state, player, seatToken } = res
      socket.emit('room:joined', {
        roomCode, playerId: player.id, seatToken, seat: player.seatIndex, players: state.players, options: state.options,
      })
      socket.to(roomCode).emit('room:playerJoined', { players: state.players })
    } catch (err) {
      socket.emit('room:error', { message: err.message })
    }
  })

  // Back after a refresh / reconnect / on another device: reclaim the seat by
  // seat token (same tab) or account, and get the whole current state.
  socket.on('room:rejoin', ({ roomCode, token }) => {
    try {
      const current = rooms.getRoomBySocket(socket.id)
      if (current && current.roomCode !== roomCode) _leaveCurrentRoom(io, socket)
      const res = rooms.rejoin(socket, roomCode, { token, user: socket.data.user })
      _afterRejoin(io, socket, res)
    } catch (err) {
      socket.emit('room:rejoinFailed', { roomCode, message: err.message })
    }
  })

  // 4 players: hide / show my hand from the sitting-out dealer for this hand.
  // Takes effect at once — the sitter's view of this hand is updated now.
  // Table chat — any seat, any phase.
  socket.on('chat:send', ({ roomCode, text }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      const msg = addChatMessage(state, me, text)
      if (msg) io.to(roomCode).emit('chat:message', msg)
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  socket.on('hand:hide', ({ roomCode, hidden }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      setHandHidden(state, me, hidden)
      _sendSitterView(io, state, me)
      _sendVisibility(io, state, me)
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  // ── Game start / deal ────────────────────────────────────────────────────────

  socket.on('game:start', ({ roomCode }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      if (!state) throw new Error('Room not found')
      _requireHost(state, me, 'Csak a házigazda indíthatja a játékot')
      if (state.players.length !== 3 && state.players.length !== 4) throw new Error('3 vagy 4 játékos kell')
      // Buli length left on auto (null): 18 hands for 3 players, 24 for 4.
      if (state.options.buli.handsPerBuli == null) {
        state.options.buli.handsPerBuli = state.players.length === 4 ? 24 : 18
      }
      if (state.phase !== 'LOBBY') throw new Error('Game already started')
      // Randomize seat order + first dealer, then reveal it with a draw screen —
      // once, before the very first buli / first hand.
      randomizeSeating(state)
      if (state.options.buli.on) startBuli(state)
      applyDeal(state)
      _dealAndAnnounce(io, roomCode, state, drawInfo(state))
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  // ── Bidding ────────────────────────────────────────────────────────────────

  socket.on('bid:discard', ({ roomCode, cardIds, hozam, hozamOpen }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      const result = applyBidDiscard(state, me, cardIds, hozam, hozamOpen)
      _sendHand(io, state, me)
      if (result && result.biddingComplete) {
        // Félkezes: the declarer's post-deal discard starts play. A hozámondás
        // made with it rides along so it is still announced.
        const last = state.bidding.history[state.bidding.history.length - 1]
        _announceResolved(io, roomCode, state, { ...result, hozam: last && last.action === 'hozam' ? last : null })
      } else {
        io.to(roomCode).emit('bid:state', { ...biddingSnapshot(state), handCounts: handCounts(state) })
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  // payload: { type:'simple'|'trump'|'notrump', components?, color?, contract? }
  socket.on('bid:declare', ({ roomCode, ...payload }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      const res = applyDeclare(state, me, payload)
      // No higher bid possible (teljes kéz) → bidding closed straight away.
      if (res && res.biddingComplete) return _announceResolved(io, roomCode, state, res)
      io.to(roomCode).emit('bid:state', { ...biddingSnapshot(state), handCounts: handCounts(state) })
      if (res && res.revealed) {
        io.to(roomCode).emit('felkezes:reveal', state.felkezesReveal)
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  socket.on('bid:kontra', ({ roomCode, components }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      applyBiddingKontra(state, me, components)
      io.to(roomCode).emit('bid:state', { ...biddingSnapshot(state), handCounts: handCounts(state) })
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  socket.on('bid:rob', ({ roomCode }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      const { taken } = applyRob(state, me)
      _sendHand(io, state, me)
      // Only to the player who put that talon down — they already know the cards.
      if (taken) io.to(taken.forId).emit('talon:taken', { byId: taken.byId, cards: taken.cards })
      io.to(me).emit('talon:held', { cardIds: state.talonInHand.cardIds })
      io.to(roomCode).emit('bid:state', { ...biddingSnapshot(state), handCounts: handCounts(state) })
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  socket.on('bid:pass', ({ roomCode }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      const result = applyBidPass(state, me)
      if (result.redeal) {
        // Félkezes: all passed → redealt, whole-hand value doubled.
        state.players.forEach((p) => _sendHand(io, state, p.id))
        io.to(roomCode).emit('felkezes:redeal', { multiplier: result.multiplier })
        io.to(roomCode).emit('bid:state', { ...biddingSnapshot(state), handCounts: handCounts(state) })
      } else if (result.secondDeal) {
        // Félkezes: reserve dealt; send everyone their new hands, hide the reveal,
        // declarer discards.
        state.players.forEach((p) => _sendHand(io, state, p.id))
        io.to(roomCode).emit('felkezes:reveal', null)
        io.to(roomCode).emit('bid:state', { ...biddingSnapshot(state), handCounts: handCounts(state) })
      } else if (result.biddingComplete) {
        _announceResolved(io, roomCode, state, result)
      } else {
        io.to(roomCode).emit('bid:state', { ...biddingSnapshot(state), handCounts: handCounts(state) })
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  // ── Card play ────────────────────────────────────────────────────────────────
  // Kontra is staged on the client and committed together with the card the
  // player is about to lay down (so it can be freely toggled beforehand).

  socket.on('play:firstLead', ({ roomCode, cardId, trumpSuit, announcedMarriages, kontra }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      // Check the card before the kontra that rides on it, so a refused card
      // leaves no kontra behind.
      checkFirstLead(state, me, cardId, trumpSuit, announcedMarriages)
      _commitKontra(io, roomCode, state, me, kontra)
      const result = applyFirstLead(state, me, cardId, trumpSuit, announcedMarriages)
      io.to(roomCode).emit('declarer:trump', { trumpSuit: state.play.declaration.trumpSuit })
      io.to(roomCode).emit('declarer:marriages', { announcedMarriages: publicMarriages(state.play.declaration.announcedMarriages) })
      _afterPlay(io, roomCode, state, me, result)
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  socket.on('card:play', ({ roomCode, cardId, announcedMarriages, kontra }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      checkPlayCard(state, me, cardId, announcedMarriages) // before its kontra, as above
      _commitKontra(io, roomCode, state, me, kontra)
      const wasFirstCard = state.play.cardsPlayed[me] === 0
      const result = applyPlayCard(state, me, cardId, announcedMarriages)
      const mine = state.play.marriages[me]
      if (wasFirstCard && mine && mine.length) {
        io.to(roomCode).emit('marriage:announced', { playerId: me, marriages: publicMarriages(mine) })
      }
      _afterPlay(io, roomCode, state, me, result)
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  // ── Post-trick-1 kontra negotiation ────────────────────────────────────────
  // `lanes` are the lanes the player raises (empty = mehet). On resolution the
  // freeze runs and trick 2 begins; otherwise the turn flips to the other side.
  socket.on('kontra:nego', ({ roomCode, lanes }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      // Each defender's own answer (the raise only lands once both answered).
      const acted = { ...((state.play && state.play.kontraNego && state.play.kontraNego.acted) || {}), [me]: lanes || [] }
      const res = respondKontraNego(state, me, lanes)
      // Mehet is said out loud too (a speech bubble at that seat).
      if (!lanes || !lanes.length) io.to(roomCode).emit('kontra:mehet', { byId: me })
      if (res.raised && res.raised.length) {
        if (me === state.play.declarerId) {
          io.to(roomCode).emit('kontra:updated', { kontra: res.kontra, raised: res.raised, byId: me })
        } else {
          // Credit each defender with the raises THEY asked for — not whoever
          // happened to answer last.
          for (const id of state.play.defenderIds) {
            const mine = (acted[id] || []).filter((l) => res.raised.includes(l))
            if (mine.length) io.to(roomCode).emit('kontra:updated', { kontra: res.kontra, raised: mine, byId: id })
          }
        }
      }
      if (res.resolved) {
        io.to(roomCode).emit('kontra:nego', { turn: null, pending: [], kontra: res.kontra })
        // Terített: reveal every hand now the post-trick-1 kontra is settled (Mehet).
        _revealAllHands(io, roomCode, state)
        setTimeout(() => _promptNextTurn(io, roomCode, state), 2000)
      } else {
        _emitKontraNego(io, roomCode, state)
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  // ── Claim: "nincs több ütés" ───────────────────────────────────────────────

  socket.on('claim:start', ({ roomCode }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      const { hand, kind } = startClaim(state, me)
      io.to(roomCode).emit('declarer:revealed', { declarerId: me, hand })
      io.to(roomCode).emit('claim:pending', { declarerId: me, kind })
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  socket.on('claim:respond', ({ roomCode, agree }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      const res = respondClaim(state, me, agree)
      if (res.rejected) {
        io.to(roomCode).emit('claim:result', { accepted: false })
        _scheduleAutoPlay(io, roomCode, state) // play resumes: a last card still plays itself
      } else if (res.accepted) {
        io.to(roomCode).emit('claim:result', { accepted: true })
        io.to(roomCode).emit('round:completed', _roundCompleted(state))
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  // Bedobás: the declarer throws in. startConcede decides whether the defenders
  // get a say (what they may demand → negotiation, else an immediate loss); they
  // answer, and if they demanded something the declarer decides. The old
  // play:concede is the same request — it must not skip the defenders' demands.
  const concedeStart = ({ roomCode }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      const res = startConcede(state, me)
      if (res.resolved) {
        // Bedobás before any card was played — immediate loss, no negotiation.
        io.to(roomCode).emit('round:completed', _roundCompleted(state))
      } else {
        io.to(roomCode).emit('concede:pending', { stage: res.stage, declarerId: me, options: res.options })
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  }
  socket.on('concede:start', concedeStart)
  socket.on('play:concede', concedeStart)

  socket.on('concede:respond', ({ roomCode, choice }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      const res = respondConcede(state, me, choice)
      if (res.resolved) {
        io.to(roomCode).emit('round:completed', _roundCompleted(state))
      } else if (res.stage === 'declarer') {
        io.to(roomCode).emit('concede:pending', {
          stage: 'declarer', declarerId: state.play.declarerId,
          options: state.play.concede.options, demands: res.demands,
        })
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  socket.on('concede:decide', ({ roomCode, playOn }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      const res = decideConcede(state, me, playOn)
      if (res.cancelled) {
        io.to(roomCode).emit('concede:cancelled', {})
        _scheduleAutoPlay(io, roomCode, state)
      } else if (res.resolved) {
        io.to(roomCode).emit('round:completed', _roundCompleted(state))
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  socket.on('round:continue', ({ roomCode }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      if (!state._readyForNext) state._readyForNext = new Set()
      state._readyForNext.add(me)

      const connected = state.players.filter((p) => p.isConnected).length
      io.to(roomCode).emit('round:ready', { readyCount: state._readyForNext.size, total: connected })

      if (state._readyForNext.size >= connected) {
        state._readyForNext = null
        if (state.buli && state.buli.over) {
          // Buli finished — fold the premiums/penalties into declaredScores now
          // (deferred from round end) and show its result instead of dealing.
          commitBuliSettlement(state)
          state.phase = 'BULI_OVER'
          io.to(roomCode).emit('buli:completed', {
            buli: buliSnapshot(state), declaredScores: state.declaredScores, sidePairs: state.sidePairs,
            history: state.history || [],
          })
        } else {
          prepareNextRound(state)
          applyDeal(state)
          _dealAndAnnounce(io, roomCode, state)
        }
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  // Start the next buli (keeps declaredScores + history). Like the next-hand
  // button, this requires ALL connected players to agree before it fires.
  socket.on('buli:next', ({ roomCode }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      if (!state.buli || !state.buli.over) throw new Error('No finished buli')
      if (state.closedIds && state.closedIds.length) throw new Error('A játékot lezárták — nincs több buli')
      if (!state._readyForBuli) state._readyForBuli = new Set()
      state._readyForBuli.add(me)

      const connected = state.players.filter((p) => p.isConnected).length
      io.to(roomCode).emit('round:ready', { readyCount: state._readyForBuli.size, total: connected })

      if (state._readyForBuli.size >= connected) {
        state._readyForBuli = null
        // The previous buli's winner deals first in the new buli (seats unchanged).
        const prevWinnerId = state.buli.result && state.buli.result.winnerId
        startBuli(state)
        prepareNextRound(state) // rotates dealerIndex — overridden below to the winner
        const winnerSeat = state.players.find((p) => p.id === prevWinnerId)?.seatIndex
        if (winnerSeat != null) state.dealerIndex = winnerSeat
        applyDeal(state)
        _dealAndAnnounce(io, roomCode, state)
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  // Elszámolás: the table host may change the stake. Shared by the table, and
  // the recorded account money is rewritten with it.
  // Table settings (host only, between bulis — see settingsEditable): stake +
  // currency, redeal dupla / tripla, Négy ász. Everyone gets the new options.
  // buli:stake is the older Elszámolás request for just the stake.
  const tableSettings = ({ roomCode, ...patch }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      _requireHost(state, me, 'Csak a házigazda módosíthatja a beállításokat')
      const changed = applyTableSettings(state, {
        stake: patch.stake, currency: patch.currency, redealDouble: patch.redealDouble, fourAces: patch.fourAces,
      }, CURRENCIES)
      if (!changed.length) return
      io.to(roomCode).emit('table:settings', { options: state.options, changed, byId: me })
      // Recorded account money follows the stake (the whole game uses one stake).
      if (changed.includes('stake') || changed.includes('currency')) updateStake(state)
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  }
  socket.on('table:settings', tableSettings)
  socket.on('buli:stake', tableSettings)

  // Lezárás (from the Elszámolás screen): the table host closes the table for
  // everyone — every seat is sent back to the start screen and the room is
  // gone (stats were recorded when each buli ended).
  socket.on('game:close', ({ roomCode }) => {
    try {
      const { state, pid: me } = _seat(socket, roomCode)
      _requireHost(state, me, 'Csak a házigazda zárhatja le az asztalt')
      if (state.phase !== 'BULI_OVER') throw new Error('Csak a buli végén lehet lezárni')
      state.closedIds = state.players.map((p) => p.id)
      state._readyForBuli = null
      for (const sid of rooms.closeRoom(roomCode)) {
        const s = io.sockets.sockets.get(sid)
        if (!s) continue
        s.leave(roomCode)
        for (const p of state.players) s.leave(p.id)
        s.emit('game:left', { closedByHost: true })
      }
    } catch (err) {
      socket.emit('game:error', { message: err.message })
    }
  })

  socket.on('disconnect', () => {
    const left = rooms.removePlayer(socket.id)
    const state = left && rooms.getRoom(left.roomCode)
    if (state) io.to(left.roomCode).emit('room:playerJoined', { players: state.players })
  })
}

function _requireHost(state, pid, message) {
  const p = state.players.find((x) => x.id === pid)
  if (!p || !p.isHost) throw new Error(message)
}

// The seat this socket holds in `roomCode` (actions always act as that seat).
function _seat(socket, roomCode) {
  const ctx = rooms.getRoomBySocket(socket.id)
  if (!ctx || ctx.roomCode !== roomCode) throw new Error('Nem vagy ebben a szobában')
  return ctx
}

// Creating/joining another room from the same connection gives up the old seat.
function _leaveCurrentRoom(io, socket) {
  const left = rooms.leaveRoom(socket.id)
  if (!left) return
  socket.leave(left.roomCode)
  socket.leave(left.pid)
  const state = rooms.getRoom(left.roomCode)
  if (state) io.to(left.roomCode).emit('room:playerJoined', { players: state.players })
}

function _afterRejoin(io, socket, { state, player, seatToken, previous }) {
  // A stale connection (old tab) held this seat — detach it.
  if (previous) {
    const old = io.sockets.sockets.get(previous)
    if (old) {
      old.leave(state.roomCode)
      old.leave(player.id)
      old.emit('room:replaced', {})
    }
  }
  socket.emit('room:rejoined', { ...resyncSnapshot(state, player.id), seatToken })
  // Mid-play: re-prompt the current turn (legal cards, kontra options…) to the
  // returning player only — unless the post-trick-1 negotiation is open.
  if (state.phase === 'PLAYING' && state.play && !state.play.kontraNego) {
    const payload = _turnPayload(state)
    socket.emit('play:turnStart', payload.currentPlayerId === player.id ? payload : _publicTurn(payload))
  }
  socket.to(state.roomCode).emit('room:playerJoined', { players: state.players })
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function _roundCompleted(state) {
  recordRoundEnd(state) // account stats (no-op unless a hand / buli just finished)
  return {
    result: state.roundResult,
    scores: state.scores,
    declaredScores: state.declaredScores,
    sidePairs: state.sidePairs,
    buli: buliSnapshot(state),
    history: state.history || [],
  }
}

// Bidding resolved → announce the declarer/contract and begin play.
function _announceResolved(io, roomCode, state, result) {
  io.to(roomCode).emit('bid:resolved', {
    declarerId: result.declarerId,
    declaration: publicDeclaration(result.declaration),
    felkezesBid: !!state.play.felkezesBid, // drives the play info-bar stake (×4)
    hozam: result.hozam || null, // { playerId, components, open } when the closing move added sayings
  })
  // The declarer put the final talon down — let them look at it during play.
  io.to(result.declarerId).emit('talon:info', { cards: state.talon })
  const decl = state.play.declaration
  io.to(result.declarerId).emit('opening:info', {
    needTrump: !decl.isNoTrump && decl.color === 'normal',
    availableMarriages: availableMarriages(state.hands[result.declarerId]),
  })
  _promptNextTurn(io, roomCode, state)
}

// Apply the kontra components a player staged, just before they play their card.
function _commitKontra(io, roomCode, state, playerId, components) {
  if (!components || !components.length) return
  const { kontra, raised } = applyKontra(state, playerId, components)
  if (raised.length) io.to(roomCode).emit('kontra:updated', { kontra, raised, byId: playerId })
}

function _dealAndAnnounce(io, roomCode, state, draw = null) {
  io.to(roomCode).emit('game:started', {
    dealerIndex: state.dealerIndex, players: state.players, options: state.options,
    sittingOutId: state.sittingOutId || null, // 4 players: the dealer sits this hand out
    buli: buliSnapshot(state), declaredScores: state.declaredScores, sidePairs: state.sidePairs,
    history: state.history || [],
    draw, // present only on the first deal: seat order + first dealer to reveal
  })
  state.players.forEach((p) => { _sendHand(io, state, p.id); _sendVisibility(io, state, p.id) })
  // Tell the first bidder which two of their cards came from the talon.
  if (state.talonInHand) {
    io.to(state.talonInHand.playerId).emit('talon:held', { cardIds: state.talonInHand.cardIds })
  }
  io.to(roomCode).emit('bid:state', { ...biddingSnapshot(state), handCounts: handCounts(state) })
}

function _sendHand(io, state, playerId) {
  io.to(playerId).emit('hand:dealt', { hand: state.hands[playerId] })
  _sendSitterView(io, state, playerId)
}

// 4 players: tell the sitting-out dealer (and only them) about one active
// player's hand — the cards if they may see them, else `hand: null` (hidden;
// the card count comes with the public handCounts). Nothing at all when the
// host switched the sitter view off. Card ids go only to the sitter's socket.
function _sendSitterView(io, state, playerId) {
  const sitter = state.sittingOutId
  if (!sitter || !state.options.sitterView || playerId === sitter) return
  const p = state.players.find((x) => x.id === playerId)
  if (!p || p.handSeat == null) return
  // Terített: every hand is already public — don't take it away again.
  if (_handsOpen(state)) return
  const hidden = isHandHidden(state, playerId)
  io.to(sitter).emit('sitter:hand', { playerId, hand: hidden ? null : state.hands[playerId] || [], hidden })
}

// Tell a player whether the sitting-out dealer can see their hand right now.
function _sendVisibility(io, state, playerId) {
  io.to(playerId).emit('hand:visibility', handVisibilityFor(state, playerId))
}

function _handsOpen(state) {
  const play = state.play
  return !!(play && play.declaration && play.declaration.open && play.trickCount >= 1 && !play.kontraNego)
}

// A signed-in player changed their profile default: apply it to every seat
// they hold (from the next hand on; this hand only if they haven't toggled it).
function applyHideDefault(io, userId, hidden) {
  for (const state of rooms.rooms.values()) {
    for (const p of state.players) {
      if (p.userId !== userId) continue
      state.hideHandDefault = { ...(state.hideHandDefault || {}), [p.id]: !!hidden }
      if (!state.hands || !state.hands[p.id] || p.handSeat == null) continue
      _sendSitterView(io, state, p.id)
      _sendVisibility(io, state, p.id)
    }
  }
}

function _afterPlay(io, roomCode, state, playerId, result) {
  // On the trick-completing card, applyTrickEnd has already reset currentTrick,
  // so read the just-completed trick to keep all three cards on the table for
  // everyone to see during the 2s freeze.
  const lastTrick = result.trickComplete
    ? state.play.completedTricks[state.play.completedTricks.length - 1]
    : null
  io.to(roomCode).emit('card:played', {
    playerId,
    card: result.playedCard,
    trickSoFar: lastTrick ? lastTrick.cards : state.play.currentTrick.cards,
    handCounts: handCounts(state),
  })

  if (result.trickComplete) {
    io.to(roomCode).emit('trick:completed', {
      winnerId: result.winnerId,
      points: result.points,
      cards: lastTrick.cards,
      handOver: !!result.roundComplete, // client hides play controls during the freeze
    })

    if (result.roundComplete) {
      // Same 2s freeze as between tricks, so the final trick stays visible
      // before the round-over screen appears.
      const payload = _roundCompleted(state)
      setTimeout(() => io.to(roomCode).emit('round:completed', payload), 2000)
    } else if (result.kontraNego) {
      // Trick 1 ended with a kontra to escalate — run the negotiation before trick
      // 2. The terített reveal waits until the negotiation resolves (see kontra:nego).
      _emitKontraNego(io, roomCode, state)
    } else {
      // Terített: after trick 1 (no kontra to negotiate) every hand is revealed.
      _revealAllHands(io, roomCode, state)
      // Hold the completed trick on the table so everyone sees all three cards
      // before the next lead is allowed (2s freeze).
      setTimeout(() => _promptNextTurn(io, roomCode, state), 2000)
    }
  } else {
    _promptNextTurn(io, roomCode, state)
  }
}

// Terített (open) contracts: once trick 1 is done (and any post-trick-1 kontra is
// settled) every player's remaining hand is shown to everyone. Emitted once at
// trick 1; clients then strip each played card as card:played arrives.
function _revealAllHands(io, roomCode, state) {
  if (!state.play || !state.play.declaration || !state.play.declaration.open) return
  if (state.play.trickCount !== 1) return
  const hands = {}
  for (const p of state.players) if (p.handSeat != null) hands[p.id] = state.hands[p.id]
  io.to(roomCode).emit('hands:revealed', { hands })
}

// Broadcast the current state of the post-trick-1 kontra negotiation. `turn` is
// null once it has resolved; clients then wait for the next lead.
function _emitKontraNego(io, roomCode, state) {
  io.to(roomCode).emit('kontra:nego', {
    turn: state.play.kontraNego ? state.play.kontraNego.turn : null,
    pending: kontraNegoPending(state),
    kontra: state.play.kontra,
  })
}

function _promptNextTurn(io, roomCode, state) {
  const payload = _turnPayload(state)
  // The legal cards (a lead's = the whole hand) and held marriages are private:
  // only the player to act gets them; everyone else just learns whose turn it is.
  io.to(payload.currentPlayerId).emit('play:turnStart', payload)
  io.to(roomCode).except(payload.currentPlayerId).emit('play:turnStart', _publicTurn(payload))
  _scheduleAutoPlay(io, roomCode, state)
}

function _publicTurn(payload) {
  return { ...payload, legalCardIds: [], marriageOptions: [] }
}

// A player's last card is played for them after a short pause (so the table can
// follow the final trick). It goes through the normal play path, so history,
// replay and reconnects see an ordinary card. Re-checked when the timer fires:
// if the player already played it (or anything changed), nothing happens.
const AUTO_PLAY_DELAY_MS = 700

function _scheduleAutoPlay(io, roomCode, state) {
  const due = autoPlayCard(state)
  if (!due) return
  setTimeout(() => {
    if (rooms.getRoom(roomCode) !== state) return
    const now = autoPlayCard(state)
    if (!now || now.playerId !== due.playerId || now.cardId !== due.cardId) return
    try {
      const result = applyPlayCard(state, now.playerId, now.cardId)
      _afterPlay(io, roomCode, state, now.playerId, result)
    } catch (err) {
      console.error('autoplay failed:', err.message)
    }
  }, AUTO_PLAY_DELAY_MS)
}

function _turnPayload(state) {
  const { currentTrick } = state.play
  const turnSeat = (currentTrick.leaderSeat + currentTrick.cards.length) % 3 // hand seats (dealer sits out with 4)
  const player = state.players.find((p) => p.handSeat === turnSeat)
  return {
    currentPlayerId: player.id,
    legalCardIds: _getLegalCardIds(state, player.id),
    needsOpeningLead: !state.play.openingLeadDone && player.id === state.play.declarerId,
    kontraOptions: eligibleKontra(state, player.id),
    ellenOptions: eligibleEllen(state, player.id),
    marriageOptions: marriageOptionsFor(state, player.id),
    kontra: state.play.kontra,
    trumpSuit: state.play.declaration.trumpSuit,
  }
}

module.exports = { registerHandlers, applyHideDefault }
