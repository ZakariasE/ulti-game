import { useEffect, useRef, useState } from 'react'
import { useLang, useT } from '../../lib/i18n'
import { setVoiceSettings, speak, supported, useVoiceSettings, useVoices } from '../../lib/voice'
import styles from '../../styles/VoiceControl.module.css'

// Top-bar speaker button: mute toggle plus a small menu for volume, voice and
// whether your own actions are read out too. Saved per device. "Felvett hangok"
// (the default) plays the recorded clips; picking a system voice reads every
// line with it instead.
export default function VoiceControl() {
  const t = useT()
  const { lang } = useLang()
  const s = useVoiceSettings()
  const voices = useVoices()
  const [open, setOpen] = useState(false)
  const [ok, setOk] = useState(false) // client-only: audio exists after hydration
  const [tts, setTts] = useState(false)
  const box = useRef(null)
  useEffect(() => { setOk(typeof Audio !== 'undefined'); setTts(supported()) }, [])
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  if (!ok) return null

  // Voices for the UI language first; all of them if the system has none.
  const forLang = voices.filter((v) => v.lang?.toLowerCase().startsWith(lang))
  const choices = forLang.length ? forLang : voices

  return (
    <div className={styles.wrap} ref={box}>
      <button
        className={`${styles.btn} ${s.muted ? styles.off : ''}`}
        onClick={() => setOpen((o) => !o)}
        title={t('Hangos bemondások')}
        aria-label={t('Hangos bemondások')}
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
          {s.muted ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M17 8.5a5 5 0 0 1 0 7M19.5 6a8.5 8.5 0 0 1 0 12" />}
        </svg>
      </button>
      {open && (
        <div className={styles.menu}>
          <label className={styles.row}>
            <input type="checkbox" checked={!s.muted} onChange={(e) => setVoiceSettings({ muted: !e.target.checked })} />
            {t('Hangos bemondások')}
          </label>
          <label className={styles.row}>
            <span>{t('Hangerő')}</span>
            <input
              type="range" min="0" max="1" step="0.05" value={s.volume} disabled={s.muted}
              onChange={(e) => setVoiceSettings({ volume: Number(e.target.value) })}
            />
          </label>
          <label className={styles.row}>
            <input type="checkbox" checked={s.self} disabled={s.muted} onChange={(e) => setVoiceSettings({ self: e.target.checked })} />
            {t('Saját bemondásaim is')}
          </label>
          <label className={styles.row}>
            <input type="checkbox" checked={s.others} disabled={s.muted} onChange={(e) => setVoiceSettings({ others: e.target.checked })} />
            {t('Mások saját hangjai')}
          </label>
          {tts && (
            <label className={styles.col}>
              <span>{t('Hang')}</span>
              <select value={s.voiceURI} disabled={s.muted} onChange={(e) => setVoiceSettings({ voiceURI: e.target.value })}>
                <option value="">{t('Felvett hangok')}</option>
                {choices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}
              </select>
            </label>
          )}
          <button className={styles.test} disabled={s.muted} onClick={() => speak(t('Passz'), lang, { force: true })}>
            {t('Próba')}
          </button>
        </div>
      )}
    </div>
  )
}
