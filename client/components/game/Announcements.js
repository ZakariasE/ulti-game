import { useEffect, useRef } from 'react'
import { useGame } from '../../context/GameContext'
import { useLang } from '../../lib/i18n'
import { getVoiceSettings, speak } from '../../lib/voice'
import styles from '../../styles/Announcements.module.css'

const DISPLAY_MS = 3000
const CHAT_MS = 6000 // chat bubbles get longer to be read

// Auto-dismiss an announcement after DISPLAY_MS (renders nothing itself).
function Timer({ id, ms = DISPLAY_MS }) {
  const { dispatch } = useGame()
  useEffect(() => {
    const t = setTimeout(() => dispatch({ type: 'DISMISS_ANNOUNCEMENT', id }), ms)
    return () => clearTimeout(t)
  }, [id])
  return null
}

// Speak each new announcement once (see lib/voice). A player's own action is
// read as their short bubble line ("Passz", "Kontra: Parti"…); table-wide
// notices as their full text. Your own actions stay silent unless enabled.
function useSpokenAnnouncements(list, myPlayerId, lang) {
  const lastId = useRef(null)
  useEffect(() => {
    const maxId = list.reduce((m, a) => Math.max(m, a.id), 0)
    // First render (or a fresh game resetting the counter): don't read the backlog.
    if (lastId.current == null || maxId < lastId.current) { lastId.current = maxId; return }
    const fresh = list.filter((a) => a.id > lastId.current)
    lastId.current = Math.max(lastId.current, maxId)
    const { self } = getVoiceSettings()
    for (const a of fresh) {
      if (a.kind === 'chat' || a.kind === 'settings') continue // read, not spoken
      if (a.playerId && a.playerId === myPlayerId && !self) continue
      speak(a.bubble || a.text, lang)
    }
  }, [list, myPlayerId, lang])
}

// Transient notifications. Ones tied to a player (bids, kontra, jelentés) are
// shown as speech bubbles at that player's seat (see Seat); the rest (contract
// won, trump revealed, redeal…) appear as a plaque over the table.
export default function Announcements() {
  const { state } = useGame()
  const { lang } = useLang()
  const list = state.announcements
  useSpokenAnnouncements(list, state.myPlayerId, lang)
  if (!list.length) return null
  const central = list.filter((a) => !a.bubble)
  return (
    <>
      {/* Trick-bound bubbles have no timer: they go when their trick ends. */}
      {list.filter((a) => a.untilTrick == null).map((a) => <Timer key={a.id} id={a.id} ms={a.kind === 'chat' ? CHAT_MS : DISPLAY_MS} />)}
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
