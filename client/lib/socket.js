import { io } from 'socket.io-client'

let socket = null

export const TOKEN_KEY = 'ulti:token'

export function getSocket() {
  if (!socket) {
    socket = io(process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3001', {
      autoConnect: false,
      reconnectionAttempts: 5,
      // Re-read on every (re)connect, so a login/logout is picked up.
      auth: (cb) => cb({ token: typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null }),
    })
  }
  return socket
}
