import CardComponent from './CardComponent'
import TrickPile from './TrickPile'
import Seat from './Seat'
import styles from '../../styles/OpponentArea.module.css'

// An opponent at the table: their seat plate, a fan of card backs (or their
// actual cards when revealed — terített, or the 4-player sitter's view) and the
// tricks they've won. `hiddenNote`: I sit out and this player hides their hand.
export default function OpponentArea({ player, cardCount, revealable, revealedCards, revealLabel, hiddenNote, sittingOut, seatProps, bubbleSide = 'right' }) {
  const revealed = revealedCards && revealedCards.length > 0
  const n = Math.min(cardCount, 12)

  return (
    <div className={`${styles.area} ${sittingOut ? styles.sitOut : ''}`}>
      <Seat player={player} sittingOut={sittingOut} bubbleSide={bubbleSide} {...seatProps} />
      <div className={styles.row}>
        {revealed ? (
          <div className={styles.revealWrap}>
            {revealLabel && <div className={styles.revealLabel}>{revealLabel}</div>}
            {/* Full-size cards so they're readable; overlap only as much as the count needs. */}
            <div className={`${styles.revealed} ${revealedCards.length > 6 ? styles.many : ''}`}>
              {revealedCards.map((card) => <CardComponent key={card.id} card={card} hoverable />)}
            </div>
          </div>
        ) : n > 0 ? (
          <div className={styles.fan} style={{ width: 40 + n * 9 }}>
            {hiddenNote && <div className={`${styles.revealLabel} ${styles.hiddenNote}`}>{hiddenNote}</div>}
            {Array.from({ length: n }).map((_, i) => {
              const a = (i - (n - 1) / 2) * 5
              return (
                <div key={i} className={styles.fanCard}
                  style={{ transform: `translateX(${(i - (n - 1) / 2) * 9}px) rotate(${a}deg)` }}>
                  <CardComponent faceDown size="tiny" />
                </div>
              )
            })}
          </div>
        ) : null}
        <TrickPile ownerId={player.id} revealable={revealable} align="center" drop="down" />
      </div>
    </div>
  )
}
