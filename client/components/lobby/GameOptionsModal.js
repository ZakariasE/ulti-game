import { useState } from 'react'
import styles from '../../styles/GameOptionsModal.module.css'
import { CURRENCIES, DEFAULT_CURRENCY } from '../../lib/currency'
import { useT } from '../../lib/i18n'

const DEFAULTS = {
  felkezes: true,
  fourAces: true,
  sitterView: true, // 4 players: the sitting-out dealer may watch the hands (players can still hide theirs)
  redealDouble: true, // all-pass redeal: dupla (×2, ×4, ×8…) vs tripla (×3, ×5, ×7, ×11…)
  buli: { on: true, handsPerBuli: '', premium: 50}, // '' = auto: 18 (3 fő) / 24 (4 fő)
  kotelezo: { on: true, ultiPenalty: 220, betliPenalty: 110 },
  stake: 1,
  currency: DEFAULT_CURRENCY,
}

// House-rule chooser shown when creating a room. Calls onConfirm(options).
export default function GameOptionsModal({ onConfirm, onCancel }) {
  const t = useT()
  const [felkezes, setFelkezes] = useState(DEFAULTS.felkezes)
  const [fourAces, setFourAces] = useState(DEFAULTS.fourAces)
  const [sitterView, setSitterView] = useState(DEFAULTS.sitterView)
  const [redealDouble, setRedealDouble] = useState(DEFAULTS.redealDouble)
  const [buliOn, setBuliOn] = useState(DEFAULTS.buli.on)
  const [handsPerBuli, setHandsPerBuli] = useState(DEFAULTS.buli.handsPerBuli)
  const [premium, setPremium] = useState(DEFAULTS.buli.premium)
  const [kotelezoOn, setKotelezoOn] = useState(DEFAULTS.kotelezo.on)
  const [ultiPenalty, setUltiPenalty] = useState(DEFAULTS.kotelezo.ultiPenalty)
  const [betliPenalty, setBetliPenalty] = useState(DEFAULTS.kotelezo.betliPenalty)
  const [stake, setStake] = useState(DEFAULTS.stake)
  const [currency, setCurrency] = useState(DEFAULTS.currency)

  const kotelezoAvailable = felkezes && buliOn

  function confirm() {
    onConfirm({
      felkezes,
      fourAces,
      sitterView,
      redealDouble,
      buli: { on: buliOn, handsPerBuli: Number(handsPerBuli) > 0 ? Number(handsPerBuli) : null, premium: Number(premium) || 0 },
      kotelezo: {
        on: kotelezoAvailable && kotelezoOn,
        ultiPenalty: Number(ultiPenalty) || 0,
        betliPenalty: Number(betliPenalty) || 0,
      },
      stake: Number(stake) || 0,
      currency,
    })
  }

  const Toggle = ({ on, set, label }) => (
    <button type="button" className={`${styles.toggle} ${on ? styles.toggleOn : ''}`} onClick={() => set(!on)}>
      <span className={styles.knob} />
      <span>{label}</span>
    </button>
  )

  return (
    <div className={styles.overlay}>
      <div className={styles.modal}>
        <h2>{t('Játékbeállítások')}</h2>

        <div className={styles.block}>
          <Toggle on={felkezes} set={setFelkezes} label={t('Félkezes (5 lap, 4× érték)')} />
          {felkezes && (
            <div className={styles.fields}>
              <Toggle
                on={redealDouble}
                set={setRedealDouble}
                label={redealDouble ? t('Újraosztás: dupla (×2, ×4, ×8…)') : t('Újraosztás: tripla (×3, ×5, ×7, ×11…)')}
              />
            </div>
          )}
        </div>

        <div className={styles.block}>
          <Toggle on={fourAces} set={setFourAces} label={t('Négy ász bemondás')} />
        </div>

        <div className={styles.block}>
          <Toggle on={sitterView} set={setSitterView} label={t('4 főnél a kimaradó osztó látja a lapokat')} />
          <div className={styles.note}>{sitterView
            ? t('Bárki elrejtheti előle a saját lapjait.')
            : t('Senki lapját nem látja — versenyasztalhoz ajánlott.')}</div>
        </div>

        <div className={styles.block}>
          <Toggle on={buliOn} set={setBuliOn} label="Buli" />
          {buliOn && (
            <div className={styles.fields}>
              <label>{t('Leosztások / buli')}
                <input type="number" min="1" value={handsPerBuli} placeholder={t('auto: 18 / 4 főnél 24')} onChange={(e) => setHandsPerBuli(e.target.value)} />
              </label>
              <label>{t('Prémium')}
                <input type="number" value={premium} onChange={(e) => setPremium(e.target.value)} />
              </label>
            </div>
          )}
        </div>

        <div className={`${styles.block} ${!kotelezoAvailable ? styles.disabledBlock : ''}`}>
          <Toggle on={kotelezoAvailable && kotelezoOn} set={(v) => kotelezoAvailable && setKotelezoOn(v)} label={t('Kötelező mondások')} />
          {!kotelezoAvailable && <div className={styles.note}>{t('Csak Félkezes + Buli mellett')}</div>}
          {kotelezoAvailable && kotelezoOn && (
            <div className={styles.fields}>
              <label>{t('Ulti büntetés')}
                <input type="number" value={ultiPenalty} onChange={(e) => setUltiPenalty(e.target.value)} />
              </label>
              <label>{t('Betli / 40-100 büntetés')}
                <input type="number" value={betliPenalty} onChange={(e) => setBetliPenalty(e.target.value)} />
              </label>
            </div>
          )}
        </div>

        <div className={styles.block}>
          <div className={styles.fields}>
            <label>{t('Tét (pontonként)')}
              <input type="number" value={stake} onChange={(e) => setStake(e.target.value)} />
            </label>
            <label>{t('Pénznem')}
              <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>
        </div>

        <div className={styles.actions}>
          <button className={styles.btnPrimary} onClick={confirm}>{t('Szoba létrehozása')}</button>
          <button className={styles.btnSecondary} onClick={onCancel}>{t('Mégse')}</button>
        </div>
      </div>
    </div>
  )
}
