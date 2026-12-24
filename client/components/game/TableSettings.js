import { useEffect, useState } from 'react'
import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import { CURRENCIES, DEFAULT_CURRENCY } from '../../lib/currency'
import { houseRules, settingsEditable } from '../../lib/houseRules'
import { useT } from '../../lib/i18n'
import base from '../../styles/GameOptionsModal.module.css'
import styles from '../../styles/TableSettings.module.css'

// ⚙ button (top bar / waiting room) that opens the table settings.
export function SettingsButton({ onClick, className = '' }) {
  const t = useT()
  return (
    <button className={`${styles.gear} ${className}`} onClick={onClick} title={t('Beállítások')} aria-label={t('Beállítások')}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
      </svg>
    </button>
  )
}

// The table settings. The host changes the stake, dupla / tripla and Négy ász
// between bulis (settingsEditable); at any other time — and for everyone else —
// the panel just shows them, with the rest of the house rules.
export default function TableSettings({ roomCode, onClose }) {
  const t = useT()
  const { state } = useGame()
  const { emit } = useSocket()
  const { options = {}, players, myPlayerId, phase, buli } = state
  const host = players.find((p) => p.isHost)
  const isHost = host?.id === myPlayerId
  const editable = settingsEditable(phase, options, buli)
  const canEdit = isHost && editable

  const fromOptions = () => ({
    stake: String(options.stake ?? 1),
    currency: options.currency || DEFAULT_CURRENCY,
    redealDouble: options.redealDouble !== false,
    fourAces: options.fourAces !== false,
  })
  const [form, setForm] = useState(fromOptions)
  // Someone else's change (or a phase change) while the panel is open.
  useEffect(() => { setForm(fromOptions()) }, [options.stake, options.currency, options.redealDouble, options.fourAces]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const stake = Number(String(form.stake).replace(',', '.'))
  const stakeValid = form.stake !== '' && Number.isFinite(stake) && stake >= 0 && stake <= 1e6
  const patch = {}
  if (stakeValid && stake !== options.stake) patch.stake = stake
  if (form.currency !== (options.currency || DEFAULT_CURRENCY)) patch.currency = form.currency
  if (options.felkezes && form.redealDouble !== (options.redealDouble !== false)) patch.redealDouble = form.redealDouble
  if (form.fourAces !== (options.fourAces !== false)) patch.fourAces = form.fourAces
  const dirty = Object.keys(patch).length > 0

  function save(e) {
    e.preventDefault()
    if (!canEdit || !dirty || !stakeValid) return
    emit('table:settings', { roomCode, ...patch })
    onClose()
  }

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const Toggle = ({ on, onChange, label }) => (
    <button type="button" disabled={!canEdit} aria-pressed={on}
      className={`${base.toggle} ${on ? base.toggleOn : ''} ${styles.toggle}`}
      onClick={() => onChange(!on)}>
      <span className={base.knob} />
      <span>{label}</span>
    </button>
  )

  const why = !isHost
    ? t('A beállításokat {name} (házigazda) módosíthatja.', { name: host?.name || '?' })
    : !editable
      ? (options.buli?.on
        ? t('A tét, az újraosztás és a Négy ász csak a buli elején vagy végén módosítható.')
        : t('A tét, az újraosztás és a Négy ász csak két leosztás között módosítható.'))
      : null
  const others = houseRules(options, players.length, t).filter((r) => !['stake', 'redealDouble', 'fourAces'].includes(r.key))

  return (
    <div className={styles.overlay} onClick={onClose}>
      <form className={`${base.modal} ${styles.modal}`} onClick={(e) => e.stopPropagation()} onSubmit={save}
        role="dialog" aria-modal="true" aria-label={t('Beállítások')}>
        <h2>{t('Beállítások')}</h2>
        {why && <p className={styles.why}>{why}</p>}

        <div className={base.block}>
          <div className={base.fields}>
            <label>{t('Tét (pontonként)')}
              <input value={form.stake} inputMode="decimal" disabled={!canEdit}
                aria-invalid={!stakeValid} onChange={(e) => set('stake')(e.target.value)} />
            </label>
            <label>{t('Pénznem')}
              <select value={form.currency} disabled={!canEdit} onChange={(e) => set('currency')(e.target.value)}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>
        </div>

        {options.felkezes && (
          <div className={base.block}>
            <Toggle on={form.redealDouble} onChange={set('redealDouble')}
              label={form.redealDouble ? t('Újraosztás: dupla (×2, ×4, ×8…)') : t('Újraosztás: tripla (×3, ×5, ×7, ×11…)')} />
          </div>
        )}

        <div className={base.block}>
          <Toggle on={form.fourAces} onChange={set('fourAces')} label={t('Négy ász bemondás')} />
        </div>

        {others.length > 0 && (
          <div className={styles.others}>
            <div className={styles.othersTitle}>{t('Egyéb szabályok (a szoba létrehozásakor dőlt el)')}</div>
            <ul>{others.map((r) => <li key={r.key}>{r.text}</li>)}</ul>
          </div>
        )}

        <div className={base.actions}>
          {canEdit && <button type="submit" className={base.btnPrimary} disabled={!dirty || !stakeValid}>{t('Mentés')}</button>}
          <button type="button" className={base.btnSecondary} onClick={onClose}>{canEdit ? t('Mégse') : t('Bezárás')}</button>
        </div>
      </form>
    </div>
  )
}
