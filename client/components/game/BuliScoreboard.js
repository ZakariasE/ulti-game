import { useGame } from '../../context/GameContext'
import { sideNet } from '../../lib/bids'
import styles from '../../styles/BuliScoreboard.module.css'
import { useT } from '../../lib/i18n'

// Compact buli status shown during play: which buli, hand progress, each
// player's running declaredScore, their individual-kontra side balance, and
// their kötelező obligations.
export default function BuliScoreboard({ onOpenHistory }) {
  const t = useT()
  const { state } = useGame()
  const { options, buli, declaredScores, sidePairs, players, myPlayerId, phase } = state

  if (!options?.buli?.on || !buli) return null
  const kotelezoOn = !!options?.kotelezo?.on
  // Show the hand currently in progress (1-indexed); during scoring show the one
  // just finished.
  const handNo = phase === 'BIDDING' || phase === 'PLAYING'
    ? Math.min(buli.handsPlayed + 1, buli.handsPerBuli)
    : buli.handsPlayed

  // 4 players: compact (short label, U / B badges) so the top bar stays one line.
  const compact = players.length > 3

  return (
    <div
      className={`${styles.bar} ${compact ? styles.compact : ''} ${onOpenHistory ? styles.clickable : ''}`}
      onClick={onOpenHistory}
      title={t('Kattints a pontok történetéhez')}
    >
      <span className={styles.label}>
        Buli #{buli.index} · {handNo}/{buli.handsPerBuli}{compact ? '' : ` ${t('leosztás')}`}
      </span>
      <div className={styles.players}>
        {players.map((p) => {
          const total = declaredScores?.[p.id] ?? 0
          const buliPts = buli.points?.[p.id] ?? 0
          const side = sideNet(sidePairs, p.id) // individual-kontra side balance
          const k = buli.kotelezo?.[p.id] || { ulti: false, betli: false }
          return (
            <span key={p.id} className={styles.player}>
              <span className={styles.playerRow}>
                <span className={styles.name}>{p.id === myPlayerId ? t('Te') : p.name}</span>
                <span className={buliPts >= 0 ? styles.pos : styles.neg}>{buliPts >= 0 ? `+${buliPts}` : buliPts}</span>
                {/* The running total only adds anything once it differs (chained bulis). */}
                {total !== buliPts && (
                  <span className={styles.total}>({t('össz')} {total >= 0 ? `+${total}` : total})</span>
                )}
                {side !== 0 && (
                  <span className={`${styles.side} ${side > 0 ? styles.pos : styles.neg}`} title={t('Egyéni kontra egyenleg (betli/durchmars kontrákból)')}>
                    ↔{side > 0 ? `+${side}` : side}
                  </span>
                )}
                {kotelezoOn && (
                  <span className={styles.badges}>
                    <span className={k.ulti ? styles.done : styles.todo} title={t('Kötelező ulti')}>
                      {compact ? 'U' : 'Ulti'} {k.ulti ? '✓' : '✗'}
                    </span>
                    <span className={k.betli ? styles.done : styles.todo} title={t('Kötelező betli vagy 40-100')}>
                      {compact ? 'B' : 'Betli'} {k.betli ? '✓' : '✗'}
                    </span>
                  </span>
                )}
              </span>
            </span>
          )
        })}
      </div>
    </div>
  )
}
