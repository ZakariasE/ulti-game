import Head from 'next/head'
import { useState, useEffect } from 'react'
import { useRouter } from 'next/router'
import { useSocket } from '../context/SocketContext'
import { seatTokenKey } from '../lib/socket'
import { useGame } from '../context/GameContext'
import Link from 'next/link'
import GameOptionsModal from '../components/lobby/GameOptionsModal'
import AuthModal from '../components/lobby/AuthModal'
import styles from '../styles/Lobby.module.css'
import CardFan from '../components/lobby/CardFan'

export default function Lobby() {
  const router = useRouter()
  const { emit, socket, connected, user, logout } = useSocket()
  const { state, dispatch } = useGame()
  const [playerName, setPlayerName] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [error, setError] = useState('')
  const [showOptions, setShowOptions] = useState(false)
  const [authMode, setAuthMode] = useState(null) // 'login' | 'register' while the modal is open
  // Signed in → you play under your account name; guests type one.
  const effectiveName = user ? user.username : playerName.trim()

  useEffect(() => {
    const saved = sessionStorage.getItem('playerName')
    if (saved) setPlayerName(saved)
  }, [])

  // Invite link (/?join=CODE): pre-fill the room code; the player only adds a name.
  const inviteCode = typeof router.query.join === 'string' ? router.query.join.toUpperCase().slice(0, 6) : ''
  useEffect(() => {
    if (inviteCode) setJoinCode(inviteCode)
  }, [inviteCode])

  useEffect(() => {
    if (!socket) return

    socket.on('room:created', (data) => {
      if (!user) sessionStorage.setItem('playerName', playerName)
      sessionStorage.setItem(seatTokenKey(data.roomCode), data.seatToken)
      dispatch({ type: 'ROOM_CREATED', ...data })
      router.push(`/game/${data.roomCode}`)
    })

    socket.on('room:joined', (data) => {
      if (!user) sessionStorage.setItem('playerName', playerName)
      sessionStorage.setItem(seatTokenKey(data.roomCode), data.seatToken)
      dispatch({ type: 'ROOM_JOINED', ...data })
      router.push(`/game/${data.roomCode}`)
    })

    // Signed in and already seated in that room (e.g. another device): we get
    // our seat back with the full game state.
    socket.on('room:rejoined', (data) => {
      sessionStorage.setItem(seatTokenKey(data.roomCode), data.seatToken)
      dispatch({ type: 'RESYNC', snapshot: data })
      router.push(`/game/${data.roomCode}`)
    })

    socket.on('room:error', ({ message }) => setError(message))

    return () => {
      socket.off('room:created')
      socket.off('room:joined')
      socket.off('room:rejoined')
      socket.off('room:error')
    }
  }, [socket, playerName, user, dispatch, router])

  function handleCreate() {
    if (!connected) return setError('Nincs kapcsolat a szerverrel. Fut a szerver?')
    if (!effectiveName) return setError('Előbb add meg a neved')
    setError('')
    setShowOptions(true)
  }

  function createWithOptions(options) {
    setShowOptions(false)
    emit('room:create', { playerName: effectiveName, options })
  }

  function handleJoin() {
    if (!connected) return setError('Nincs kapcsolat a szerverrel. Fut a szerver?')
    if (!effectiveName) return setError('Előbb add meg a neved')
    if (!joinCode.trim()) return setError('Add meg a szobakódot')
    setError('')
    emit('room:join', { roomCode: joinCode.trim().toUpperCase(), playerName: effectiveName })
  }

  return (
    <>
      <Head><title>Ulti</title></Head>
      <div className={styles.page}>
        <CardFan />
        <h1 className={styles.title}>Ulti</h1>
        <p className={styles.subtitle}>Magyar kártyajáték</p>
        <p className={styles.status}>
          {connected ? '● Csatlakozva' : '○ Csatlakozás a szerverhez...'}
        </p>

        <div className={styles.card}>
          {user ? (
            <>
              <div className={styles.account}>
                <span>Bejelentkezve: <strong>{user.username}</strong></span>
                <span className={styles.accountLinks}>
                  <Link href="/profile" className={styles.linkBtn}>Profil</Link>
                  <button className={styles.linkBtn} onClick={logout}>Kilépés</button>
                </span>
              </div>
              <label className={styles.label}>Játékosnév</label>
              <div className={styles.nameFixed}>{user.username}</div>
            </>
          ) : (
            <>
              <div className={styles.account}>
                <span>Vendégként játszol</span>
                <span className={styles.accountLinks}>
                  <button className={styles.linkBtn} onClick={() => setAuthMode('login')}>Bejelentkezés</button>
                  <button className={styles.linkBtn} onClick={() => setAuthMode('register')}>Regisztráció</button>
                </span>
              </div>
              <label className={styles.label}>Neved</label>
              <input
                className={styles.input}
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Add meg a neved"
                maxLength={20}
              />
            </>
          )}

          {inviteCode ? (
            <>
              <p className={styles.invite}>Meghívtak a(z) <strong>{inviteCode}</strong> szobába — {user ? 'csatlakozz' : 'add meg a neved és csatlakozz'}.</p>
              <button className={styles.btnPrimary} onClick={handleJoin}>
                Csatlakozás a szobához
              </button>
              <div className={styles.divider}>vagy</div>
            </>
          ) : null}

          <button className={inviteCode ? styles.btnSecondary : styles.btnPrimary} onClick={handleCreate}>
            Új szoba létrehozása
          </button>

          <div className={styles.divider}>vagy</div>

          <label className={styles.label}>Szobakód</label>
          <input
            className={styles.input}
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="XXXXXX"
            maxLength={6}
          />
          <button className={styles.btnSecondary} onClick={handleJoin}>
            Csatlakozás
          </button>

          {error && <p className={styles.error}>{error}</p>}
        </div>
      </div>
      {authMode && <AuthModal key={authMode} initialMode={authMode} onClose={() => setAuthMode(null)} />}
      {showOptions && (
        <GameOptionsModal onConfirm={createWithOptions} onCancel={() => setShowOptions(false)} />
      )}
    </>
  )
}
