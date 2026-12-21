import { useGame } from '../../context/GameContext'
import { componentLabel, kontraLevelName, isIndividualKontra } from '../../lib/bids'
import styles from '../../styles/KontraBar.module.css'
import { useT } from '../../lib/i18n'

// The escalation name is driven by the step count, not the multiplier (a 5-card
// kontra is ×4 so level ≠ 2^step). Next escalation = step+1.
function nextName(k) { return kontraLevelName(2 ** (((k && k.step) || 0) + 1)) }

export default function KontraBar() {
  const t = useT()
  const { state, dispatch } = useGame()
  const { phase, declaration, kontra, kontraOptions, ellenOptions, pendingKontra, currentTurnId, myPlayerId, players } = state

  if (phase !== 'PLAYING' || !declaration) return null

  // For individual-kontra contracts (betli / nt-durchmars) the kontra lanes are
  // per DEFENDER (keyed by player id): label each lane by the defender's name and
  // the single contract. Otherwise lanes are scoring components.
  const individual = isIndividualKontra(declaration)
  const nameOf = (id) => (id === myPlayerId ? t('Te') : (players.find((p) => p.id === id)?.name || '?'))
  const contractLabel = individual ? componentLabel(declaration.scoring[0]) : null
  // A defender's own line reads like a normal kontra (no name); the declarer sees
  // names only when the two lines actually differ.
  const laneLabel = (lane) => (individual
    ? (lane === myPlayerId ? contractLabel : `${contractLabel} (${nameOf(lane)})`)
    : componentLabel(lane))

  // Lanes to display: those above ×1 (kontra carried over from bidding lives in
  // play.kontra too), plus any declared ellen mondás (active from ×1).
  let doubled = Object.entries(kontra || {}).filter(([, k]) => k.level > 1 || k.ellen)
  // Individual kontra at the same level on every line = a normal kontra: one tag.
  const sameLevel = (lanes) => new Set(lanes.map((l) => (kontra?.[l]?.level || 1))).size === 1
  const lineIds = individual ? Object.keys(kontra || {}).filter((l) => !kontra[l].ellen) : []
  if (individual && doubled.length > 1 && sameLevel(lineIds) && doubled.length === lineIds.length) {
    doubled = [[lineIds[0], kontra[lineIds[0]], contractLabel]]
  }
  const myTurn = currentTurnId === myPlayerId
  const options = myTurn ? (kontraOptions || []) : []
  // Declarer answering both equal individual lines: one combined button.
  const chips = (individual && options.length > 1 && sameLevel(options))
    ? [{ key: 'combined', lanes: options, label: contractLabel, k: kontra[options[0]] }]
    : options.map((lane) => ({ key: lane, lanes: [lane], label: laneLabel(lane), k: kontra[lane] }))
  // Ellen mondások I (a defender) may declare with my first card.
  const ellen = myTurn ? (ellenOptions || []) : []

  if (doubled.length === 0 && options.length === 0 && ellen.length === 0) return null

  const toggle = (c) => dispatch({ type: 'TOGGLE_KONTRA', component: c })
  const allStaged = options.length > 0 && options.every((c) => pendingKontra.includes(c))
  const toggleAll = () => options.forEach((c) => {
    if (pendingKontra.includes(c) === allStaged) toggle(c)
  })

  return (
    <div className={styles.bar}>
      {doubled.length > 0 && (
        <span className={styles.levels}>
          {doubled.map(([lane, k, label]) => (
            <span key={lane} className={styles.levelTag}>
              {label || (k.ellen ? componentLabel(lane) : laneLabel(lane))}{k.level > 1 ? ` ×${k.level}` : ''}
            </span>
          ))}
        </span>
      )}
      {ellen.length > 0 && (
        <span className={styles.actions}>
          {ellen.map((lane) => {
            const on = pendingKontra.includes(lane)
            return (
              <button
                key={lane}
                className={`${styles.btn} ${on ? styles.btnOn : ''}`}
                onClick={() => toggle(lane)}
              >
                {componentLabel(lane)}
              </button>
            )
          })}
          <span className={styles.hint}>{t('kártya lerakásakor véglegesül')}</span>
        </span>
      )}
      {options.length > 0 && (
        <span className={styles.actions}>
          {chips.map((chip) => {
            const on = chip.lanes.every((l) => pendingKontra.includes(l))
            return (
              <button
                key={chip.key}
                className={`${styles.btn} ${on ? styles.btnOn : ''}`}
                onClick={() => chip.lanes.forEach((l) => { if (pendingKontra.includes(l) === on) toggle(l) })}
              >
                {nextName(chip.k)} {chip.k?.ellen ? componentLabel(chip.lanes[0]) : chip.label}
              </button>
            )
          })}
          {chips.length > 1 && (
            <button className={styles.btnAll} onClick={toggleAll}>
              {allStaged ? t('Mégse') : t('Összes kontra')}
            </button>
          )}
          <span className={styles.hint}>{t('kártya lerakásakor véglegesül')}</span>
        </span>
      )}
    </div>
  )
}
