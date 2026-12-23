import { useEffect, useState } from 'react'
import { useT } from '../../lib/i18n'
import { setVoiceSettings, useVoiceSettings } from '../../lib/voice'
import styles from '../../styles/VoiceControl.module.css'

// Top-bar speaker button: mutes / unmutes the spoken announcements (saved per
// device). Volume, voice and "own actions too" keep their saved values.
export default function VoiceControl() {
  const t = useT()
  const s = useVoiceSettings()
  const [ok, setOk] = useState(false) // client-only: audio exists after hydration
  useEffect(() => { setOk(typeof Audio !== 'undefined') }, [])
  if (!ok) return null

  const label = s.muted ? t('Hang bekapcsolása') : t('Némítás')
  return (
    <button
      className={`${styles.btn} ${s.muted ? styles.off : ''}`}
      onClick={() => setVoiceSettings({ muted: !s.muted })}
      title={label}
      aria-label={label}
      aria-pressed={s.muted}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
        {s.muted ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M17 8.5a5 5 0 0 1 0 7M19.5 6a8.5 8.5 0 0 1 0 12" />}
      </svg>
    </button>
  )
}
