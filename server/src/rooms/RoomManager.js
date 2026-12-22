const crypto = require('crypto')

// Room code alphabet (6 characters, as before: digits + upper-case letters).
const CODE_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const { createGameState } = require('../game/GameState')

// How long a room with nobody connected is kept so its players can come back.
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000

// Player ids are stable for the life of a room (NOT the socket id), so a player
// can reconnect — refresh, network blip, another device — and keep their seat.
// Each socket joins a socket.io room named after its player id, so
// io.to(playerId) reaches whichever socket currently holds that seat.
// Profile settings that follow the account onto its seat: hiding your hand
// from the sitting-out dealer by default (kept off the broadcast player object).
function _applyProfileDefaults(state, pid, user) {
  if (!user) return
  state.hideHandDefault = { ...(state.hideHandDefault || {}), [pid]: !!user.hideHand }
}

class RoomManager {
  constructor() {
    this.rooms = new Map()        // roomCode → GameState
    this.socketToRoom = new Map() // socketId → { roomCode, pid }
    this.seatSocket = new Map()   // `${roomCode}|${pid}` → socketId currently holding the seat
    this.emptyTimers = new Map()  // roomCode → timeout deleting an abandoned room
  }

  _generateCode() {
    let code
    do {
      code = Array.from({ length: 6 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('')
    } while (this.rooms.has(code))
    return code
  }

  _newPlayer(state, playerName, user, seatIndex) {
    const id = 'p_' + crypto.randomBytes(6).toString('hex')
    // The seat token lets a guest reclaim their seat after a refresh. Kept off
    // the player object, which is broadcast.
    state._seatTokens = state._seatTokens || {}
    state._seatTokens[id] = crypto.randomBytes(16).toString('hex')
    _applyProfileDefaults(state, id, user)
    return {
      id,
      name: _seatName(playerName, user),
      userId: user ? user.id : null, // linked account (null = guest)
      seatIndex,
      isConnected: true,
    }
  }

  createRoom(socket, playerName, options, user = null) {
    const roomCode = this._generateCode()
    const state = createGameState(roomCode, [], options)
    const player = this._newPlayer(state, playerName, user, 0)
    // The table host: whoever opened the room. Only they may start the game,
    // change the stake and close the table. Kept on the (broadcast) player.
    player.isHost = true
    state.players.push(player)
    this.rooms.set(roomCode, state)
    this._bind(socket, roomCode, player.id)
    return { roomCode, state, player, seatToken: state._seatTokens[player.id] }
  }

  joinRoom(socket, roomCode, playerName, user = null) {
    const state = this.rooms.get(roomCode)
    if (!state) throw new Error('Room not found')
    if (this.socketToRoom.has(socket.id)) throw new Error('Already in a room')
    // Signed in and already seated here → just take the seat back.
    if (user && state.players.some((p) => p.userId === user.id && !(state.closedIds || []).includes(p.id))) {
      return this.rejoin(socket, roomCode, { user })
    }
    if (state.phase !== 'LOBBY') throw new Error('Game already in progress')
    if (state.players.length >= 4) throw new Error('Room is full')

    const player = this._newPlayer(state, playerName, user, state.players.length)
    state.players.push(player)
    this._bind(socket, roomCode, player.id)
    return { state, player, seatToken: state._seatTokens[player.id] }
  }

  // Reclaim a seat by its seat token (guests, same browser tab) or by account.
  rejoin(socket, roomCode, { token, user } = {}) {
    const state = this.rooms.get(roomCode)
    if (!state) throw new Error('Room not found')
    const tokens = state._seatTokens || {}
    const player =
      (token && state.players.find((p) => tokens[p.id] === token)) ||
      (user && state.players.find((p) => p.userId === user.id))
    if (!player) throw new Error('Not a player in this room')
    if ((state.closedIds || []).includes(player.id)) throw new Error('Ezt a játékot már lezártad')
    const previous = this._bind(socket, roomCode, player.id)
    if (user && player.userId === user.id) _applyProfileDefaults(state, player.id, user)
    player.isConnected = true
    return { state, player, seatToken: tokens[player.id], previous, rejoined: true }
  }

  // Attach a socket to a seat. Returns the socket id that held it before (a
  // stale tab / connection), which the caller detaches.
  _bind(socket, roomCode, pid) {
    const key = `${roomCode}|${pid}`
    const previous = this.seatSocket.get(key)
    if (previous && previous !== socket.id) this.socketToRoom.delete(previous)
    this.seatSocket.set(key, socket.id)
    this.socketToRoom.set(socket.id, { roomCode, pid })
    socket.join(roomCode)
    socket.join(pid)
    const timer = this.emptyTimers.get(roomCode)
    if (timer) { clearTimeout(timer); this.emptyTimers.delete(roomCode) }
    return previous && previous !== socket.id ? previous : null
  }

  getRoom(roomCode) {
    return this.rooms.get(roomCode) || null
  }

  // → { roomCode, pid, state } for the seat this socket holds, or null.
  getRoomBySocket(socketId) {
    const ctx = this.socketToRoom.get(socketId)
    if (!ctx) return null
    const state = this.rooms.get(ctx.roomCode)
    return state ? { ...ctx, state } : null
  }

  // Socket gone: mark its seat disconnected (only if it still held the seat).
  // A room nobody is connected to is kept for a while so players can return.
  removePlayer(socketId) {
    const ctx = this.socketToRoom.get(socketId)
    if (!ctx) return null
    this.socketToRoom.delete(socketId)
    const { roomCode, pid } = ctx
    const key = `${roomCode}|${pid}`
    if (this.seatSocket.get(key) !== socketId) return null
    this.seatSocket.delete(key)
    const state = this.rooms.get(roomCode)
    if (!state) return null
    const player = state.players.find((p) => p.id === pid)
    if (player) player.isConnected = false
    if (state.players.every((p) => !p.isConnected) && !this.emptyTimers.has(roomCode)) {
      this.emptyTimers.set(roomCode, setTimeout(() => {
        this.emptyTimers.delete(roomCode)
        const s = this.rooms.get(roomCode)
        if (s && s.players.every((p) => !p.isConnected)) this.rooms.delete(roomCode)
      }, EMPTY_ROOM_TTL_MS))
    }
    return { roomCode, pid }
  }
}

// (methods below are attached to the prototype)
RoomManager.prototype.leaveRoom = function leaveRoom(socketId) {
  // Leaving on purpose (e.g. creating / joining another room). Before the game
  // starts the seat is freed entirely; once it has started it stays reserved.
  const left = this.removePlayer(socketId)
  if (!left) return null
  const state = this.rooms.get(left.roomCode)
  if (state && state.phase === 'LOBBY') {
    state.players = state.players.filter((p) => p.id !== left.pid)
    state.players.forEach((p, i) => { p.seatIndex = i })
    // The host left the lobby: the next player in line takes over.
    if (state.players.length && !state.players.some((p) => p.isHost)) state.players[0].isHost = true
    if (state._seatTokens) delete state._seatTokens[left.pid]
    if (!state.players.length) this.rooms.delete(left.roomCode)
  }
  return left
}

// Signed-in players always play under their account name; guests pick one.
function _seatName(playerName, user) {
  if (user) return user.username
  const name = String(playerName || '').trim().slice(0, 20)
  if (!name) throw new Error('Előbb add meg a neved')
  return name
}

// Close a table for good: unbind every seat and forget the room. Returns the
// socket ids that were seated (the caller tells them they left).
RoomManager.prototype.closeRoom = function closeRoom(roomCode) {
  const sockets = []
  for (const [key, sid] of this.seatSocket) {
    if (!key.startsWith(roomCode + '|')) continue
    sockets.push(sid)
    this.seatSocket.delete(key)
    this.socketToRoom.delete(sid)
  }
  const timer = this.emptyTimers.get(roomCode)
  if (timer) { clearTimeout(timer); this.emptyTimers.delete(roomCode) }
  this.rooms.delete(roomCode)
  return sockets
}

module.exports = new RoomManager()
