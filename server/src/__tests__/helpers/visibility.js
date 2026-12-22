// What a player may see, per the rules, at this moment — used by the
// information-leak tests. Returns a Set of card ids.
//
//   • their own hand (incl. a talon they are holding)
//   • every card on the table: the current trick and all finished tricks
//   • the talon, for whoever put it down (the last discarder) — the declarer
//     keeps seeing it during play (talon:info)
//   • the félkez required-ulti reveal (5 cards, to everyone, until the second deal)
//   • the declarer's hand while a claim is pending (shown to the defenders)
//   • every active hand once a terített contract's trick 1 (and its kontra talk) is done
//   • 4 players: the sitter sees the hands the engine says they may watch
//     (today: their two neighbours — sitterNeighborIds; PR #12 replaces that with
//     sitterView, every hand not hidden by its owner — both are supported)
const { ALL_IDS } = require('./table')
const G = require('../../game/GameState')

// Player ids whose hands the sitting-out dealer may see right now.
function sitterWatches(state) {
  if (!state.sittingOutId) return []
  return G.sitterView ? Object.keys(G.sitterView(state)) : G.sitterNeighborIds(state)
}

const IDS = new Set(ALL_IDS)

function visibleTo(state, pid, talonOwner) {
  const out = new Set()
  const add = (cards) => (cards || []).forEach((c) => out.add(typeof c === 'string' ? c : c.id))
  add(state.hands && state.hands[pid])
  const play = state.play
  if (play) {
    add(play.currentTrick.cards.map((x) => x.card))
    for (const t of play.completedTricks) add(t.cards.map((x) => x.card))
    if (play.claim) add(state.hands[play.declarerId])
    if (play.declaration.open && play.trickCount >= 1 && !play.kontraNego) {
      for (const p of state.players) if (p.handSeat != null) add(state.hands[p.id])
    }
  }
  if (talonOwner === pid || (play && play.declarerId === pid)) add(state.talon)
  if (state.felkezesReveal) add(state.felkezesReveal.cards)
  if (state.sittingOutId === pid) for (const id of sitterWatches(state)) add(state.hands[id])
  return out
}

// Every card id mentioned anywhere in a payload (card objects or bare id strings).
function cardIdsIn(x, out = new Set()) {
  if (typeof x === 'string') { if (IDS.has(x)) out.add(x) } else if (Array.isArray(x)) x.forEach((v) => cardIdsIn(v, out))
  else if (x && typeof x === 'object') Object.values(x).forEach((v) => cardIdsIn(v, out))
  return out
}

// Who put the current talon down (and so knows it): the last player to rob it;
// otherwise, in félkez, the 5-card round's winner (they discard after the second
// deal; robs only happen after that); otherwise the opener.
function talonOwnerOf(state) {
  const b = state.bidding
  if (!b) return null
  const robs = b.history.filter((h) => h.action === 'rob')
  if (robs.length) return robs[robs.length - 1].playerId
  if (state.options.felkezes) {
    const declares = b.history.filter((h) => h.action === 'declare')
    return declares.length ? declares[declares.length - 1].playerId : null
  }
  const opener = state.players.find((p) => p.handSeat === (state.handDealerSeat + 1) % 3)
  return opener ? opener.id : null
}

module.exports = { sitterWatches, visibleTo, cardIdsIn, talonOwnerOf }
