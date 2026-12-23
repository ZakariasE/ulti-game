import { useState } from 'react'
import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import styles from '../../styles/WaitingRoom.module.css'
import CardFan from './CardFan'
import Chat from '../game/Chat'
import { DEFAULT_CURRENCY, fmtMoney } from '../../lib/currency'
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

  const rules = []
  if (options?.felkezes) rules.push(t('Félkezes (5 lap, 4×)'))
  if (options?.felkezes && options?.redealDouble === false) rules.push(t('Újraosztás: tripla (×3, ×5, ×7…)'))
  if (options?.fourAces === false) rules.push(t('Négy ász kikapcsolva'))
  rules.push(options?.sitterView === false
    ? t('A kimaradó osztó nem látja a lapokat')
    : t('A kimaradó osztó látja a lapokat (elrejthető)'))
  if (options?.buli?.on) {
    const hands = options.buli.handsPerBuli ?? (players.length === 4 ? 24 : 18)
    rules.push(`Buli — ${hands} ${t('leosztás')}${options.buli.handsPerBuli == null ? ` (${t('3 fő: 18, 4 fő: 24')})` : ''}, ${t('prémium')} ${options.buli.premium}`)
  }
  if (options?.kotelezo?.on) rules.push(`${t('Kötelező mondások')} (Ulti −${options.kotelezo.ultiPenalty}, Betli/40-100 −${options.kotelezo.betliPenalty})`)
  if (options?.stake != null) rules.push(`${t('Tét')}: ${fmtMoney(options.stake, options.currency || DEFAULT_CURRENCY)} ${t('/ pont')}`)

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
        <h3>{t('Házirend')}</h3>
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
    </div>
  )
}
