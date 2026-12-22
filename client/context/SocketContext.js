import { createContext, useContext, useEffect, useState } from 'react'
import { getSocket, TOKEN_KEY } from '../lib/socket'
import { tr } from '../lib/i18n'

const SocketContext = createContext(null)

// Emit with an ack callback as a promise; rejects on { error } replies.
function request(event, payload) {
  return new Promise((resolve, reject) => {
    getSocket().timeout(10000).emit(event, payload, (err, res) => {
      if (err) return reject(new Error(tr('A szerver nem válaszol')))
      if (res && res.error) return reject(new Error(res.error))
      resolve(res)
    })
  })
}

export function SocketProvider({ children }) {
  const [connected, setConnected] = useState(false)
  // Signed-in account ({ id, username, hideHand }) or null for a guest. `undefined` until
  // the server has told us (auth:state on connect).
  const [user, setUser] = useState(undefined)

  useEffect(() => {
    const socket = getSocket()
    socket.connect()
    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))
    socket.on('auth:state', ({ user }) => {
      // A stale/invalid token is dropped so we stop sending it.
      if (!user) localStorage.removeItem(TOKEN_KEY)
      setUser(user || null)
    })
    socket.on('connect_error', (err) => {
      setConnected(false)
      console.error('Socket connection error:', err.message)
    })
    return () => {
      socket.off('connect')
      socket.off('disconnect')
      socket.off('auth:state')
      socket.off('connect_error')
    }
  }, [])

  function emit(event, payload) {
    getSocket().emit(event, payload)
  }

  async function authenticate(mode, username, password) {
    const { user, token } = await request(mode === 'register' ? 'auth:register' : 'auth:login', { username, password })
    localStorage.setItem(TOKEN_KEY, token)
    setUser(user)
    return user
  }

  // Profile settings (signed in) — e.g. { hideHand }. The server answers with the updated user.
  async function updateSettings(settings) {
    const { user } = await request('profile:settings', settings)
    setUser(user)
    return user
  }

  async function logout() {
    localStorage.removeItem(TOKEN_KEY)
    setUser(null)
    await request('auth:logout', {}).catch(() => {})
  }

  return (
    <SocketContext.Provider value={{ socket: getSocket(), connected, emit, request, user, authenticate, updateSettings, logout }}>
      {children}
    </SocketContext.Provider>
  )
}

export function useSocket() {
  return useContext(SocketContext)
}
