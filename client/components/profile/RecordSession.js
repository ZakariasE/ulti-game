import { useEffect, useRef, useState } from 'react'
import { CLIP_LABELS } from '../../lib/voice'
import { openMic, playUrl, prepareClip } from '../../lib/soundPrep'
import styles from '../../styles/Profile.module.css'
import cs from '../../styles/CustomSounds.module.css'
import { useT } from '../../lib/i18n'

const KEYS = Object.keys(CLIP_LABELS)

// Guided recording of every word in one go: start → the word is shown → click
// (or Space) to record, click again to finish → the next word comes up. Then
// review each take, re-record or drop any, and save them all.
export default function RecordSession({ request, onClose }) {
  const t = useT()
  const [stage, setStage] = useState('intro') // intro | record | review
  const [index, setIndex] = useState(0)
  const [takes, setTakes] = useState({}) // key → { wav, url, duration, error }
  const [recKey, setRecKey] = useState(null) // the word being recorded right now
  const [elapsed, setElapsed] = useState(0)
  const [saving, setSaving] = useState(null) // { done, total }
  const [error, setError] = useState(null)
  const mic = useRef(null)
  const latest = useRef(null) // newest sounds map from the server
  const takesRef = useRef(takes)
  takesRef.current = takes

  useEffect(() => () => {
    mic.current?.close()
    Object.values(takesRef.current).forEach((tk) => tk.url && URL.revokeObjectURL(tk.url))
  }, [])
  useEffect(() => {
    if (!recKey) return
    const started = Date.now()
    setElapsed(0)
    const iv = setInterval(() => setElapsed(Date.now() - started), 100)
    return () => clearInterval(iv)
  }, [recKey])

  const start = async () => {
    setError(null)
    try {
      mic.current = await openMic()
    } catch {
      return setError(t('Nincs hozzáférés a mikrofonhoz'))
    }
    setStage('record')
  }

  // Record one take for `key`; resolves once it is processed.
  const record = async (key) => {
    setRecKey(key)
    const blob = await mic.current.take()
    setRecKey(null)
    const clip = await prepareClip(blob)
    setTakes((all) => {
      if (all[key]?.url) URL.revokeObjectURL(all[key].url)
      return { ...all, [key]: clip }
    })
  }

  const finishRecording = () => mic.current?.stop()

  const recordCurrent = async () => {
    await record(KEYS[index])
    next()
  }
  const next = () => {
    if (index + 1 >= KEYS.length) setStage('review')
    else setIndex((i) => i + 1)
  }

  // Space toggles recording in the guided stage.
  useEffect(() => {
    if (stage !== 'record') return
    const onKey = (e) => {
      if (e.code !== 'Space' || e.repeat) return
      e.preventDefault()
      if (recKey) finishRecording()
      else recordCurrent()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const drop = (key) => setTakes((all) => {
    const { [key]: gone, ...rest } = all
    if (gone?.url) URL.revokeObjectURL(gone.url)
    return rest
  })

  const saveAll = async () => {
    const ready = Object.entries(takes).filter(([, tk]) => tk.wav)
    let left = Object.keys(takes).length - ready.length // unusable takes stay listed
    setSaving({ done: 0, total: ready.length })
    for (const [key, tk] of ready) {
      try {
        latest.current = (await request('sound:upload', { key, data: tk.wav })).sounds
        drop(key)
      } catch (e) {
        left++
        setTakes((all) => ({ ...all, [key]: { ...all[key], wav: null, error: e.message } }))
      }
      setSaving((s) => ({ ...s, done: s.done + 1 }))
    }
    setSaving(null)
    if (!left) {
      mic.current?.close()
      onClose(latest.current)
    }
  }

  const close = () => { mic.current?.close(); onClose(latest.current) }
  const secs = (ms) => `${(ms / 1000).toFixed(1)} s`

  if (stage === 'intro') {
    return (
      <section className={styles.panel}>
        <h2>{t('Felvétel sorban')}</h2>
        <p className={styles.muted}>
          {t('Sorban megmutatjuk a szavakat ({n} db). Kattints (vagy nyomd meg a szóközt) a felvételhez, mondd ki a szót, majd kattints újra — jön a következő. A végén egyenként meghallgathatod, újra felveheted vagy elvetheted őket, és csak a mentéskor kerülnek fel.', { n: KEYS.length })}
        </p>
        {error && <p className={styles.error}>{error}</p>}
        <div className={cs.sessionBar}>
          <button className={`${cs.btn} ${cs.primary} ${cs.big}`} onClick={start}>{t('Kezdés')}</button>
          <button className={cs.btn} onClick={close}>{t('Mégse')}</button>
        </div>
      </section>
    )
  }

  if (stage === 'record') {
    const key = KEYS[index]
    return (
      <section className={styles.panel}>
        <div className={cs.progress}>{index + 1} / {KEYS.length}</div>
        <div className={cs.prompt}>{CLIP_LABELS[key]}</div>
        <div className={cs.sessionBar}>
          {recKey ? (
            <button className={`${cs.btn} ${cs.recBtn} ${cs.big}`} onClick={finishRecording}>■ {t('Kész')} · {secs(elapsed)}</button>
          ) : (
            <>
              <button className={`${cs.btn} ${cs.primary} ${cs.big}`} onClick={recordCurrent}>● {t('Felvétel')}</button>
              <button className={cs.btn} onClick={next}>{t('Kihagyás')}</button>
              <button className={cs.btn} onClick={() => setStage('review')}>{t('Befejezés')}</button>
            </>
          )}
        </div>
        <p className={styles.note}>{t('Szóköz: felvétel / kész. Legfeljebb 3 másodperc, a csendet levágjuk.')}</p>
      </section>
    )
  }

  const list = KEYS.filter((k) => takes[k])
  const ready = list.filter((k) => takes[k].wav).length
  return (
    <section className={styles.panel}>
      <h2>{t('Felvételek áttekintése')}</h2>
      {!list.length && <p className={styles.muted}>{t('Nincs felvétel.')}</p>}
      <table className={cs.table}>
        <tbody>
          {list.map((key) => {
            const tk = takes[key]
            return (
              <tr key={key}>
                <td className={cs.word}>{CLIP_LABELS[key]}</td>
                <td>{tk.url ? <button className={`${cs.btn} ${cs.own}`} onClick={() => playUrl(tk.url)}>▶ {secs(tk.duration * 1000)}</button> : null}</td>
                <td>
                  <div className={cs.actions}>
                    {recKey === key
                      ? <button className={`${cs.btn} ${cs.recBtn}`} onClick={finishRecording}>■ {t('Kész')} · {secs(elapsed)}</button>
                      : <button className={cs.btn} disabled={!!recKey || !!saving} onClick={() => record(key)}>● {t('Újra')}</button>}
                    <button className={cs.btn} disabled={!!recKey || !!saving} onClick={() => drop(key)}>{t('Elvetés')}</button>
                    {tk.error && <span className={styles.error}>{t(tk.error)}</span>}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className={cs.sessionBar}>
        <button className={`${cs.btn} ${cs.primary} ${cs.big}`} disabled={!ready || !!recKey || !!saving} onClick={saveAll}>
          {saving ? `${t('Mentés…')} ${saving.done}/${saving.total}` : `${t('Mind mentése')} (${ready})`}
        </button>
        <button className={cs.btn} disabled={!!saving} onClick={close}>{t('Mégse')}</button>
      </div>
    </section>
  )
}
