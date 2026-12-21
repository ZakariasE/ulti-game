import { useEffect } from 'react'
import { useGame } from '../../context/GameContext'
import styles from '../../styles/Announcements.module.css'

const DISPLAY_MS = 3000

// Auto-dismiss an announcement after DISPLAY_MS (renders nothing itself).
function Timer({ id }) {
  const { dispatch } = useGame()
  useEffect(() => {
    const t = setTimeout(() => dispatch({ type: 'DISMISS_ANNOUNCEMENT', id }), DISPLAY_MS)
    return () => clearTimeout(t)
  }, [id])
  return null
}

// Transient notifications. Ones tied to a player (bids, kontra, jelentés) are
// shown as speech bubbles at that player's seat (see Seat); the rest (contract
// won, trump revealed, redeal…) appear as a plaque over the table.
export default function Announcements() {
  const { state } = useGame()
  const list = state.announcements
  if (!list.length) return null
  const central = list.filter((a) => !a.bubble)
  return (
    <>
      {list.map((a) => <Timer key={a.id} id={a.id} />)}
      {central.length > 0 && (
        <div className={styles.stack} aria-live="polite">
          {central.map((a) => (
            <div key={a.id} className={`${styles.toast} ${styles[a.kind] || ''}`}>{a.text}</div>
          ))}
        </div>
      )}
    </>
  )
}
