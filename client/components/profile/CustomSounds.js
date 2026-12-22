import { useEffect, useRef, useState } from 'react'
import { useSocket } from '../../context/SocketContext'
import { CLIP_LABELS, customClipUrl, defaultClipUrl } from '../../lib/voice'
import styles from '../../styles/Profile.module.css'
import cs from '../../styles/CustomSounds.module.css'
import { useT } from '../../lib/i18n'

const MAX_BYTES = 1024 * 1024
const MAX_SECONDS = 3
const ACCEPT = '.mp3,.ogg,.oga,.wav,audio/mpeg,audio/ogg,audio/wav,audio/x-wav'

// Length of an audio file, by decoding it (null if the browser can't).
async function measure(buf) {
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) return null
  const ctx = new Ctx()
  try {
    return (await ctx.decodeAudioData(buf.slice(0))).duration
  } catch {
    return null
  } finally {
    ctx.close()
  }
}

let preview = null
function play(url) {
  if (preview) preview.pause()
  preview = new Audio(url)
  preview.play().catch(() => {})
}

// Profile tab: the player's own clip for each spoken word. Everyone at their
// table hears these instead of the default voice (server/src/sounds.js).
export default function CustomSounds({ userId }) {
  const t = useT()
  const { request, connected } = useSocket()
  const [sounds, setSounds] = useState(null) // { key: version }
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null) // { key, text, error }
  const inputs = useRef({})

  useEffect(() => {
    if (!connected) return
    request('sound:list', { userIds: [userId] })
      .then((r) => setSounds((r.sounds || {})[userId] || {}), (e) => setMsg({ text: e.message, error: true }))
  }, [connected, userId])

  const upload = async (key, file) => {
    if (!file) return
    setMsg(null)
    if (file.size > MAX_BYTES) return setMsg({ key, text: t('A hangfájl legfeljebb 1 MB lehet'), error: true })
    const buf = await file.arrayBuffer()
    const duration = await measure(buf)
    if (duration == null) return setMsg({ key, text: t('Csak MP3, OGG vagy WAV hangfájl tölthető fel'), error: true })
    if (duration > MAX_SECONDS + 0.05) return setMsg({ key, text: t('A hang legfeljebb 3 másodperc lehet'), error: true })
    setBusy(key)
    try {
      const r = await request('sound:upload', { key, data: buf, duration })
      setSounds(r.sounds || {})
      setMsg({ key, text: t('Feltöltve') })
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

  return (
    <section className={styles.panel}>
      <h2>{t('Saját hangok')}</h2>
      <p className={styles.muted}>
        {t('Tölts fel saját hangot bármelyik bemondáshoz: az asztalnál mindenki ezt hallja tőled az alap hang helyett. MP3, OGG vagy WAV, legfeljebb 1 MB és 3 másodperc.')}
      </p>
      {!sounds ? <p className={styles.muted}>{t('Betöltés…')}</p> : (
        <table className={cs.table}>
          <tbody>
            {Object.entries(CLIP_LABELS).map(([key, label]) => (
              <tr key={key}>
                <td className={cs.word}>{label}</td>
                <td><button className={cs.btn} onClick={() => play(defaultClipUrl(key))}>▶ {t('Alap')}</button></td>
                <td>
                  {sounds[key]
                    ? <button className={`${cs.btn} ${cs.own}`} onClick={() => play(customClipUrl(userId, key, sounds[key]))}>▶ {t('Saját')}</button>
                    : <span className={cs.none}>—</span>}
                </td>
                <td><div className={cs.actions}>
                  <input
                    ref={(el) => { inputs.current[key] = el }} type="file" accept={ACCEPT} hidden
                    onChange={(e) => { upload(key, e.target.files[0]); e.target.value = '' }}
                  />
                  <button className={cs.btn} disabled={busy === key} onClick={() => inputs.current[key]?.click()}>
                    {sounds[key] ? t('Csere') : t('Feltöltés')}
                  </button>
                  {sounds[key] && <button className={cs.btn} disabled={busy === key} onClick={() => remove(key)}>{t('Eltávolítás')}</button>}
                  {msg?.key === key && <span className={msg.error ? styles.error : cs.ok}>{msg.text}</span>}
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {msg && !msg.key && <p className={styles.error}>{t(msg.text)}</p>}
    </section>
  )
}
