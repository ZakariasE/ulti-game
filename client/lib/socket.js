import { io } from 'socket.io-client'

let socket = null

export const TOKEN_KEY = 'ulti:token'
export const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3001'

// Per-tab seat token for a room, so a refresh reclaims the same seat. Session
// storage (not local) so two tabs in one browser can be two different players.
export const seatTokenKey = (roomCode) => `ulti:seat:${roomCode}`

export function getSocket() {
  if (!socket) {
    socket = io(SERVER_URL, {
      autoConnect: false,
      reconnectionAttempts: Infinity, // keep trying; the game page rejoins its seat on reconnect
      // Re-read on every (re)connect, so a login/logout is picked up.
      auth: (cb) => cb({ token: typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null }),
    })
  }
  return socket
}
