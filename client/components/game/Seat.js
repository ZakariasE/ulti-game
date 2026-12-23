import styles from '../../styles/Seat.module.css'
import { useT } from '../../lib/i18n'

const initials = (name = '?') =>
  name.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?'

// A player's place at the table: avatar, name, score and role chips. A fresh
// action (bid, kontra, jelentés) pops up as a speech bubble; during bidding the
// player's latest action stays as a quiet tag.
export default function Seat({ player, isMe, score, isDealer, isDeclarer, isActive, sittingOut,
  marriages, bubble, lastBid, bubbleSide = 'down', children }) {
  const t = useT()
  const cls = [styles.seat, isActive ? styles.active : '', sittingOut ? styles.sitOut : '', isMe ? styles.me : '']
    .filter(Boolean).join(' ')
  return (
    <div className={cls}>
      <div className={styles.avatar}>
        {initials(player?.name)}
        {isDeclarer && <span className={styles.crown} title={t('Felvevő')}>♛</span>}
      </div>
      <div className={styles.info}>
        <div className={styles.name}>{player?.name}{isMe ? ` (${t('te')})` : ''}</div>
        <div className={styles.score}>{score ?? 0} {t('pont')}</div>
        <div className={styles.chips}>
          {player && player.isConnected === false && <span className={`${styles.chip} ${styles.offline}`}>{t('nincs itt')}</span>}
          {isDealer && <span className={styles.chip}>{sittingOut ? t('oszt — kimarad') : t('osztó')}</span>}
          {isDeclarer && <span className={`${styles.chip} ${styles.gold}`}>{t('felvevő')}</span>}
          {marriages && <span className={`${styles.chip} ${styles.rose}`}>{marriages}</span>}
          {lastBid?.text && <span className={`${styles.chip} ${styles.bid}`}>{lastBid.text}</span>}
        </div>
      </div>
      {children}
      {bubble && (
        <div key={bubble.id} className={`${styles.bubble} ${styles[bubbleSide]} ${styles[bubble.kind] || ''} ${bubble.stay ? styles.stay : ''}`}>
          {bubble.bubble}
        </div>
      )}
    </div>
  )
}
