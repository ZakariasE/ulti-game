const { createGameState } = require('../game/GameState')

class RoomManager {
  constructor() {
    this.rooms = new Map()       // roomCode → GameState
    this.socketToRoom = new Map() // socketId → roomCode
  }

  _generateCode() {
    let code
    do {
      code = Math.random().toString(36).slice(2, 8).toUpperCase()
    } while (this.rooms.has(code))
    return code
  }

  createRoom(socketId, playerName, options, user = null) {
    const roomCode = this._generateCode()
    const player = { id: socketId, name: _seatName(playerName, user), userId: user ? user.id : null, seatIndex: 0, isConnected: true }
    const state = createGameState(roomCode, [player], options)
    this.rooms.set(roomCode, state)
    this.socketToRoom.set(socketId, roomCode)
    return { roomCode, state }
  }

  joinRoom(socketId, roomCode, playerName, user = null) {
    const state = this.rooms.get(roomCode)
    if (!state) throw new Error('Room not found')
    if (state.phase !== 'LOBBY') throw new Error('Game already in progress')
    if (state.players.length >= 4) throw new Error('Room is full')
    if (state.players.some((p) => p.id === socketId)) throw new Error('Already in room')
    if (user && state.players.some((p) => p.userId === user.id)) throw new Error('Ezzel a fiókkal már bent vagy a szobában')

    const player = {
      id: socketId,
      name: _seatName(playerName, user),
      userId: user ? user.id : null, // linked account (null = guest)
      seatIndex: state.players.length,
      isConnected: true,
    }
    state.players.push(player)
    this.socketToRoom.set(socketId, roomCode)
    return { state, player }
  }

  getRoom(roomCode) {
    return this.rooms.get(roomCode) || null
  }

  getRoomBySocket(socketId) {
    const roomCode = this.socketToRoom.get(socketId)
    return roomCode ? { roomCode, state: this.rooms.get(roomCode) } : null
  }

  removePlayer(socketId) {
    const roomCode = this.socketToRoom.get(socketId)
    if (!roomCode) return null
    const state = this.rooms.get(roomCode)
    if (state) {
      const player = state.players.find((p) => p.id === socketId)
      if (player) player.isConnected = false
      // Clean up empty rooms
      if (state.players.every((p) => !p.isConnected)) {
        this.rooms.delete(roomCode)
      }
    }
    this.socketToRoom.delete(socketId)
    return roomCode
  }
}

// Signed-in players always play under their account name; guests pick one.
function _seatName(playerName, user) {
  if (user) return user.username
  const name = String(playerName || '').trim().slice(0, 20)
  if (!name) throw new Error('Előbb add meg a neved')
  return name
}

module.exports = new RoomManager()
