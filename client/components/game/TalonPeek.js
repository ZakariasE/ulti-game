import { useState } from 'react'
import { useGame } from '../../context/GameContext'
import CardComponent from './CardComponent'
import styles from '../../styles/TalonPeek.module.css'
import { useT } from '../../lib/i18n'

// Declarer only: peek at the 2 talon cards they put down, any time during play.
export default function TalonPeek() {
  const t = useT()
  const { state } = useGame()
  const { phase, myTalon, declarerId, myPlayerId } = state
  const [open, setOpen] = useState(false)

  if (phase !== 'PLAYING' || declarerId !== myPlayerId || !myTalon || !myTalon.length) return null

  return (
    <div className={styles.wrap}>
      <button className={styles.toggle} onClick={() => setOpen((o) => !o)}>
        {open ? t('Talon elrejtése') : t('Talon megtekintése')}
      </button>
      {open && (
        <div className={styles.cards}>
          {myTalon.map((card) => <CardComponent key={card.id} card={card} size="small" />)}
        </div>
      )}
    </div>
  )
}
