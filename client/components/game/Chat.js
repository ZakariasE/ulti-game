import { useEffect, useRef, useState } from 'react'
import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import { useT } from '../../lib/i18n'
import styles from '../../styles/Chat.module.css'

const MAX_LEN = 200 // = server/src/game/chat.js

// Top-bar button: opens / closes the chat panel, with the unread count.
export function ChatButton() {
  const t = useT()
  const { state, dispatch } = useGame()
  return (
    <button
      className={`${styles.toggle} ${state.chatOpen ? styles.toggleOn : ''}`}
      onClick={() => dispatch({ type: 'CHAT_TOGGLE' })}
      title={t('Chat')}
      aria-label={t('Chat')}
    >
      💬
      {state.chatUnread > 0 && <span className={styles.badge}>{state.chatUnread > 9 ? '9+' : state.chatUnread}</span>}
    </button>
  )
}

// The chat log + input. `floating` = the panel over the table (opened from the
// top bar); otherwise inline (the lobby).
export default function Chat({ roomCode, floating = false }) {
  const t = useT()
  const { state, dispatch } = useGame()
  const { emit } = useSocket()
  const [text, setText] = useState('')
  const listRef = useRef(null)
  const inputRef = useRef(null)
  const { chat, myPlayerId, chatOpen } = state

  // Keep the newest message in view.
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.length, chatOpen])
  useEffect(() => { if (floating && chatOpen) inputRef.current?.focus() }, [floating, chatOpen])
  // Esc closes the floating panel.
  useEffect(() => {
    if (!floating || !chatOpen) return
    const onKey = (e) => { if (e.key === 'Escape') dispatch({ type: 'CHAT_TOGGLE', open: false }) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [floating, chatOpen])

  if (floating && !chatOpen) return null

  const send = (e) => {
    e.preventDefault()
    const msg = text.trim()
    if (!msg) return
    emit('chat:send', { roomCode, text: msg })
    setText('')
  }
  const time = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  return (
    <div className={`${styles.panel} ${floating ? styles.floating : styles.inline}`}>
      <div className={styles.head}>
        <span>{t('Chat')}</span>
        {floating && (
          <button className={styles.close} onClick={() => dispatch({ type: 'CHAT_TOGGLE', open: false })} aria-label={t('Bezárás')}>×</button>
        )}
      </div>
      <div className={styles.list} ref={listRef}>
        {chat.length === 0 && <p className={styles.empty}>{t('Még nincs üzenet.')}</p>}
        {chat.map((m) => (
          <div key={m.id} className={`${styles.msg} ${m.playerId === myPlayerId ? styles.mine : ''}`}>
            <span className={styles.who}>{m.playerId === myPlayerId ? t('Te') : m.name}</span>
            <span className={styles.time}>{time(m.ts)}</span>
            <div className={styles.text}>{m.text}</div>
          </div>
        ))}
      </div>
      <form className={styles.form} onSubmit={send}>
        <input
          ref={inputRef}
          className={styles.input}
          value={text}
          maxLength={MAX_LEN}
          placeholder={t('Üzenet…')}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className={styles.send} disabled={!text.trim()}>{t('Küldés')}</button>
      </form>
    </div>
  )
}
