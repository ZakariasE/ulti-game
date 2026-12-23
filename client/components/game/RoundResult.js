import { useState, useEffect } from 'react'
import { useGame } from '../../context/GameContext'
import { useSocket } from '../../context/SocketContext'
import styles from '../../styles/RoundResult.module.css'
import { useT, tr } from '../../lib/i18n'

// Hungarian word for a redeal multiplier (all-pass félkez redeals double the
// whole hand's final score — applied only here, never in the bid's rank).
const REDEAL_WORDS = {
  2: 'dupla', 4: 'négyszeres', 8: 'nyolcszoros', 16: 'tizenhatszoros', 32: 'harminckétszeres',
  // tripla series (odd primes)
  3: 'tripla', 5: 'ötszörös', 7: 'hétszeres', 11: 'tizenegyszeres', 13: 'tizenháromszoros',
  17: 'tizenhétszeres', 19: 'tizenkilencszeres', 23: 'huszonháromszoros',
}
const redealWord = (n) => (REDEAL_WORDS[n] ? tr(REDEAL_WORDS[n]) : `${n}×`)

export default function RoundResult({ roomCode }) {
  const t = useT()
  const { state } = useGame()
  const { emit } = useSocket()
  const { roundResult, scores, players, phase, readyState, options, declaredScores } = state
  const [clicked, setClicked] = useState(false)
  const buliMode = !!options?.buli?.on

  // This component never unmounts between rounds, so reset the "clicked" latch
  // whenever a new round's result arrives — otherwise the Next button stays
  // hidden and every round after the first is stuck on "waiting".
  useEffect(() => { setClicked(false) }, [roundResult])

  if (phase !== 'SCORING' || !roundResult) return null

  const declarer = players.find((p) => p.id === roundResult.declarerId)

  // The all-pass redeal multiplier is shown as its own line item: component rows
  // display their value before it, then a subtotal + "×N (dupla/…)" row with the
  // points it added. Flat bonuses (ulti_bonus) aren't redeal-multiplied, so they
  // are listed after that line.
  const comps = roundResult.components
  const flatComps = comps.filter((c) => c.flat)
  const scaledComps = comps.filter((c) => !c.flat)
  const redealMult = Math.max(1, ...scaledComps.map((c) => c.redealMult || 1))
  const preRedeal = (c) => (c.flat ? c.delta : c.delta / (c.redealMult || 1))

  function nextRound() {
    setClicked(true)
    emit('round:continue', { roomCode })
  }

  return (
    <div className={styles.overlay}>
      <div className={styles.modal}>
        <h2>{t('Leosztás vége')}</h2>
        <p>
          {t('Felvevő')}: <strong>{declarer?.name}</strong>
          {roundResult.quickParti
            ? <> — {t('félkezes parti, senki nem kontrázott: az első ütés után megnyerte')}</>
            : <> — {t('pont')}: {roundResult.cardTotal}</>}
        </p>

        {roundResult.partiDetail && (
          <div className={styles.parti}>
            <div className={styles.partiTitle}>{t('Parti részletezés')}</div>
            {[['declarer', t('Felvevő')], ['defenders', t('Ellenfelek')]].map(([key, label]) => {
              const d = roundResult.partiDetail[key]
              if (!d) return null
              return (
                <div key={key} className={styles.partiLine}>
                  <span className={styles.partiSide}>{label}:</span>{' '}
                  {d.hits} <span className={styles.hu}>{t('ütés')}</span>
                  {' + '}{d.announcements} <span className={styles.hu}>{t('jelentés')}</span>
                  {' + '}{d.lastTrick} <span className={styles.hu}>{t('utolsó ütés')}</span>
                  {d.talon > 0 && <>{' + '}{d.talon} <span className={styles.hu}>talon</span></>}
                  {' = '}<strong>{d.total}</strong>
                </div>
              )
            })}
          </div>
        )}

        <table className={styles.scoreTable}>
          <thead>
            <tr><th>{t('Mondás')}</th><th>{t('Eredmény')}</th><th>{t('Tét')}</th><th className={styles.numCol}>{t('Érték')}</th></tr>
          </thead>
          <tbody>
            {(redealMult > 1 ? scaledComps : comps).map((c) => (
              <tr key={c.key}>
                <td>
                  {t(c.label)}{c.hozam ? ' (hozám)' : ''}
                  {/* Equal lines = a normal kontra (shown in Tét); list per-defender only when they differ. */}
                  {c.individual && c.perDefender && new Set(c.perDefender.map((d) => d.level)).size > 1 && (
                    <span className={styles.hu}>
                      {' '}— {t('egyéni kontra')}: {c.perDefender.map((d) => {
                        const nm = players.find((p) => p.id === d.id)?.name || '?'
                        return `${nm} ×${d.level}`
                      }).join(', ')}
                    </span>
                  )}
                </td>
                <td className={c.won ? styles.win : styles.loss}>
                  {c.flat ? t('bónusz') : (c.won ? t('nyert') : t('vesztett'))}
                </td>
                <td>
                  {c.flat
                    ? '—'
                    : c.csendes
                      // Csendes doubles on a DEFEATED attempt, which can coincide with a
                      // declarer win (a defender's failed attempt) — so show ×2 (bukó)
                      // whenever the attempt failed, not only on a declarer loss.
                      ? <>{c.basePoints}{c.attemptFailed ? ` ×2 (${t('bukó')})` : ''}</>
                      : c.ellen
                        // Ellen mondás: the loss-doubling (ellen ulti) applies when the
                        // DEFENSE fails (= declarer wins), so key the bukó on defenseWon.
                        ? <>{c.basePoints}{c.kontraLevel > 1 ? ` ×${c.kontraLevel}` : ''}{c.mult > 1 ? ` ×${c.mult}` : ''}{!c.defenseWon && c.lossMult > 1 ? ` ×${c.lossMult} (${t('bukó')})` : ''}</>
                        : <>{c.basePoints}{c.kontraLevel > 1 ? ` ×${c.kontraLevel}` : ''}{c.hundred ? ' ×2 (100)' : ''}{c.mult > 1 ? ` ×${c.mult}` : ''}{!c.won && c.lossMult > 1 ? ` ×${c.lossMult} (${t('bukó')})` : ''}</>}
                </td>
                <td className={`${styles.numCol} ${preRedeal(c) >= 0 ? styles.pos : styles.neg}`}>
                  {preRedeal(c) >= 0 ? '+' : ''}{preRedeal(c)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {redealMult > 1 && (() => {
              // Redeal multiplier as its own line item: subtotal of the component
              // values before the redeal, then the points the redeal added. Flat
              // bonuses (not redeal-multiplied) follow after.
              const sub = scaledComps.reduce((a, c) => a + preRedeal(c), 0)
              const added = sub * (redealMult - 1)
              return (
                <>
                  <tr className={styles.totalRow}>
                    <td>{t('Részösszeg')}</td><td></td><td></td>
                    <td className={`${styles.numCol} ${sub >= 0 ? styles.pos : styles.neg}`}>{sub >= 0 ? '+' : ''}{sub}</td>
                  </tr>
                  <tr>
                    <td>×{redealMult} ({redealWord(redealMult)})</td><td></td><td></td>
                    <td className={`${styles.numCol} ${added >= 0 ? styles.pos : styles.neg}`}>{added >= 0 ? '+' : ''}{added}</td>
                  </tr>
                  {flatComps.map((c) => (
                    <tr key={c.key}>
                      <td>{t(c.label)}</td>
                      <td className={styles.win}>{t('bónusz')}</td>
                      <td>—</td>
                      <td className={`${styles.numCol} ${c.delta >= 0 ? styles.pos : styles.neg}`}>{c.delta >= 0 ? '+' : ''}{c.delta}</td>
                    </tr>
                  ))}
                </>
              )
            })()}
            {(() => {
              // Per-defender total (the sum of the Érték column) — NOT the pairwise
              // amount. The per-player table below shows the actual balance change.
              const net = roundResult.declarerRaw || 0
              return (
                <tr className={styles.totalRow}>
                  <td>{t('Összesen (felvevő)')}</td>
                  <td className={net >= 0 ? styles.win : styles.loss}>{net >= 0 ? t('nyert') : t('vesztett')}</td>
                  <td></td>
                  <td className={`${styles.numCol} ${net >= 0 ? styles.pos : styles.neg}`}>{net >= 0 ? '+' : ''}{net}</td>
                </tr>
              )
            })()}
          </tfoot>
        </table>

        <table className={styles.scoreTable}>
          <thead>
            <tr><th>{t('Játékos')}</th><th>{t('Változás')}</th><th>{t('Egyenleg')}</th></tr>
          </thead>
          <tbody>
            {players.map((p) => {
              // In buli mode only the declarer's own RAW points are tracked
              // (pairwise is applied at Elszámolás).
              const delta = buliMode
                ? (p.id === roundResult.declarerId ? (roundResult.declarerRaw || 0) : 0)
                : (roundResult.deltas[p.id] || 0)
              const total = buliMode ? (declaredScores[p.id] ?? 0) : (scores[p.id] ?? 0)
              return (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className={delta >= 0 ? styles.pos : styles.neg}>
                    {delta >= 0 ? '+' : ''}{delta}
                  </td>
                  <td>{total}</td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {clicked ? (
          <p className={styles.waiting}>
            {t('Várakozás a többi játékosra')}
            {readyState ? ` (${readyState.readyCount}/${readyState.total} ${t('kész')})` : '...'}
          </p>
        ) : (
          <button className={styles.btn} onClick={nextRound}>
            {t('Következő leosztás')}
          </button>
        )}
      </div>
    </div>
  )
}
