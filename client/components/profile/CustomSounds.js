import { useEffect, useRef, useState } from 'react'
import { useSocket } from '../../context/SocketContext'
import { CLIP_LABELS, customClipUrl, defaultClipUrl } from '../../lib/voice'
import { MAX_FILE_BYTES, canRecord, openMic, playUrl, prepareClip } from '../../lib/soundPrep'
import RecordSession from './RecordSession'
import styles from '../../styles/Profile.module.css'
import cs from '../../styles/CustomSounds.module.css'
import { useT } from '../../lib/i18n'

// Profile tab: the player's own clip for each spoken word. Everyone at their
// table hears these instead of the default voice (server/src/sounds.js).
// Per word: record or pick a file → preview (already trimmed and levelled) →
// save or discard. *Felvétel sorban* walks through every word in one go.
export default function CustomSounds({ userId }) {
  const t = useT()
  const { request, connected } = useSocket()
  const [sounds, setSounds] = useState(null) // saved: { key: version }
  const [draft, setDraft] = useState(null) // { key, wav, url, duration, error } — not saved yet
  const [recKey, setRecKey] = useState(null)
  const [elapsed, setElapsed] = useState(0)
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null) // { key, text, error }
  const [session, setSession] = useState(false)
  const [mayRecord, setMayRecord] = useState(false)
  const mic = useRef(null)
  const inputs = useRef({})

  useEffect(() => setMayRecord(canRecord()), [])
  useEffect(() => {
    if (!connected) return
    request('sound:list', { userIds: [userId] })
      .then((r) => setSounds((r.sounds || {})[userId] || {}), (e) => setMsg({ text: e.message, error: true }))
  }, [connected, userId])
  useEffect(() => {
    if (!recKey) return
    const started = Date.now()
    setElapsed(0)
    const iv = setInterval(() => setElapsed(Date.now() - started), 100)
    return () => clearInterval(iv)
  }, [recKey])
  useEffect(() => () => mic.current?.close(), [])
  useEffect(() => () => { if (draft?.url) URL.revokeObjectURL(draft.url) }, [draft])

  const makeDraft = async (key, blob) => {
    const clip = await prepareClip(blob)
    setDraft({ key, ...clip })
  }

  const record = async (key) => {
    setMsg(null)
    setDraft(null)
    try {
      mic.current = await openMic()
    } catch {
      return setMsg({ key, text: t('Nincs hozzáférés a mikrofonhoz'), error: true })
    }
    setRecKey(key)
    const blob = await mic.current.take()
    mic.current.close()
    mic.current = null
    setRecKey(null)
    await makeDraft(key, blob)
  }

  const pickFile = (key, file) => {
    if (!file) return
    setMsg(null)
    if (file.size > MAX_FILE_BYTES) return setMsg({ key, text: t('A hangfájl legfeljebb 1 MB lehet'), error: true })
    makeDraft(key, file)
  }

  const save = async () => {
    const { key, wav } = draft
    setBusy(key)
    try {
      const r = await request('sound:upload', { key, data: wav })
      setSounds(r.sounds || {})
      setDraft(null)
      setMsg({ key, text: t('Elmentve') })
    } catch (e) {
      setMsg({ key, text: t(e.message), error: true })
    } finally {
      setBusy(null)
    }
  }

  const remove = async (key) => {
    setBusy(key)
    try {
      const r = await request('sound:delete', { key })
      setSounds(r.sounds || {})
      setMsg(null)
    } catch (e) {
      setMsg({ key, text: t(e.message), error: true })
    } finally {
      setBusy(null)
    }
  }

  if (session) {
    return (
      <RecordSession
        request={request}
        onClose={(saved) => { if (saved) setSounds(saved); setSession(false) }}
      />
    )
  }

  const actions = (key) => {
    if (recKey === key) {
      return <button className={`${cs.btn} ${cs.recBtn}`} onClick={() => mic.current?.stop()}>■ {t('Kész')} · {(elapsed / 1000).toFixed(1)} s</button>
    }
    if (draft?.key === key) {
      return (
        <>
          {draft.url && <button className={`${cs.btn} ${cs.own}`} onClick={() => playUrl(draft.url)}>▶ {t('Meghallgatás')}</button>}
          {draft.wav && (
            <button className={`${cs.btn} ${cs.primary}`} disabled={busy === key} onClick={save}>
              {busy === key ? t('Mentés…') : t('Mentés')}
            </button>
          )}
          <button className={cs.btn} disabled={busy === key} onClick={() => setDraft(null)}>{t('Elvetés')}</button>
          {draft.error && <span className={styles.error}>{t(draft.error)}</span>}
        </>
      )
    }
    const idle = !recKey && busy !== key
    return (
      <>
        {mayRecord && <button className={cs.btn} disabled={!idle} onClick={() => record(key)}>● {t('Felvétel')}</button>}
        <input
          ref={(el) => { inputs.current[key] = el }} type="file" accept="audio/*" hidden
          onChange={(e) => { pickFile(key, e.target.files[0]); e.target.value = '' }}
        />
        <button className={cs.btn} disabled={!idle} onClick={() => inputs.current[key]?.click()}>{t('Fájl…')}</button>
        {sounds[key] && <button className={cs.btn} disabled={!idle} onClick={() => remove(key)}>{t('Eltávolítás')}</button>}
      </>
    )
  }

  return (
    <section className={styles.panel}>
      <h2>{t('Saját hangok')}</h2>
      <p className={styles.muted}>
        {t('Vedd fel vagy tölts fel saját hangot bármelyik bemondáshoz: az asztalnál mindenki ezt hallja tőled az alap hang helyett. Legfeljebb 3 másodperc; a csendet levágjuk, a hangerőt kiegyenlítjük.')}
      </p>
      {mayRecord && (
        <div className={cs.sessionBar}>
          <button className={`${cs.btn} ${cs.primary}`} disabled={!!recKey} onClick={() => { setDraft(null); setSession(true) }}>
            ● {t('Felvétel sorban')}
          </button>
          <span className={styles.note}>{t('Az összes szó egymás után, a végén áttekintéssel.')}</span>
        </div>
      )}
      {!sounds ? <p className={styles.muted}>{t('Betöltés…')}</p> : (
        <table className={cs.table}>
          <tbody>
            {Object.entries(CLIP_LABELS).map(([key, label]) => (
              <tr key={key}>
                <td className={cs.word}>{label}</td>
                <td><button className={cs.btn} onClick={() => playUrl(defaultClipUrl(key))}>▶ {t('Alap')}</button></td>
                <td>
                  {sounds[key]
                    ? <button className={`${cs.btn} ${cs.own}`} onClick={() => playUrl(customClipUrl(userId, key, sounds[key]))}>▶ {t('Saját')}</button>
                    : <span className={cs.none}>—</span>}
                </td>
                <td>
                  <div className={cs.actions}>
                    {actions(key)}
                    {msg?.key === key && <span className={msg.error ? styles.error : cs.ok}>{msg.text}</span>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {msg && !msg.key && <p className={styles.error}>{t(msg.text)}</p>}
    </section>
  )
}
