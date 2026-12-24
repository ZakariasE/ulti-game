import { useGame } from '../../context/GameContext'
import CardComponent from './CardComponent'
import styles from '../../styles/TalonPeek.module.css'
import { useT } from '../../lib/i18n'

// Someone picked up the talon I put down: show me (only me — the server sends
// it to nobody else) which 2 cards they took, until I close it or bidding ends.
export default function TalonFlash() {
  const t = useT()
  const { state, dispatch } = useGame()
  const { phase, talonTaken, players } = state
  if (phase !== 'BIDDING' || !talonTaken || !talonTaken.cards?.length) return null
  const name = players.find((p) => p.id === talonTaken.byId)?.name || '?'
  return (
    <div className={`${styles.wrap} ${styles.flash}`} role="status">
      <span className={styles.flashText}>{t('{name} felvette a talonodat:', { name })}</span>
      <div className={styles.cards}>
        {talonTaken.cards.map((card) => <CardComponent key={card.id} card={card} size="small" />)}
      </div>
      <button className={styles.close} onClick={() => dispatch({ type: 'TALON_TAKEN_DISMISS' })}
        aria-label={t('Bezárás')} title={t('Bezárás')}>×</button>
    </div>
  )
}
