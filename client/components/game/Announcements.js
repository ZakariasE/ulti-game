import { useEffect, useRef } from 'react'
import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import { useLang } from '../../lib/i18n'
import { getVoiceSettings, speak } from '../../lib/voice'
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

// Speak each new announcement once (see lib/voice). A player's own action is
// read as their short bubble line ("Passz", "Kontra: Parti"…); table-wide
// notices as their full text. Your own actions stay silent unless enabled.
// Players with an account may have uploaded their own sounds; the map is
// fetched for the table's accounts at the start of each hand.
function useTableSounds(players, phase) {
  const { request, connected } = useSocket()
  const map = useRef({})
  const userIds = players.map((p) => p.userId).filter(Boolean).sort().join(',')
  useEffect(() => {
    if (!connected || !userIds) { map.current = {}; return }
    request('sound:list', { userIds: userIds.split(',').map(Number) })
      .then((r) => { map.current = r.sounds || {} }, () => {})
  }, [userIds, phase === 'BIDDING', connected])
  return map
}

function useSpokenAnnouncements(list, myPlayerId, lang, players, sounds) {
  const lastId = useRef(null)
  useEffect(() => {
    const maxId = list.reduce((m, a) => Math.max(m, a.id), 0)
    // First render (or a fresh game resetting the counter): don't read the backlog.
    if (lastId.current == null || maxId < lastId.current) { lastId.current = maxId; return }
    const fresh = list.filter((a) => a.id > lastId.current)
    lastId.current = Math.max(lastId.current, maxId)
    const { self } = getVoiceSettings()
    for (const a of fresh) {
      if (a.playerId && a.playerId === myPlayerId && !self) continue
      const uid = a.playerId && players.find((p) => p.id === a.playerId)?.userId
      const custom = uid && sounds.current[uid] ? { userId: uid, sounds: sounds.current[uid] } : null
      speak(a.bubble || a.text, lang, { custom })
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
  const sounds = useTableSounds(state.players, state.phase)
  useSpokenAnnouncements(list, state.myPlayerId, lang, state.players, sounds)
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
