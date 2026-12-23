// Table chat: free text from any seat, at any time (lobby, bidding, play,
// scoring). Kept on the room's state (last MAX_HISTORY messages) so a rejoin
// gets the history; nothing is stored in the database.

const MAX_LEN = 200
const MAX_HISTORY = 100
const BURST = 5            // at most BURST messages…
const BURST_WINDOW = 5000  // …per this many ms, per seat

// → the stored message ({ id, playerId, name, text, ts }), or null for an empty
// one. Throws when the seat is sending too fast.
function addChatMessage(state, playerId, rawText, now = Date.now()) {
  const player = state.players.find((p) => p.id === playerId)
  if (!player) throw new Error('Player not in game')
  const text = String(rawText == null ? '' : rawText).replace(/\s+/g, ' ').trim().slice(0, MAX_LEN)
  if (!text) return null

  // Internal (never part of a snapshot).
  if (!state._chatTimes) state._chatTimes = {}
  const recent = (state._chatTimes[playerId] || []).filter((t) => now - t < BURST_WINDOW)
  if (recent.length >= BURST) throw new Error('Túl sok üzenet — lassíts egy kicsit')
  state._chatTimes[playerId] = [...recent, now]

  if (!state.chat) state.chat = []
  state._chatSeq = (state._chatSeq || 0) + 1
  const msg = { id: state._chatSeq, playerId, name: player.name, text, ts: now }
  state.chat.push(msg)
  if (state.chat.length > MAX_HISTORY) state.chat.splice(0, state.chat.length - MAX_HISTORY)
  return msg
}

module.exports = { addChatMessage, MAX_LEN, MAX_HISTORY }
