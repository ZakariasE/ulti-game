import { useState, useEffect } from 'react'
import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import styles from '../../styles/RoundResult.module.css'
import BuliReceipt from './BuliReceipt'
import { useT } from '../../lib/i18n'

// Shown when a buli ends: per-player buli points, kötelező penalties, premium,
// and running declaredScores. Offers the next buli (needs all players to agree,
// like the next-hand button) or the final settlement.
export default function BuliResult({ roomCode, onElszamolas }) {
  const t = useT()
  const { state } = useGame()
  const { emit } = useSocket()
  const { phase, buli, players, declaredScores, readyState, closedIds = [] } = state
  // Someone closed the game from Elszámolás → no further buli for anyone.
  const closedBy = players.filter((p) => closedIds.includes(p.id)).map((p) => p.name)
  const [clicked, setClicked] = useState(false)
  const [showReceipt, setShowReceipt] = useState(false)

  // Reset the latch whenever a fresh buli result arrives.
  useEffect(() => { setClicked(false) }, [buli?.result])

  if (phase !== 'BULI_OVER' || !buli?.result) return null
  const r = buli.result

  function nextBuli() {
    setClicked(true)
    emit('buli:next', { roomCode })
  }

  return (
    <div className={styles.overlay}>
      <div className={styles.modal}>
        <h2>{t('Buli vége')} (#{r.index})</h2>

        <table className={styles.scoreTable}>
          <thead>
            <tr><th>{t('Játékos')}</th><th>{t('Buli pont')}</th><th>{t('Büntetés')}</th><th>{t('Prémium')}</th><th>{t('Összesen')}</th></tr>
          </thead>
          <tbody>
            {players.map((p) => {
              const pen = r.penalties[p.id] || 0
              const prem = r.premiums[p.id] || 0
              const total = declaredScores[p.id] ?? 0
              return (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{r.points[p.id] ?? 0}</td>
                  <td className={pen < 0 ? styles.neg : ''}>{pen || ''}</td>
                  <td className={prem > 0 ? styles.pos : prem < 0 ? styles.neg : ''}>{prem > 0 ? `+${prem}` : prem || ''}</td>
                  <td className={total >= 0 ? styles.pos : styles.neg}>{total >= 0 ? `+${total}` : total}</td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {closedBy.length ? (
          <>
            <p className={styles.waiting}>{t('{names} lezárta a játékot — több buli nem indítható.', { names: closedBy.join(', ') })}</p>
            {onElszamolas && <button className={styles.btn} onClick={onElszamolas}>{t('Elszámolás')}</button>}
          </>
        ) : clicked ? (
          <p className={styles.waiting}>
            {t('Várakozás a többi játékosra')}
            {readyState ? ` (${readyState.readyCount}/${readyState.total} ${t('kész')})` : '...'}
          </p>
        ) : (
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
            <button className={styles.btn} onClick={nextBuli}>{t('Következő buli')}</button>
            {onElszamolas && <button className={styles.btn} onClick={onElszamolas}>{t('Elszámolás')}</button>}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <button className={styles.btn} onClick={() => setShowReceipt(true)}>{t('Nyugta')}</button>
        </div>
        {showReceipt && <BuliReceipt buliIndex={r.index} onClose={() => setShowReceipt(false)} />}
      </div>
    </div>
  )
}
