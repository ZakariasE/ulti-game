import { useState } from 'react'
import { useGame } from '../../context/GameContext'
import CardComponent from './CardComponent'
import styles from '../../styles/TrickPile.module.css'
import { useT } from '../../lib/i18n'

// A little stack of won tricks shown in front of a player. Hovering reveals the
// captured cards grouped by trick for piles on the viewer's side; an opponent's
// pile shows only the hand's latest trick, and only if that player took it.
export default function TrickPile({ ownerId, revealable, align = 'center', drop = 'up' }) {
  const t = useT()
  const { state } = useGame()
  const [open, setOpen] = useState(false)

  // Keep the global trick number so the reveal shows which trick each set of 3 was.
  const tricks = state.completedTricks
    .map((t, i) => ({ ...t, num: i + 1 }))
    .filter((t) => t.winnerId === ownerId)

  if (tricks.length === 0) return null

  const all = state.completedTricks
  const latest = all.length && all[all.length - 1].winnerId === ownerId ? { ...all[all.length - 1], num: all.length } : null
  const shown = revealable ? tricks : (latest ? [latest] : [])

  return (
    <div
      className={`${styles.pile} ${shown.length ? styles.peekable : ''}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <div className={styles.stack}>
        {tricks.map((_, i) => (
          <div key={i} className={styles.stackCard} style={{ left: i * 4, top: i * 2 }} />
        ))}
      </div>
      <div className={styles.count}>{tricks.length} {t('ütés')}</div>

      {open && shown.length > 0 && (
        <div className={`${styles.popover} ${styles[align]} ${styles[drop]}`}>
          <div className={styles.popTitle}>{revealable ? t('Megnyert ütések') : t('Utolsó ütés')}</div>
          <div className={styles.groups}>
            {shown.map((t) => (
              <div key={t.num} className={styles.group}>
                <div className={styles.groupLabel}>#{t.num}</div>
                <div className={styles.groupCards}>
                  {t.cards.map((c) => (
                    <CardComponent key={c.card.id} card={c.card} size="small" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
