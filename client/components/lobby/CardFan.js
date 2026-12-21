import CardComponent from '../game/CardComponent'
import styles from '../../styles/CardFan.module.css'

const FAN = [
  { id: 'fan-makk', suit: 'makk', rank: 'asz' },
  { id: 'fan-piros', suit: 'piros', rank: 'kiraly' },
  { id: 'fan-zold', suit: 'zold', rank: 'felso' },
  { id: 'fan-tok', suit: 'tok', rank: '7' },
]

// Decorative fan of cards for the lobby header.
export default function CardFan() {
  return (
    <div className={styles.fan} aria-hidden="true">
      {FAN.map((c, i) => (
        <div key={c.id} className={styles.card}
          style={{ transform: `rotate(${(i - 1.5) * 11}deg) translateY(${Math.abs(i - 1.5) * 6}px)`, animationDelay: `${i * 70}ms` }}>
          <CardComponent card={c} size="small" />
        </div>
      ))}
    </div>
  )
}
