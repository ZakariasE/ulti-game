import { useState } from 'react'
import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import styles from '../../styles/WaitingRoom.module.css'
import CardFan from './CardFan'
import Chat from '../game/Chat'
import { houseRules } from '../../lib/houseRules'
import TableSettings, { SettingsButton } from '../game/TableSettings'
import { useT } from '../../lib/i18n'

export default function WaitingRoom({ roomCode }) {
  const t = useT()
  const { state } = useGame()
  const { emit } = useSocket()
  const { players, myPlayerId, options } = state
  const isHost = !!players.find((p) => p.id === myPlayerId)?.isHost
  // 3 or 4 players (with 4, the dealer sits out each hand).
  const canStart = players.length === 3 || players.length === 4
  const [copied, setCopied] = useState(false)

  const rules = houseRules(options, players.length, t).map((r) => r.text)
  const [showSettings, setShowSettings] = useState(false)

  const [linkCopied, setLinkCopied] = useState(false)
  function copyCode() {
    navigator.clipboard.writeText(roomCode)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  // Invite link: opening it lands on the lobby with this room pre-filled.
  function copyLink() {
    navigator.clipboard.writeText(`${window.location.origin}/?join=${roomCode}`)
    setLinkCopied(true)
    setTimeout(() => setLinkCopied(false), 1500)
  }

  return (
    <div className={styles.page}>
      <CardFan />
      <h1 className={styles.title}>{t('Várakozás játékosokra…')}</h1>

      <div className={styles.roomCode}>
        <span className={styles.code}>{roomCode}</span>
        <button className={`${styles.copyBtn} ${copied ? styles.copied : ''}`} onClick={copyCode}>
          {copied ? `${t('Másolva')} ✓` : t('Kód másolása')}
        </button>
        <button className={`${styles.copyBtn} ${linkCopied ? styles.copied : ''}`} onClick={copyLink}>
          {linkCopied ? `${t('Link másolva')} ✓` : t('Link másolása')}
        </button>
      </div>
      <p className={styles.hint}>{t('Oszd meg a kódot vagy a linket 2–3 baráttal (4 főnél az osztó kimarad)')}</p>

      <div className={styles.playerList}>
        <h3>{t('Játékosok')} ({players.length} / {players.length >= 3 ? 4 : 3})</h3>
        {players.map((p) => (
          <div key={p.id} className={styles.player}>
            <span className={styles.dot}>●</span>
            {p.name} {p.id === myPlayerId ? `(${t('te')})` : ''}
          </div>
        ))}
        {Array.from({ length: Math.max(0, 4 - players.length) }).map((_, i) => (
          <div key={`empty-${i}`} className={`${styles.player} ${styles.empty}`}>
            <span className={styles.dot}>○</span>
            {players.length + i >= 3 ? t('várakozás... (4. játékos, opcionális)') : t('várakozás...')}
          </div>
        ))}
      </div>

      <div className={styles.playerList}>
        <h3 className={styles.rulesHead}>{t('Házirend')} <SettingsButton onClick={() => setShowSettings(true)} /></h3>
        {rules.length ? rules.map((r, i) => (
          <div key={i} className={styles.player}><span className={styles.dot}>•</span>{r}</div>
        )) : <div className={`${styles.player} ${styles.empty}`}>{t('Alap szabályok')}</div>}
      </div>

      {isHost && (
        <button
          className={styles.startBtn}
          disabled={!canStart}
          onClick={() => emit('game:start', { roomCode })}
        >
          {canStart ? t('Játék indítása ({n} fő)', { n: players.length }) : t('Még {n} játékos kell...', { n: 3 - players.length })}
        </button>
      )}
      {!isHost && <p className={styles.hint}>{t('Várakozás, míg a házigazda elindítja...')}</p>}

      <Chat roomCode={roomCode} />
      {showSettings && <TableSettings roomCode={roomCode} onClose={() => setShowSettings(false)} />}
    </div>
  )
}
